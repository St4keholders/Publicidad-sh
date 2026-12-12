import { formatDateBogota, getBogotaDateParts } from "@/lib/calendar/availability";
import { isColombiaHoliday } from "@/lib/calendar/colombia-holidays";

export interface CampaignScheduleConfig {
  start_mode?: "now" | "scheduled";
  start_at?: string | null;
  mensajes_por_dia: number;
  /** % de los contactos de la campaña que se envía cada día (1-100). Si existe, manda sobre mensajes_por_dia. */
  porcentaje_diario?: number;
  window_start: string;
  window_end: string;
  send_days: number[];
  speed: "soft" | "normal";
  warmup_enabled: boolean;
  /** Pausar la campaña si la tasa de "No me interesa"/bajas supera el umbral. Opcional; apagado por defecto. */
  optout_autopause?: boolean;
  /** Serie: el mismo público recibe varias campañas seguidas (un mensaje por día). */
  allow_series?: boolean;
}

export interface CampaignFollowupConfig {
  enabled: boolean;
  template_id?: string | null;
  wait_days?: number;
  target?: "no_replied" | "read_no_replied";
}

export interface VariableMappingEntry {
  field: string;
  fallback: string;
}

export interface PrecheckResult {
  totalCandidates: number;
  sendableIds: string[];
  excluded: Array<{ contactId: string; reason: string }>;
  countsByReason: Record<string, number>;
}

/** Mensajes por día a partir del % diario sobre el total de contactos de la campaña. */
export function dailyLimitFromPercent(totalRecipients: number, percent: number): number {
  const pct = Math.min(100, Math.max(1, Math.round(percent)));
  return Math.max(1, Math.ceil((Math.max(0, totalRecipients) * pct) / 100));
}

/** Ritmo efectivo de la campaña: el % diario si está configurado; si no, mensajes_por_dia. */
export function resolveCampaignDailyLimit(
  schedule: Partial<CampaignScheduleConfig>,
  totalRecipients: number
): number {
  if (typeof schedule.porcentaje_diario === "number" && schedule.porcentaje_diario > 0) {
    return dailyLimitFromPercent(totalRecipients, schedule.porcentaje_diario);
  }
  return Math.max(1, schedule.mensajes_por_dia || 100);
}

/**
 * Calcula días hábiles estimados y fecha aproximada de finalización respetando días de envío,
 * festivos de Colombia y calentamiento automático (§6.3 y §8 Fase 05 paso 4).
 */
export function estimateCampaignCompletion(params: {
  totalSendable: number;
  dailyLimit: number;
  sendDays: number[];
  startDate?: Date;
  warmupEnabled?: boolean;
  /** Hora de cierre del envío (HH:MM, Bogotá). Si el inicio es después de esa hora, arranca al día siguiente. */
  windowEnd?: string;
}): { businessDays: number; estimatedEndDateIso: string; estimatedEndFormatted: string } {
  const total = Math.max(0, Math.floor(params.totalSendable));
  const daily = Math.max(1, Math.floor(params.dailyLimit));
  const allowedDays = params.sendDays.length > 0 ? params.sendDays : [1, 2, 3, 4, 5, 6];
  const cursor = new Date((params.startDate || new Date()).getTime());

  if (total === 0) {
    return {
      businessDays: 0,
      estimatedEndDateIso: cursor.toISOString(),
      estimatedEndFormatted: formatDateBogota(cursor),
    };
  }

  let remaining = total;
  let businessDays = 0;
  let guard = 0;

  if (params.windowEnd) {
    const [h, m] = params.windowEnd.split(":").map(Number);
    const startParts = getBogotaDateParts(cursor);
    if (startParts.hour * 60 + startParts.minute >= (h || 0) * 60 + (m || 0)) {
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
  }

  while (remaining > 0 && guard < 3650) {
    guard++;
    const parts = getBogotaDateParts(cursor);
    const isSendDay = allowedDays.includes(parts.dayOfWeek) && !isColombiaHoliday(parts.dateString);

    if (isSendDay) {
      businessDays++;
      let dayCap = daily;
      if (params.warmupEnabled) {
        if (businessDays === 1) dayCap = Math.min(daily, 50);
        else if (businessDays === 2) dayCap = Math.min(daily, 100);
      }
      remaining -= dayCap;
      if (remaining <= 0) break;
    }

    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return {
    businessDays,
    estimatedEndDateIso: cursor.toISOString(),
    estimatedEndFormatted: formatDateBogota(cursor),
  };
}

/**
 * Calcula el cupo efectivo diario de una campaña respetando ritmo, calentamiento, techo global
 * y el 80 % del límite del portafolio (§6.3).
 */
export function computeEffectiveDailyCap(params: {
  campaignDailyLimit: number;
  globalCap: number;
  portfolioLimit: number;
  warmupEnabled: boolean;
  campaignDayNumber: number;
  qualityRating: string;
}): number {
  const safePortfolio = Math.floor(params.portfolioLimit * 0.8);
  let target = Math.max(1, params.campaignDailyLimit);

  if (params.warmupEnabled) {
    if (params.campaignDayNumber <= 1) {
      target = Math.min(target, 50);
    } else if (params.campaignDayNumber === 2) {
      target = Math.min(target, 100);
    }
    if (params.qualityRating !== "GREEN") {
      target = Math.min(target, 50);
    }
  }

  return Math.max(0, Math.min(target, params.globalCap, safePortfolio));
}

/**
 * Fechas de inicio de una serie (varias plantillas, una por día): la primera en `firstStart` (o ya),
 * y cada siguiente el próximo día de envío permitido que no sea festivo, a la hora de inicio del horario.
 * Hora Colombia (UTC-5, sin horario de verano).
 */
export function computeSequenceStarts(params: {
  count: number;
  firstStart: Date | null;
  windowStart: string;
  /** Hora de cierre (HH:MM). Si se lanza "ya" después del cierre, el día 1 real es el siguiente día de envío. */
  windowEnd?: string;
  sendDays: number[];
  isHoliday?: (yyyyMmDd: string) => boolean;
  now?: Date;
}): Array<Date | null> {
  const [wh, wm] = params.windowStart.split(":").map(Number);
  const out: Array<Date | null> = [params.firstStart];
  const ref = params.firstStart || params.now || new Date();
  const bogota = new Date(ref.getTime() - 5 * 60 * 60 * 1000);
  let cursor = new Date(Date.UTC(bogota.getUTCFullYear(), bogota.getUTCMonth(), bogota.getUTCDate()));
  const allowed = (d: Date) =>
    params.sendDays.includes(d.getUTCDay()) && !params.isHoliday?.(d.toISOString().slice(0, 10));

  // Lanzada "ya": si hoy no se envía o ya pasó el cierre, el primer envío real es el próximo día permitido.
  if (!params.firstStart) {
    const [eh, em] = (params.windowEnd || "23:59").split(":").map(Number);
    const minutesNow = bogota.getUTCHours() * 60 + bogota.getUTCMinutes();
    if (!allowed(cursor) || minutesNow >= (eh || 0) * 60 + (em || 0)) {
      let guard = 0;
      do {
        cursor = new Date(cursor.getTime() + 24 * 60 * 60 * 1000);
        guard++;
      } while (guard < 30 && !allowed(cursor));
    }
  }
  for (let i = 1; i < params.count; i++) {
    let guard = 0;
    do {
      cursor = new Date(cursor.getTime() + 24 * 60 * 60 * 1000);
      guard++;
    } while (guard < 30 && !allowed(cursor));
    out.push(
      new Date(
        Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth(), cursor.getUTCDate(), (wh || 8) + 5, wm || 0)
      )
    );
  }
  return out;
}
