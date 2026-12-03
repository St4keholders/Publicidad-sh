import { NextRequest, NextResponse, after } from "next/server";
import {
  extractInboundMedia,
  inboundMediaBody,
  isViewableMediaType,
  storeInboundMedia,
} from "@/lib/whatsapp/inbound-media";
import crypto from "crypto";
import { getConfig } from "@/lib/config";
import { createAdminClient } from "@/lib/supabase/server";
import {
  downloadWhatsAppMedia,
  parseMessagingLimitTier,
  sendToContact,
} from "@/lib/whatsapp/client";
import {
  isOptOutMessage,
  OPT_OUT_CONFIRMATION_MESSAGE,
  registerGlobalOptOut,
} from "@/lib/whatsapp/opt-out";
import { transcribeAudio } from "@/lib/openai/transcribe";
import { runAgentConversation } from "@/lib/agent/runner";
import {
  ACCOUNT_LEVEL_ERRORS,
  autoPauseAllRunningCampaigns,
  autoPauseCampaignsByTemplate,
  checkCampaignHealthAndAutopause,
} from "@/lib/campaigns/safety";
import { executeCampaignButtonAction } from "@/lib/campaigns/button-actions";
import { formatError } from "@/lib/utils/format-error";
import type { Database, Json } from "@/lib/database.types";

export interface WhatsAppWebhookPayload {
  object?: string;
  entry?: Array<{
    id?: string;
    changes?: Array<{
      field?: string;
      value?: {
        messaging_product?: string;
        metadata?: { display_phone_number?: string; phone_number_id?: string };
        contacts?: Array<{
          profile?: { name?: string; username?: string };
          wa_id?: string;
          user_id?: string;
        }>;
        messages?: Array<{
          from?: string;
          from_user_id?: string;
          id: string;
          timestamp?: string;
          type: string;
          user_id?: string;
          text?: { body?: string };
          audio?: { id?: string; mime_type?: string };
          image?: { id?: string; mime_type?: string; caption?: string };
          document?: { id?: string; mime_type?: string; caption?: string; filename?: string };
          video?: { id?: string; mime_type?: string; caption?: string };
          sticker?: { id?: string; mime_type?: string };
          button?: { text?: string; payload?: string };
          interactive?: {
            type?: string;
            button_reply?: { id?: string; title?: string };
            list_reply?: { id?: string; title?: string; description?: string };
          };
        }>;
        statuses?: Array<{
          id: string;
          status: string;
          timestamp?: string;
          recipient_id?: string;
          recipient_user_id?: string;
          errors?: Array<{ code?: number | string; title?: string; message?: string }>;
        }>;
        // Campos de calidad, plantillas y cuenta (§6.5)
        event?: string;
        current_limit?: string;
        old_limit?: string;
        phone_number?: string;
        display_phone_number?: string;
        quality_score?: string;
        new_quality_score?: string;
        previous_quality_score?: string;
        message_template_id?: string | number;
        message_template_name?: string;
        message_template_language?: string;
        reason?: string;
        ban_info?: Record<string, unknown>;
        restriction_info?: Array<Record<string, unknown>>;
      };
    }>;
  }>;
}

function logEvent(event: Record<string, unknown>) {
  console.log(JSON.stringify({ ts: new Date().toISOString(), ...event }));
}

function logError(step: string, err: unknown, extra?: Record<string, unknown>) {
  console.error(
    JSON.stringify({
      evt: "webhook_error",
      step,
      error: formatError(err),
      ...(extra || {}),
    })
  );
}

export async function GET(req: NextRequest) {
  const config = getConfig();
  const searchParams = req.nextUrl.searchParams;
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  if (mode === "subscribe" && token === config.WHATSAPP_VERIFY_TOKEN) {
    return new NextResponse(challenge, { status: 200 });
  }

  return new NextResponse("Forbidden", { status: 403 });
}

export async function POST(req: NextRequest) {
  const config = getConfig();
  const rawBody = await req.text();

  // 1. Verificar firma HMAC SHA-256 en tiempo constante
  const signature = req.headers.get("x-hub-signature-256");
  if (!signature) {
    return new NextResponse("Missing signature header", { status: 401 });
  }

  const expectedSignature = `sha256=${crypto
    .createHmac("sha256", config.META_APP_SECRET)
    .update(rawBody)
    .digest("hex")}`;

  let isSignatureValid = false;
  try {
    isSignatureValid = crypto.timingSafeEqual(
      Buffer.from(signature),
      Buffer.from(expectedSignature)
    );
  } catch {
    isSignatureValid = false;
  }

  if (!isSignatureValid) {
    return new NextResponse("Invalid signature", { status: 401 });
  }

  let payload: WhatsAppWebhookPayload;
  try {
    payload = JSON.parse(rawBody) as WhatsAppWebhookPayload;
  } catch {
    return new NextResponse("Invalid JSON", { status: 400 });
  }

  const mockHeader = req.headers.get("x-mock-openai");
  const isMockOpenAI =
    mockHeader === "true" ||
    (mockHeader !== "false" && process.env.MOCK_OPENAI === "true");

  // 2. Responder 200 de inmediato y procesar en segundo plano con after()
  try {
    after(async () => {
      try {
        await processWebhookPayload(payload, { mockOpenAI: isMockOpenAI });
      } catch (err) {
        logError("after_background", err);
      }
    });
  } catch {
    // Fuera de request lifecycle de Next (pruebas directas)
    await processWebhookPayload(payload, { mockOpenAI: isMockOpenAI }).catch((err) => {
      logError("test_background", err);
    });
  }

  return new NextResponse("OK", { status: 200 });
}

export async function processWebhookPayload(
  payload: WhatsAppWebhookPayload,
  options?: { mockOpenAI?: boolean }
): Promise<void> {
  const config = getConfig();
  const supabase = createAdminClient();

  const entries = payload.entry || [];
  for (const entry of entries) {
    const changes = entry.changes || [];
    for (const change of changes) {
      const field = change.field || "messages";
      const val = change.value;
      if (!val) continue;

      // ============================================================
      // A. EVENTOS DE CALIDAD, PLANTILLAS Y CUENTA (§6.5)
      // ============================================================
      if (field === "phone_number_quality_update") {
        await supabase.from("quality_events").insert({
          type: "phone_quality",
          payload: val as unknown as Json,
        });

        const qualityRaw = String(val.new_quality_score || val.quality_score || val.event || "").toUpperCase();
        const eventUpper = String(val.event || "").toUpperCase();
        const limitRaw = val.current_limit;

        const { data: currentCacheRow } = await supabase
          .from("settings")
          .select("value")
          .eq("key", "messaging_limit_cache")
          .maybeSingle();
        const currentCache = (currentCacheRow?.value || {}) as {
          tier?: string;
          limit?: number;
          quality_rating?: string;
        };

        const parsedLimit = limitRaw
          ? parseMessagingLimitTier(limitRaw)
          : { tier: currentCache.tier || "TIER_250", limit: currentCache.limit || 250 };

        const updatedQuality =
          qualityRaw.includes("RED") || eventUpper === "FLAGGED"
            ? "RED"
            : qualityRaw.includes("YELLOW")
              ? "YELLOW"
              : qualityRaw.includes("GREEN")
                ? "GREEN"
                : currentCache.quality_rating || "GREEN";

        await supabase.from("settings").upsert({
          key: "messaging_limit_cache",
          value: {
            tier: parsedLimit.tier,
            limit: parsedLimit.limit,
            quality_rating: updatedQuality,
            updated_at: new Date().toISOString(),
          } as unknown as Json,
        });

        const limitDropped =
          eventUpper === "DOWNGRADE" ||
          (currentCache.limit !== undefined && parsedLimit.limit < currentCache.limit);

        if (updatedQuality === "YELLOW" || updatedQuality === "RED" || limitDropped) {
          await autoPauseAllRunningCampaigns(
            supabase,
            `Calidad del número en ${updatedQuality}${limitDropped ? " o descenso de límite del portafolio" : ""} (phone_number_quality_update).`
          );
        }
        continue;
      }

      if (field === "message_template_status_update") {
        await supabase.from("quality_events").insert({
          type: "template_status",
          payload: val as unknown as Json,
        });

        const tplName = val.message_template_name;
        const tplMetaId = val.message_template_id ? String(val.message_template_id) : null;
        const newStatus = String(val.event || "").toUpperCase();
        const rejectedReason = val.reason || null;

        const validStatuses = new Set(["PENDING", "APPROVED", "REJECTED", "PAUSED", "DISABLED"]);
        if (validStatuses.has(newStatus) && (tplName || tplMetaId)) {
          let query = supabase.from("templates").select("id, name");
          if (tplName) query = query.eq("name", tplName);
          else if (tplMetaId) query = query.eq("meta_template_id", tplMetaId);
          const { data: tpl } = await query.maybeSingle();

          if (tpl) {
            await supabase
              .from("templates")
              .update({
                status: newStatus as "PENDING" | "APPROVED" | "REJECTED" | "PAUSED" | "DISABLED",
                rejected_reason: newStatus === "REJECTED" ? rejectedReason : null,
                meta_template_id: tplMetaId || undefined,
                synced_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              })
              .eq("id", tpl.id);

            if (newStatus === "PAUSED" || newStatus === "DISABLED") {
              await autoPauseCampaignsByTemplate(
                supabase,
                tpl.id,
                `Plantilla "${tpl.name}" pasó a estado ${newStatus} en Meta.`
              );
            }
          }
        }
        continue;
      }

      if (field === "message_template_quality_update") {
        await supabase.from("quality_events").insert({
          type: "template_quality",
          payload: val as unknown as Json,
        });

        const tplName = val.message_template_name;
        const tplMetaId = val.message_template_id ? String(val.message_template_id) : null;
        const newQuality = String(val.new_quality_score || "UNKNOWN").toUpperCase();
        const validQuality = new Set(["GREEN", "YELLOW", "RED", "UNKNOWN"]);

        if (validQuality.has(newQuality) && (tplName || tplMetaId)) {
          let query = supabase.from("templates").select("id, name");
          if (tplName) query = query.eq("name", tplName);
          else if (tplMetaId) query = query.eq("meta_template_id", tplMetaId);
          const { data: tpl } = await query.maybeSingle();

          if (tpl) {
            await supabase
              .from("templates")
              .update({
                quality: newQuality as "GREEN" | "YELLOW" | "RED" | "UNKNOWN",
                synced_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              })
              .eq("id", tpl.id);

            if (newQuality === "RED") {
              await autoPauseCampaignsByTemplate(
                supabase,
                tpl.id,
                `Calidad de plantilla "${tpl.name}" bajó a RED en Meta.`
              );
            }
          }
        }
        continue;
      }

      if (field === "account_update") {
        await supabase.from("quality_events").insert({
          type: "account_update",
          payload: val as unknown as Json,
        });
        const eventStr = String(val.event || "").toUpperCase();
        if (
          eventStr.includes("BAN") ||
          eventStr.includes("RESTRICTION") ||
          eventStr.includes("VIOLATION") ||
          eventStr.includes("DISABLED") ||
          val.ban_info ||
          val.restriction_info
        ) {
          await autoPauseAllRunningCampaigns(
            supabase,
            `Alerta crítica en la cuenta de Meta (account_update: ${eventStr || "restriction"}).`
          );
        }
        continue;
      }

      // ============================================================
      // B. FILTRO ESTRICTO POR phone_number_id (§3 y §8 Fase 01)
      // ============================================================
      const incomingPhoneId = val.metadata?.phone_number_id;
      if (incomingPhoneId && incomingPhoneId !== config.WHATSAPP_PHONE_NUMBER_ID) {
        logEvent({
          evt: "webhook_ignored_other_phone_number",
          incoming_phone_number_id: incomingPhoneId,
        });
        continue;
      }

      // ============================================================
      // C. ESTADOS DE MENSAJES SALIENTES Y ERRORES DE META (§6.4)
      // ============================================================
      if (val.statuses && val.statuses.length > 0) {
        const validStatuses = new Set(["sent", "delivered", "read", "failed"]);
        for (const st of val.statuses) {
          const wamid = st.id;
          const status = st.status;
          if (!validStatuses.has(status)) continue;

          const firstErr = st.errors?.[0];
          const errorCode = firstErr?.code !== undefined ? String(firstErr.code) : null;
          const errorTitle = firstErr?.title || firstErr?.message || null;
          const errorJson = st.errors ? JSON.stringify(st.errors) : null;
          const tsIso = st.timestamp
            ? new Date(Number(st.timestamp) * 1000).toISOString()
            : new Date().toISOString();

          await supabase
            .from("messages")
            .update({
              status: status as "sent" | "delivered" | "read" | "failed",
              error: errorJson,
              error_code: errorCode,
            })
            .eq("wamid", wamid);

          // Actualizar campaign_recipients si este wamid corresponde a una campaña
          const { data: recipient } = await supabase
            .from("campaign_recipients")
            .select("id, campaign_id, contact_id, status")
            .eq("wamid", wamid)
            .maybeSingle();

          // Error de la cuenta (pago, bloqueo, token): el contacto no recibió nada.
          // Vuelve a la cola, se borra el intento fallido del chat y se pausan las campañas con el motivo.
          const accountReason =
            status === "failed" && errorCode ? ACCOUNT_LEVEL_ERRORS[errorCode] : undefined;
          if (recipient && accountReason) {
            await supabase
              .from("campaign_recipients")
              .update({
                status: "queued",
                wamid: null,
                sent_at: null,
                error_code: null,
                error_title: null,
                updated_at: new Date().toISOString(),
              })
              .eq("id", recipient.id);
            await supabase.from("contacts").update({ last_marketing_at: null }).eq("id", recipient.contact_id);
            const { data: deletedMsgs } = await supabase
              .from("messages")
              .delete()
              .eq("wamid", wamid)
              .select("conversation_id");
            for (const convId of new Set((deletedMsgs || []).map((m) => m.conversation_id))) {
              const { count: left } = await supabase
                .from("messages")
                .select("id", { count: "exact", head: true })
                .eq("conversation_id", convId);
              if ((left || 0) === 0) await supabase.from("conversations").delete().eq("id", convId);
            }
            await autoPauseAllRunningCampaigns(supabase, `${accountReason} (código ${errorCode})`);
            continue;
          }

          if (recipient) {
            const updatePayload: Database["public"]["Tables"]["campaign_recipients"]["Update"] = {
              updated_at: new Date().toISOString(),
            };

            // No degradar estado si ya respondió o leyó
            const rank: Record<string, number> = {
              queued: 0,
              sending: 1,
              sent: 2,
              delivered: 3,
              read: 4,
              replied: 5,
              failed: 6,
            };
            if (status === "failed" || (rank[status] ?? 0) >= (rank[recipient.status] ?? 0)) {
              updatePayload.status = status as "sent" | "delivered" | "read" | "failed";
            }
            if (status === "sent") updatePayload.sent_at = tsIso;
            if (status === "delivered") updatePayload.delivered_at = tsIso;
            if (status === "read") updatePayload.read_at = tsIso;
            if (errorCode) updatePayload.error_code = errorCode;
            if (errorTitle) updatePayload.error_title = errorTitle;

            await supabase
              .from("campaign_recipients")
              .update(updatePayload)
              .eq("id", recipient.id);

            // Reglas de códigos de error de Meta (§6.4)
            if (status === "failed" && errorCode) {
              if (errorCode === "131050") {
                await registerGlobalOptOut(
                  supabase,
                  recipient.contact_id,
                  "Meta 131050: usuario dejó de recibir marketing",
                  { campaignId: recipient.campaign_id }
                );
              } else if (errorCode === "131026") {
                await supabase
                  .from("contacts")
                  .update({ phone_valid: false, updated_at: new Date().toISOString() })
                  .eq("id", recipient.contact_id);
              } else if (errorCode === "131048" || errorCode === "131056") {
                await autoPauseAllRunningCampaigns(
                  supabase,
                  `Error de límite de spam/envíos de Meta (código ${errorCode}).`
                );
              }
              // 131049: queda 'failed' sin reintento automático (reintento manual después de 7 días).
            }

            await checkCampaignHealthAndAutopause(supabase, recipient.campaign_id);
          } else if (status === "failed" && errorCode && (errorCode === "131048" || errorCode === "131056")) {
            await autoPauseAllRunningCampaigns(
              supabase,
              `Error de límite de spam/envíos de Meta (código ${errorCode}).`
            );
          }
        }
      }

      // ============================================================
      // D. MENSAJES ENTRANTES (TEXTO, AUDIO, BOTONES, LISTAS, BSUID)
      // ============================================================
      if (val.messages && val.messages.length > 0) {
        const conversationsToProcess = new Map<
          string,
          {
            contactId: string;
            latestBody: string;
            clickedButtonText: string | null;
            clickedButtonId: string | null;
          }
        >();

        for (const msg of val.messages) {
          const wamid = msg.id;
          const msgType = msg.type;
          const sentAt = msg.timestamp
            ? new Date(Number(msg.timestamp) * 1000).toISOString()
            : new Date().toISOString();

          const isPhoneStr = (s?: string | null) => {
            if (!s) return false;
            const clean = s.trim();
            return (
              /^\+?\d{6,16}$/.test(clean.replace(/[\s-]/g, "")) ||
              (clean.startsWith("TEST-") && /\d{6,16}$/.test(clean.replace(/[\s-]/g, "")))
            );
          };

          const fromStr = msg.from?.trim() || "";
          const waIdStr = val.contacts?.[0]?.wa_id?.trim() || "";

          let phone: string | null = null;
          if (isPhoneStr(fromStr)) phone = fromStr;
          else if (isPhoneStr(waIdStr)) phone = waIdStr;

          let effectiveBsuid: string | null = null;
          if (msg.from_user_id) effectiveBsuid = msg.from_user_id.trim();
          else if (fromStr && !isPhoneStr(fromStr)) effectiveBsuid = fromStr;
          else if (val.contacts?.[0]?.user_id) effectiveBsuid = val.contacts[0].user_id.trim();
          else if (msg.user_id) effectiveBsuid = msg.user_id.trim();

          if (!effectiveBsuid && !phone) {
            logError("missing_identifiers", "Payload lacks both bsuid and phone", { wamid });
            continue;
          }

          const name = val.contacts?.[0]?.profile?.name?.trim() || null;
          const username = val.contacts?.[0]?.profile?.username?.trim() || null;

          let body: string | null = null;
          let mediaId: string | null = null;
          let interactiveJson: Json | null = null;
          let clickedButtonText: string | null = null;
          let clickedButtonId: string | null = null;

          if (msgType === "text" && msg.text?.body) {
            body = msg.text.body;
          } else if (msgType === "audio" && msg.audio?.id) {
            mediaId = msg.audio.id;
            try {
              const { buffer } = await downloadWhatsAppMedia(mediaId);
              body = await transcribeAudio(buffer);
            } catch (err) {
              logError("audio_transcription", err, { wamid });
              body = "[Nota de voz no transcrita]";
            }
          } else if (msgType === "button" && msg.button) {
            clickedButtonText = msg.button.text || msg.button.payload || null;
            clickedButtonId = msg.button.payload || msg.button.text || null;
            body = clickedButtonText || "[Botón pulsado]";
            interactiveJson = {
              kind: "template_button",
              text: clickedButtonText,
              payload: clickedButtonId,
            };
          } else if (msgType === "interactive" && msg.interactive) {
            const btnReply = msg.interactive.button_reply;
            const listReply = msg.interactive.list_reply;
            clickedButtonText = btnReply?.title || listReply?.title || null;
            clickedButtonId = btnReply?.id || listReply?.id || null;
            body = clickedButtonText || "[Respuesta interactiva]";
            interactiveJson = msg.interactive as unknown as Json;
          } else if (isViewableMediaType(msgType)) {
            const media = extractInboundMedia(msgType, msg);
            mediaId = media.mediaId;
            body = inboundMediaBody(msgType, media.caption, media.filename);
          } else {
            body = `[Mensaje de tipo ${msgType}]`;
          }

          const { data: ingestResult, error: ingestError } = await supabase.rpc(
            "ingest_inbound_message",
            {
              p_wamid: wamid,
              p_bsuid: effectiveBsuid || "",
              p_phone: phone || "",
              p_name: name || "",
              p_username: username || "",
              p_type: msgType,
              p_body: body || "",
              p_media_id: mediaId || "",
              p_interactive: (interactiveJson ?? {}) as Json,
              p_raw: msg as unknown as Json,
              p_sent_at: sentAt,
            }
          );

          if (ingestError || !ingestResult || ingestResult.length === 0) {
            logError("ingest_rpc", ingestError || "No result from ingest_inbound_message", { wamid });
            continue;
          }

          const row = ingestResult[0];
          if (!row.is_new_message) {
            logEvent({ evt: "message_duplicate_ignored", wamid });
            continue;
          }

          // Imagen, documento, video o sticker: guardar una copia propia para verla en el panel.
          if (mediaId && isViewableMediaType(msgType)) {
            try {
              await storeInboundMedia(supabase, {
                wamid,
                mediaId,
                filename: extractInboundMedia(msgType, msg).filename,
              });
            } catch (err) {
              logError("inbound_media_store", err, { wamid });
            }
          }

          // Si era nota de voz, persistir transcript también en el campo transcript
          if (msgType === "audio" && body) {
            await supabase
              .from("messages")
              .update({ transcript: body })
              .eq("wamid", wamid);
          }

          // Si pulsó botón de selección de marca (select_brand:<key>)
          if (clickedButtonId && clickedButtonId.startsWith("select_brand:")) {
            const chosenKey = clickedButtonId.replace("select_brand:", "");
            const { data: chosenBrand } = await supabase
              .from("brands")
              .select("id")
              .eq("key", chosenKey)
              .maybeSingle();
            if (chosenBrand) {
              await supabase
                .from("conversations")
                .update({ active_brand_id: chosenBrand.id })
                .eq("id", row.conversation_id);
            }
          }

          conversationsToProcess.set(row.conversation_id, {
            contactId: row.contact_id,
            latestBody: body || "",
            clickedButtonText,
            clickedButtonId,
          });
        }

        // Procesar cada conversación con mensaje nuevo
        await Promise.all(
          Array.from(conversationsToProcess.entries()).map(
            async ([conversationId, info]) => {
              const { contactId, latestBody, clickedButtonText } = info;

              // 1. Verificar campaña activa más reciente del contacto
              const { data: activeRecipient } = await supabase
                .from("campaign_recipients")
                .select("id, campaign_id, campaigns(id, brand_id, button_actions)")
                .eq("contact_id", contactId)
                .in("status", ["sent", "delivered", "read", "replied"])
                .order("updated_at", { ascending: false })
                .limit(1)
                .maybeSingle();

              const activeCampaign = activeRecipient?.campaigns as unknown as {
                id: string;
                brand_id: string;
                button_actions: Record<string, string> | null;
              } | null;

              if (activeRecipient) {
                const nowIso = new Date().toISOString();
                await supabase
                  .from("campaign_recipients")
                  .update({
                    status: "replied",
                    replied_at: nowIso,
                    button_clicked: clickedButtonText ?? undefined,
                    lead_status: "respondio",
                    updated_at: nowIso,
                  })
                  .eq("id", activeRecipient.id);

                await supabase
                  .from("contacts")
                  .update({ lead_status: "respondio", updated_at: nowIso })
                  .eq("id", contactId)
                  .eq("lead_status", "sin_respuesta");
              }

              // 2. Baja inmediata (opt-out §6.6): botón "No me interesa" o palabras clave
              if (isOptOutMessage(clickedButtonText) || isOptOutMessage(latestBody)) {
                await registerGlobalOptOut(
                  supabase,
                  contactId,
                  clickedButtonText ? `Botón: ${clickedButtonText}` : `Texto: ${latestBody.slice(0, 80)}`,
                  {
                    campaignId: activeCampaign?.id || null,
                    buttonClicked: clickedButtonText,
                  }
                );

                if (activeCampaign?.id) {
                  await checkCampaignHealthAndAutopause(supabase, activeCampaign.id);
                }

                // Confirmación única corta sin insistir
                let sentId: string | null = null;
                let sendError: string | null = null;
                try {
                  const res = await sendToContact(contactId, OPT_OUT_CONFIRMATION_MESSAGE);
                  sentId = res.messageId;
                } catch (err) {
                  sendError = formatError(err);
                  logError("opt_out_confirmation_send", err, { contactId });
                }

                await supabase.from("messages").insert({
                  conversation_id: conversationId,
                  campaign_id: activeCampaign?.id || null,
                  wamid: sentId,
                  direction: "out",
                  sender: "bot",
                  type: "text",
                  body: OPT_OUT_CONFIRMATION_MESSAGE,
                  status: sentId ? "sent" : "failed",
                  error: sendError,
                });
                return;
              }

              // 3. Verificar bot global y bloqueo
              const { data: globalSetting } = await supabase
                .from("settings")
                .select("value")
                .eq("key", "bot_global_enabled")
                .maybeSingle();

              const isGlobalEnabled = globalSetting ? Boolean(globalSetting.value) : true;
              if (!isGlobalEnabled) return;

              // Debounce configurable (corto en test)
              const debounceMs =
                process.env.NODE_ENV === "test" ? 50 : config.MESSAGE_DEBOUNCE_MS || 6000;
              if (debounceMs > 0) {
                await new Promise((resolve) => setTimeout(resolve, debounceMs));
              }

              const { data: lockAcquired } = await supabase.rpc("acquire_conversation_lock", {
                p_conversation_id: conversationId,
                p_lock_duration_seconds: 120,
              });
              if (!lockAcquired) return;

              try {
                // 4. Si pulsó un botón de campaña con acción configurada (§8 Fase 05)
                if (clickedButtonText && activeCampaign?.button_actions) {
                  const outcome = await executeCampaignButtonAction({
                    supabase,
                    campaignId: activeCampaign.id,
                    brandId: activeCampaign.brand_id,
                    contactId,
                    conversationId,
                    buttonText: clickedButtonText,
                    buttonActions: activeCampaign.button_actions,
                    dryRun: config.WHATSAPP_DRY_RUN,
                  });

                  if (outcome.handledDirectly && outcome.replyText) {
                    let sentId: string | null = null;
                    let sendError: string | null = null;
                    try {
                      const res = outcome.interactivePayload
                        ? await sendToContact(contactId, outcome.interactivePayload)
                        : await sendToContact(contactId, outcome.replyText);
                      sentId = res.messageId;
                    } catch (err) {
                      sendError = formatError(err);
                      logError("button_action_send", err, { contactId, conversationId });
                    }

                    await supabase.from("messages").insert({
                      conversation_id: conversationId,
                      campaign_id: activeCampaign.id,
                      wamid: sentId,
                      direction: "out",
                      sender: "bot",
                      type: outcome.interactivePayload ? "interactive" : "text",
                      body: outcome.replyText,
                      interactive: (outcome.interactivePayload as unknown as Json) || null,
                      status: sentId ? "sent" : "failed",
                      error: sendError,
                    });

                    await supabase
                      .from("conversations")
                      .update({
                        last_processed_inbound_at: new Date().toISOString(),
                        last_message_at: new Date().toISOString(),
                      })
                      .eq("id", conversationId);

                    if (!outcome.shouldRunAgent) return;
                  }
                }

                // 5. Ejecutar motor del agente por marca
                const agentRes = await runAgentConversation(
                  conversationId,
                  contactId,
                  new Date(),
                  { mockOpenAI: options?.mockOpenAI, supabase }
                );

                if (agentRes.skippedReason || !agentRes.reply) {
                  return;
                }

                // Modo sugerido: guardar borrador sin enviar a WhatsApp (§7.2-9 y Fase 06)
                if (agentRes.suggested) {
                  await supabase.from("messages").insert({
                    conversation_id: conversationId,
                    campaign_id: activeCampaign?.id || null,
                    direction: "out",
                    sender: "bot",
                    type: agentRes.interactivePayload ? "interactive" : "text",
                    body: agentRes.reply,
                    interactive: (agentRes.interactivePayload as unknown as Json) || null,
                    status: "draft",
                    suggested: true,
                  });
                  await supabase
                    .from("conversations")
                    .update({ last_processed_inbound_at: new Date().toISOString() })
                    .eq("id", conversationId);
                  return;
                }

                // Modo automático: enviar por WhatsApp
                let replyMessageId: string | null = null;
                let sendError: string | null = null;
                try {
                  const sent = agentRes.interactivePayload
                    ? await sendToContact(contactId, agentRes.interactivePayload)
                    : await sendToContact(contactId, agentRes.reply);
                  replyMessageId = sent.messageId;
                } catch (sendErr) {
                  sendError = formatError(sendErr);
                  logError("whatsapp_send", sendErr, { conversationId, contactId });
                }

                await supabase.from("messages").insert({
                  conversation_id: conversationId,
                  campaign_id: activeCampaign?.id || null,
                  wamid: replyMessageId,
                  direction: "out",
                  sender: "bot",
                  type: agentRes.interactivePayload ? "interactive" : "text",
                  body: agentRes.reply,
                  interactive: (agentRes.interactivePayload as unknown as Json) || null,
                  status: replyMessageId ? "sent" : "failed",
                  error: sendError,
                });

                await supabase
                  .from("conversations")
                  .update({
                    last_processed_inbound_at: new Date().toISOString(),
                    last_message_at: new Date().toISOString(),
                  })
                  .eq("id", conversationId);
              } finally {
                await supabase.rpc("release_conversation_lock", {
                  p_conversation_id: conversationId,
                });
              }
            }
          )
        );
      }
    }
  }
}
