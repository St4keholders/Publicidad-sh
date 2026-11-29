import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, createSessionClient } from "@/lib/supabase/server";
import { sendToContact, type SendToContactMessage } from "@/lib/whatsapp/client";
import { parseInteractivePayload } from "@/lib/whatsapp/interactive";
import { loadBrandMemoryForAgent } from "@/lib/agent/prompt";
import { formatError } from "@/lib/utils/format-error";
import type { Database } from "@/lib/database.types";

async function ensureAuth() {
  if (process.env.NODE_ENV === "test") return true;
  const session = await createSessionClient();
  const {
    data: { user },
  } = await session.auth.getUser();
  return Boolean(user);
}

const WINDOW_24H_MS = 24 * 60 * 60 * 1000;

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ conversationId: string }> }
) {
  if (!(await ensureAuth())) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const { conversationId } = await ctx.params;
  const body = (await req.json()) as {
    type: "text" | "template" | "retry";
    text?: string;
    templateId?: string;
    messageId?: string;
  };

  const admin = createAdminClient();
  const { data: conv } = await admin
    .from("conversations")
    .select("id, contact_id, active_brand_id, last_inbound_at")
    .eq("id", conversationId)
    .maybeSingle();

  if (!conv) {
    return NextResponse.json({ error: "Conversación no encontrada" }, { status: 404 });
  }

  const lastInboundMs = conv.last_inbound_at ? new Date(conv.last_inbound_at).getTime() : 0;
  const isWithin24h = lastInboundMs > 0 && Date.now() - lastInboundMs < WINDOW_24H_MS;

  // Regla §8 Fase 06: Fuera de la ventana de 24 h solo se permite enviar plantilla aprobada
  if (body.type === "text") {
    if (!isWithin24h) {
      return NextResponse.json(
        {
          error:
            "Han pasado más de 24 horas desde el último mensaje del contacto. Debes enviar una plantilla aprobada por Meta.",
        },
        { status: 400 }
      );
    }

    const cleanText = (body.text || "").trim();
    if (!cleanText) {
      return NextResponse.json({ error: "El mensaje no puede estar vacío." }, { status: 400 });
    }

    let sent: { messageId: string };
    try {
      sent = await sendToContact(conv.contact_id, cleanText);
    } catch (err) {
      return NextResponse.json({ error: formatError(err) }, { status: 502 });
    }

    // Pausar el bot según human_pause_hours de la memoria de la marca (§7.2-9)
    let pauseHours = 12;
    if (conv.active_brand_id) {
      try {
        const { brandMemory } = await loadBrandMemoryForAgent(admin, conv.active_brand_id);
        pauseHours = brandMemory.behavior.human_pause_hours;
      } catch {
        pauseHours = 12;
      }
    }

    const now = new Date();
    const convUpdate: Database["public"]["Tables"]["conversations"]["Update"] = {
      last_message_at: now.toISOString(),
      needs_human: false,
    };
    if (pauseHours === -1) {
      convUpdate.bot_enabled = false;
    } else {
      convUpdate.bot_paused_until = new Date(now.getTime() + pauseHours * 60 * 60 * 1000).toISOString();
    }

    const { data: inserted, error: msgErr } = await admin
      .from("messages")
      .insert({
        conversation_id: conversationId,
        wamid: sent.messageId,
        direction: "out",
        sender: "human",
        type: "text",
        body: cleanText,
        status: "sent",
      })
      .select("*")
      .single();

    if (msgErr) return NextResponse.json({ error: msgErr.message }, { status: 500 });
    await admin.from("conversations").update(convUpdate).eq("id", conversationId);

    return NextResponse.json({ ok: true, message: inserted });
  }

  // Envío de plantilla aprobada (permitido dentro o fuera de la ventana de 24 h)
  if (body.type === "template") {
    if (!body.templateId) {
      return NextResponse.json({ error: "Selecciona una plantilla aprobada." }, { status: 400 });
    }

    const { data: tpl } = await admin
      .from("templates")
      .select("id, name, language, status, body")
      .eq("id", body.templateId)
      .maybeSingle();

    if (!tpl || tpl.status !== "APPROVED") {
      return NextResponse.json(
        { error: "Solo se pueden enviar plantillas con estado APPROVED." },
        { status: 400 }
      );
    }

    let sent: { messageId: string };
    try {
      sent = await sendToContact(conv.contact_id, {
        type: "template",
        templateName: tpl.name,
        languageCode: tpl.language || "es",
        components: [],
      });
    } catch (err) {
      return NextResponse.json({ error: formatError(err) }, { status: 502 });
    }

    const { data: inserted, error: msgErr } = await admin
      .from("messages")
      .insert({
        conversation_id: conversationId,
        wamid: sent.messageId,
        direction: "out",
        sender: "human",
        type: "template",
        template_name: tpl.name,
        body: tpl.body,
        status: "sent",
      })
      .select("*")
      .single();

    if (msgErr) return NextResponse.json({ error: msgErr.message }, { status: 500 });
    await admin
      .from("conversations")
      .update({ last_message_at: new Date().toISOString() })
      .eq("id", conversationId);

    return NextResponse.json({ ok: true, message: inserted });
  }

  // Reintento de un mensaje saliente fallido (solo si la ventana de 24 h sigue abierta)
  if (body.type === "retry") {
    if (!isWithin24h) {
      return NextResponse.json(
        {
          error:
            "La ventana de 24 horas está cerrada. No se puede reintentar este mensaje; envía una plantilla aprobada.",
        },
        { status: 400 }
      );
    }

    if (!body.messageId) {
      return NextResponse.json({ error: "Falta el identificador del mensaje a reintentar." }, { status: 400 });
    }

    const { data: orig } = await admin
      .from("messages")
      .select(
        "id, conversation_id, campaign_id, direction, sender, type, body, template_name, interactive, status"
      )
      .eq("id", body.messageId)
      .eq("conversation_id", conversationId)
      .maybeSingle();

    if (!orig || orig.direction !== "out") {
      return NextResponse.json({ error: "Mensaje saliente no encontrado." }, { status: 404 });
    }

    if (orig.status !== "failed") {
      return NextResponse.json(
        { error: "Solo se pueden reintentar mensajes en estado fallido." },
        { status: 400 }
      );
    }

    const parsedInteractive = parseInteractivePayload(orig.interactive);
    let outboundPayload: string | SendToContactMessage;

    if (parsedInteractive?.kind === "outbound_buttons") {
      outboundPayload = {
        type: "interactive_buttons",
        text: (orig.body || parsedInteractive.text || "Elige una opción:").trim(),
        buttons: parsedInteractive.buttons,
      };
    } else if (parsedInteractive?.kind === "outbound_list") {
      outboundPayload = {
        type: "interactive_list",
        text: (orig.body || parsedInteractive.text || "Selecciona una opción:").trim(),
        listButtonLabel: parsedInteractive.buttonLabel,
        listRows: parsedInteractive.rows,
      };
    } else if (orig.type === "template" && orig.template_name) {
      const { data: tpl } = await admin
        .from("templates")
        .select("language")
        .eq("name", orig.template_name)
        .maybeSingle();
      outboundPayload = {
        type: "template",
        templateName: orig.template_name,
        languageCode: tpl?.language || "es",
        components: [],
      };
    } else {
      const cleanBody = (orig.body || "").trim();
      if (!cleanBody) {
        return NextResponse.json(
          { error: "El mensaje fallido no tiene contenido reenviable." },
          { status: 400 }
        );
      }
      outboundPayload = cleanBody;
    }

    let sent: { messageId: string };
    try {
      sent = await sendToContact(conv.contact_id, outboundPayload);
    } catch (err) {
      return NextResponse.json({ error: formatError(err) }, { status: 502 });
    }

    const nowIso = new Date().toISOString();
    const { data: inserted, error: msgErr } = await admin
      .from("messages")
      .insert({
        conversation_id: conversationId,
        campaign_id: orig.campaign_id,
        wamid: sent.messageId,
        direction: "out",
        sender: "human",
        type: orig.type,
        body: orig.body,
        template_name: orig.template_name,
        interactive: orig.interactive,
        status: "sent",
      })
      .select("*")
      .single();

    if (msgErr) return NextResponse.json({ error: msgErr.message }, { status: 500 });
    await admin
      .from("conversations")
      .update({ last_message_at: nowIso })
      .eq("id", conversationId);

    return NextResponse.json({ ok: true, message: inserted });
  }

  return NextResponse.json({ error: "Tipo de mensaje no soportado" }, { status: 400 });
}
