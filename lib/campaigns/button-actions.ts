import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { loadBrandMemoryForAgent } from "@/lib/agent/prompt";
import {
  DEFAULT_AVAILABILITY_CONFIG,
  getAvailableSlotsForDay,
  getBogotaDateParts,
  type TimeSlot,
} from "@/lib/calendar/availability";
import { getCalendarBusyIntervals } from "@/lib/google/calendar";
import type { OutboundInteractivePayload } from "@/lib/agent/tools";
import { OPT_OUT_CONFIRMATION_MESSAGE, registerGlobalOptOut } from "@/lib/whatsapp/opt-out";
import { checkCampaignHealthAndAutopause } from "@/lib/campaigns/safety";

export type ButtonActionType =
  | "continue_objective"
  | "offer_slots"
  | "send_info"
  | "confirm_attendance"
  | "handoff_human"
  | "opt_out";

export interface ButtonActionOutcome {
  handledDirectly: boolean;
  replyText?: string;
  interactivePayload?: OutboundInteractivePayload | null;
  shouldRunAgent: boolean;
}

/**
 * Ejecuta la acción configurada para el botón de respuesta rápida de una campaña (§8 Fase 05 paso 5).
 */
export async function executeCampaignButtonAction(params: {
  supabase: SupabaseClient<Database>;
  campaignId: string;
  brandId: string;
  contactId: string;
  conversationId: string;
  buttonText: string;
  buttonActions: Record<string, string>;
  now?: Date;
  dryRun?: boolean;
}): Promise<ButtonActionOutcome> {
  const { supabase, campaignId, brandId, contactId, conversationId, buttonText, buttonActions, now = new Date(), dryRun } = params;

  // Buscar coincidencia exacta o insensible a mayúsculas
  const normalizedTarget = buttonText.trim().toLowerCase();
  let action: ButtonActionType | undefined;
  for (const [label, act] of Object.entries(buttonActions || {})) {
    if (label.trim().toLowerCase() === normalizedTarget) {
      action = act as ButtonActionType;
      break;
    }
  }

  if (!action || action === "continue_objective") {
    return { handledDirectly: false, shouldRunAgent: true };
  }

  const timestamp = new Date().toISOString();

  if (action === "opt_out") {
    await registerGlobalOptOut(supabase, contactId, `Botón: ${buttonText}`, {
      campaignId,
      buttonClicked: buttonText,
    });
    await checkCampaignHealthAndAutopause(supabase, campaignId);
    return {
      handledDirectly: true,
      replyText: OPT_OUT_CONFIRMATION_MESSAGE,
      shouldRunAgent: false,
    };
  }

  if (action === "handoff_human") {
    const { brandMemory } = await loadBrandMemoryForAgent(supabase, brandId);
    await supabase
      .from("conversations")
      .update({
        needs_human: true,
        bot_enabled: !brandMemory.handoff.pause_bot_on_transfer,
      })
      .eq("id", conversationId);

    await supabase
      .from("campaign_recipients")
      .update({ lead_status: "interesado", updated_at: timestamp })
      .eq("campaign_id", campaignId)
      .eq("contact_id", contactId);

    await supabase
      .from("contacts")
      .update({ lead_status: "interesado", updated_at: timestamp })
      .eq("id", contactId);

    return {
      handledDirectly: true,
      replyText: brandMemory.handoff.transfer_message,
      shouldRunAgent: false,
    };
  }

  if (action === "confirm_attendance") {
    await supabase
      .from("campaign_recipients")
      .update({
        lead_status: "confirmo_evento",
        interest_summary: `Confirmó asistencia con botón "${buttonText}"`,
        updated_at: timestamp,
      })
      .eq("campaign_id", campaignId)
      .eq("contact_id", contactId);

    await supabase
      .from("contacts")
      .update({ lead_status: "confirmo_evento", updated_at: timestamp })
      .eq("id", contactId);

    const { brandMemory } = await loadBrandMemoryForAgent(supabase, brandId);
    const ev = brandMemory.event;
    const details = ev?.name
      ? ` para *${ev.name}*${ev.date ? ` el ${ev.date}` : ""}${ev.time ? ` a las ${ev.time}` : ""}${ev.location_or_link ? ` (${ev.location_or_link})` : ""}`
      : "";

    return {
      handledDirectly: true,
      replyText: `¡Excelente! Quedó confirmada tu asistencia${details}. Si necesitas ajustar algún detalle, escríbeme por aquí.`,
      shouldRunAgent: false,
    };
  }

  if (action === "offer_slots") {
    await supabase
      .from("campaign_recipients")
      .update({ lead_status: "interesado", updated_at: timestamp })
      .eq("campaign_id", campaignId)
      .eq("contact_id", contactId);

    await supabase
      .from("contacts")
      .update({ lead_status: "interesado", updated_at: timestamp })
      .eq("id", contactId);

    const { brandMemory } = await loadBrandMemoryForAgent(supabase, brandId);
    const { data: availRow } = await supabase
      .from("settings")
      .select("value")
      .eq("key", "availability")
      .maybeSingle();

    const availVal = (availRow?.value || {}) as {
      days?: number[];
      start_hour?: number;
      end_hour?: number;
      exclude_colombia_holidays?: boolean;
    };

    const cfg = {
      ...DEFAULT_AVAILABILITY_CONFIG,
      startHour: availVal.start_hour ?? 7,
      endHour: availVal.end_hour ?? 19,
      allowedDays: availVal.days ?? [1, 2, 3, 4, 5],
      excludeHolidays: availVal.exclude_colombia_holidays ?? true,
      durationMinutes: brandMemory.appointments.duration_minutes,
      minNoticeHours: brandMemory.appointments.min_notice_hours,
      maxDaysAhead: brandMemory.appointments.max_days_ahead,
    };

    const collected: TimeSlot[] = [];
    for (let offset = 0; offset < 10 && collected.length < 6; offset++) {
      const targetDay = new Date(now.getTime() + offset * 24 * 60 * 60 * 1000);
      const parts = getBogotaDateParts(targetDay);
      const dayStart = new Date(`${parts.dateString}T00:00:00-05:00`);
      const dayEnd = new Date(`${parts.dateString}T23:59:59-05:00`);
      const busy = dryRun ? [] : await getCalendarBusyIntervals(dayStart, dayEnd);
      const daySlots = getAvailableSlotsForDay(parts.dateString, busy, 2, cfg, now);
      collected.push(...daySlots);
    }

    const slotsToShow = collected.slice(0, 6);
    if (slotsToShow.length === 0) {
      return { handledDirectly: false, shouldRunAgent: true };
    }

    const introText = `¡Perfecto! Estos son los próximos horarios disponibles para *${brandMemory.appointments.title}*. Elige el que mejor te funcione:`;
    return {
      handledDirectly: true,
      replyText: introText,
      interactivePayload: {
        type: "interactive_list",
        text: introText,
        listButtonLabel: "Ver horarios",
        listRows: slotsToShow.map((s) => ({
          id: `slot:${s.start}`,
          title: `${s.dateFormatted}`.slice(0, 24),
          description: `${s.timeFormatted} (hora Colombia)`,
        })),
      },
      shouldRunAgent: false,
    };
  }

  if (action === "send_info") {
    await supabase
      .from("campaign_recipients")
      .update({ lead_status: "interesado", updated_at: timestamp })
      .eq("campaign_id", campaignId)
      .eq("contact_id", contactId);

    await supabase
      .from("contacts")
      .update({ lead_status: "interesado", updated_at: timestamp })
      .eq("id", contactId);

    const { brandMemory, knowledgeItems } = await loadBrandMemoryForAgent(supabase, brandId);
    const services = knowledgeItems.filter((k) => k.kind === "servicio").slice(0, 3);
    const lines: string[] = [];
    if (brandMemory.brand_profile.tagline) {
      lines.push(brandMemory.brand_profile.tagline);
    }
    for (const s of services) {
      lines.push(`• *${s.title}*: ${s.content}`);
    }
    lines.push("¿Te gustaría resolver alguna duda puntual o ver horarios para conversar?");

    return {
      handledDirectly: true,
      replyText: lines.join("\n\n"),
      shouldRunAgent: false,
    };
  }

  return { handledDirectly: false, shouldRunAgent: true };
}
