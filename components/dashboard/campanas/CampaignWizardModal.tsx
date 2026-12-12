"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import { X, AlertCircle, Rocket, CalendarClock, ChevronDown } from "lucide-react";
import type { BrandKey } from "@/components/ui/BrandBadge";
import type { TemplateRecord } from "@/components/dashboard/plantillas/TemplateBuilderModal";
import { TemplatePhonePreview } from "@/components/dashboard/plantillas/TemplatePhonePreview";
import {
  computeSequenceStarts,
  dailyLimitFromPercent,
  estimateCampaignCompletion,
  type PrecheckResult,
} from "@/lib/campaigns/schedule";
import { formatEstimatedCost } from "@/lib/utils/format-colombia";
import { isColombiaHoliday } from "@/lib/calendar/colombia-holidays";
import type { ContactFilters } from "@/lib/contacts/query";

interface BrandOption {
  id: string;
  key: BrandKey;
  name: string;
}

interface ContactFieldOption {
  key: string;
  label: string;
}

interface CampaignWizardModalProps {
  brands: BrandOption[];
  templates: TemplateRecord[];
  contactFields: ContactFieldOption[];
  portfolioLimit: number;
  priceUsd: number | null;
  usdCopRate: number | null;
  initialAudience?: {
    mode: "ids" | "filter";
    contactIds?: string[];
    filters?: ContactFilters;
    brandKey?: BrandKey;
  } | null;
  onClose: () => void;
  onCreated: (campaignId: string) => void;
}

type Step = 1 | 2 | 3 | 4;

const STEP_TITLES: Record<Step, { title: string; hint: string }> = {
  1: { title: "Marca y nombre", hint: "Para qué marca es y qué buscas con la campaña." },
  2: { title: "Contactos", hint: "A quién le llega. El sistema quita solo a quienes no se les debe escribir." },
  3: { title: "Mensaje", hint: "La plantilla aprobada por Meta y qué hace el agente con cada botón." },
  4: { title: "Envío", hint: "Cuántos por día, desde cuándo y en qué horario." },
};

const BUTTON_ACTION_OPTIONS = [
  { value: "continue_objective", label: "El agente sigue la conversación" },
  { value: "offer_slots", label: "Ofrecer horarios para cita o demo" },
  { value: "send_info", label: "Enviar información y seguir" },
  { value: "confirm_attendance", label: "Confirmar asistencia" },
  { value: "handoff_human", label: "Pasar a un asesor humano" },
  { value: "opt_out", label: "No volver a escribirle" },
];

const EXCLUSION_LABELS: Record<string, string> = {
  opted_out: "Pidieron no recibir más mensajes",
  frecuencia_marketing: "Recibieron publicidad hace menos de 7 días",
  en_otra_campana_activa: "Ya están en otra campaña activa",
  telefono_fijo: "Número fijo (no tiene WhatsApp)",
  telefono_invalido: "Número inválido",
  duplicado_en_campana: "Repetidos",
  no_encontrado: "Contacto no encontrado",
};

const PERCENT_PRESETS = [5, 10, 20, 30, 50, 100];
const HOUR_MIN = 8;
const HOUR_MAX = 18;
const DAY_LABELS = [
  { day: 1, label: "Lun" },
  { day: 2, label: "Mar" },
  { day: 3, label: "Mié" },
  { day: 4, label: "Jue" },
  { day: 5, label: "Vie" },
  { day: 6, label: "Sáb" },
];

function hourLabel(h: number): string {
  if (h === 12) return "12:00 m.";
  return h < 12 ? `${h}:00 a. m.` : `${h - 12}:00 p. m.`;
}

function toHHMM(h: number): string {
  return `${String(h).padStart(2, "0")}:00`;
}

/** Fecha de mañana en Bogotá (YYYY-MM-DD) para el selector de programación. */
function tomorrowBogota(): string {
  const now = new Date(Date.now() - 5 * 60 * 60 * 1000);
  now.setUTCDate(now.getUTCDate() + 1);
  return now.toISOString().slice(0, 10);
}

function formatStart(dateStr: string, hour: number): string {
  const d = new Date(`${dateStr}T${toHHMM(hour)}:00-05:00`);
  return d.toLocaleString("es-CO", {
    timeZone: "America/Bogota",
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function CampaignWizardModal({
  brands,
  templates,
  contactFields,
  portfolioLimit,
  priceUsd,
  usdCopRate,
  initialAudience,
  onClose,
  onCreated,
}: CampaignWizardModalProps) {
  const initialBrand =
    (initialAudience?.brandKey && brands.find((b) => b.key === initialAudience.brandKey)) ||
    brands[0];

  const [step, setStep] = useState<Step>(1);
  const [openedAtMs] = useState(() => Date.now());

  // 1 · Marca y nombre
  const [name, setName] = useState("");
  const [brandId, setBrandId] = useState(initialBrand?.id || "");
  const [objective, setObjective] = useState<"appointment" | "event_rsvp" | "qualify" | "info">(
    "appointment"
  );

  // 2 · Contactos
  const [audienceMode, setAudienceMode] = useState<"ids" | "filter">(
    initialAudience?.mode || "filter"
  );
  const [selectedContactIds] = useState<string[]>(initialAudience?.contactIds || []);
  const [onlyNeverContacted, setOnlyNeverContacted] = useState(false);
  const [cityFilter, setCityFilter] = useState(initialAudience?.filters?.city || "");
  const [precheck, setPrecheck] = useState<PrecheckResult | null>(null);
  const [sampleContact, setSampleContact] = useState<Record<string, unknown> | null>(null);

  // 3 · Mensaje
  // Plantillas en orden: la 1 sale el primer día, la 2 el siguiente día de envío, etc.
  const [templateIds, setTemplateIds] = useState<string[]>([]);
  const [previewId, setPreviewId] = useState("");
  const templateId = templateIds[0] || "";
  const [varMapping, setVarMapping] = useState<Record<string, { field: string; fallback: string }>>(
    {}
  );
  const [buttonActions, setButtonActions] = useState<Record<string, string>>({});

  // 4 · Envío
  const [percent, setPercent] = useState(10);
  const [startMode, setStartMode] = useState<"now" | "scheduled">("now");
  const [startDate, setStartDate] = useState(tomorrowBogota());
  const [startHour, setStartHour] = useState(8);
  const [fromHour, setFromHour] = useState(8);
  const [toHour, setToHour] = useState(16);
  const [sendDays, setSendDays] = useState<number[]>([1, 2, 3, 4, 5, 6]);
  const [optoutAutopause, setOptoutAutopause] = useState(false);
  const [allowSeries, setAllowSeries] = useState(false);
  const [agentMode, setAgentMode] = useState<"auto" | "suggest" | "off">("auto");
  const [followupEnabled, setFollowupEnabled] = useState(false);
  const [followupTemplateId, setFollowupTemplateId] = useState("");
  const [followupWaitDays, setFollowupWaitDays] = useState(4);
  const [followupTarget, setFollowupTarget] = useState<"no_replied" | "read_no_replied">(
    "no_replied"
  );

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedBrand = brands.find((b) => b.id === brandId) || brands[0];
  const approvedTemplates = useMemo(
    () => templates.filter((t) => t.brand_id === brandId && t.status === "APPROVED"),
    [templates, brandId]
  );
  const selectedTemplates = useMemo(
    () =>
      templateIds
        .map((id) => approvedTemplates.find((t) => t.id === id))
        .filter((t): t is TemplateRecord => Boolean(t)),
    [templateIds, approvedTemplates]
  );
  const isSequence = selectedTemplates.length > 1;
  const selectedTemplate =
    approvedTemplates.find((t) => t.id === previewId && templateIds.includes(t.id)) || selectedTemplates[0] || null;
  const quickReplyButtons = useMemo(() => {
    const seen = new Set<string>();
    return selectedTemplates
      .flatMap((t) => t.buttons || [])
      .filter((b) => b.type === "QUICK_REPLY" && !seen.has(b.text) && seen.add(b.text) !== undefined);
  }, [selectedTemplates]);
  const mergedVariables = useMemo(() => {
    const seen = new Set<string>();
    return selectedTemplates
      .flatMap((t) => t.variables || [])
      .filter((v) => !seen.has(v.name) && seen.add(v.name) !== undefined);
  }, [selectedTemplates]);

  const audiencePayload = useMemo(() => {
    if (audienceMode === "ids") {
      return { mode: "ids" as const, contactIds: selectedContactIds };
    }
    return {
      mode: "filter" as const,
      filters: {
        ...(initialAudience?.filters || {}),
        brandKeys: selectedBrand ? [selectedBrand.key] : undefined,
        neverContacted: onlyNeverContacted || undefined,
        city: cityFilter || undefined,
      },
    };
  }, [audienceMode, selectedContactIds, initialAudience, selectedBrand, onlyNeverContacted, cityFilter]);

  async function runPrecheck() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/campaigns/precheck", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...audiencePayload,
          template_id: templateId || undefined,
          allow_series: allowSeries || templateIds.length > 1 || undefined,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        precheck?: PrecheckResult;
        sampleContact?: Record<string, unknown> | null;
        error?: string;
      };
      if (!res.ok || !data.precheck) {
        setError(data.error || "No se pudo calcular la audiencia.");
        return;
      }
      setPrecheck(data.precheck);
      setSampleContact(data.sampleContact || null);
    } finally {
      setLoading(false);
    }
  }

  // Recontar automáticamente cuando cambian los filtros de audiencia (con una pequeña espera al escribir).
  const precheckRef = useRef(runPrecheck);
  useEffect(() => {
    precheckRef.current = runPrecheck;
  });
  useEffect(() => {
    if (step !== 2) return;
    const t = setTimeout(() => void precheckRef.current(), 400);
    return () => clearTimeout(t);
  }, [audiencePayload, step, allowSeries]);

  /** Marca o desmarca una plantilla. El orden en que se marcan es el orden de envío (un día cada una). */
  function toggleTemplate(tpl: TemplateRecord) {
    const isSelected = templateIds.includes(tpl.id);
    const next = isSelected ? templateIds.filter((id) => id !== tpl.id) : [...templateIds, tpl.id];
    setTemplateIds(next);
    setPreviewId(isSelected ? next[0] || "" : tpl.id);
    if (!isSelected && next.length > 1) setPercent(100);

    const chosen = next
      .map((id) => approvedTemplates.find((t) => t.id === id))
      .filter((t): t is TemplateRecord => Boolean(t));
    setVarMapping((prev) => {
      const map: Record<string, { field: string; fallback: string }> = {};
      for (const v of chosen.flatMap((t) => t.variables || [])) {
        map[v.name] = prev[v.name] || { field: v.field || "first_name", fallback: v.example || "hola" };
      }
      return map;
    });
    setButtonActions((prev) => {
      const actions: Record<string, string> = {};
      for (const b of chosen.flatMap((t) => t.buttons || [])) {
        if (b.type !== "QUICK_REPLY") continue;
        const lower = b.text.toLowerCase().trim();
        actions[b.text] = prev[b.text] || (lower === "no me interesa" ? "opt_out" : "continue_objective");
      }
      return actions;
    });
  }

  function moveTemplate(id: string, dir: -1 | 1) {
    setTemplateIds((prev) => {
      const i = prev.indexOf(id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= prev.length) return prev;
      const next = [...prev];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  }

  const sendableCount =
    precheck?.sendableIds.length ?? (audienceMode === "ids" ? selectedContactIds.length : 0);

  // Cupo real: el % elegido, limitado por el 80 % del límite de Meta (compartido entre marcas).
  const requestedPerDay = dailyLimitFromPercent(sendableCount, percent);
  const metaSafeCap = Math.max(1, Math.floor(portfolioLimit * 0.8));
  const perDay = Math.min(requestedPerDay, metaSafeCap);
  const firstDayPerDay = Math.min(perDay, 50);

  const startDateObj = useMemo(
    () =>
      startMode === "scheduled" && startDate
        ? new Date(`${startDate}T${toHHMM(startHour)}:00-05:00`)
        : new Date(openedAtMs),
    [startMode, startDate, startHour, openedAtMs]
  );

  const estimate = useMemo(
    () =>
      estimateCampaignCompletion({
        totalSendable: sendableCount,
        dailyLimit: perDay,
        sendDays,
        startDate: startDateObj,
        warmupEnabled: true,
        windowEnd: toHHMM(toHour),
      }),
    [sendableCount, perDay, sendDays, startDateObj, toHour]
  );

  const estimatedCost = formatEstimatedCost(
    sendableCount,
    priceUsd ?? undefined,
    usdCopRate ?? undefined
  );

  const sequenceDates = useMemo(
    () =>
      computeSequenceStarts({
        count: Math.max(1, selectedTemplates.length),
        firstStart: startMode === "scheduled" ? startDateObj : null,
        windowStart: toHHMM(fromHour),
        windowEnd: toHHMM(toHour),
        sendDays,
        isHoliday: isColombiaHoliday,
        now: new Date(openedAtMs),
      }),
    [selectedTemplates.length, startMode, startDateObj, fromHour, toHour, sendDays, openedAtMs]
  );
  const fmtDay = (d: Date | null) =>
    d
      ? d.toLocaleString("es-CO", { timeZone: "America/Bogota", weekday: "long", day: "numeric", month: "long" })
      : "apenas la lances";

  const scheduledInPast = startMode === "scheduled" && startDateObj.getTime() <= openedAtMs;
  const todayBogota = new Date(openedAtMs - 5 * 60 * 60 * 1000).toISOString().slice(0, 10);

  async function handleLaunch() {
    setError(null);
    if (fromHour >= toHour) {
      setError("La hora de fin del envío debe ser después de la hora de inicio.");
      return;
    }
    if (sendDays.length === 0) {
      setError("Elige al menos un día de envío.");
      return;
    }
    if (startMode === "scheduled" && (!startDate || startDateObj.getTime() <= Date.now())) {
      setError("La fecha programada debe ser en el futuro.");
      return;
    }
    if (followupEnabled && !followupTemplateId) {
      setError("Elige la plantilla del seguimiento o desactívalo.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          brand_id: brandId,
          objective,
          template_id: templateId,
          template_ids: templateIds,
          launch_mode: "running",
          audience: audiencePayload,
          schedule: {
            start_mode: startMode,
            start_at: startMode === "scheduled" ? startDateObj.toISOString() : null,
            porcentaje_diario: percent,
            mensajes_por_dia: perDay,
            window_start: toHHMM(fromHour),
            window_end: toHHMM(toHour),
            send_days: sendDays,
            speed: "soft",
            warmup_enabled: true,
            optout_autopause: optoutAutopause,
            allow_series: allowSeries,
          },
          button_actions: buttonActions,
          variable_mapping: varMapping,
          agent_mode: agentMode,
          followup: {
            enabled: followupEnabled,
            template_id: followupEnabled ? followupTemplateId || null : null,
            wait_days: followupWaitDays,
            target: followupTarget,
          },
        }),
      });
      const data = (await res.json()) as { ok?: boolean; id?: string; error?: string };
      if (!res.ok || !data.id) {
        setError(data.error || "No se pudo crear la campaña.");
        return;
      }
      onCreated(data.id);
      onClose();
    } finally {
      setLoading(false);
    }
  }

  function handleNext() {
    setError(null);
    if (step === 1) {
      if (!name.trim()) {
        setError("Escribe un nombre para la campaña.");
        return;
      }
      setStep(2);
      return;
    }
    if (step === 2) {
      if (sendableCount === 0) {
        setError("No hay contactos a los que se les pueda enviar. Revisa los filtros.");
        return;
      }
      setStep(3);
      return;
    }
    if (step === 3) {
      if (templateIds.length === 0) {
        setError("Elige una plantilla aprobada por Meta.");
        return;
      }
      setStep(4);
      void runPrecheck();
    }
  }

  const previewVars = useMemo(() => {
    if (!selectedTemplate) return [];
    return (selectedTemplate.variables || []).map((v) => {
      const mapped = varMapping[v.name];
      const fieldKey = mapped?.field || v.field;
      const sampleVal =
        sampleContact && fieldKey in sampleContact
          ? String(sampleContact[fieldKey] ?? "")
          : sampleContact &&
              typeof sampleContact.custom_fields === "object" &&
              sampleContact.custom_fields !== null
            ? String((sampleContact.custom_fields as Record<string, unknown>)[fieldKey] ?? "")
            : "";
      return { ...v, example: sampleVal.trim() || mapped?.fallback || v.example || "hola" };
    });
  }, [selectedTemplate, varMapping, sampleContact]);

  const daysText =
    sendDays.length === 6
      ? "de lunes a sábado"
      : sendDays.length === 5 && !sendDays.includes(6)
        ? "de lunes a viernes"
        : DAY_LABELS.filter((d) => sendDays.includes(d.day))
            .map((d) => d.label)
            .join(", ");

  const card = (active: boolean) =>
    `p-3 text-left text-[13px] rounded-[6px] border ${
      active ? "border-[#0A0A0A] bg-[#FAFAFA] text-[#0A0A0A]" : "border-[#E5E5E5] bg-white text-[#525252]"
    }`;
  const pill = (active: boolean) =>
    `h-9 px-3 text-[13px] font-medium rounded-[6px] border tabular-nums ${
      active ? "bg-[#0A0A0A] text-white border-[#0A0A0A]" : "bg-white text-[#525252] border-[#E5E5E5]"
    }`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Asistente para crear campaña"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
    >
      <div className="bg-white border border-[#E5E5E5] rounded-[6px] shadow-sm w-full max-w-4xl max-h-[92vh] flex flex-col">
        <div className="px-5 py-4 border-b border-[#E5E5E5] flex items-center justify-between">
          <div>
            <h3 className="text-[14px] font-semibold text-[#0A0A0A]">
              Nueva campaña · Paso {step} de 4 · {STEP_TITLES[step].title}
            </h3>
            <p className="text-[12px] text-[#525252] mt-0.5">{STEP_TITLES[step].hint}</p>
            <div className="flex gap-1 mt-2" aria-hidden="true">
              {([1, 2, 3, 4] as Step[]).map((s) => (
                <span
                  key={s}
                  className={`h-1 w-10 rounded-full ${s <= step ? "bg-[#0A0A0A]" : "bg-[#E5E5E5]"}`}
                />
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar asistente de campaña"
            className="p-1.5 text-[#525252] hover:text-[#0A0A0A] border border-[#E5E5E5] rounded-[6px]"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && (
            <div
              role="alert"
              className="p-3 rounded-[6px] bg-[#B91C1C]/5 border border-[#B91C1C]/20 text-[13px] text-[#B91C1C]"
            >
              {error}
            </div>
          )}

          {/* PASO 1 · Marca y nombre */}
          {step === 1 && (
            <div className="max-w-xl space-y-4">
              <div>
                <label htmlFor="camp_name" className="block text-[12px] font-medium text-[#525252] mb-1">
                  Nombre de la campaña
                </label>
                <input
                  id="camp_name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ej. LECTA · Colegios privados diciembre"
                  className="w-full h-9 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px]"
                />
              </div>
              <div>
                <span className="block text-[12px] font-medium text-[#525252] mb-1.5">Marca</span>
                <div className="grid grid-cols-3 gap-2">
                  {brands.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => {
                        setBrandId(b.id);
                        setTemplateIds([]);
                        setPrecheck(null);
                      }}
                      className={`py-2 px-3 text-[13px] font-medium rounded-[6px] border ${
                        brandId === b.id
                          ? "border-[#0A0A0A] bg-[#0A0A0A] text-white"
                          : "border-[#E5E5E5] bg-white text-[#525252]"
                      }`}
                    >
                      {b.name}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <span className="block text-[12px] font-medium text-[#525252] mb-1.5">
                  ¿Qué buscas con la campaña?
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: "appointment", label: "Agendar cita o demo" },
                      { id: "event_rsvp", label: "Confirmar asistencia a un evento" },
                      { id: "qualify", label: "Saber quién está interesado" },
                      { id: "info", label: "Solo informar" },
                    ] as const
                  ).map((o) => (
                    <button key={o.id} type="button" onClick={() => setObjective(o.id)} className={card(objective === o.id)}>
                      {o.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* PASO 2 · Contactos */}
          {step === 2 && (
            <div className="space-y-4 max-w-2xl">
              {selectedContactIds.length > 0 && (
                <div className="grid grid-cols-2 gap-2 max-w-md">
                  <button type="button" onClick={() => setAudienceMode("filter")} className={pill(audienceMode === "filter")}>
                    Todos los de {selectedBrand?.name}
                  </button>
                  <button type="button" onClick={() => setAudienceMode("ids")} className={pill(audienceMode === "ids")}>
                    Los que seleccioné ({selectedContactIds.length})
                  </button>
                </div>
              )}

              {audienceMode === "filter" && (
                <div className="p-4 border border-[#E5E5E5] rounded-[6px] bg-[#FAFAFA] space-y-3">
                  <div className="text-[13px] text-[#0A0A0A]">
                    Contactos con la etiqueta <strong>{selectedBrand?.name}</strong>
                    {initialAudience?.filters?.customFieldKey && initialAudience.filters.customFieldValue && (
                      <>
                        {" "}y <strong>{initialAudience.filters.customFieldKey} = {initialAudience.filters.customFieldValue}</strong>
                      </>
                    )}
                    {initialAudience?.filters?.search && (
                      <>
                        {" "}que coinciden con <strong>&quot;{initialAudience.filters.search}&quot;</strong>
                      </>
                    )}
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <input
                      type="text"
                      placeholder="Solo de una ciudad (opcional)"
                      value={cityFilter}
                      onChange={(e) => setCityFilter(e.target.value)}
                      className="h-9 px-3 text-[13px] bg-white border border-[#E5E5E5] rounded-[6px]"
                    />
                    <label className="inline-flex items-center gap-2 text-[13px] text-[#0A0A0A]">
                      <input
                        type="checkbox"
                        checked={onlyNeverContacted}
                        onChange={(e) => setOnlyNeverContacted(e.target.checked)}
                        className="accent-[#0A0A0A]"
                      />
                      <span>Solo a quienes nunca les hemos escrito</span>
                    </label>
                  </div>
                  <button
                    type="button"
                    onClick={() => void runPrecheck()}
                    className="h-8 px-3 text-[12px] font-medium text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded-[6px]"
                  >
                    {loading ? "Contando..." : "Actualizar conteo"}
                  </button>
                </div>
              )}

              <label className="flex items-start justify-between gap-3 p-3 border border-[#E5E5E5] rounded-[6px] bg-white cursor-pointer">
                <div>
                  <div className="text-[13px] font-medium text-[#0A0A0A]">Es parte de una serie</div>
                  <div className="text-[12px] text-[#525252]">
                    Márcalo si este público recibe varias campañas seguidas (ej. un patrocinador por día). Así no
                    se excluye a quien recibió publicidad esta semana ni a quien está en otra campaña.
                  </div>
                </div>
                <input
                  type="checkbox"
                  aria-label="Es parte de una serie"
                  checked={allowSeries}
                  onChange={(e) => setAllowSeries(e.target.checked)}
                  className="accent-[#0A0A0A] mt-1"
                />
              </label>

              {precheck && (
                <div className="p-4 border border-[#E5E5E5] rounded-[6px] bg-white space-y-2">
                  <div className="text-[14px] font-semibold text-[#0A0A0A] tabular-nums">
                    {precheck.sendableIds.length} contactos recibirán el mensaje
                  </div>
                  {precheck.excluded.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[12px] text-[#525252] tabular-nums">
                        {precheck.excluded.length} quedan por fuera automáticamente:
                      </div>
                      {Object.entries(precheck.countsByReason).map(([reason, cnt]) => (
                        <div key={reason} className="flex justify-between text-[12px] text-[#525252] max-w-md">
                          <span>{EXCLUSION_LABELS[reason] || reason}</span>
                          <span className="tabular-nums font-medium text-[#0A0A0A]">{cnt}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* PASO 3 · Mensaje */}
          {step === 3 && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-7 space-y-4">
                <div>
                  <span className="block text-[12px] font-medium text-[#525252] mb-1.5">
                    Plantillas aprobadas de {selectedBrand?.name}
                  </span>
                  {approvedTemplates.length === 0 ? (
                    <div className="p-4 border border-[#B45309]/20 bg-[#B45309]/5 rounded-[6px] text-[13px] text-[#B45309]">
                      {selectedBrand?.name} todavía no tiene plantillas aprobadas por Meta. Créala en la
                      pestaña Plantillas y espera la aprobación.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-[12px] text-[#525252]">
                        Marca una o varias. Si marcas varias, se envía <strong>una por día</strong> al mismo público, en el
                        orden en que las marques. Toca otra vez para quitarla.
                      </p>
                      {approvedTemplates.map((tpl) => {
                        const order = templateIds.indexOf(tpl.id);
                        const isSel = order >= 0;
                        return (
                          <div key={tpl.id} className={`flex items-stretch gap-2 ${card(isSel)} p-0`}>
                            <button
                              type="button"
                              role="checkbox"
                              aria-checked={isSel}
                              aria-label={`Plantilla ${tpl.name}`}
                              onClick={() => toggleTemplate(tpl)}
                              className="flex-1 flex items-start gap-2.5 p-3 text-left"
                            >
                              <span
                                className={`mt-0.5 shrink-0 h-5 min-w-5 px-1 rounded-[4px] border text-[11px] font-semibold flex items-center justify-center tabular-nums ${
                                  isSel ? "bg-[#0A0A0A] border-[#0A0A0A] text-white" : "border-[#D4D4D4] text-transparent"
                                }`}
                              >
                                {isSel ? (isSequence ? order + 1 : "✓") : "·"}
                              </span>
                              <span className="min-w-0">
                                <span className="block text-[13px] font-semibold text-[#0A0A0A]">
                                  {tpl.name}
                                  {isSel && isSequence && (
                                    <span className="ml-2 text-[11px] font-medium text-[#525252]">Día {order + 1}</span>
                                  )}
                                </span>
                                <span className="block text-[12px] text-[#525252] mt-0.5 line-clamp-2">{tpl.body}</span>
                              </span>
                            </button>
                            {isSel && isSequence && (
                              <div className="flex flex-col justify-center gap-1 pr-2">
                                <button
                                  type="button"
                                  aria-label={`Subir ${tpl.name}`}
                                  disabled={order === 0}
                                  onClick={() => moveTemplate(tpl.id, -1)}
                                  className="h-6 w-6 text-[12px] border border-[#E5E5E5] rounded-[4px] bg-white disabled:opacity-30"
                                >
                                  ↑
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Bajar ${tpl.name}`}
                                  disabled={order === templateIds.length - 1}
                                  onClick={() => moveTemplate(tpl.id, 1)}
                                  className="h-6 w-6 text-[12px] border border-[#E5E5E5] rounded-[4px] bg-white disabled:opacity-30"
                                >
                                  ↓
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {mergedVariables.length > 0 && (
                  <div className="p-3 bg-[#FAFAFA] border border-[#E5E5E5] rounded-[6px] space-y-2.5">
                    <div className="text-[12px] font-semibold text-[#0A0A0A]">
                      Datos que se llenan en el mensaje
                    </div>
                    {mergedVariables.map((v) => (
                      <div key={v.name} className="grid grid-cols-3 gap-2 items-center">
                        <span className="text-[12px] text-[#0A0A0A] font-medium">{`{{${v.name}}}`}</span>
                        <select
                          value={varMapping[v.name]?.field || v.field || "first_name"}
                          onChange={(e) =>
                            setVarMapping((prev) => ({
                              ...prev,
                              [v.name]: { field: e.target.value, fallback: prev[v.name]?.fallback || "hola" },
                            }))
                          }
                          className="h-8 px-2 text-[12px] bg-white border border-[#E5E5E5] rounded-[4px]"
                        >
                          <option value="first_name">Nombre</option>
                          <option value="company">Empresa / colegio</option>
                          <option value="city">Ciudad</option>
                          <option value="role">Cargo</option>
                          {contactFields.map((cf) => (
                            <option key={cf.key} value={cf.key}>
                              {cf.label}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          placeholder="Si falta el dato (ej. hola)"
                          value={varMapping[v.name]?.fallback ?? ""}
                          onChange={(e) =>
                            setVarMapping((prev) => ({
                              ...prev,
                              [v.name]: {
                                field: prev[v.name]?.field || v.field || "first_name",
                                fallback: e.target.value,
                              },
                            }))
                          }
                          className="h-8 px-2 text-[12px] bg-white border border-[#E5E5E5] rounded-[4px]"
                        />
                      </div>
                    ))}
                  </div>
                )}

                {quickReplyButtons.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-[12px] font-semibold text-[#0A0A0A]">
                      Cuando oprimen un botón
                    </div>
                    {quickReplyButtons.map((btn) => {
                      const isOptOut = btn.text.trim().toLowerCase() === "no me interesa";
                      return (
                        <div
                          key={btn.text}
                          className="flex flex-wrap items-center justify-between gap-3 p-2.5 border border-[#E5E5E5] rounded-[6px] bg-[#FAFAFA]"
                        >
                          <span className="text-[13px] font-medium text-[#0A0A0A]">&quot;{btn.text}&quot;</span>
                          <select
                            disabled={isOptOut}
                            value={isOptOut ? "opt_out" : buttonActions[btn.text] || "continue_objective"}
                            onChange={(e) => setButtonActions((prev) => ({ ...prev, [btn.text]: e.target.value }))}
                            className="h-8 px-2.5 text-[12px] bg-white border border-[#E5E5E5] rounded-[6px] disabled:opacity-60"
                          >
                            {BUTTON_ACTION_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="lg:col-span-5">
                {selectedTemplate ? (
                  <TemplatePhonePreview
                    header={selectedTemplate.header}
                    body={selectedTemplate.body}
                    footer={selectedTemplate.footer}
                    buttons={selectedTemplate.buttons}
                    variables={previewVars}
                  />
                ) : (
                  <div className="p-6 border border-[#E5E5E5] rounded-[6px] bg-[#FAFAFA] text-center text-[12px] text-[#525252]">
                    Elige una plantilla para ver cómo le llega al contacto.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* PASO 4 · Envío */}
          {step === 4 && (
            <div className="space-y-5 max-w-2xl">
              <div>
                <label htmlFor="camp_percent" className="block text-[13px] font-semibold text-[#0A0A0A] mb-1">
                  ¿A qué porcentaje de los contactos le escribimos cada día?
                </label>
                <div className="flex items-center gap-3">
                  <input
                    id="camp_percent"
                    type="range"
                    min={1}
                    max={100}
                    step={1}
                    value={percent}
                    onChange={(e) => setPercent(Number(e.target.value))}
                    className="flex-1 accent-[#0A0A0A]"
                  />
                  <span className="w-14 text-right text-[16px] font-semibold text-[#0A0A0A] tabular-nums">
                    {percent} %
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {PERCENT_PRESETS.map((p) => (
                    <button key={p} type="button" onClick={() => setPercent(p)} className={`${pill(percent === p)} h-8`}>
                      {p} %
                    </button>
                  ))}
                </div>
                <p className="text-[12px] text-[#525252] mt-2 tabular-nums">
                  {percent} % de {sendableCount} contactos = <strong className="text-[#0A0A0A]">{perDay} mensajes por día</strong>
                  {requestedPerDay > metaSafeCap &&
                    ` (Meta permite máximo ${metaSafeCap} por día entre las tres marcas)`}
                  .{firstDayPerDay < perDay && ` El primer día salen máximo ${firstDayPerDay} para calentar el número.`}
                </p>
              </div>

              <div>
                <span className="block text-[13px] font-semibold text-[#0A0A0A] mb-1.5">¿Cuándo empieza?</span>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => setStartMode("now")} className={card(startMode === "now")}>
                    <div className="font-medium">Apenas la lance</div>
                    <div className="text-[12px] text-[#525252]">Empieza hoy si estamos dentro del horario; si no, mañana a primera hora.</div>
                  </button>
                  <button type="button" onClick={() => setStartMode("scheduled")} className={card(startMode === "scheduled")}>
                    <div className="font-medium">Programar un día</div>
                    <div className="text-[12px] text-[#525252]">Queda lista y arranca sola en la fecha y hora que elijas.</div>
                  </button>
                </div>
                {startMode === "scheduled" && (
                  <div className="flex flex-wrap items-center gap-2 mt-2">
                    <input
                      type="date"
                      aria-label="Fecha de inicio"
                      value={startDate}
                      min={todayBogota}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="h-9 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px]"
                    />
                    <select
                      aria-label="Hora de inicio"
                      value={startHour}
                      onChange={(e) => setStartHour(Number(e.target.value))}
                      className="h-9 px-2.5 text-[13px] bg-white border border-[#E5E5E5] rounded-[6px]"
                    >
                      {Array.from({ length: HOUR_MAX - HOUR_MIN }, (_, i) => HOUR_MIN + i).map((h) => (
                        <option key={h} value={h}>
                          {hourLabel(h)}
                        </option>
                      ))}
                    </select>
                    {scheduledInPast && (
                      <span className="text-[12px] text-[#B91C1C]">Esa fecha ya pasó.</span>
                    )}
                  </div>
                )}
              </div>

              <div>
                <span className="block text-[13px] font-semibold text-[#0A0A0A] mb-1.5">Horario de envío</span>
                <div className="flex flex-wrap items-center gap-2 text-[13px] text-[#525252]">
                  <span>De</span>
                  <select
                    aria-label="Hora de inicio del envío"
                    value={fromHour}
                    onChange={(e) => setFromHour(Number(e.target.value))}
                    className="h-9 px-2.5 text-[13px] bg-white border border-[#E5E5E5] rounded-[6px]"
                  >
                    {Array.from({ length: HOUR_MAX - HOUR_MIN }, (_, i) => HOUR_MIN + i).map((h) => (
                      <option key={h} value={h}>
                        {hourLabel(h)}
                      </option>
                    ))}
                  </select>
                  <span>a</span>
                  <select
                    aria-label="Hora de fin del envío"
                    value={toHour}
                    onChange={(e) => setToHour(Number(e.target.value))}
                    className="h-9 px-2.5 text-[13px] bg-white border border-[#E5E5E5] rounded-[6px]"
                  >
                    {Array.from({ length: HOUR_MAX - HOUR_MIN }, (_, i) => HOUR_MIN + 1 + i).map((h) => (
                      <option key={h} value={h}>
                        {hourLabel(h)}
                      </option>
                    ))}
                  </select>
                  <span>(hora Colombia). Nunca envía en festivos.</span>
                </div>
              </div>

              <details className="border border-[#E5E5E5] rounded-[6px] bg-[#FAFAFA] group">
                <summary className="flex items-center justify-between px-3 py-2.5 cursor-pointer select-none text-[13px] font-medium text-[#0A0A0A]">
                  Opciones avanzadas (no hace falta tocarlas)
                  <ChevronDown size={16} strokeWidth={1.5} className="group-open:rotate-180 transition-transform" />
                </summary>
                <div className="px-3 pb-3 space-y-4 border-t border-[#E5E5E5] pt-3">
                  <div>
                    <span className="block text-[12px] font-medium text-[#525252] mb-1.5">Días de envío</span>
                    <div className="flex flex-wrap gap-1.5">
                      {DAY_LABELS.map((d) => {
                        const active = sendDays.includes(d.day);
                        return (
                          <button
                            key={d.day}
                            type="button"
                            onClick={() =>
                              setSendDays((prev) =>
                                active ? prev.filter((x) => x !== d.day) : [...prev, d.day].sort()
                              )
                            }
                            className={`${pill(active)} h-8`}
                          >
                            {d.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <span className="block text-[12px] font-medium text-[#525252] mb-1.5">
                      ¿Quién responde los mensajes?
                    </span>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { id: "auto", label: "El agente (recomendado)" },
                          { id: "suggest", label: "El agente sugiere, tú envías" },
                          { id: "off", label: "Solo el equipo" },
                        ] as const
                      ).map((m) => (
                        <button key={m.id} type="button" onClick={() => setAgentMode(m.id)} className={`${pill(agentMode === m.id)} h-auto py-2 text-[12px]`}>
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="flex items-center justify-between gap-3 cursor-pointer">
                    <div>
                      <div className="text-[13px] font-medium text-[#0A0A0A]">Pausar si muchos dicen &quot;No me interesa&quot;</div>
                      <div className="text-[12px] text-[#525252]">
                        Pausa si más del 3 % lo oprime, contando desde 50 entregados.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={optoutAutopause}
                      onChange={(e) => setOptoutAutopause(e.target.checked)}
                      className="accent-[#0A0A0A]"
                    />
                  </label>

                  <div className="space-y-2">
                    <label className="flex items-center justify-between gap-3 cursor-pointer">
                      <div>
                        <div className="text-[13px] font-medium text-[#0A0A0A]">Mensaje de seguimiento</div>
                        <div className="text-[12px] text-[#525252]">
                          Una segunda plantilla, solo a quienes no respondieron.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={followupEnabled}
                        onChange={(e) => setFollowupEnabled(e.target.checked)}
                        className="accent-[#0A0A0A]"
                      />
                    </label>
                    {followupEnabled && (
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                        <select
                          aria-label="Plantilla de seguimiento"
                          value={followupTemplateId}
                          onChange={(e) => setFollowupTemplateId(e.target.value)}
                          className="h-9 px-2 text-[12px] bg-white border border-[#E5E5E5] rounded-[6px]"
                        >
                          <option value="">Elige la plantilla...</option>
                          {approvedTemplates.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                        <label className="flex items-center gap-2 text-[12px] text-[#525252]">
                          A los
                          <input
                            type="number"
                            min={1}
                            max={30}
                            value={followupWaitDays}
                            onChange={(e) => setFollowupWaitDays(Number(e.target.value) || 4)}
                            className="w-14 h-9 px-2 text-[12px] bg-white border border-[#E5E5E5] rounded-[6px] tabular-nums"
                          />
                          días
                        </label>
                        <select
                          aria-label="A quién se envía el seguimiento"
                          value={followupTarget}
                          onChange={(e) => setFollowupTarget(e.target.value as "no_replied" | "read_no_replied")}
                          className="h-9 px-2 text-[12px] bg-white border border-[#E5E5E5] rounded-[6px]"
                        >
                          <option value="no_replied">No respondieron</option>
                          <option value="read_no_replied">Leyeron y no respondieron</option>
                        </select>
                      </div>
                    )}
                  </div>
                </div>
              </details>

              <div className="p-4 border border-[#0A0A0A] rounded-[6px] bg-white text-[13px] text-[#0A0A0A] space-y-1.5" data-testid="campaign-summary">
                <div className="font-semibold">Resumen</div>
                <p className="tabular-nums">
                  Se escribirá a <strong>{sendableCount}</strong> contactos de {selectedBrand?.name}, unos{" "}
                  <strong>{perDay} por día</strong>, {daysText}, de {hourLabel(fromHour)} a {hourLabel(toHour).replace(/\.$/, "")}.
                </p>
                <p>
                  Empieza:{" "}
                  <strong>
                    {startMode === "now" ? "apenas la lances (dentro del horario)" : formatStart(startDate, startHour)}
                  </strong>
                  {isSequence ? (
                    <>
                      . Último mensaje de la serie: <strong>{fmtDay(sequenceDates[sequenceDates.length - 1])}</strong>.
                    </>
                  ) : (
                    <>
                      . Termina aprox. el <strong>{estimate.estimatedEndFormatted}</strong> ({estimate.businessDays}{" "}
                      {estimate.businessDays === 1 ? "día" : "días"} de envío).
                    </>
                  )}
                </p>
                {isSequence && (
                  <div className="pt-1" data-testid="sequence-plan">
                    <div className="font-medium">Serie de {selectedTemplates.length} mensajes, uno por día:</div>
                    <ol className="mt-1 space-y-0.5 text-[12px]">
                      {selectedTemplates.map((t, i) => (
                        <li key={t.id}>
                          <span className="tabular-nums">Día {i + 1}</span> · {fmtDay(sequenceDates[i])} ·{" "}
                          <strong>{t.name}</strong>
                        </li>
                      ))}
                    </ol>
                    {percent < 100 && (
                      <p className="text-[12px] text-[#B45309] mt-1">
                        Con menos de 100 % cada mensaje tarda varios días y se cruzan entre sí. Para una serie usa 100 %.
                      </p>
                    )}
                    <p className="text-[12px] text-[#525252] mt-1">
                      Cada día queda como un envío aparte en la lista, para ver sus resultados por separado. Quien
                      oprima &quot;No me interesa&quot; no recibe los siguientes.
                    </p>
                  </div>
                )}
                {estimatedCost && <p className="text-[12px] text-[#525252]">Costo estimado en Meta: {estimatedCost}</p>}
                <p className="text-[12px] text-[#525252] flex items-start gap-1.5">
                  <AlertCircle size={14} strokeWidth={1.5} className="shrink-0 mt-0.5" />
                  Si Meta frena los envíos por un problema de la cuenta (pago, bloqueo), la campaña se pausa sola
                  con el motivo, y nadie pierde su turno. Los números sin WhatsApp solo quedan marcados.
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-[#E5E5E5] bg-[#FAFAFA] flex items-center justify-between">
          <div>
            {step > 1 && (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setStep((s) => (s > 1 ? ((s - 1) as Step) : s));
                }}
                className="px-3 py-1.5 text-[13px] font-medium text-[#525252] bg-white border border-[#E5E5E5] rounded-[6px]"
              >
                Atrás
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-[13px] font-medium text-[#525252] bg-white border border-[#E5E5E5] rounded-[6px]"
            >
              Cancelar
            </button>
            {step < 4 ? (
              <button
                type="button"
                onClick={handleNext}
                disabled={loading && step === 2}
                className="px-3 py-1.5 text-[13px] font-medium text-white bg-[#0A0A0A] rounded-[6px] disabled:opacity-40"
              >
                Siguiente
              </button>
            ) : (
              <button
                type="button"
                disabled={loading || sendableCount === 0}
                onClick={() => void handleLaunch()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium text-white bg-[#0A0A0A] rounded-[6px] disabled:opacity-40"
              >
                {startMode === "scheduled" ? (
                  <CalendarClock size={16} strokeWidth={1.5} />
                ) : (
                  <Rocket size={16} strokeWidth={1.5} />
                )}
                <span>
                  {loading
                    ? "Guardando..."
                    : isSequence
                      ? `Programar serie de ${selectedTemplates.length}`
                      : startMode === "scheduled"
                        ? "Programar campaña"
                        : "Lanzar campaña"}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
