import { formatDateBogota, getBogotaDateParts } from "@/lib/calendar/availability";
import { isColombiaHoliday } from "@/lib/calendar/colombia-holidays";

export interface CampaignScheduleConfig {
  start_mode?: "now" | "scheduled";
  start_at?: string | null;
  mensajes_por_dia: number;
  window_start: string;
  window_end: string;
  send_days: number[];
  speed: "soft" | "normal";
  warmup_enabled: boolean;
  /** Pausar la campaña si la tasa de "No me interesa"/bajas supera el umbral. Opcional; apagado por defecto. */
  optout_autopause?: boolean;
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
