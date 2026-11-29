"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  List,
  MessageSquare,
  Plus,
  Settings2,
  Video,
  X,
} from "lucide-react";
import { BrandBadge, StatusBadge, type BrandKey, type StatusTone } from "@/components/ui/BrandBadge";
import { formatContactFullName, formatDateTimeColombia } from "@/lib/utils/format-colombia";
import type { AvailabilitySettingsPayload } from "@/app/api/calendar/availability/route";

export interface CalendarBrand {
  id: string;
  key: BrandKey;
  name: string;
}

export interface CalendarContactOption {
  id: string;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  wa_id: string | null;
  email: string | null;
  company: string | null;
}

export interface CalendarTemplateOption {
  id: string;
  name: string;
  brand_id: string;
  body: string;
}

export interface CalendarAppointmentItem {
  id: string;
  contact_id: string;
  conversation_id: string | null;
  brand_id: string | null;
  google_event_id: string | null;
  start_at: string;
  end_at: string;
  modality: "virtual" | "presencial";
  service: string;
  meet_link: string | null;
  status: "scheduled" | "rescheduled" | "cancelled" | "attended" | "no_show";
  notes: string | null;
  window24hOpen: boolean;
  contacts: {
    id: string;
    first_name: string | null;
    last_name: string | null;
    phone: string | null;
    wa_id: string | null;
    email: string | null;
    company: string | null;
  } | null;
  brands: {
    id: string;
    key: BrandKey;
    name: string;
  } | null;
}

const STATUS_META: Record<
  CalendarAppointmentItem["status"],
  { label: string; tone: StatusTone }
> = {
  scheduled: { label: "Agendada", tone: "green" },
  rescheduled: { label: "Reprogramada", tone: "amber" },
  cancelled: { label: "Cancelada", tone: "red" },
  attended: { label: "Asistió", tone: "green" },
  no_show: { label: "No asistió", tone: "red" },
};

const DAY_CHIPS: Array<{ value: number; label: string }> = [
  { value: 1, label: "Lun" },
  { value: 2, label: "Mar" },
  { value: 3, label: "Mié" },
  { value: 4, label: "Jue" },
  { value: 5, label: "Vie" },
  { value: 6, label: "Sáb" },
  { value: 0, label: "Dom" },
];

const DEFAULT_SERVICE_BY_BRAND: Record<BrandKey, string> = {
  mirentaya: "Asesoría contable",
  "11diez": "Demo 11DIEZ",
  lecta: "Demo LECTA",
};

function toBogotaDateKey(input: Date | string): string {
  const date = typeof input === "string" ? new Date(input) : input;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const y = parts.find((p) => p.type === "year")?.value || "2026";
  const m = parts.find((p) => p.type === "month")?.value || "01";
  const d = parts.find((p) => p.type === "day")?.value || "01";
  return `${y}-${m}-${d}`;
}

function toBogotaTimeLabel(input: string): string {
  return new Intl.DateTimeFormat("es-CO", {
    timeZone: "America/Bogota",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(input));
}

function toBogotaInputValue(input: Date | string): string {
  const date = typeof input === "string" ? new Date(input) : input;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const y = parts.find((p) => p.type === "year")?.value || "2026";
  const m = parts.find((p) => p.type === "month")?.value || "01";
  const d = parts.find((p) => p.type === "day")?.value || "01";
  const hh = parts.find((p) => p.type === "hour")?.value || "09";
  const mm = parts.find((p) => p.type === "minute")?.value || "00";
  return `${y}-${m}-${d}T${hh === "24" ? "00" : hh}:${mm}`;
}

function fromBogotaInputToIso(value: string): string {
  if (!value) return "";
  return `${value}:00-05:00`;
}

function getMondayOfWeek(baseDateKey: string): Date {
  const [y, m, d] = baseDateKey.split("-").map(Number);
  const utcMid = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const dow = utcMid.getUTCDay(); // 0=Sun..6=Sat
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  utcMid.setUTCDate(utcMid.getUTCDate() + diffToMonday);
  return utcMid;
}

function addDaysUtc(date: Date, days: number): Date {
  const copy = new Date(date.getTime());
  copy.setUTCDate(copy.getUTCDate() + days);
  return copy;
}

function formatShortDayHeader(date: Date): { weekday: string; dayNum: string; key: string } {
  const key = date.toISOString().slice(0, 10);
  const weekday = new Intl.DateTimeFormat("es-CO", {
    timeZone: "UTC",
    weekday: "short",
  }).format(date);
  const dayNum = new Intl.DateTimeFormat("es-CO", {
    timeZone: "UTC",
    day: "numeric",
  }).format(date);
  return { weekday, dayNum, key };
}

function formatWeekRangeLabel(monday: Date): string {
  const sunday = addDaysUtc(monday, 6);
  const startFmt = new Intl.DateTimeFormat("es-CO", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
  }).format(monday);
  const endFmt = new Intl.DateTimeFormat("es-CO", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(sunday);
  return `${startFmt} – ${endFmt}`;
}

interface CalendarWorkspaceProps {
  brands: CalendarBrand[];
  initialAppointments: CalendarAppointmentItem[];
  contacts: CalendarContactOption[];
  approvedTemplates: CalendarTemplateOption[];
  initialAvailability: AvailabilitySettingsPayload;
  initialTodayKey: string;
}

export function CalendarWorkspace({
  brands,
  initialAppointments,
  contacts,
  approvedTemplates,
  initialAvailability,
  initialTodayKey,
}: CalendarWorkspaceProps) {
  const [appointments, setAppointments] = useState<CalendarAppointmentItem[]>(initialAppointments);
  const [viewMode, setViewMode] = useState<"week" | "list">("week");
  const [brandFilter, setBrandFilter] = useState<string>("all");
  const [weekMonday, setWeekMonday] = useState<Date>(() => getMondayOfWeek(initialTodayKey));

  const [selectedApptId, setSelectedApptId] = useState<string | null>(null);
  const [showNewModal, setShowNewModal] = useState(false);
  const [showAvailabilityModal, setShowAvailabilityModal] = useState(false);

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "neutral" | "error"; text: string } | null>(null);

  // Reschedule / cancel form state inside detail modal
  const [rescheduleInput, setRescheduleInput] = useState("");
  const [rescheduleDuration, setRescheduleDuration] = useState(30);
  const [cancelReason, setCancelReason] = useState("");
  const [notifyWhatsapp, setNotifyWhatsapp] = useState(true);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>("");

  // New appointment form state
  const [newContactId, setNewContactId] = useState(contacts[0]?.id || "");
  const [newBrandId, setNewBrandId] = useState(brands[0]?.id || "");
  const [newService, setNewService] = useState(
    brands[0] ? DEFAULT_SERVICE_BY_BRAND[brands[0].key] : "Asesoría contable"
  );
  const [newStartInput, setNewStartInput] = useState(() => `${initialTodayKey}T10:00`);
  const [newDuration, setNewDuration] = useState(30);
  const [newModality, setNewModality] = useState<"virtual" | "presencial">("virtual");
  const [newNotes, setNewNotes] = useState("");

  // Availability form state
  const [availability, setAvailability] = useState<AvailabilitySettingsPayload>(initialAvailability);

  const filteredAppointments = useMemo(() => {
    if (brandFilter === "all") return appointments;
    return appointments.filter((a) => a.brand_id === brandFilter);
  }, [appointments, brandFilter]);

  const selectedAppt = useMemo(
    () => appointments.find((a) => a.id === selectedApptId) || null,
    [appointments, selectedApptId]
  );

  const weekDays = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => formatShortDayHeader(addDaysUtc(weekMonday, i)));
  }, [weekMonday]);

  const appointmentsByDay = useMemo(() => {
    const map = new Map<string, CalendarAppointmentItem[]>();
    for (const appt of filteredAppointments) {
      const key = toBogotaDateKey(appt.start_at);
      const list = map.get(key) || [];
      list.push(appt);
      map.set(key, list);
    }
    return map;
  }, [filteredAppointments]);

  async function refreshAppointments() {
    const res = await fetch("/api/calendar/appointments");
    if (res.ok) {
      const data = (await res.json()) as { items?: CalendarAppointmentItem[] };
      if (data.items) setAppointments(data.items);
    }
  }

  function openDetail(appt: CalendarAppointmentItem) {
    setSelectedApptId(appt.id);
    setRescheduleInput(toBogotaInputValue(appt.start_at));
    const mins = Math.max(
      15,
      Math.round((new Date(appt.end_at).getTime() - new Date(appt.start_at).getTime()) / 60000)
    );
    setRescheduleDuration(mins);
    setCancelReason("");
    setNotifyWhatsapp(true);
    const matchingTpl = approvedTemplates.find((t) => t.brand_id === appt.brand_id);
    setSelectedTemplateId(matchingTpl?.id || approvedTemplates[0]?.id || "");
    setFeedback(null);
  }

  async function handleCreateAppointment(e: React.FormEvent) {
    e.preventDefault();
    if (!newContactId || !newBrandId || !newStartInput) {
      setFeedback({ tone: "error", text: "Completa contacto, marca y fecha." });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/calendar/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contact_id: newContactId,
          brand_id: newBrandId,
          service: newService.trim() || "Cita comercial",
          start_at: fromBogotaInputToIso(newStartInput),
          duration_minutes: newDuration,
          modality: newModality,
          notes: newNotes.trim() || undefined,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ tone: "error", text: json.error || "No se pudo crear la cita." });
        return;
      }
      await refreshAppointments();
      setShowNewModal(false);
      setNewNotes("");
      setFeedback({ tone: "neutral", text: "Cita creada en Google Calendar y registrada." });
    } finally {
      setBusy(false);
    }
  }

  async function handlePatchAppointment(
    action: "reschedule" | "cancel" | "set_status",
    extra?: { status?: "attended" | "no_show" | "scheduled" }
  ) {
    if (!selectedAppt) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/calendar/appointments/${selectedAppt.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          new_start_at: action === "reschedule" ? fromBogotaInputToIso(rescheduleInput) : undefined,
          duration_minutes: action === "reschedule" ? rescheduleDuration : undefined,
          reason: action === "cancel" ? cancelReason.trim() || undefined : undefined,
          status: extra?.status,
          notify_whatsapp: notifyWhatsapp,
          template_id: !selectedAppt.window24hOpen && notifyWhatsapp ? selectedTemplateId || null : null,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        notifiedBy?: "whatsapp_text" | "whatsapp_template" | "none";
      };
      if (!res.ok) {
        setFeedback({ tone: "error", text: json.error || "No se pudo actualizar la cita." });
        return;
      }
      await refreshAppointments();
      const noticeNote =
        json.notifiedBy === "whatsapp_text"
          ? " Aviso enviado por WhatsApp."
          : json.notifiedBy === "whatsapp_template"
            ? " Aviso enviado por plantilla aprobada."
            : "";
      setFeedback({
        tone: "neutral",
        text:
          action === "reschedule"
            ? `Cita reprogramada.${noticeNote}`
            : action === "cancel"
              ? `Cita cancelada.${noticeNote}`
              : "Estado de cita actualizado.",
      });
      if (action === "cancel") {
        setSelectedApptId(null);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveAvailability(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/calendar/availability", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(availability),
      });
      const json = (await res.json()) as {
        error?: string;
        availability?: AvailabilitySettingsPayload;
      };
      if (!res.ok) {
        setFeedback({ tone: "error", text: json.error || "Error guardando horario." });
        return;
      }
      if (json.availability) setAvailability(json.availability);
      setShowAvailabilityModal(false);
      setFeedback({ tone: "neutral", text: "Horario general de disponibilidad actualizado." });
    } finally {
      setBusy(false);
    }
  }

  function toggleAvailabilityDay(dayNum: number) {
    setAvailability((prev) => {
      const exists = prev.days.includes(dayNum);
      if (exists && prev.days.length === 1) return prev;
      return {
        ...prev,
        days: exists ? prev.days.filter((d) => d !== dayNum) : [...prev.days, dayNum],
      };
    });
  }

  const activeDaysSummary = useMemo(() => {
    const labels = DAY_CHIPS.filter((c) => availability.days.includes(c.value)).map((c) => c.label);
    return `${labels.join(", ")} · ${availability.start_hour}:00 a ${availability.end_hour}:00${
      availability.exclude_colombia_holidays ? " · sin festivos" : ""
    }`;
  }, [availability]);

  return (
    <div className="p-6 max-w-[1400px] mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E5E5E5] pb-4">
        <div>
          <h1 className="text-[20px] font-semibold text-[#0A0A0A] tracking-tight">Calendario</h1>
          <p className="text-[13px] text-[#525252] mt-1">
            Google Calendar unificado para Mirentaya, 11DIEZ y LECTA. Horario general:{" "}
            <span className="text-[#0A0A0A] font-medium tabular-nums">{activeDaysSummary}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setFeedback(null);
              setShowAvailabilityModal(true);
            }}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[6px] border border-[#E5E5E5] bg-[#FFFFFF] text-[13px] font-medium text-[#0A0A0A] hover:bg-[#FAFAFA]"
          >
            <Settings2 className="w-4 h-4 stroke-[1.5]" />
            Horario general
          </button>

          <button
            type="button"
            onClick={() => {
              setFeedback(null);
              setShowNewModal(true);
            }}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[6px] bg-[#0A0A0A] text-[#FFFFFF] text-[13px] font-medium hover:bg-[#0A0A0A]/90"
          >
            <Plus className="w-4 h-4 stroke-[1.5]" />
            Nueva cita
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`px-3 py-2 rounded-[6px] border text-[13px] ${
            feedback.tone === "error"
              ? "border-[#B91C1C]/30 bg-[#B91C1C]/5 text-[#B91C1C]"
              : "border-[#E5E5E5] bg-[#FAFAFA] text-[#0A0A0A]"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Filters & View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* Segmented view switch */}
          <div
            role="group"
            aria-label="Modo de vista"
            className="inline-flex rounded-[6px] border border-[#E5E5E5] bg-[#FFFFFF] p-0.5"
          >
            <button
              type="button"
              onClick={() => setViewMode("week")}
              className={`inline-flex items-center gap-1.5 h-7 px-3 rounded-[4px] text-[13px] font-medium ${
                viewMode === "week"
                  ? "bg-[#0A0A0A] text-[#FFFFFF]"
                  : "text-[#525252] hover:text-[#0A0A0A]"
              }`}
            >
              <CalendarIcon className="w-4 h-4 stroke-[1.5]" />
              Semana
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              className={`inline-flex items-center gap-1.5 h-7 px-3 rounded-[4px] text-[13px] font-medium ${
                viewMode === "list"
                  ? "bg-[#0A0A0A] text-[#FFFFFF]"
                  : "text-[#525252] hover:text-[#0A0A0A]"
              }`}
            >
              <List className="w-4 h-4 stroke-[1.5]" />
              Lista
            </button>
          </div>

          {/* Brand filter */}
          <div className="inline-flex rounded-[6px] border border-[#E5E5E5] bg-[#FFFFFF] p-0.5">
            <button
              type="button"
              onClick={() => setBrandFilter("all")}
              className={`h-7 px-2.5 rounded-[4px] text-[12px] font-medium ${
                brandFilter === "all"
                  ? "bg-[#0A0A0A] text-[#FFFFFF]"
                  : "text-[#525252] hover:text-[#0A0A0A]"
              }`}
            >
              Todas
            </button>
            {brands.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => setBrandFilter(b.id)}
                className={`h-7 px-2.5 rounded-[4px] text-[12px] font-medium ${
                  brandFilter === b.id
                    ? "bg-[#0A0A0A] text-[#FFFFFF]"
                    : "text-[#525252] hover:text-[#0A0A0A]"
                }`}
              >
                {b.name}
              </button>
            ))}
          </div>
        </div>

        {viewMode === "week" && (
          <div className="flex items-center gap-2">
            <span className="text-[13px] font-medium text-[#0A0A0A] tabular-nums mr-1">
              {formatWeekRangeLabel(weekMonday)}
            </span>
            <button
              type="button"
              aria-label="Semana anterior"
              onClick={() => setWeekMonday((d) => addDaysUtc(d, -7))}
              className="h-7 w-7 inline-flex items-center justify-center rounded-[6px] border border-[#E5E5E5] bg-[#FFFFFF] text-[#0A0A0A] hover:bg-[#FAFAFA]"
            >
              <ChevronLeft className="w-4 h-4 stroke-[1.5]" />
            </button>
            <button
              type="button"
              onClick={() => setWeekMonday(getMondayOfWeek(initialTodayKey))}
              className="h-7 px-2.5 rounded-[6px] border border-[#E5E5E5] bg-[#FFFFFF] text-[12px] font-medium text-[#0A0A0A] hover:bg-[#FAFAFA]"
            >
              Hoy
            </button>
            <button
              type="button"
              aria-label="Semana siguiente"
              onClick={() => setWeekMonday((d) => addDaysUtc(d, 7))}
              className="h-7 w-7 inline-flex items-center justify-center rounded-[6px] border border-[#E5E5E5] bg-[#FFFFFF] text-[#0A0A0A] hover:bg-[#FAFAFA]"
            >
              <ChevronRight className="w-4 h-4 stroke-[1.5]" />
            </button>
          </div>
        )}
      </div>

      {/* Week Grid View */}
      {viewMode === "week" ? (
        <div className="grid grid-cols-1 md:grid-cols-7 gap-2">
          {weekDays.map((day) => {
            const dayAppts = appointmentsByDay.get(day.key) || [];
            const isToday = day.key === initialTodayKey;
            return (
              <div
                key={day.key}
                className={`min-h-[340px] rounded-[6px] border bg-[#FFFFFF] flex flex-col ${
                  isToday ? "border-[#0A0A0A]" : "border-[#E5E5E5]"
                }`}
              >
                <div className="px-2.5 py-2 border-b border-[#E5E5E5] bg-[#FAFAFA] flex items-center justify-between rounded-t-[6px]">
                  <span className="text-[12px] font-medium uppercase text-[#525252]">
                    {day.weekday}
                  </span>
                  <span
                    className={`text-[13px] font-semibold tabular-nums ${
                      isToday ? "text-[#0A0A0A]" : "text-[#525252]"
                    }`}
                  >
                    {day.dayNum}
                  </span>
                </div>

                <div className="p-2 space-y-2 flex-1">
                  {dayAppts.length === 0 ? (
                    <p className="text-[12px] text-[#A3A3A3] pt-2 text-center">Sin citas</p>
                  ) : (
                    dayAppts.map((appt) => {
                      const statusMeta = STATUS_META[appt.status] || STATUS_META.scheduled;
                      return (
                        <button
                          key={appt.id}
                          type="button"
                          onClick={() => openDetail(appt)}
                          className="w-full text-left p-2 rounded-[6px] border border-[#E5E5E5] bg-[#FAFAFA] hover:border-[#0A0A0A] transition-colors space-y-1"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[12px] font-semibold text-[#0A0A0A] tabular-nums">
                              {toBogotaTimeLabel(appt.start_at)}
                            </span>
                            {appt.brands && <BrandBadge brand={appt.brands.key} />}
                          </div>
                          <p className="text-[12px] font-medium text-[#0A0A0A] truncate">
                            {appt.contacts ? formatContactFullName(appt.contacts) : "Contacto"}
                          </p>
                          <p className="text-[12px] text-[#525252] truncate">{appt.service}</p>
                          <div className="pt-0.5 flex items-center justify-between gap-1">
                            <StatusBadge tone={statusMeta.tone}>{statusMeta.label}</StatusBadge>
                            <span className="text-[12px] text-[#A3A3A3]">
                              {appt.modality === "virtual" ? "Meet" : "Presencial"}
                            </span>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* List Table View */
        <div className="rounded-[6px] border border-[#E5E5E5] bg-[#FFFFFF] overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E5E5E5] bg-[#FAFAFA] text-[12px] font-medium text-[#525252]">
                <th className="py-2.5 px-3">Fecha y hora</th>
                <th className="py-2.5 px-3">Marca</th>
                <th className="py-2.5 px-3">Contacto</th>
                <th className="py-2.5 px-3">Tipo de cita</th>
                <th className="py-2.5 px-3">Modalidad</th>
                <th className="py-2.5 px-3">Estado</th>
                <th className="py-2.5 px-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E5E5] text-[13px]">
              {filteredAppointments.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-[#525252]">
                    No hay citas registradas para este filtro.
                  </td>
                </tr>
              ) : (
                filteredAppointments.map((appt) => {
                  const statusMeta = STATUS_META[appt.status] || STATUS_META.scheduled;
                  return (
                    <tr key={appt.id} className="hover:bg-[#FAFAFA]">
                      <td className="py-2.5 px-3 font-medium text-[#0A0A0A] tabular-nums whitespace-nowrap">
                        {formatDateTimeColombia(appt.start_at)}
                      </td>
                      <td className="py-2.5 px-3">
                        {appt.brands ? <BrandBadge brand={appt.brands.key} /> : "—"}
                      </td>
                      <td className="py-2.5 px-3 text-[#0A0A0A]">
                        {appt.contacts ? formatContactFullName(appt.contacts) : "—"}
                      </td>
                      <td className="py-2.5 px-3 text-[#525252]">{appt.service}</td>
                      <td className="py-2.5 px-3 text-[#525252]">
                        {appt.modality === "virtual" ? "Virtual (Meet)" : "Presencial"}
                      </td>
                      <td className="py-2.5 px-3">
                        <StatusBadge tone={statusMeta.tone}>{statusMeta.label}</StatusBadge>
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-2">
                        <Link
                          href={`/dashboard/chat?contactId=${appt.contact_id}`}
                          className="inline-flex items-center gap-1 text-[12px] text-[#525252] hover:text-[#0A0A0A]"
                        >
                          <MessageSquare className="w-4 h-4 stroke-[1.5]" />
                          Chat
                        </Link>
                        <button
                          type="button"
                          onClick={() => openDetail(appt)}
                          className="h-7 px-2.5 rounded-[6px] border border-[#E5E5E5] bg-[#FFFFFF] text-[12px] font-medium text-[#0A0A0A] hover:bg-[#FAFAFA]"
                        >
                          Gestionar
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Detail / Move / Cancel Modal */}
      {selectedAppt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Detalle de cita"
          className="fixed inset-0 z-50 bg-[#0A0A0A]/30 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg rounded-[6px] border border-[#E5E5E5] bg-[#FFFFFF] shadow-sm overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E5E5E5] flex items-center justify-between">
              <div className="flex items-center gap-2 min-w-0">
                {selectedAppt.brands && <BrandBadge brand={selectedAppt.brands.key} />}
                <h2 className="text-[14px] font-semibold text-[#0A0A0A] truncate">
                  {selectedAppt.service}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Cerrar detalle"
                onClick={() => setSelectedApptId(null)}
                className="p-1 text-[#525252] hover:text-[#0A0A0A]"
              >
                <X className="w-4 h-4 stroke-[1.5]" />
              </button>
            </div>

            <div className="p-4 space-y-4 max-h-[80vh] overflow-y-auto">
              {/* Summary card */}
              <div className="p-3 rounded-[6px] border border-[#E5E5E5] bg-[#FAFAFA] space-y-2 text-[13px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#0A0A0A]">
                    {selectedAppt.contacts ? formatContactFullName(selectedAppt.contacts) : "Contacto"}
                  </span>
                  <StatusBadge tone={(STATUS_META[selectedAppt.status] || STATUS_META.scheduled).tone}>
                    {(STATUS_META[selectedAppt.status] || STATUS_META.scheduled).label}
                  </StatusBadge>
                </div>
                <div className="flex items-center gap-2 text-[#525252] tabular-nums">
                  <Clock className="w-4 h-4 stroke-[1.5] shrink-0" />
                  <span>{formatDateTimeColombia(selectedAppt.start_at)}</span>
                </div>
                {selectedAppt.contacts?.phone && (
                  <p className="text-[12px] text-[#525252] tabular-nums">
                    Tel: {selectedAppt.contacts.phone}
                    {selectedAppt.contacts.company ? ` · ${selectedAppt.contacts.company}` : ""}
                  </p>
                )}
                {selectedAppt.notes && (
                  <p className="text-[12px] text-[#525252] border-t border-[#E5E5E5] pt-2">
                    {selectedAppt.notes}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Link
                    href={`/dashboard/chat?contactId=${selectedAppt.contact_id}`}
                    className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[6px] border border-[#E5E5E5] bg-[#FFFFFF] text-[12px] font-medium text-[#0A0A0A] hover:bg-[#FAFAFA]"
                  >
                    <MessageSquare className="w-4 h-4 stroke-[1.5]" />
                    Ir al chat
                  </Link>

                  {selectedAppt.meet_link && (
                    <a
                      href={selectedAppt.meet_link}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[6px] border border-[#E5E5E5] bg-[#FFFFFF] text-[12px] font-medium text-[#0A0A0A] hover:bg-[#FAFAFA]"
                    >
                      <Video className="w-4 h-4 stroke-[1.5]" />
                      Abrir Google Meet
                      <ExternalLink className="w-3.5 h-3.5 stroke-[1.5]" />
                    </a>
                  )}

                  {selectedAppt.status !== "cancelled" && (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handlePatchAppointment("set_status", { status: "attended" })}
                        className="h-7 px-2.5 rounded-[6px] border border-[#E5E5E5] bg-[#FFFFFF] text-[12px] text-[#15803D] hover:bg-[#FAFAFA]"
                      >
                        Marcar asistió
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handlePatchAppointment("set_status", { status: "no_show" })}
                        className="h-7 px-2.5 rounded-[6px] border border-[#E5E5E5] bg-[#FFFFFF] text-[12px] text-[#B91C1C] hover:bg-[#FAFAFA]"
                      >
                        No asistió
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* WhatsApp notification rule */}
              <div className="p-3 rounded-[6px] border border-[#E5E5E5] bg-[#FFFFFF] space-y-2">
                <label className="flex items-center gap-2 text-[13px] font-medium text-[#0A0A0A]">
                  <input
                    type="checkbox"
                    checked={notifyWhatsapp}
                    onChange={(e) => setNotifyWhatsapp(e.target.checked)}
                    className="accent-[#0A0A0A]"
                  />
                  Avisar al cliente por WhatsApp al mover o cancelar
                </label>

                {selectedAppt.window24hOpen ? (
                  <p className="text-[12px] text-[#15803D]">
                    Ventana de 24 h abierta: se enviará aviso por mensaje de texto directo.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    <p className="text-[12px] text-[#B45309]">
                      Ventana de 24 h cerrada: solo se puede avisar usando una plantilla aprobada.
                    </p>
                    {notifyWhatsapp && (
                      <select
                        aria-label="Plantilla de aviso"
                        value={selectedTemplateId}
                        onChange={(e) => setSelectedTemplateId(e.target.value)}
                        className="w-full h-8 px-2.5 rounded-[6px] border border-[#E5E5E5] bg-[#FFFFFF] text-[12px] text-[#0A0A0A]"
                      >
                        <option value="">No enviar plantilla (solo actualizar calendario)</option>
                        {approvedTemplates.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}
              </div>

              {/* Reschedule form */}
              <div className="space-y-2 border-t border-[#E5E5E5] pt-3">
                <h3 className="text-[13px] font-semibold text-[#0A0A0A]">Mover cita</h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="reschedule-start"
                      className="block text-[12px] text-[#525252] mb-1"
                    >
                      Nueva fecha y hora (Colombia)
                    </label>
                    <input
                      id="reschedule-start"
                      type="datetime-local"
                      value={rescheduleInput}
                      onChange={(e) => setRescheduleInput(e.target.value)}
                      className="w-full h-8 px-2.5 rounded-[6px] border border-[#E5E5E5] text-[13px] text-[#0A0A0A] tabular-nums"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="reschedule-duration"
                      className="block text-[12px] text-[#525252] mb-1"
                    >
                      Duración
                    </label>
                    <select
                      id="reschedule-duration"
                      value={rescheduleDuration}
                      onChange={(e) => setRescheduleDuration(Number(e.target.value))}
                      className="w-full h-8 px-2 rounded-[6px] border border-[#E5E5E5] text-[13px] text-[#0A0A0A]"
                    >
                      <option value={30}>30 min</option>
                      <option value={45}>45 min</option>
                      <option value={60}>60 min</option>
                    </select>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handlePatchAppointment("reschedule")}
                  className="h-8 px-3 rounded-[6px] bg-[#0A0A0A] text-[#FFFFFF] text-[13px] font-medium hover:bg-[#0A0A0A]/90 disabled:opacity-50"
                >
                  Guardar nueva hora
                </button>
              </div>

              {/* Cancel form */}
              <div className="space-y-2 border-t border-[#E5E5E5] pt-3">
                <h3 className="text-[13px] font-semibold text-[#B91C1C]">Cancelar cita</h3>
                <input
                  type="text"
                  placeholder="Motivo de cancelación (opcional)"
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  className="w-full h-8 px-2.5 rounded-[6px] border border-[#E5E5E5] text-[13px] text-[#0A0A0A]"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handlePatchAppointment("cancel")}
                  className="h-8 px-3 rounded-[6px] border border-[#B91C1C]/40 bg-[#B91C1C]/5 text-[#B91C1C] text-[13px] font-medium hover:bg-[#B91C1C]/10 disabled:opacity-50"
                >
                  Cancelar cita en Google Calendar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* New Appointment Modal */}
      {showNewModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Nueva cita"
          className="fixed inset-0 z-50 bg-[#0A0A0A]/30 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleCreateAppointment}
            className="w-full max-w-md rounded-[6px] border border-[#E5E5E5] bg-[#FFFFFF] shadow-sm overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-[#E5E5E5] flex items-center justify-between">
              <h2 className="text-[14px] font-semibold text-[#0A0A0A]">Agendar cita manual</h2>
              <button
                type="button"
                aria-label="Cerrar modal nueva cita"
                onClick={() => setShowNewModal(false)}
                className="p-1 text-[#525252] hover:text-[#0A0A0A]"
              >
                <X className="w-4 h-4 stroke-[1.5]" />
              </button>
            </div>

            <div className="p-4 space-y-3 text-[13px]">
              <div>
                <label htmlFor="new-contact" className="block text-[12px] text-[#525252] mb-1">
                  Contacto
                </label>
                <select
                  id="new-contact"
                  value={newContactId}
                  onChange={(e) => setNewContactId(e.target.value)}
                  className="w-full h-8 px-2.5 rounded-[6px] border border-[#E5E5E5] bg-[#FFFFFF] text-[#0A0A0A]"
                >
                  {contacts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {formatContactFullName(c)} {c.phone ? `(${c.phone})` : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="new-brand" className="block text-[12px] text-[#525252] mb-1">
                    Marca
                  </label>
                  <select
                    id="new-brand"
                    value={newBrandId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setNewBrandId(nextId);
                      const found = brands.find((b) => b.id === nextId);
                      if (found) setNewService(DEFAULT_SERVICE_BY_BRAND[found.key]);
                    }}
                    className="w-full h-8 px-2.5 rounded-[6px] border border-[#E5E5E5] bg-[#FFFFFF] text-[#0A0A0A]"
                  >
                    {brands.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="new-modality" className="block text-[12px] text-[#525252] mb-1">
                    Modalidad
                  </label>
                  <select
                    id="new-modality"
                    value={newModality}
                    onChange={(e) => setNewModality(e.target.value as "virtual" | "presencial")}
                    className="w-full h-8 px-2.5 rounded-[6px] border border-[#E5E5E5] bg-[#FFFFFF] text-[#0A0A0A]"
                  >
                    <option value="virtual">Virtual (Google Meet)</option>
                    <option value="presencial">Presencial</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="new-service" className="block text-[12px] text-[#525252] mb-1">
                  Tipo de cita
                </label>
                <input
                  id="new-service"
                  type="text"
                  value={newService}
                  onChange={(e) => setNewService(e.target.value)}
                  className="w-full h-8 px-2.5 rounded-[6px] border border-[#E5E5E5] text-[#0A0A0A]"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label htmlFor="new-start" className="block text-[12px] text-[#525252] mb-1">
                    Fecha y hora (Colombia)
                  </label>
                  <input
                    id="new-start"
                    type="datetime-local"
                    value={newStartInput}
                    onChange={(e) => setNewStartInput(e.target.value)}
                    className="w-full h-8 px-2.5 rounded-[6px] border border-[#E5E5E5] text-[#0A0A0A] tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="new-duration" className="block text-[12px] text-[#525252] mb-1">
                    Duración
                  </label>
                  <select
                    id="new-duration"
                    value={newDuration}
                    onChange={(e) => setNewDuration(Number(e.target.value))}
                    className="w-full h-8 px-2 rounded-[6px] border border-[#E5E5E5] text-[#0A0A0A]"
                  >
                    <option value={30}>30 min</option>
                    <option value={45}>45 min</option>
                    <option value={60}>60 min</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="new-notes" className="block text-[12px] text-[#525252] mb-1">
                  Notas
                </label>
                <textarea
                  id="new-notes"
                  rows={2}
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  className="w-full p-2 rounded-[6px] border border-[#E5E5E5] text-[#0A0A0A]"
                />
              </div>
            </div>

            <div className="px-4 py-3 border-t border-[#E5E5E5] bg-[#FAFAFA] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="h-8 px-3 rounded-[6px] border border-[#E5E5E5] bg-[#FFFFFF] text-[13px] text-[#525252]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                className="h-8 px-3 rounded-[6px] bg-[#0A0A0A] text-[#FFFFFF] text-[13px] font-medium disabled:opacity-50"
              >
                Crear cita
              </button>
            </div>
          </form>
        </div>
      )}

      {/* General Availability Modal */}
      {showAvailabilityModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Horario general de disponibilidad"
          className="fixed inset-0 z-50 bg-[#0A0A0A]/30 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSaveAvailability}
            className="w-full max-w-md rounded-[6px] border border-[#E5E5E5] bg-[#FFFFFF] shadow-sm overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-[#E5E5E5] flex items-center justify-between">
              <h2 className="text-[14px] font-semibold text-[#0A0A0A]">
                Horario general de disponibilidad
              </h2>
              <button
                type="button"
                aria-label="Cerrar horario general"
                onClick={() => setShowAvailabilityModal(false)}
                className="p-1 text-[#525252] hover:text-[#0A0A0A]"
              >
                <X className="w-4 h-4 stroke-[1.5]" />
              </button>
            </div>

            <div className="p-4 space-y-4 text-[13px]">
              <div>
                <p className="text-[12px] font-medium text-[#525252] mb-2">Días habilitados</p>
                <div className="flex flex-wrap gap-1.5">
                  {DAY_CHIPS.map((chip) => {
                    const active = availability.days.includes(chip.value);
                    return (
                      <button
                        key={chip.value}
                        type="button"
                        onClick={() => toggleAvailabilityDay(chip.value)}
                        className={`h-8 px-3 rounded-[6px] border text-[12px] font-medium ${
                          active
                            ? "border-[#0A0A0A] bg-[#0A0A0A] text-[#FFFFFF]"
                            : "border-[#E5E5E5] bg-[#FAFAFA] text-[#525252]"
                        }`}
                      >
                        {chip.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="avail-start" className="block text-[12px] text-[#525252] mb-1">
                    Hora inicio (Colombia)
                  </label>
                  <select
                    id="avail-start"
                    value={availability.start_hour}
                    onChange={(e) =>
                      setAvailability((prev) => ({
                        ...prev,
                        start_hour: Number(e.target.value),
                      }))
                    }
                    className="w-full h-8 px-2.5 rounded-[6px] border border-[#E5E5E5] text-[#0A0A0A] tabular-nums"
                  >
                    {Array.from({ length: 16 }, (_, i) => i + 5).map((h) => (
                      <option key={h} value={h}>
                        {String(h).padStart(2, "0")}:00
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="avail-end" className="block text-[12px] text-[#525252] mb-1">
                    Hora fin (Colombia)
                  </label>
                  <select
                    id="avail-end"
                    value={availability.end_hour}
                    onChange={(e) =>
                      setAvailability((prev) => ({
                        ...prev,
                        end_hour: Number(e.target.value),
                      }))
                    }
                    className="w-full h-8 px-2.5 rounded-[6px] border border-[#E5E5E5] text-[#0A0A0A] tabular-nums"
                  >
                    {Array.from({ length: 16 }, (_, i) => i + 7).map((h) => (
                      <option key={h} value={h}>
                        {String(h).padStart(2, "0")}:00
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <label className="flex items-center justify-between gap-3 p-3 rounded-[6px] border border-[#E5E5E5] bg-[#FAFAFA]">
                <div>
                  <p className="text-[13px] font-medium text-[#0A0A0A]">
                    Excluir festivos de Colombia
                  </p>
                  <p className="text-[12px] text-[#525252]">
                    Aplica Ley Emiliani y festivos fijos nacionales.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={availability.exclude_colombia_holidays}
                  onChange={(e) =>
                    setAvailability((prev) => ({
                      ...prev,
                      exclude_colombia_holidays: e.target.checked,
                    }))
                  }
                  className="accent-[#0A0A0A] h-4 w-4"
                />
              </label>

              <p className="text-[12px] text-[#525252]">
                Cada marca define duración y modalidad en Memoria del agente. Los horarios ocupados
                se leen desde los calendarios configurados en Google Calendar.
              </p>
            </div>

            <div className="px-4 py-3 border-t border-[#E5E5E5] bg-[#FAFAFA] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAvailabilityModal(false)}
                className="h-8 px-3 rounded-[6px] border border-[#E5E5E5] bg-[#FFFFFF] text-[13px] text-[#525252]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                className="h-8 px-3 rounded-[6px] bg-[#0A0A0A] text-[#FFFFFF] text-[13px] font-medium disabled:opacity-50"
              >
                Guardar horario
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
