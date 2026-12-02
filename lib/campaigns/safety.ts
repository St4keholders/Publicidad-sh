import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/database.types";
import { getConfig } from "@/lib/config";

export interface TimelineEntry {
  at: string;
  event: string;
  detail: string;
}

export async function appendCampaignTimeline(
  supabase: SupabaseClient<Database>,
  campaignId: string,
  event: string,
  detail: string
): Promise<void> {
  const { data } = await supabase
    .from("campaigns")
    .select("timeline")
    .eq("id", campaignId)
    .maybeSingle();

  const list = Array.isArray(data?.timeline) ? [...(data.timeline as unknown as TimelineEntry[])] : [];
  list.push({ at: new Date().toISOString(), event, detail });

  await supabase
    .from("campaigns")
    .update({ timeline: list as unknown as Json, updated_at: new Date().toISOString() })
    .eq("id", campaignId);
}

/**
 * Pausa automáticamente TODAS las campañas en ejecución (§6.4 y §6.5).
 */
export async function autoPauseAllRunningCampaigns(
  supabase: SupabaseClient<Database>,
  reason: string
): Promise<number> {
  const { data: running } = await supabase
    .from("campaigns")
    .select("id, timeline")
    .eq("status", "running");

  if (!running || running.length === 0) return 0;

  const now = new Date().toISOString();
  for (const camp of running) {
    const timeline = Array.isArray(camp.timeline)
      ? [...(camp.timeline as unknown as TimelineEntry[])]
      : [];
    timeline.push({ at: now, event: "auto_paused", detail: reason });

    await supabase
      .from("campaigns")
      .update({
        status: "auto_paused",
        pause_reason: reason,
        timeline: timeline as unknown as Json,
        updated_at: now,
      })
      .eq("id", camp.id);
  }

  return running.length;
}

/**
 * Pausa automáticamente las campañas running que usen una plantilla específica (§6.5).
 */
export async function autoPauseCampaignsByTemplate(
  supabase: SupabaseClient<Database>,
  templateId: string,
  reason: string
): Promise<number> {
  const { data: running } = await supabase
    .from("campaigns")
    .select("id, timeline")
    .eq("status", "running")
    .eq("template_id", templateId);

  if (!running || running.length === 0) return 0;

  const now = new Date().toISOString();
  for (const camp of running) {
    const timeline = Array.isArray(camp.timeline)
      ? [...(camp.timeline as unknown as TimelineEntry[])]
      : [];
    timeline.push({ at: now, event: "auto_paused", detail: reason });

    await supabase
      .from("campaigns")
      .update({
        status: "auto_paused",
        pause_reason: reason,
        timeline: timeline as unknown as Json,
        updated_at: now,
      })
      .eq("id", camp.id);
  }

  return running.length;
}

export const OPTOUT_MIN_DELIVERED = 50;

/**
 * Errores de la cuenta (no del contacto): ningún mensaje puede salir hasta que alguien lo resuelva.
 * Se pausa la campaña con un motivo claro y el destinatario vuelve a la cola, porque no recibió nada.
 */
export const ACCOUNT_LEVEL_ERRORS: Record<string, string> = {
  "131042": "Meta no tiene un método de pago válido en la cuenta de WhatsApp. Revisa Facturación y pagos → Cuentas de mensajes.",
  "131031": "Meta bloqueó temporalmente la cuenta de WhatsApp. Revisa el estado en WhatsApp Manager.",
  "368": "Meta restringió temporalmente la cuenta por políticas. Revisa WhatsApp Manager.",
  "190": "El token de WhatsApp venció o fue cambiado. Actualiza WHATSAPP_TOKEN en Vercel.",
  "10": "El token de WhatsApp no tiene permisos sobre la cuenta. Revisa los activos asignados al usuario del sistema.",
  "200": "El token de WhatsApp no tiene permisos sobre la cuenta. Revisa los activos asignados al usuario del sistema.",
};

/** Límite momentáneo de velocidad: se reintenta en el siguiente ciclo sin pausar. */
export const RETRY_LATER_CODES = new Set(["130429", "131056", "80007"]);

/** Extrae el código de error de Meta de un error de envío síncrono. */
export function extractMetaErrorCode(err: unknown): string | null {
  const text = err instanceof Error ? err.message : String(err ?? "");
  const byJson = text.match(/"code"\s*:\s*(\d+)/);
  if (byJson) return byJson[1];
  const byHash = text.match(/\(#(\d+)\)/);
  return byHash ? byHash[1] : null;
}
export const NEUTRAL_FAILURE_CODES = new Set(["131049", "131026", "130472"]);

/**
 * Evalúa las tasas de bajas ("No me interesa"/opt-out) y fallos de una campaña (§6.5).
 * Evalúa bajas desde 30 entregados.
 */
export async function checkCampaignHealthAndAutopause(
  supabase: SupabaseClient<Database>,
  campaignId: string
): Promise<{ paused: boolean; reason?: string }> {
  const config = getConfig();
  const { data: camp } = await supabase
    .from("campaigns")
    .select("id, status, timeline, schedule")
    .eq("id", campaignId)
    .maybeSingle();

  if (!camp || camp.status !== "running") {
    return { paused: false };
  }
  const optoutAutopause =
    ((camp.schedule || {}) as { optout_autopause?: boolean }).optout_autopause === true;

  const { data: recipients } = await supabase
    .from("campaign_recipients")
    .select("status, lead_status, error_code")
    .eq("campaign_id", campaignId);

  if (!recipients || recipients.length === 0) return { paused: false };

  // 131049 (Meta limita el marketing que recibe esa persona), 131026 (el número no puede recibir)
  // y 130472 (Meta incluyó el número en un experimento y no entrega marketing)
  // no indican quejas ni bloqueos: no cuentan para la tasa de fallidos.
  const isNeutralFailure = (r: { status: string; error_code: string | null }) =>
    r.status === "failed" && NEUTRAL_FAILURE_CODES.has(String(r.error_code ?? ""));

  const deliveredCount = recipients.filter((r) =>
    ["delivered", "read", "replied"].includes(r.status)
  ).length;
  const attemptedCount = recipients.filter(
    (r) => ["sent", "delivered", "read", "replied", "failed"].includes(r.status) && !isNeutralFailure(r)
  ).length;
  const failedCount = recipients.filter((r) => r.status === "failed" && !isNeutralFailure(r)).length;
  const optOutCount = recipients.filter(
    (r) => r.lead_status === "no_contactar" || r.lead_status === "no_interesado"
  ).length;

  let reason: string | undefined;

  if (optoutAutopause && deliveredCount >= OPTOUT_MIN_DELIVERED) {
    const optOutRate = optOutCount / deliveredCount;
    if (optOutRate > config.CAMPAIGN_AUTOPAUSE_OPTOUT_RATE) {
      reason = `Tasa de bajas/no me interesa (${(optOutRate * 100).toFixed(1)}%) superó el umbral permitido (${(config.CAMPAIGN_AUTOPAUSE_OPTOUT_RATE * 100).toFixed(1)}%).`;
    }
  }

  if (!reason && attemptedCount >= 30) {
    const failRate = failedCount / attemptedCount;
    if (failRate > config.CAMPAIGN_AUTOPAUSE_FAIL_RATE) {
      reason = `Tasa de fallidos (${(failRate * 100).toFixed(1)}%) superó el umbral permitido (${(config.CAMPAIGN_AUTOPAUSE_FAIL_RATE * 100).toFixed(1)}%).`;
    }
  }

  if (!reason) return { paused: false };

  const now = new Date().toISOString();
  const timeline = Array.isArray(camp.timeline)
    ? [...(camp.timeline as unknown as TimelineEntry[])]
    : [];
  timeline.push({ at: now, event: "auto_paused", detail: reason });

  await supabase
    .from("campaigns")
    .update({
      status: "auto_paused",
      pause_reason: reason,
      timeline: timeline as unknown as Json,
      updated_at: now,
    })
    .eq("id", campaignId);

  return { paused: true, reason };
}
