import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/database.types";
import { getConfig, parseSendDays } from "@/lib/config";
import {
  getBogotaDateParts,
  createDateFromBogota,
} from "@/lib/calendar/availability";
import { isColombiaHoliday } from "@/lib/calendar/colombia-holidays";
import { getPortfolioMessagingLimit } from "@/lib/whatsapp/client";
import { sendMarketingTemplate } from "@/lib/whatsapp/marketing";
import {
  ACCOUNT_LEVEL_ERRORS,
  RETRY_LATER_CODES,
  appendCampaignTimeline,
  autoPauseAllRunningCampaigns,
  extractMetaErrorCode,
  type TimelineEntry,
} from "@/lib/campaigns/safety";
import { formatError } from "@/lib/utils/format-error";
import type { TemplateHeader, TemplateVariable } from "@/lib/templates/meta-builder";
import {
  computeEffectiveDailyCap,
  estimateCampaignCompletion,
  resolveCampaignDailyLimit,
  type CampaignFollowupConfig,
  type CampaignScheduleConfig,
  type PrecheckResult,
  type VariableMappingEntry,
} from "@/lib/campaigns/schedule";

/** Tiempo máximo que un ciclo dedica a enviar, para no solaparse con el siguiente (corre cada minuto). */
const CYCLE_SEND_BUDGET_MS = 45_000;
/** Un destinatario en 'sending' sin wamid por más de este tiempo se considera trabado. */
const STALE_SENDING_MS = 10 * 60 * 1000;

export {
  computeEffectiveDailyCap,
  estimateCampaignCompletion,
  type CampaignFollowupConfig,
  type CampaignScheduleConfig,
  type PrecheckResult,
  type VariableMappingEntry,
};

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

/**
 * Verifica si `now` (hora de Bogotá) está dentro de la ventana y días permitidos, y NO es festivo en Colombia (§6.3).
 */
export function isWithinCampaignWindow(
  now: Date,
  schedule: Partial<CampaignScheduleConfig>
): { allowed: boolean; reason?: string } {
  const config = getConfig();
  const bogota = getBogotaDateParts(now);

  if (isColombiaHoliday(bogota.dateString)) {
    return { allowed: false, reason: "colombia_holiday" };
  }

  const globalDays = parseSendDays(config.CAMPAIGN_SEND_DAYS);
  const campDays = schedule.send_days && schedule.send_days.length > 0 ? schedule.send_days : globalDays;
  if (!campDays.includes(bogota.dayOfWeek) || !globalDays.includes(bogota.dayOfWeek)) {
    return { allowed: false, reason: "outside_send_days" };
  }

  const nowMin = bogota.hour * 60 + bogota.minute;
  const globalStart = parseMinutes(config.CAMPAIGN_SEND_WINDOW_START);
  const globalEnd = parseMinutes(config.CAMPAIGN_SEND_WINDOW_END);
  const campStart = schedule.window_start ? parseMinutes(schedule.window_start) : globalStart;
  const campEnd = schedule.window_end ? parseMinutes(schedule.window_end) : globalEnd;

  const effStart = Math.max(globalStart, campStart);
  const effEnd = Math.min(globalEnd, campEnd);

  if (nowMin < effStart || nowMin >= effEnd) {
    return { allowed: false, reason: "outside_send_window" };
  }

  return { allowed: true };
}

/**
 * Pre-chequeo de destinatarios antes de lanzar una campaña (§6.2).
 */
export async function precheckCampaignRecipients(
  supabase: SupabaseClient<Database>,
  candidateContactIds: string[],
  options?: {
    excludeCampaignId?: string;
    now?: Date;
    /** Plantillas de Utilidad (confirmaciones, recordatorios): no aplica el límite de 1 marketing cada 7 días. */
    skipMarketingFrequency?: boolean;
    /**
     * Serie de mensajes (ej. un patrocinador por día al mismo público): no excluye a quien recibió
     * publicidad esta semana ni a quien está en otra campaña activa o programada.
     */
    allowSeries?: boolean;
  }
): Promise<PrecheckResult> {
  const config = getConfig();
  const now = options?.now || new Date();
  const freqCutoffMs = now.getTime() - config.CAMPAIGN_FREQUENCY_CAP_DAYS * 24 * 60 * 60 * 1000;

  const seen = new Set<string>();
  const uniqueIds: string[] = [];
  const excluded: Array<{ contactId: string; reason: string }> = [];
  const countsByReason: Record<string, number> = {};

  const recordExcluded = (contactId: string, reason: string) => {
    excluded.push({ contactId, reason });
    countsByReason[reason] = (countsByReason[reason] || 0) + 1;
  };

  for (const id of candidateContactIds) {
    if (seen.has(id)) {
      recordExcluded(id, "duplicado_en_campana");
    } else {
      seen.add(id);
      uniqueIds.push(id);
    }
  }

  if (uniqueIds.length === 0) {
    return { totalCandidates: candidateContactIds.length, sendableIds: [], excluded, countsByReason };
  }

  // Cargar contactos en lotes
  const contactsMap = new Map<
    string,
    {
      id: string;
      consent_status: string;
      phone_valid: boolean;
      phone_type: string;
      last_marketing_at: string | null;
    }
  >();

  for (let i = 0; i < uniqueIds.length; i += 200) {
    const chunk = uniqueIds.slice(i, i + 200);
    const { data } = await supabase
      .from("contacts")
      .select("id, consent_status, phone_valid, phone_type, last_marketing_at")
      .in("id", chunk);
    for (const c of data || []) {
      contactsMap.set(c.id, c);
    }
  }

  // Verificar contactos que ya están en otra campaña running o scheduled
  const activeCampaignContacts = new Set<string>();
  const { data: activeCampaigns } = await supabase
    .from("campaigns")
    .select("id")
    .in("status", ["running", "scheduled"]);

  const activeCampIds = (activeCampaigns || [])
    .map((c) => c.id)
    .filter((id) => id !== options?.excludeCampaignId);

  if (activeCampIds.length > 0) {
    for (let i = 0; i < uniqueIds.length; i += 200) {
      const chunk = uniqueIds.slice(i, i + 200);
      const { data: activeRecs } = await supabase
        .from("campaign_recipients")
        .select("contact_id")
        .in("campaign_id", activeCampIds)
        .in("contact_id", chunk)
        .in("status", ["queued", "sending"]);
      for (const r of activeRecs || []) {
        activeCampaignContacts.add(r.contact_id);
      }
    }
  }

  const sendableIds: string[] = [];

  for (const id of uniqueIds) {
    const c = contactsMap.get(id);
    if (!c) {
      recordExcluded(id, "no_encontrado");
      continue;
    }
    if (c.consent_status === "opted_out") {
      recordExcluded(id, "opted_out");
      continue;
    }
    if (!c.phone_valid || c.phone_type !== "mobile") {
      recordExcluded(id, c.phone_type === "landline" ? "telefono_fijo" : "telefono_invalido");
      continue;
    }
    if (
      !options?.skipMarketingFrequency &&
      !options?.allowSeries &&
      c.last_marketing_at &&
      new Date(c.last_marketing_at).getTime() > freqCutoffMs
    ) {
      recordExcluded(id, "frecuencia_marketing");
      continue;
    }
    if (!options?.allowSeries && activeCampaignContacts.has(id)) {
      recordExcluded(id, "en_otra_campana_activa");
      continue;
    }
    sendableIds.push(id);
  }

  return {
    totalCandidates: candidateContactIds.length,
    sendableIds,
    excluded,
    countsByReason,
  };
}

function getBogotaDayStartIso(now: Date): string {
  const parts = getBogotaDateParts(now);
  return createDateFromBogota(parts.year, parts.month, parts.day, 0, 0).toISOString();
}

function buildTemplateSendComponents(params: {
  header: TemplateHeader;
  variables: TemplateVariable[];
  variableMapping: Record<string, VariableMappingEntry>;
  contact: {
    first_name: string | null;
    last_name: string | null;
    company: string | null;
    role: string | null;
    city: string | null;
    email: string | null;
    custom_fields: Record<string, unknown> | null;
  };
}): Record<string, unknown>[] {
  const components: Record<string, unknown>[] = [];
  const { contact, variables, variableMapping } = params;

  const resolveField = (varName: string, defaultField: string): string => {
    const mapped = variableMapping[varName];
    const fieldKey = mapped?.field || defaultField;
    const fallback = mapped?.fallback || "hola";

    const standard: Record<string, string | null | undefined> = {
      first_name: contact.first_name,
      last_name: contact.last_name,
      company: contact.company,
      role: contact.role,
      city: contact.city,
      email: contact.email,
    };

    const rawVal =
      fieldKey in standard
        ? standard[fieldKey]
        : (contact.custom_fields || {})[fieldKey];

    const strVal = rawVal !== null && rawVal !== undefined ? String(rawVal).trim() : "";
    return strVal || fallback;
  };

  if (variables.length > 0) {
    components.push({
      type: "body",
      parameters: variables.map((v) => ({
        type: "text",
        parameter_name: v.name,
        text: resolveField(v.name, v.field),
      })),
    });
  }

  return components;
}

export interface CronCycleResult {
  activatedScheduled: number;
  sentCount: number;
  failedCount: number;
  followupQueued: number;
  completedCampaigns: number;
  skippedReason?: string;
}

/**
 * Ejecuta un ciclo del motor de envío de campañas (§6.3 y §8 Fase 05).
 */
export async function runCampaignCronCycle(
  supabase: SupabaseClient<Database>,
  options?: { now?: Date; skipDelays?: boolean; overrideBatchSize?: number; overrideGlobalCap?: number }
): Promise<CronCycleResult> {
  const config = getConfig();
  const now = options?.now || new Date();
  const skipDelays = options?.skipDelays ?? process.env.NODE_ENV === "test";
  const batchLimit = options?.overrideBatchSize ?? config.CAMPAIGN_BATCH_SIZE;

  const result: CronCycleResult = {
    activatedScheduled: 0,
    sentCount: 0,
    failedCount: 0,
    followupQueued: 0,
    completedCampaigns: 0,
  };

  // 1. Activar campañas 'scheduled' cuya hora de inicio ya llegó
  const { data: scheduledCamps } = await supabase
    .from("campaigns")
    .select("id, schedule, timeline")
    .eq("status", "scheduled");

  for (const camp of scheduledCamps || []) {
    const sched = (camp.schedule || {}) as Partial<CampaignScheduleConfig>;
    if (!sched.start_at || new Date(sched.start_at).getTime() <= now.getTime()) {
      const timeline = Array.isArray(camp.timeline)
        ? [...(camp.timeline as unknown as TimelineEntry[])]
        : [];
      timeline.push({ at: now.toISOString(), event: "started", detail: "Campaña programada iniciada automáticamente." });
      await supabase
        .from("campaigns")
        .update({
          status: "running",
          started_at: now.toISOString(),
          timeline: timeline as unknown as Json,
          updated_at: now.toISOString(),
        })
        .eq("id", camp.id);
      result.activatedScheduled++;
    }
  }

  // 1b. Recuperar destinatarios trabados en 'sending' (sin wamid) en cualquier campaña, incluso pausadas.
  //     Primera vez vuelven a la cola; si ya se reintentaron, quedan fallidos con un motivo claro.
  const staleCutoff = new Date(now.getTime() - STALE_SENDING_MS).toISOString();
  const { data: staleRows } = await supabase
    .from("campaign_recipients")
    .select("id, retry_count")
    .eq("status", "sending")
    .is("wamid", null)
    .lt("updated_at", staleCutoff)
    .limit(500);
  for (const row of staleRows || []) {
    const retried = (row.retry_count || 0) >= 2;
    await supabase
      .from("campaign_recipients")
      .update(
        retried
          ? {
              status: "failed",
              error_title: "No se pudo confirmar el envío después de varios intentos.",
              updated_at: now.toISOString(),
            }
          : { status: "queued", retry_count: (row.retry_count || 0) + 1, updated_at: now.toISOString() }
      )
      .eq("id", row.id);
  }

  // 2. Verificar festivo Colombia a nivel global
  const bogotaNow = getBogotaDateParts(now);
  if (isColombiaHoliday(bogotaNow.dateString)) {
    result.skippedReason = "colombia_holiday";
    return result;
  }

  // 3. Consultar límite del portafolio (con caché 1 h) y calidad
  const limitInfo = await getPortfolioMessagingLimit();
  const effectiveGlobalDailyCap = options?.overrideGlobalCap ?? config.CAMPAIGN_DAILY_CAP;
  const safeGlobalCap = Math.min(
    effectiveGlobalDailyCap,
    Math.floor(limitInfo.limit * 0.8)
  );

  const dayStartIso = getBogotaDayStartIso(now);
  const dayEndIso = new Date(new Date(dayStartIso).getTime() + 24 * 60 * 60 * 1000).toISOString();

  // Contar enviados hoy en TODAS las campañas (Bogotá, día acotado)
  const { count: globalSentToday } = await supabase
    .from("campaign_recipients")
    .select("id", { count: "exact", head: true })
    .gte("sent_at", dayStartIso)
    .lt("sent_at", dayEndIso)
    .in("status", ["sent", "delivered", "read", "replied"]);

  let remainingGlobalToday = Math.max(0, safeGlobalCap - (globalSentToday || 0));
  if (remainingGlobalToday <= 0) {
    result.skippedReason = "global_daily_cap_reached";
    return result;
  }

  // 4. Obtener campañas 'running' en orden de creación (reparto FIFO del techo global §6.3)
  const { data: runningCampaigns } = await supabase
    .from("campaigns")
    .select("id, brand_id, name, template_id, schedule, followup, variable_mapping, started_at, created_at")
    .eq("status", "running")
    .order("created_at", { ascending: true });

  if (!runningCampaigns || runningCampaigns.length === 0) {
    return result;
  }

  let remainingCycleBatch = batchLimit;
  const cycleStartedMs = Date.now();
  const budgetExceeded = () => !skipDelays && Date.now() - cycleStartedMs > CYCLE_SEND_BUDGET_MS;
  let stopCycle = false;

  for (const camp of runningCampaigns) {
    if (stopCycle || remainingGlobalToday <= 0 || remainingCycleBatch <= 0 || budgetExceeded()) break;

    const schedule = (camp.schedule || {}) as Partial<CampaignScheduleConfig>;
    // Una campaña lanzada con fecha de inicio futura no envía nada antes de esa fecha.
    if (schedule.start_at && new Date(schedule.start_at).getTime() > now.getTime()) continue;
    const winCheck = isWithinCampaignWindow(now, schedule);
    if (!winCheck.allowed) continue;

    // Evaluar seguimiento automático (§6.7) si está activado y pasó wait_days
    const followup = (camp.followup || {}) as Partial<CampaignFollowupConfig>;
    if (followup.enabled && followup.template_id) {
      const waitDays = followup.wait_days ?? 4;
      const cutoffIso = new Date(now.getTime() - waitDays * 24 * 60 * 60 * 1000).toISOString();
      const eligibleStatuses =
        followup.target === "read_no_replied" ? ["read"] : ["sent", "delivered", "read"];

      const { data: eligibleFollowups } = await supabase
        .from("campaign_recipients")
        .select("id, contact_id")
        .eq("campaign_id", camp.id)
        .eq("step", "initial")
        .in("status", eligibleStatuses)
        .lte("sent_at", cutoffIso)
        .limit(50);

      for (const rec of eligibleFollowups || []) {
        const { data: contactCheck } = await supabase
          .from("contacts")
          .select("consent_status")
          .eq("id", rec.contact_id)
          .maybeSingle();
        if (contactCheck?.consent_status === "opted_out") continue;

        await supabase
          .from("campaign_recipients")
          .update({
            step: "followup",
            status: "queued",
            updated_at: now.toISOString(),
          })
          .eq("id", rec.id);
        result.followupQueued++;
      }
    }

    // Calcular día de calentamiento (días calendario distintos con envíos o desde started_at)
    const startedMs = camp.started_at ? new Date(camp.started_at).getTime() : now.getTime();
    const daysElapsed = Math.max(1, Math.floor((now.getTime() - startedMs) / (24 * 60 * 60 * 1000)) + 1);

    let totalRecipients = 0;
    if (typeof schedule.porcentaje_diario === "number" && schedule.porcentaje_diario > 0) {
      const { count } = await supabase
        .from("campaign_recipients")
        .select("id", { count: "exact", head: true })
        .eq("campaign_id", camp.id)
        .eq("step", "initial")
        .neq("status", "excluded");
      totalRecipients = count || 0;
    }

    const effectiveCampaignCap = computeEffectiveDailyCap({
      campaignDailyLimit: resolveCampaignDailyLimit(schedule, totalRecipients),
      globalCap: config.CAMPAIGN_DAILY_CAP,
      portfolioLimit: limitInfo.limit,
      warmupEnabled: schedule.warmup_enabled !== false,
      campaignDayNumber: daysElapsed,
      qualityRating: limitInfo.quality_rating,
    });

    const { count: campSentToday } = await supabase
      .from("campaign_recipients")
      .select("id", { count: "exact", head: true })
      .eq("campaign_id", camp.id)
      .gte("sent_at", dayStartIso)
      .lt("sent_at", dayEndIso)
      .in("status", ["sent", "delivered", "read", "replied"]);

    const remainingCampaignToday = Math.max(0, effectiveCampaignCap - (campSentToday || 0));
    const toClaim = Math.min(remainingCampaignToday, remainingGlobalToday, remainingCycleBatch);

    if (toClaim <= 0) continue;

    const { data: claimed, error: claimErr } = await supabase.rpc("claim_campaign_batch", {
      p_limit: toClaim,
      p_campaign_id: camp.id,
      p_campaign_daily_cap: effectiveCampaignCap,
      p_global_daily_cap: safeGlobalCap,
      p_day_start: dayStartIso,
    });

    if (claimErr || !claimed || claimed.length === 0) {
      // Verificar si la campaña ya terminó todos sus envíos
      const { count: pendingLeft } = await supabase
        .from("campaign_recipients")
        .select("id", { count: "exact", head: true })
        .eq("campaign_id", camp.id)
        .in("status", ["queued", "sending"]);

      if ((pendingLeft || 0) === 0) {
        await supabase
          .from("campaigns")
          .update({
            status: "completed",
            completed_at: now.toISOString(),
            updated_at: now.toISOString(),
          })
          .eq("id", camp.id);
        await appendCampaignTimeline(supabase, camp.id, "completed", "Todos los destinatarios fueron procesados.");
        result.completedCampaigns++;
      }
      continue;
    }

    // Cargar plantilla(s)
    const tplIds = Array.from(
      new Set([camp.template_id, followup.template_id].filter((x): x is string => Boolean(x)))
    );
    const { data: tplRows } = await supabase
      .from("templates")
      .select("id, name, language, header, body, variables, category")
      .in("id", tplIds);
    const tplMap = new Map((tplRows || []).map((t) => [t.id, t]));

    const variableMapping = ((camp.variable_mapping || {}) as unknown as Record<string, VariableMappingEntry>);

    for (let idx = 0; idx < claimed.length; idx++) {
      const item = claimed[idx];
      if (stopCycle || budgetExceeded()) {
        // Devolver a la cola lo reclamado que no alcanzó a salir en este ciclo.
        const pendingIds = claimed.slice(idx).map((c) => c.recipient_id);
        await supabase
          .from("campaign_recipients")
          .update({ status: "queued", updated_at: now.toISOString() })
          .in("id", pendingIds)
          .eq("status", "sending");
        break;
      }
      const tplId = item.step === "followup" && followup.template_id ? followup.template_id : camp.template_id;
      const tpl = tplId ? tplMap.get(tplId) : null;

      if (!tpl) {
        await supabase
          .from("campaign_recipients")
          .update({
            status: "failed",
            error_title: "Plantilla no encontrada",
            updated_at: now.toISOString(),
          })
          .eq("id", item.recipient_id);
        result.failedCount++;
        continue;
      }

      const { data: contact } = await supabase
        .from("contacts")
        .select("id, wa_id, phone, bsuid, first_name, last_name, company, role, city, email, consent_status, custom_fields")
        .eq("id", item.contact_id)
        .maybeSingle();

      if (!contact || contact.consent_status === "opted_out") {
        await supabase
          .from("campaign_recipients")
          .update({
            status: "excluded",
            exclusion_reason: "opted_out",
            updated_at: now.toISOString(),
          })
          .eq("id", item.recipient_id);
        continue;
      }

      const components = buildTemplateSendComponents({
        header: (tpl.header || { type: "none" }) as unknown as TemplateHeader,
        variables: (tpl.variables || []) as unknown as TemplateVariable[],
        variableMapping,
        contact: {
          ...contact,
          custom_fields: (contact.custom_fields as Record<string, unknown> | null) || null,
        },
      });

      try {
        const sent = await sendMarketingTemplate({
          contactId: contact.id,
          toOrRecipient: contact.phone || contact.bsuid || contact.wa_id || "",
          templateName: tpl.name,
          languageCode: tpl.language || "es",
          components,
        });

        const sentIso = now.toISOString();

        // Idempotencia §6.3: solo pasa a 'sent' con un wamid válido
        await supabase
          .from("campaign_recipients")
          .update({
            status: "sent",
            wamid: sent.messageId,
            sent_at: sentIso,
            updated_at: sentIso,
          })
          .eq("id", item.recipient_id);

        // Solo las plantillas de Marketing cuentan para el límite de frecuencia de publicidad.
        if ((tpl.category || "MARKETING") === "MARKETING") {
          await supabase
            .from("contacts")
            .update({ last_marketing_at: sentIso, updated_at: sentIso })
            .eq("id", contact.id);
        }

        // Registrar mensaje saliente en conversación para trazabilidad en Chat general
        const { data: conv } = await supabase
          .from("conversations")
          .upsert(
            {
              contact_id: contact.id,
              active_brand_id: camp.brand_id,
              active_campaign_id: camp.id,
              last_message_at: sentIso,
            },
            { onConflict: "contact_id" }
          )
          .select("id")
          .single();

        if (conv) {
          await supabase.from("messages").insert({
            conversation_id: conv.id,
            campaign_id: camp.id,
            wamid: sent.messageId,
            direction: "out",
            sender: "system",
            type: "template",
            template_name: tpl.name,
            body: tpl.body,
            status: "sent",
          });
        }

        result.sentCount++;
        remainingGlobalToday--;
        remainingCycleBatch--;
      } catch (sendErr) {
        const code = extractMetaErrorCode(sendErr);
        const accountReason = code ? ACCOUNT_LEVEL_ERRORS[code] : undefined;
        if (accountReason || (code && RETRY_LATER_CODES.has(code))) {
          // Problema de la cuenta o límite momentáneo: el contacto no recibió nada, vuelve a la cola.
          await supabase
            .from("campaign_recipients")
            .update({ status: "queued", updated_at: now.toISOString() })
            .eq("id", item.recipient_id);
          if (accountReason) {
            await autoPauseAllRunningCampaigns(supabase, `${accountReason} (código ${code})`);
          }
          stopCycle = true;
          continue;
        }
        await supabase
          .from("campaign_recipients")
          .update({
            status: "failed",
            error_code: code,
            error_title: formatError(sendErr).slice(0, 240),
            updated_at: now.toISOString(),
          })
          .eq("id", item.recipient_id);
        result.failedCount++;
      }

      // Pausa aleatoria entre envíos dentro del lote
      if (!skipDelays && idx < claimed.length - 1) {
        const minMs = config.CAMPAIGN_MIN_DELAY_MS;
        const maxMs = Math.max(minMs, config.CAMPAIGN_MAX_DELAY_MS);
        const delayMs = minMs + Math.floor(Math.random() * (maxMs - minMs));
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }

    // Revisar si tras este lote la campaña ya completó todos sus destinatarios
    const { count: pendingAfter } = await supabase
      .from("campaign_recipients")
      .select("id", { count: "exact", head: true })
      .eq("campaign_id", camp.id)
      .in("status", ["queued", "sending"]);

    if ((pendingAfter || 0) === 0) {
      await supabase
        .from("campaigns")
        .update({
          status: "completed",
          completed_at: now.toISOString(),
          updated_at: now.toISOString(),
        })
        .eq("id", camp.id);
      await appendCampaignTimeline(supabase, camp.id, "completed", "Envío completado.");
      result.completedCampaigns++;
    }
  }

  return result;
}
