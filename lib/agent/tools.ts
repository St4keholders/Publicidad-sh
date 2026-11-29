import type OpenAI from "openai";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/database.types";
import type { AllowedActions, BrandMemoryData } from "@/lib/agent/memory-types";
import {
  DEFAULT_AVAILABILITY_CONFIG,
  getAvailableSlotsForDay,
  validateSlot,
  type AvailabilityConfig,
} from "@/lib/calendar/availability";
import {
  cancelCalendarEvent,
  createCalendarEvent,
  getCalendarBusyIntervals,
  rescheduleCalendarEvent,
} from "@/lib/google/calendar";
import { registerGlobalOptOut } from "@/lib/whatsapp/opt-out";
import { formatContactFullName } from "@/lib/utils/format-colombia";
import type { InteractiveButtonOption, InteractiveListRow } from "@/lib/whatsapp/client";

export type OutboundInteractivePayload =
  | { type: "interactive_buttons"; text: string; buttons: InteractiveButtonOption[] }
  | { type: "interactive_list"; text: string; listButtonLabel: string; listRows: InteractiveListRow[] };

export interface ToolExecutionContext {
  contactId: string;
  conversationId: string;
  brandId: string;
  brandName: string;
  campaignId?: string | null;
  brandMemory: BrandMemoryData;
  supabase: SupabaseClient<Database>;
  dryRun?: boolean;
  onInteractivePayload?: (payload: OutboundInteractivePayload) => void;
}

const TOOL_CATALOG: Record<string, OpenAI.Chat.Completions.ChatCompletionTool> = {
  search_knowledge: {
    type: "function",
    function: {
      name: "search_knowledge",
      description:
        "Busca información oficial de la marca en documentos, preguntas frecuentes, servicios y enlaces.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Palabras clave o pregunta a buscar" },
        },
        required: ["query"],
      },
    },
  },
  check_availability: {
    type: "function",
    function: {
      name: "check_availability",
      description:
        "Consulta horarios disponibles en el calendario para una fecha YYYY-MM-DD (hora de Bogotá).",
      parameters: {
        type: "object",
        properties: {
          date: { type: "string", description: "Fecha en formato YYYY-MM-DD" },
        },
        required: ["date"],
      },
    },
  },
  book_appointment: {
    type: "function",
    function: {
      name: "book_appointment",
      description: "Agenda una cita nueva para el contacto en el horario disponible confirmado.",
      parameters: {
        type: "object",
        properties: {
          start_iso: { type: "string", description: "Fecha y hora ISO-8601 con offset -05:00" },
          modality: { type: "string", enum: ["virtual", "presencial"] },
          attendee_email: { type: "string", description: "Correo electrónico del contacto" },
          notes: { type: "string", description: "Resumen breve del objetivo de la cita" },
        },
        required: ["start_iso"],
      },
    },
  },
  reschedule_appointment: {
    type: "function",
    function: {
      name: "reschedule_appointment",
      description: "Reprograma una cita existente a una nueva fecha y hora ISO-8601.",
      parameters: {
        type: "object",
        properties: {
          appointment_id: { type: "string" },
          new_start_iso: { type: "string" },
        },
        required: ["appointment_id", "new_start_iso"],
      },
    },
  },
  cancel_appointment: {
    type: "function",
    function: {
      name: "cancel_appointment",
      description: "Cancela una cita existente del contacto.",
      parameters: {
        type: "object",
        properties: {
          appointment_id: { type: "string" },
          reason: { type: "string" },
        },
        required: ["appointment_id"],
      },
    },
  },
  list_my_appointments: {
    type: "function",
    function: {
      name: "list_my_appointments",
      description: "Lista las citas próximas o registradas del contacto actual.",
      parameters: { type: "object", properties: {} },
    },
  },
  update_lead: {
    type: "function",
    function: {
      name: "update_lead",
      description: "Actualiza el estado del lead y el resumen de interés del contacto.",
      parameters: {
        type: "object",
        properties: {
          lead_status: {
            type: "string",
            enum: [
              "sin_respuesta",
              "respondio",
              "interesado",
              "cita_agendada",
              "confirmo_evento",
              "no_interesado",
              "no_contactar",
            ],
          },
          interest_summary: { type: "string" },
        },
        required: ["lead_status", "interest_summary"],
      },
    },
  },
  save_contact_field: {
    type: "function",
    function: {
      name: "save_contact_field",
      description:
        "Guarda un dato del contacto (first_name, last_name, email, company, role, city o clave de campo personalizado).",
      parameters: {
        type: "object",
        properties: {
          field_key: { type: "string" },
          value: { type: "string" },
        },
        required: ["field_key", "value"],
      },
    },
  },
  confirm_event_attendance: {
    type: "function",
    function: {
      name: "confirm_event_attendance",
      description: "Registra si el contacto asistirá o no al evento de la marca.",
      parameters: {
        type: "object",
        properties: {
          attending: { type: "boolean" },
          guests: { type: "number", description: "Número de acompañantes adicionales (opcional)" },
        },
        required: ["attending"],
      },
    },
  },
  send_buttons: {
    type: "function",
    function: {
      name: "send_buttons",
      description:
        "Envía un mensaje interactivo de WhatsApp con hasta 3 botones de respuesta rápida (máx. 20 caracteres cada uno).",
      parameters: {
        type: "object",
        properties: {
          text: { type: "string" },
          buttons: {
            type: "array",
            maxItems: 3,
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                title: { type: "string" },
              },
              required: ["id", "title"],
            },
          },
        },
        required: ["text", "buttons"],
      },
    },
  },
  send_list: {
    type: "function",
    function: {
      name: "send_list",
      description:
        "Envía una lista interactiva de WhatsApp con hasta 10 opciones (ideal para ofrecer horarios).",
      parameters: {
        type: "object",
        properties: {
          text: { type: "string" },
          button_label: { type: "string", description: "Texto del botón de la lista (máx. 20 caracteres)" },
          rows: {
            type: "array",
            maxItems: 10,
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                title: { type: "string" },
                description: { type: "string" },
              },
              required: ["id", "title"],
            },
          },
        },
        required: ["text", "button_label", "rows"],
      },
    },
  },
  register_opt_out: {
    type: "function",
    function: {
      name: "register_opt_out",
      description:
        "Da de baja al contacto de campañas promocionales en las tres marcas cuando pide no ser contactado.",
      parameters: {
        type: "object",
        properties: {
          reason: { type: "string" },
        },
        required: ["reason"],
      },
    },
  },
  request_human: {
    type: "function",
    function: {
      name: "request_human",
      description: "Transfiere la conversación a un asesor humano y marca la conversación como 'necesita humano'.",
      parameters: {
        type: "object",
        properties: {
          reason: { type: "string" },
        },
        required: ["reason"],
      },
    },
  },
};

/**
 * Devuelve exclusivamente las herramientas permitidas por la sección 7 de la Memoria (§7.5 y Fase 02 criterio).
 */
export function getAgentToolsForMemory(
  allowedActions: AllowedActions
): OpenAI.Chat.Completions.ChatCompletionTool[] {
  const tools: OpenAI.Chat.Completions.ChatCompletionTool[] = [TOOL_CATALOG.search_knowledge];

  const hasAnyCalendarAction = allowedActions.book || allowedActions.reschedule || allowedActions.cancel;
  if (hasAnyCalendarAction) {
    tools.push(TOOL_CATALOG.check_availability);
    tools.push(TOOL_CATALOG.list_my_appointments);
  }
  if (allowedActions.book) tools.push(TOOL_CATALOG.book_appointment);
  if (allowedActions.reschedule) tools.push(TOOL_CATALOG.reschedule_appointment);
  if (allowedActions.cancel) tools.push(TOOL_CATALOG.cancel_appointment);
  if (allowedActions.confirm_event) tools.push(TOOL_CATALOG.confirm_event_attendance);
  if (allowedActions.update_lead) tools.push(TOOL_CATALOG.update_lead);
  if (allowedActions.save_contact_field) tools.push(TOOL_CATALOG.save_contact_field);
  if (allowedActions.send_interactive) {
    tools.push(TOOL_CATALOG.send_buttons);
    tools.push(TOOL_CATALOG.send_list);
  }
  if (allowedActions.register_opt_out) tools.push(TOOL_CATALOG.register_opt_out);
  if (allowedActions.request_human) tools.push(TOOL_CATALOG.request_human);

  return tools;
}

async function loadAvailabilityConfig(
  supabase: SupabaseClient<Database>,
  brandMemory: BrandMemoryData
): Promise<AvailabilityConfig> {
  const { data } = await supabase
    .from("settings")
    .select("value")
    .eq("key", "availability")
    .maybeSingle();

  const val = (data?.value || {}) as {
    days?: number[];
    start_hour?: number;
    end_hour?: number;
    exclude_colombia_holidays?: boolean;
  };

  return {
    ...DEFAULT_AVAILABILITY_CONFIG,
    startHour: val.start_hour ?? DEFAULT_AVAILABILITY_CONFIG.startHour,
    endHour: val.end_hour ?? DEFAULT_AVAILABILITY_CONFIG.endHour,
    allowedDays: val.days ?? DEFAULT_AVAILABILITY_CONFIG.allowedDays,
    excludeHolidays: val.exclude_colombia_holidays ?? true,
    durationMinutes: brandMemory.appointments.duration_minutes,
    minNoticeHours: brandMemory.appointments.min_notice_hours,
    maxDaysAhead: brandMemory.appointments.max_days_ahead,
  };
}

export async function executeAgentTool(
  toolName: string,
  args: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<Record<string, unknown>> {
  const { supabase, contactId, conversationId, brandId, brandName, campaignId, brandMemory, dryRun } = ctx;

  switch (toolName) {
    case "search_knowledge": {
      const query = String(args.query || "").trim();
      const { data, error } = await supabase.rpc("search_knowledge", {
        p_brand_id: brandId,
        p_query: query,
        p_limit: 5,
      });
      if (error) return { ok: false, error: error.message };
      return {
        ok: true,
        results: (data || []).map((item) => ({
          kind: item.kind,
          title: item.title,
          content: item.content,
          metadata: item.metadata,
        })),
      };
    }

    case "check_availability": {
      const dateStr = String(args.date || "").trim();
      const availCfg = await loadAvailabilityConfig(supabase, brandMemory);
      const dayStart = new Date(`${dateStr}T00:00:00-05:00`);
      const dayEnd = new Date(`${dateStr}T23:59:59-05:00`);
      if (Number.isNaN(dayStart.getTime())) {
        return { ok: false, error: "Fecha inválida. Usa formato YYYY-MM-DD." };
      }

      const busy = dryRun ? [] : await getCalendarBusyIntervals(dayStart, dayEnd);
      const slots = getAvailableSlotsForDay(dateStr, busy, 6, availCfg);
      return { ok: true, date: dateStr, slots };
    }

    case "book_appointment": {
      const startIso = String(args.start_iso || "");
      const startDate = new Date(startIso);
      if (Number.isNaN(startDate.getTime())) {
        return { ok: false, error: "start_iso inválido" };
      }

      const availCfg = await loadAvailabilityConfig(supabase, brandMemory);
      const endDate = new Date(startDate.getTime() + availCfg.durationMinutes * 60 * 1000);
      const busy = dryRun ? [] : await getCalendarBusyIntervals(startDate, endDate);
      const check = validateSlot(startDate, busy, availCfg);
      if (!check.valid) {
        return { ok: false, error: check.reason };
      }

      const defaultModality = brandMemory.appointments.modality === "presencial" ? "presencial" : "virtual";
      const modality = args.modality === "presencial" ? "presencial" : defaultModality;
      const attendeeEmail = typeof args.attendee_email === "string" ? args.attendee_email.trim() : undefined;

      if (brandMemory.appointments.require_email_before_booking && !attendeeEmail && !dryRun) {
        const { data: c } = await supabase.from("contacts").select("email").eq("id", contactId).maybeSingle();
        if (!c?.email) {
          return { ok: false, error: "Se requiere el correo electrónico del contacto antes de agendar." };
        }
      }

      if (dryRun) {
        return {
          ok: true,
          simulated: true,
          appointment_id: `sim-appt-${Date.now()}`,
          title: `[${brandName}] ${brandMemory.appointments.title} · Contacto simulado`,
          start_at: startDate.toISOString(),
          end_at: endDate.toISOString(),
          modality,
          meet_link: modality === "virtual" ? "https://meet.google.com/mock-stakeholders-meet" : null,
        };
      }

      const { data: contact } = await supabase
        .from("contacts")
        .select("first_name, last_name, email, phone, wa_id, bsuid")
        .eq("id", contactId)
        .maybeSingle();

      const contactName = contact ? formatContactFullName(contact) : "Contacto";
      const finalEmail = attendeeEmail || contact?.email || undefined;
      if (attendeeEmail && !contact?.email) {
        await supabase.from("contacts").update({ email: attendeeEmail, updated_at: new Date().toISOString() }).eq("id", contactId);
      }

      const summary = `[${brandName}] ${brandMemory.appointments.title} · ${contactName}`;
      const calEvent = await createCalendarEvent({
        summary,
        description: typeof args.notes === "string" ? args.notes : `Cita agendada por WhatsApp (${brandName})`,
        start: startDate,
        end: endDate,
        modality,
        attendeeEmail: finalEmail,
      });

      const { data: inserted, error: insErr } = await supabase
        .from("appointments")
        .insert({
          contact_id: contactId,
          conversation_id: conversationId,
          brand_id: brandId,
          campaign_id: campaignId || null,
          google_event_id: calEvent.id,
          start_at: startDate.toISOString(),
          end_at: endDate.toISOString(),
          modality,
          service: brandMemory.appointments.title,
          meet_link: calEvent.meetLink || null,
          status: "scheduled",
          notes: typeof args.notes === "string" ? args.notes : null,
        })
        .select("id")
        .single();

      if (insErr) return { ok: false, error: insErr.message };

      await supabase.from("contacts").update({ lead_status: "cita_agendada", updated_at: new Date().toISOString() }).eq("id", contactId);
      if (campaignId) {
        await supabase
          .from("campaign_recipients")
          .update({ lead_status: "cita_agendada", updated_at: new Date().toISOString() })
          .eq("campaign_id", campaignId)
          .eq("contact_id", contactId);
      }

      return {
        ok: true,
        appointment_id: inserted.id,
        title: summary,
        start_at: startDate.toISOString(),
        end_at: endDate.toISOString(),
        modality,
        meet_link: calEvent.meetLink || null,
      };
    }

    case "reschedule_appointment": {
      const appointmentId = String(args.appointment_id || "");
      const newStart = new Date(String(args.new_start_iso || ""));
      if (!appointmentId || Number.isNaN(newStart.getTime())) {
        return { ok: false, error: "appointment_id o new_start_iso inválido" };
      }

      const availCfg = await loadAvailabilityConfig(supabase, brandMemory);
      const newEnd = new Date(newStart.getTime() + availCfg.durationMinutes * 60 * 1000);
      const busy = dryRun ? [] : await getCalendarBusyIntervals(newStart, newEnd);
      const check = validateSlot(newStart, busy, availCfg);
      if (!check.valid) return { ok: false, error: check.reason };

      if (dryRun) {
        return { ok: true, simulated: true, appointment_id: appointmentId, start_at: newStart.toISOString() };
      }

      const { data: appt } = await supabase
        .from("appointments")
        .select("id, google_event_id")
        .eq("id", appointmentId)
        .eq("contact_id", contactId)
        .maybeSingle();

      if (!appt) return { ok: false, error: "Cita no encontrada para este contacto." };

      if (appt.google_event_id) {
        await rescheduleCalendarEvent(appt.google_event_id, newStart, newEnd);
      }

      await supabase
        .from("appointments")
        .update({
          start_at: newStart.toISOString(),
          end_at: newEnd.toISOString(),
          status: "rescheduled",
          updated_at: new Date().toISOString(),
        })
        .eq("id", appt.id);

      return { ok: true, appointment_id: appt.id, start_at: newStart.toISOString(), end_at: newEnd.toISOString() };
    }

    case "cancel_appointment": {
      const appointmentId = String(args.appointment_id || "");
      if (!appointmentId) return { ok: false, error: "appointment_id requerido" };
      if (dryRun) return { ok: true, simulated: true, appointment_id: appointmentId, status: "cancelled" };

      const { data: appt } = await supabase
        .from("appointments")
        .select("id, google_event_id")
        .eq("id", appointmentId)
        .eq("contact_id", contactId)
        .maybeSingle();

      if (!appt) return { ok: false, error: "Cita no encontrada para este contacto." };
      if (appt.google_event_id) {
        await cancelCalendarEvent(appt.google_event_id);
      }
      await supabase
        .from("appointments")
        .update({
          status: "cancelled",
          notes: typeof args.reason === "string" ? args.reason : null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", appt.id);

      return { ok: true, appointment_id: appt.id, status: "cancelled" };
    }

    case "list_my_appointments": {
      if (dryRun) return { ok: true, simulated: true, appointments: [] };
      const { data } = await supabase
        .from("appointments")
        .select("id, service, start_at, end_at, modality, status, meet_link")
        .eq("contact_id", contactId)
        .in("status", ["scheduled", "rescheduled"])
        .order("start_at", { ascending: true });
      return { ok: true, appointments: data || [] };
    }

    case "update_lead": {
      const leadStatus = String(args.lead_status || "respondio") as Database["public"]["Tables"]["contacts"]["Update"]["lead_status"];
      const interestSummary = String(args.interest_summary || "");
      if (dryRun) return { ok: true, simulated: true, lead_status: leadStatus, interest_summary: interestSummary };

      await supabase
        .from("contacts")
        .update({ lead_status: leadStatus, updated_at: new Date().toISOString() })
        .eq("id", contactId);

      if (campaignId) {
        await supabase
          .from("campaign_recipients")
          .update({
            lead_status: leadStatus,
            interest_summary: interestSummary,
            updated_at: new Date().toISOString(),
          })
          .eq("campaign_id", campaignId)
          .eq("contact_id", contactId);
      }
      return { ok: true, lead_status: leadStatus, interest_summary: interestSummary };
    }

    case "save_contact_field": {
      const fieldKey = String(args.field_key || "").trim();
      const value = String(args.value ?? "").trim();
      if (!fieldKey || !value) return { ok: false, error: "field_key y value son requeridos" };
      if (dryRun) return { ok: true, simulated: true, field_key: fieldKey, value };

      const standardMap: Record<string, keyof Database["public"]["Tables"]["contacts"]["Update"]> = {
        first_name: "first_name",
        last_name: "last_name",
        company: "company",
        role: "role",
        city: "city",
        email: "email",
        notes: "notes",
      };
      const standardCol = standardMap[fieldKey];
      if (standardCol) {
        const contactPatch: Database["public"]["Tables"]["contacts"]["Update"] = {
          updated_at: new Date().toISOString(),
        };
        contactPatch[standardCol] = value as never;
        await supabase.from("contacts").update(contactPatch).eq("id", contactId);
      } else {
        const { data: current } = await supabase
          .from("contacts")
          .select("custom_fields")
          .eq("id", contactId)
          .maybeSingle();
        const existing = ((current?.custom_fields || {}) as Record<string, Json>);
        existing[fieldKey] = value;
        await supabase
          .from("contacts")
          .update({ custom_fields: existing as Json, updated_at: new Date().toISOString() })
          .eq("id", contactId);
      }
      return { ok: true, field_key: fieldKey, value };
    }

    case "confirm_event_attendance": {
      const attending = Boolean(args.attending);
      const guests = typeof args.guests === "number" ? Math.max(0, Math.floor(args.guests)) : 0;
      const leadStatus = attending ? "confirmo_evento" : "no_interesado";
      if (dryRun) return { ok: true, simulated: true, attending, guests, lead_status: leadStatus };

      const { data: current } = await supabase
        .from("contacts")
        .select("custom_fields")
        .eq("id", contactId)
        .maybeSingle();
      const existing = ((current?.custom_fields || {}) as Record<string, Json>);
      existing.event_rsvp = attending ? "confirmado" : "no_asiste";
      existing.event_guests = guests;

      await supabase
        .from("contacts")
        .update({
          lead_status: leadStatus,
          custom_fields: existing as Json,
          updated_at: new Date().toISOString(),
        })
        .eq("id", contactId);

      if (campaignId) {
        await supabase
          .from("campaign_recipients")
          .update({
            lead_status: leadStatus,
            interest_summary: attending
              ? `Confirmó asistencia al evento${guests > 0 ? ` (+${guests} acompañantes)` : ""}`
              : "No puede asistir al evento",
            updated_at: new Date().toISOString(),
          })
          .eq("campaign_id", campaignId)
          .eq("contact_id", contactId);
      }
      return { ok: true, attending, guests, lead_status: leadStatus };
    }

    case "send_buttons": {
      const text = String(args.text || "").slice(0, 1024);
      const rawButtons = Array.isArray(args.buttons) ? args.buttons : [];
      const buttons: InteractiveButtonOption[] = rawButtons.slice(0, 3).map((b, idx) => {
        const obj = b as { id?: string; title?: string };
        return {
          id: String(obj.id || `btn_${idx + 1}`),
          title: String(obj.title || `Opción ${idx + 1}`).slice(0, 20),
        };
      });
      if (buttons.length === 0) return { ok: false, error: "Se requiere al menos un botón" };

      ctx.onInteractivePayload?.({ type: "interactive_buttons", text, buttons });
      return { ok: true, queued: true, buttons_count: buttons.length };
    }

    case "send_list": {
      const text = String(args.text || "").slice(0, 1024);
      const buttonLabel = String(args.button_label || "Ver opciones").slice(0, 20);
      const rawRows = Array.isArray(args.rows) ? args.rows : [];
      const listRows: InteractiveListRow[] = rawRows.slice(0, 10).map((r, idx) => {
        const obj = r as { id?: string; title?: string; description?: string };
        return {
          id: String(obj.id || `row_${idx + 1}`),
          title: String(obj.title || `Opción ${idx + 1}`).slice(0, 24),
          description: obj.description ? String(obj.description).slice(0, 72) : undefined,
        };
      });
      if (listRows.length === 0) return { ok: false, error: "Se requiere al menos una fila" };

      ctx.onInteractivePayload?.({
        type: "interactive_list",
        text,
        listButtonLabel: buttonLabel,
        listRows,
      });
      return { ok: true, queued: true, rows_count: listRows.length };
    }

    case "register_opt_out": {
      const reason = String(args.reason || "Solicitado en conversación");
      if (dryRun) return { ok: true, simulated: true, opted_out: true, reason };
      await registerGlobalOptOut(supabase, contactId, reason, { campaignId });
      return { ok: true, opted_out: true, reason };
    }

    case "request_human": {
      const reason = String(args.reason || "Transferido por el agente");
      if (dryRun) return { ok: true, simulated: true, needs_human: true, reason };

      const updates: Database["public"]["Tables"]["conversations"]["Update"] = {
        needs_human: brandMemory.handoff.mark_needs_human,
      };
      if (brandMemory.handoff.pause_bot_on_transfer) {
        updates.bot_enabled = false;
      }

      await supabase.from("conversations").update(updates).eq("id", conversationId);
      return {
        ok: true,
        needs_human: true,
        transfer_message: brandMemory.handoff.transfer_message,
        reason,
      };
    }

    default:
      return { ok: false, error: `Unknown tool: ${toolName}` };
  }
}
