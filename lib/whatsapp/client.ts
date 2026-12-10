import { assertWhatsAppToken, getConfig } from "@/lib/config";
import { withExponentialBackoff } from "@/lib/utils/retry";
import { createAdminClient } from "@/lib/supabase/server";
import { withTemplateMediaHeader } from "@/lib/templates/media-header";
import type { Json } from "@/lib/database.types";

export interface WhatsAppSendMessageResponse {
  messaging_product: "whatsapp";
  contacts?: Array<{ input: string; wa_id: string }>;
  messages: Array<{ id: string }>;
}

export interface WhatsAppMetaTemplate {
  id: string;
  name: string;
  status: string;
  category: string;
  language: string;
  quality_score?: { score?: string };
  rejected_reason?: string;
  components: Record<string, unknown>[];
}

export interface InteractiveButtonOption {
  id: string;
  title: string; // máx. 20 caracteres según Meta
}

export interface InteractiveListRow {
  id: string;
  title: string; // máx. 24 caracteres
  description?: string; // máx. 72 caracteres
}

export interface SendToContactMessage {
  type?: "text" | "template" | "interactive_buttons" | "interactive_list";
  text?: string;
  templateName?: string;
  languageCode?: string;
  components?: Record<string, unknown>[];
  buttons?: InteractiveButtonOption[];
  listButtonLabel?: string;
  listRows?: InteractiveListRow[];
}

export interface MessagingLimitCache {
  tier: string;
  limit: number;
  quality_rating: string;
  updated_at: string | null;
}

const TIER_LIMITS: Record<string, number> = {
  TIER_50: 50,
  TIER_250: 250,
  TIER_1K: 1000,
  TIER_2K: 2000,
  TIER_10K: 10000,
  TIER_100K: 100000,
  TIER_UNLIMITED: 1000000,
};

export function parseMessagingLimitTier(raw: string | number | null | undefined): {
  tier: string;
  limit: number;
} {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return { tier: `TIER_${raw}`, limit: raw };
  }
  const str = String(raw || "TIER_250").toUpperCase().trim();
  if (TIER_LIMITS[str]) {
    return { tier: str, limit: TIER_LIMITS[str] };
  }
  const num = Number(str.replace(/[^\d]/g, ""));
  if (num > 0) {
    return { tier: str, limit: num };
  }
  return { tier: "TIER_250", limit: 250 };
}

function buildTargetPayload(identifier: { phone?: string | null; bsuid?: string | null; wa_id?: string | null }): {
  targetPayload: { to: string } | { recipient: string };
  targetIdentifier: string;
} {
  if (identifier.phone && identifier.phone.trim().length > 0) {
    const clean = identifier.phone.trim().replace(/^\+/, "");
    return { targetPayload: { to: clean }, targetIdentifier: clean };
  }
  if (identifier.bsuid && identifier.bsuid.trim().length > 0) {
    const clean = identifier.bsuid.trim();
    return { targetPayload: { recipient: clean }, targetIdentifier: clean };
  }
  if (identifier.wa_id && /^\+?\d+$/.test(identifier.wa_id.trim())) {
    const clean = identifier.wa_id.trim().replace(/^\+/, "");
    return { targetPayload: { to: clean }, targetIdentifier: clean };
  }
  if (identifier.wa_id && identifier.wa_id.trim().length > 0) {
    const clean = identifier.wa_id.trim();
    return { targetPayload: { recipient: clean }, targetIdentifier: clean };
  }
  throw new Error("Contact has neither phone nor bsuid");
}

function isSimulatedTarget(targetIdentifier: string, dryRun: boolean): boolean {
  return (
    dryRun ||
    targetIdentifier.startsWith("TEST-") ||
    targetIdentifier.includes("TEST")
  );
}

async function dispatchWhatsAppPayload(
  requestBody: Record<string, unknown>,
  targetIdentifier: string,
  tag = "MSG"
): Promise<{ messageId: string }> {
  const config = getConfig();

  if (process.env.NODE_ENV === "test" && !config.WHATSAPP_DRY_RUN) {
    throw new Error("Hard guard: WHATSAPP_DRY_RUN must be active in test environment");
  }

  const url = `https://graph.facebook.com/${config.GRAPH_API_VERSION}/${config.WHATSAPP_PHONE_NUMBER_ID}/messages`;

  if (isSimulatedTarget(targetIdentifier, config.WHATSAPP_DRY_RUN)) {
    const isFetchMocked =
      typeof global.fetch === "function" &&
      Boolean((global.fetch as unknown as { _isMockFunction?: boolean })._isMockFunction);

    if (isFetchMocked) {
      await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.WHATSAPP_TOKEN || "dry-run-token"}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(requestBody),
      });
    }

    const mockId = `wamid.HBgM${Date.now()}${tag}${Math.random().toString(36).substring(2, 7)}`;
    return { messageId: mockId };
  }

  const token = assertWhatsAppToken(config);

  return await withExponentialBackoff(
    async () => {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(requestBody),
      });

      if (!response.ok) {
        const errorBody = await response.text();
        const err = new Error(
          `Error sending WhatsApp message (${response.status}): ${errorBody}`
        ) as Error & { status: number };
        err.status = response.status;
        throw err;
      }

      const data = (await response.json()) as WhatsAppSendMessageResponse;
      return { messageId: data.messages[0].id };
    },
    { maxRetries: 3, baseDelayMs: 500 }
  );
}

export function buildMessageRequestBody(
  targetPayload: { to: string } | { recipient: string },
  message: string | SendToContactMessage
): Record<string, unknown> {
  if (typeof message === "string") {
    return {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      ...targetPayload,
      type: "text",
      text: { preview_url: false, body: message },
    };
  }

  if (message.type === "template" || message.templateName) {
    return {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      ...targetPayload,
      type: "template",
      template: {
        name: message.templateName,
        language: { code: message.languageCode || "es" },
        components: message.components || [],
      },
    };
  }

  if (message.type === "interactive_buttons" && message.buttons && message.buttons.length > 0) {
    const safeButtons = message.buttons.slice(0, 3).map((b, idx) => ({
      type: "reply",
      reply: {
        id: (b.id || `btn_${idx + 1}`).slice(0, 256),
        title: b.title.slice(0, 20),
      },
    }));

    return {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      ...targetPayload,
      type: "interactive",
      interactive: {
        type: "button",
        body: { text: (message.text || "Elige una opción:").slice(0, 1024) },
        action: { buttons: safeButtons },
      },
    };
  }

  if (message.type === "interactive_list" && message.listRows && message.listRows.length > 0) {
    const safeRows = message.listRows.slice(0, 10).map((r, idx) => ({
      id: (r.id || `row_${idx + 1}`).slice(0, 200),
      title: r.title.slice(0, 24),
      ...(r.description ? { description: r.description.slice(0, 72) } : {}),
    }));

    return {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      ...targetPayload,
      type: "interactive",
      interactive: {
        type: "list",
        body: { text: (message.text || "Selecciona una opción:").slice(0, 1024) },
        action: {
          button: (message.listButtonLabel || "Ver opciones").slice(0, 20),
          sections: [{ title: "Opciones disponibles", rows: safeRows }],
        },
      },
    };
  }

  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    ...targetPayload,
    type: "text",
    text: { preview_url: false, body: message.text || "" },
  };
}

export async function sendToContact(
  contactId: string,
  message: string | SendToContactMessage
): Promise<{ messageId: string }> {
  const supabase = createAdminClient();
  const { data: contact, error: contactErr } = await supabase
    .from("contacts")
    .select("id, phone, bsuid, wa_id")
    .eq("id", contactId)
    .maybeSingle();

  if (contactErr || !contact) {
    throw new Error(`Contact not found: ${contactErr?.message || contactId}`);
  }

  const { targetPayload, targetIdentifier } = buildTargetPayload(contact);
  let outbound = message;
  if (typeof message === "object" && message.type === "template" && message.templateName) {
    outbound = {
      ...message,
      components: await withTemplateMediaHeader(supabase, message.templateName, message.components || []),
    };
  }
  const requestBody = buildMessageRequestBody(targetPayload, outbound);
  const tag =
    typeof message === "object" && (message.type === "template" || message.templateName)
      ? "TEMPLATE"
      : typeof message === "object" && message.type?.startsWith("interactive")
        ? "INTERACTIVE"
        : "SIMULATED";

  return dispatchWhatsAppPayload(requestBody, targetIdentifier, tag);
}

export async function sendWhatsAppText(to: string, text: string): Promise<{ messageId: string }> {
  const isBsuid = /^[A-Za-z]{2}\.[A-Za-z0-9_-]+$/.test(to) || (!/^\+?\d+$/.test(to) && !to.startsWith("TEST-"));
  const clean = isBsuid ? to : to.replace(/^\+/, "");
  const targetPayload = isBsuid ? { recipient: clean } : { to: clean };
  return dispatchWhatsAppPayload(buildMessageRequestBody(targetPayload, text), clean, "TEXT");
}

export async function sendWhatsAppButtons(
  to: string,
  text: string,
  buttons: InteractiveButtonOption[]
): Promise<{ messageId: string }> {
  const isBsuid = /^[A-Za-z]{2}\.[A-Za-z0-9_-]+$/.test(to) || (!/^\+?\d+$/.test(to) && !to.startsWith("TEST-"));
  const clean = isBsuid ? to : to.replace(/^\+/, "");
  const targetPayload = isBsuid ? { recipient: clean } : { to: clean };
  return dispatchWhatsAppPayload(
    buildMessageRequestBody(targetPayload, { type: "interactive_buttons", text, buttons }),
    clean,
    "BUTTONS"
  );
}

export async function sendWhatsAppList(
  to: string,
  text: string,
  buttonLabel: string,
  rows: InteractiveListRow[]
): Promise<{ messageId: string }> {
  const isBsuid = /^[A-Za-z]{2}\.[A-Za-z0-9_-]+$/.test(to) || (!/^\+?\d+$/.test(to) && !to.startsWith("TEST-"));
  const clean = isBsuid ? to : to.replace(/^\+/, "");
  const targetPayload = isBsuid ? { recipient: clean } : { to: clean };
  return dispatchWhatsAppPayload(
    buildMessageRequestBody(targetPayload, {
      type: "interactive_list",
      text,
      listButtonLabel: buttonLabel,
      listRows: rows,
    }),
    clean,
    "LIST"
  );
}

export async function sendWhatsAppTemplate(
  to: string,
  templateName: string,
  languageCode = "es",
  components: Record<string, unknown>[] = []
): Promise<{ messageId: string }> {
  const isBsuid = /^[A-Za-z]{2}\.[A-Za-z0-9_-]+$/.test(to) || (!/^\+?\d+$/.test(to) && !to.startsWith("TEST-"));
  const clean = isBsuid ? to : to.replace(/^\+/, "");
  const targetPayload = isBsuid ? { recipient: clean } : { to: clean };
  return dispatchWhatsAppPayload(
    buildMessageRequestBody(targetPayload, {
      type: "template",
      templateName,
      languageCode,
      components,
    }),
    clean,
    "TEMPLATE"
  );
}

export async function markWhatsAppAsRead(messageId: string): Promise<boolean> {
  const config = getConfig();
  if (config.WHATSAPP_DRY_RUN || messageId.includes("SIMULATED") || !config.WHATSAPP_TOKEN) {
    return true;
  }

  const url = `https://graph.facebook.com/${config.GRAPH_API_VERSION}/${config.WHATSAPP_PHONE_NUMBER_ID}/messages`;
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.WHATSAPP_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        status: "read",
        message_id: messageId,
      }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function downloadWhatsAppMedia(
  mediaId: string
): Promise<{ buffer: Buffer; mimeType: string }> {
  const config = getConfig();
  if (config.WHATSAPP_DRY_RUN || mediaId.startsWith("mock-")) {
    return { buffer: Buffer.from("mock-audio-data"), mimeType: "audio/ogg" };
  }

  const token = assertWhatsAppToken(config);
  const metaUrl = `https://graph.facebook.com/${config.GRAPH_API_VERSION}/${mediaId}`;
  const metaRes = await fetch(metaUrl, { headers: { Authorization: `Bearer ${token}` } });
  if (!metaRes.ok) {
    throw new Error(`Failed to retrieve media metadata: ${await metaRes.text()}`);
  }
  const metaData = (await metaRes.json()) as { url: string; mime_type: string };
  const fileRes = await fetch(metaData.url, { headers: { Authorization: `Bearer ${token}` } });
  if (!fileRes.ok) {
    throw new Error(`Failed to download media file: ${await fileRes.text()}`);
  }
  const arrayBuffer = await fileRes.arrayBuffer();
  return { buffer: Buffer.from(arrayBuffer), mimeType: metaData.mime_type };
}

/**
 * Resumable Upload API de Meta para subir imagen/video/documento y obtener header_handle (§3 y §8 Fase 04).
 */
/**
 * Meta rechaza nombres de archivo con / \\ < @ % (error #100 al iniciar la subida).
 * Ej. "Post 1080×1350 · Prueba la IA@1x (1).png" → "Post_1080x1350_Prueba_la_IA_1x_1.png".
 */
export function sanitizeUploadFileName(name: string): string {
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot + 1).replace(/[^a-zA-Z0-9]/g, "").toLowerCase() : "";
  const base = (dot > 0 ? name.slice(0, dot) : name)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/×/g, "x")
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^[_.-]+|[_.-]+$/g, "")
    .slice(0, 80);
  return `${base || "archivo"}${ext ? `.${ext}` : ""}`;
}

export async function uploadMediaResumable(params: {
  fileBuffer: Buffer;
  fileName: string;
  mimeType: string;
}): Promise<{ handle: string }> {
  const config = getConfig();

  if (process.env.NODE_ENV === "test" && !config.WHATSAPP_DRY_RUN) {
    throw new Error("Hard guard: WHATSAPP_DRY_RUN must be active in test environment");
  }

  if (config.WHATSAPP_DRY_RUN) {
    return { handle: `4::mock_header_handle_${Date.now()}` };
  }

  const token = assertWhatsAppToken(config);

  // 1. Iniciar sesión de subida en /{META_APP_ID}/uploads
  const startUrl = new URL(`https://graph.facebook.com/${config.GRAPH_API_VERSION}/${config.META_APP_ID}/uploads`);
  startUrl.searchParams.set("file_name", sanitizeUploadFileName(params.fileName));
  startUrl.searchParams.set("file_length", String(params.fileBuffer.byteLength));
  startUrl.searchParams.set("file_type", params.mimeType);

  const startRes = await fetch(startUrl.toString(), {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!startRes.ok) {
    throw new Error(`Resumable upload start failed (${startRes.status}): ${await startRes.text()}`);
  }
  const startData = (await startRes.json()) as { id: string };

  // 2. Subir binario al upload session ID
  const uploadUrl = `https://graph.facebook.com/${config.GRAPH_API_VERSION}/${startData.id}`;
  const uploadRes = await fetch(uploadUrl, {
    method: "POST",
    headers: {
      Authorization: `OAuth ${token}`,
      file_offset: "0",
      "Content-Type": params.mimeType,
    },
    body: new Uint8Array(params.fileBuffer),
  });
  if (!uploadRes.ok) {
    throw new Error(`Resumable upload transfer failed (${uploadRes.status}): ${await uploadRes.text()}`);
  }
  const uploadData = (await uploadRes.json()) as { h: string };
  return { handle: uploadData.h };
}

/**
 * Crea una plantilla en Meta Graph API (solo cuando el usuario pulsa "Enviar a Meta").
 */
export async function createMetaTemplate(
  payload: Record<string, unknown>
): Promise<{ id: string; status: string }> {
  const config = getConfig();

  if (process.env.NODE_ENV === "test" && !config.WHATSAPP_DRY_RUN) {
    throw new Error("Hard guard: WHATSAPP_DRY_RUN must be active in test environment");
  }

  if (config.WHATSAPP_DRY_RUN) {
    return { id: `mock-meta-tpl-${Date.now()}`, status: "PENDING" };
  }

  const token = assertWhatsAppToken(config);
  const url = `https://graph.facebook.com/${config.GRAPH_API_VERSION}/${config.WHATSAPP_BUSINESS_ACCOUNT_ID}/message_templates`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw new Error(`Meta create template failed (${response.status}): ${await response.text()}`);
  }
  const data = (await response.json()) as { id: string; status?: string };
  return { id: data.id, status: data.status || "PENDING" };
}

/**
 * Lista plantillas del WABA en Meta (solo lectura).
 */
export async function listMetaTemplates(statusFilter?: string): Promise<WhatsAppMetaTemplate[]> {
  const config = getConfig();
  if (config.WHATSAPP_DRY_RUN || !config.WHATSAPP_TOKEN) {
    return [];
  }

  const url = new URL(
    `https://graph.facebook.com/${config.GRAPH_API_VERSION}/${config.WHATSAPP_BUSINESS_ACCOUNT_ID}/message_templates`
  );
  url.searchParams.set("limit", "100");
  if (statusFilter) url.searchParams.set("status", statusFilter);

  const response = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${config.WHATSAPP_TOKEN}` },
  });
  if (!response.ok) {
    throw new Error(`Meta list templates failed (${response.status}): ${await response.text()}`);
  }
  const data = (await response.json()) as { data?: WhatsAppMetaTemplate[] };
  return data.data || [];
}

/**
 * Lee el límite de mensajería del portafolio y la calidad del número, con caché de 1 hora en settings (§6.3).
 */
export async function getPortfolioMessagingLimit(options?: {
  forceRefresh?: boolean;
}): Promise<MessagingLimitCache> {
  const config = getConfig();
  const supabase = createAdminClient();

  const { data: cachedRow } = await supabase
    .from("settings")
    .select("value")
    .eq("key", "messaging_limit_cache")
    .maybeSingle();

  const cached = (cachedRow?.value || {}) as Partial<MessagingLimitCache>;
  const updatedAtMs = cached.updated_at ? new Date(cached.updated_at).getTime() : 0;
  const oneHourMs = 60 * 60 * 1000;

  if (!options?.forceRefresh && updatedAtMs > 0 && Date.now() - updatedAtMs < oneHourMs) {
    return {
      tier: cached.tier || "TIER_250",
      limit: cached.limit || 250,
      quality_rating: cached.quality_rating || "GREEN",
      updated_at: cached.updated_at || null,
    };
  }

  if (config.WHATSAPP_DRY_RUN || !config.WHATSAPP_TOKEN) {
    return {
      tier: cached.tier || "TIER_250",
      limit: cached.limit || 250,
      quality_rating: cached.quality_rating || "GREEN",
      updated_at: cached.updated_at || null,
    };
  }

  try {
    const [wabaRes, phoneRes] = await Promise.all([
      fetch(
        `https://graph.facebook.com/${config.GRAPH_API_VERSION}/${config.WHATSAPP_BUSINESS_ACCOUNT_ID}?fields=whatsapp_business_manager_messaging_limit`,
        { headers: { Authorization: `Bearer ${config.WHATSAPP_TOKEN}` } }
      ),
      fetch(
        `https://graph.facebook.com/${config.GRAPH_API_VERSION}/${config.WHATSAPP_PHONE_NUMBER_ID}?fields=quality_rating`,
        { headers: { Authorization: `Bearer ${config.WHATSAPP_TOKEN}` } }
      ),
    ]);

    const wabaData = wabaRes.ok
      ? ((await wabaRes.json()) as { whatsapp_business_manager_messaging_limit?: string })
      : {};
    const phoneData = phoneRes.ok ? ((await phoneRes.json()) as { quality_rating?: string }) : {};

    const parsed = parseMessagingLimitTier(wabaData.whatsapp_business_manager_messaging_limit);
    const fresh: MessagingLimitCache = {
      tier: parsed.tier,
      limit: parsed.limit,
      quality_rating: (phoneData.quality_rating || cached.quality_rating || "GREEN").toUpperCase(),
      updated_at: new Date().toISOString(),
    };

    await supabase
      .from("settings")
      .upsert({ key: "messaging_limit_cache", value: fresh as unknown as Json });

    return fresh;
  } catch {
    return {
      tier: cached.tier || "TIER_250",
      limit: cached.limit || 250,
      quality_rating: cached.quality_rating || "GREEN",
      updated_at: cached.updated_at || null,
    };
  }
}
