"use client";

import { useState, useMemo } from "react";
import { X, Check, AlertCircle, Rocket, CalendarClock } from "lucide-react";
import type { BrandKey } from "@/components/ui/BrandBadge";
import type { TemplateRecord } from "@/components/dashboard/plantillas/TemplateBuilderModal";
import { TemplatePhonePreview } from "@/components/dashboard/plantillas/TemplatePhonePreview";
import { estimateCampaignCompletion, type PrecheckResult } from "@/lib/campaigns/schedule";
import { formatEstimatedCost } from "@/lib/utils/format-colombia";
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

const BUTTON_ACTION_OPTIONS = [
  { value: "continue_objective", label: "Que el agente continúe con el objetivo" },
  { value: "offer_slots", label: "Ofrecer horarios (lista de WhatsApp)" },
  { value: "send_info", label: "Enviar información y seguir" },
  { value: "confirm_attendance", label: "Confirmar asistencia" },
  { value: "handoff_human", label: "Pasar a un asesor humano" },
  { value: "opt_out", label: "Dar de baja" },
];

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

  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5 | 6>(1);

  // Paso 1 · Datos
  const [name, setName] = useState("");
  const [brandId, setBrandId] = useState(initialBrand?.id || "");
  const [objective, setObjective] = useState<"appointment" | "event_rsvp" | "qualify" | "info">(
    "appointment"
  );

  // Paso 2 · Audiencia
  const [audienceMode, setAudienceMode] = useState<"ids" | "filter">(
    initialAudience?.mode || "filter"
  );
  const [selectedContactIds] = useState<string[]>(initialAudience?.contactIds || []);
  const [onlyNeverContacted, setOnlyNeverContacted] = useState(false);
  const [cityFilter, setCityFilter] = useState(initialAudience?.filters?.city || "");
  const [precheck, setPrecheck] = useState<PrecheckResult | null>(null);
  const [sampleContact, setSampleContact] = useState<Record<string, unknown> | null>(null);

  // Paso 3 · Mensaje (solo APPROVED de esa marca)
  const [templateId, setTemplateId] = useState("");
  const [varMapping, setVarMapping] = useState<Record<string, { field: string; fallback: string }>>(
    {}
  );

  // Paso 4 · Ritmo y horario
  const [dailyRate, setDailyRate] = useState(100);
  const [startMode, setStartMode] = useState<"now" | "scheduled">("now");
  const [startAt, setStartAt] = useState("");
  const [windowStart, setWindowStart] = useState("08:00");
  const [windowEnd, setWindowEnd] = useState("18:00");
  const [sendDays, setSendDays] = useState<number[]>([1, 2, 3, 4, 5, 6]);
  const [speed, setSpeed] = useState<"soft" | "normal">("soft");
  const [warmupEnabled, setWarmupEnabled] = useState(true);
  const [optoutAutopause, setOptoutAutopause] = useState(false);

  // Paso 5 · Respuestas y seguimiento
  const [buttonActions, setButtonActions] = useState<Record<string, string>>({});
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
  const selectedTemplate = approvedTemplates.find((t) => t.id === templateId) || null;

  const quickReplyButtons = useMemo(
    () => (selectedTemplate?.buttons || []).filter((b) => b.type === "QUICK_REPLY"),
    [selectedTemplate]
  );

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
        body: JSON.stringify(audiencePayload),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        precheck?: PrecheckResult;
        sampleContact?: Record<string, unknown> | null;
        error?: string;
      };
      if (!res.ok || !data.precheck) {
        setError(data.error || "Error calculando audiencia.");
        return;
      }
      setPrecheck(data.precheck);
      setSampleContact(data.sampleContact || null);
    } finally {
      setLoading(false);
    }
  }

  function selectTemplate(tpl: TemplateRecord) {
    setTemplateId(tpl.id);
    const nextMap: Record<string, { field: string; fallback: string }> = {};
    for (const v of tpl.variables || []) {
      nextMap[v.name] = { field: v.field || "first_name", fallback: v.example || "hola" };
    }
    setVarMapping(nextMap);

    const nextActions: Record<string, string> = {};
    for (const b of tpl.buttons || []) {
      if (b.type === "QUICK_REPLY") {
        const lower = b.text.toLowerCase().trim();
        nextActions[b.text] =
          lower === "no me interesa" ? "opt_out" : "continue_objective";
      }
    }
    setButtonActions(nextActions);
  }

  const sendableCount = precheck?.sendableIds.length ?? (audienceMode === "ids" ? selectedContactIds.length : 0);

  const estimate = useMemo(() => {
    return estimateCampaignCompletion({
      totalSendable: sendableCount,
      dailyLimit: dailyRate,
      sendDays,
      startDate: startMode === "scheduled" && startAt ? new Date(startAt) : new Date(),
      warmupEnabled,
    });
  }, [sendableCount, dailyRate, sendDays, startMode, startAt, warmupEnabled]);

  const estimatedCost = formatEstimatedCost(
    sendableCount,
    priceUsd ?? undefined,
    usdCopRate ?? undefined
  );

  async function handleLaunch(mode: "scheduled" | "running") {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          brand_id: brandId,
          objective,
          template_id: templateId,
          launch_mode: mode,
          audience: audiencePayload,
          schedule: {
            start_mode: startMode,
            start_at: startMode === "scheduled" && startAt ? new Date(startAt).toISOString() : null,
            mensajes_por_dia: dailyRate,
            window_start: windowStart,
            window_end: windowEnd,
            send_days: sendDays,
            speed,
            warmup_enabled: warmupEnabled,
            optout_autopause: optoutAutopause,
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
        setError(data.error || "No se pudo lanzar la campaña.");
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
    if (step === 1 && !name.trim()) {
      setError("Ingresa un nombre para la campaña.");
      return;
    }
    if (step === 1) {
      setStep(2);
      void runPrecheck();
      return;
    }
    if (step === 3 && !templateId) {
      setError("Selecciona una plantilla aprobada por Meta.");
      return;
    }
    if (step === 5) {
      setStep(6);
      void runPrecheck();
      return;
    }
    if (step < 6) setStep((s) => (s + 1) as 1 | 2 | 3 | 4 | 5 | 6);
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
      return {
        ...v,
        example: sampleVal.trim() || mapped?.fallback || v.example || "hola",
      };
    });
  }, [selectedTemplate, varMapping, sampleContact]);

  const DAY_LABELS = [
    { day: 1, label: "Lun" },
    { day: 2, label: "Mar" },
    { day: 3, label: "Mié" },
    { day: 4, label: "Jue" },
    { day: 5, label: "Vie" },
    { day: 6, label: "Sáb" },
  ];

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
              Nueva campaña · Paso {step} de 6
            </h3>
            <p className="text-[12px] text-[#525252] mt-0.5">
              {step === 1 && "Datos generales: nombre, marca y objetivo."}
              {step === 2 && "Audiencia objetivo y pre-conteo."}
              {step === 3 && "Mensaje (solo plantillas aprobadas) y mapeo de variables."}
              {step === 4 && "Ritmo (mensajes por día), horario y calentamiento."}
              {step === 5 && "Acciones por botón, modo del agente y seguimiento."}
              {step === 6 && "Revisión final, pre-chequeo anti-bloqueo y lanzamiento."}
            </p>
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

          {/* PASO 1 */}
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
                  placeholder="Ej. Invitación evento 11DIEZ sábado"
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
                        setTemplateId("");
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
                <span className="block text-[12px] font-medium text-[#525252] mb-1.5">Objetivo</span>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: "appointment", label: "Agendar cita o demo" },
                      { id: "event_rsvp", label: "Confirmar asistencia a evento" },
                      { id: "qualify", label: "Calificar leads" },
                      { id: "info", label: "Informativa" },
                    ] as const
                  ).map((o) => (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => setObjective(o.id)}
                      className={`p-3 text-left text-[13px] font-medium rounded-[6px] border ${
                        objective === o.id
                          ? "border-[#0A0A0A] bg-[#FAFAFA] text-[#0A0A0A]"
                          : "border-[#E5E5E5] bg-white text-[#525252]"
                      }`}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* PASO 2 */}
          {step === 2 && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2 max-w-md">
                <button
                  type="button"
                  onClick={() => setAudienceMode("filter")}
                  className={`py-2 px-3 text-[13px] font-medium rounded-[6px] border ${
                    audienceMode === "filter"
                      ? "border-[#0A0A0A] bg-[#0A0A0A] text-white"
                      : "border-[#E5E5E5] text-[#525252]"
                  }`}
                >
                  Por etiqueta y filtros
                </button>
                <button
                  type="button"
                  disabled={selectedContactIds.length === 0}
                  onClick={() => setAudienceMode("ids")}
                  className={`py-2 px-3 text-[13px] font-medium rounded-[6px] border disabled:opacity-40 ${
                    audienceMode === "ids"
                      ? "border-[#0A0A0A] bg-[#0A0A0A] text-white"
                      : "border-[#E5E5E5] text-[#525252]"
                  }`}
                >
                  Selección traída ({selectedContactIds.length})
                </button>
              </div>

              {audienceMode === "filter" && (
                <div className="p-4 border border-[#E5E5E5] rounded-[6px] bg-[#FAFAFA] space-y-3">
                  <div className="text-[13px] text-[#0A0A0A]">
                    Etiqueta base: <strong>{selectedBrand?.name}</strong>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <input
                      type="text"
                      placeholder="Filtrar por ciudad (opcional)"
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
                      <span>Solo contactos nunca contactados</span>
                    </label>
                  </div>
                  <button
                    type="button"
                    onClick={() => void runPrecheck()}
                    className="h-8 px-3 text-[12px] font-medium text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded-[6px]"
                  >
                    {loading ? "Calculando..." : "Recalcular audiencia"}
                  </button>
                </div>
              )}

              {precheck && (
                <div className="p-4 border border-[#E5E5E5] rounded-[6px] bg-white flex items-center justify-between">
                  <div>
                    <div className="text-[13px] font-semibold text-[#0A0A0A] tabular-nums">
                      {precheck.sendableIds.length} contactos enviables de {precheck.totalCandidates}
                    </div>
                    <div className="text-[12px] text-[#525252] mt-0.5 tabular-nums">
                      {precheck.excluded.length} excluidos por reglas de seguridad (§6.2).
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* PASO 3 */}
          {step === 3 && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-7 space-y-4">
                <div>
                  <span className="block text-[12px] font-medium text-[#525252] mb-1.5">
                    Plantillas aprobadas de {selectedBrand?.name}
                  </span>
                  {approvedTemplates.length === 0 ? (
                    <div className="p-4 border border-[#B45309]/20 bg-[#B45309]/5 rounded-[6px] text-[13px] text-[#B45309]">
                      No hay plantillas con estado APPROVED para {selectedBrand?.name}. Envíala a
                      Meta desde la pestaña Plantillas primero.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {approvedTemplates.map((tpl) => (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => selectTemplate(tpl)}
                          className={`w-full p-3 text-left rounded-[6px] border ${
                            templateId === tpl.id
                              ? "border-[#0A0A0A] bg-[#FAFAFA]"
                              : "border-[#E5E5E5] bg-white"
                          }`}
                        >
                          <div className="text-[13px] font-semibold text-[#0A0A0A]">{tpl.name}</div>
                          <div className="text-[12px] text-[#525252] mt-0.5 line-clamp-2">
                            {tpl.body}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {selectedTemplate && (selectedTemplate.variables || []).length > 0 && (
                  <div className="p-3 bg-[#FAFAFA] border border-[#E5E5E5] rounded-[6px] space-y-2.5">
                    <div className="text-[12px] font-semibold text-[#0A0A0A]">
                      Mapeo de variables y valor de respaldo
                    </div>
                    {(selectedTemplate.variables || []).map((v) => (
                      <div key={v.name} className="grid grid-cols-3 gap-2 items-center">
                        <span className="text-[12px] text-[#0A0A0A] font-medium">{`{{${v.name}}}`}</span>
                        <select
                          value={varMapping[v.name]?.field || v.field || "first_name"}
                          onChange={(e) =>
                            setVarMapping((prev) => ({
                              ...prev,
                              [v.name]: {
                                field: e.target.value,
                                fallback: prev[v.name]?.fallback || "hola",
                              },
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
                          placeholder="Respaldo (ej. hola)"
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
                    Selecciona una plantilla para ver la vista previa con un contacto real.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* PASO 4 */}
          {step === 4 && (
            <div className="space-y-5 max-w-2xl">
              <div>
                <span className="block text-[12px] font-medium text-[#525252] mb-1.5">
                  Mensajes por día
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {[50, 100, 150, 200].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setDailyRate(val)}
                      className={`h-9 px-3 text-[13px] font-medium rounded-[6px] border tabular-nums ${
                        dailyRate === val
                          ? "bg-[#0A0A0A] text-white border-[#0A0A0A]"
                          : "bg-white text-[#525252] border-[#E5E5E5]"
                      }`}
                    >
                      {val}
                    </button>
                  ))}
                  <input
                    type="number"
                    min={1}
                    max={2000}
                    aria-label="Mensajes por día personalizado"
                    value={dailyRate}
                    onChange={(e) => setDailyRate(Math.max(1, Number(e.target.value) || 50))}
                    className="w-24 h-9 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px] tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[12px] text-[#525252] mb-1">Inicio</label>
                  <select
                    value={startMode}
                    onChange={(e) => setStartMode(e.target.value as "now" | "scheduled")}
                    className="w-full h-9 px-2.5 text-[13px] bg-white border border-[#E5E5E5] rounded-[6px]"
                  >
                    <option value="now">Inmediato (al lanzar)</option>
                    <option value="scheduled">Programar fecha y hora</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[12px] text-[#525252] mb-1">Ventana inicio (Bogotá)</label>
                  <input
                    type="time"
                    value={windowStart}
                    onChange={(e) => setWindowStart(e.target.value)}
                    className="w-full h-9 px-2.5 text-[13px] border border-[#E5E5E5] rounded-[6px]"
                  />
                </div>
                <div>
                  <label className="block text-[12px] text-[#525252] mb-1">Ventana fin (Bogotá)</label>
                  <input
                    type="time"
                    value={windowEnd}
                    onChange={(e) => setWindowEnd(e.target.value)}
                    className="w-full h-9 px-2.5 text-[13px] border border-[#E5E5E5] rounded-[6px]"
                  />
                </div>
              </div>

              {startMode === "scheduled" && (
                <div>
                  <label className="block text-[12px] text-[#525252] mb-1">Fecha y hora de inicio</label>
                  <input
                    type="datetime-local"
                    value={startAt}
                    onChange={(e) => setStartAt(e.target.value)}
                    className="h-9 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px]"
                  />
                </div>
              )}

              <div>
                <span className="block text-[12px] font-medium text-[#525252] mb-1.5">
                  Días permitidos (nunca envía en festivos de Colombia)
                </span>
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
                        className={`px-3 py-1.5 text-[12px] font-medium rounded-[6px] border ${
                          active
                            ? "bg-[#0A0A0A] text-white border-[#0A0A0A]"
                            : "bg-white text-[#525252] border-[#E5E5E5]"
                        }`}
                      >
                        {d.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <span className="block text-[12px] font-medium text-[#525252] mb-1.5">Velocidad</span>
                  <div className="grid grid-cols-2 border border-[#E5E5E5] rounded-[6px] overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setSpeed("soft")}
                      className={`py-2 text-[12px] font-medium ${
                        speed === "soft" ? "bg-[#0A0A0A] text-white" : "bg-white text-[#525252]"
                      }`}
                    >
                      Suave (20–40 s)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSpeed("normal")}
                      className={`py-2 text-[12px] font-medium ${
                        speed === "normal" ? "bg-[#0A0A0A] text-white" : "bg-white text-[#525252]"
                      }`}
                    >
                      Normal (5–15 s)
                    </button>
                  </div>
                </div>

                <label className="flex items-center justify-between p-3 border border-[#E5E5E5] rounded-[6px] bg-[#FAFAFA] cursor-pointer">
                  <div>
                    <div className="text-[13px] font-medium text-[#0A0A0A]">
                      Calentamiento automático
                    </div>
                    <div className="text-[12px] text-[#525252]">
                      Día 1 máx. 50 · Día 2 máx. 100 · luego ritmo configurado
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={warmupEnabled}
                    onChange={(e) => setWarmupEnabled(e.target.checked)}
                    className="accent-[#0A0A0A]"
                  />
                </label>

                <label className="flex items-center justify-between p-3 border border-[#E5E5E5] rounded-[6px] bg-[#FAFAFA] cursor-pointer">
                  <div>
                    <div className="text-[13px] font-medium text-[#0A0A0A]">
                      Pausar por &quot;No me interesa&quot; (opcional)
                    </div>
                    <div className="text-[12px] text-[#525252]">
                      Pausa si más del 3 % de los entregados lo oprime, contando desde 50 entregados
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={optoutAutopause}
                    onChange={(e) => setOptoutAutopause(e.target.checked)}
                    className="accent-[#0A0A0A]"
                  />
                </label>
              </div>

              {/* Cálculo en vivo (§8 Fase 05 paso 4) */}
              <div className="p-3.5 border border-[#0A0A0A] rounded-[6px] bg-[#FAFAFA] text-[13px] text-[#0A0A0A] tabular-nums">
                Se enviará a <strong>{sendableCount}</strong> contactos en{" "}
                <strong>{estimate.businessDays}</strong> días hábiles, terminando aprox. el{" "}
                <strong>{estimate.estimatedEndFormatted}</strong>.
              </div>
            </div>
          )}

          {/* PASO 5 */}
          {step === 5 && (
            <div className="space-y-5 max-w-2xl">
              <div className="space-y-2.5">
                <div className="text-[13px] font-semibold text-[#0A0A0A]">
                  Acciones al pulsar cada botón de respuesta rápida
                </div>
                {quickReplyButtons.length === 0 ? (
                  <p className="text-[12px] text-[#525252]">
                    La plantilla seleccionada no tiene botones de respuesta rápida.
                  </p>
                ) : (
                  quickReplyButtons.map((btn) => {
                    const isOptOut = btn.text.trim().toLowerCase() === "no me interesa";
                    return (
                      <div
                        key={btn.text}
                        className="flex flex-wrap items-center justify-between gap-3 p-3 border border-[#E5E5E5] rounded-[6px] bg-[#FAFAFA]"
                      >
                        <span className="text-[13px] font-medium text-[#0A0A0A]">
                          &quot;{btn.text}&quot;
                        </span>
                        <select
                          disabled={isOptOut}
                          value={isOptOut ? "opt_out" : buttonActions[btn.text] || "continue_objective"}
                          onChange={(e) =>
                            setButtonActions((prev) => ({ ...prev, [btn.text]: e.target.value }))
                          }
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
                  })
                )}
              </div>

              <div>
                <span className="block text-[12px] font-medium text-[#525252] mb-1.5">
                  Modo del agente para esta campaña
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: "auto", label: "Automático" },
                      { id: "suggest", label: "Sugerido" },
                      { id: "off", label: "Apagado" },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setAgentMode(m.id)}
                      className={`py-2 px-3 text-[13px] font-medium rounded-[6px] border ${
                        agentMode === m.id
                          ? "bg-[#0A0A0A] text-white border-[#0A0A0A]"
                          : "bg-white text-[#525252] border-[#E5E5E5]"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-4 border border-[#E5E5E5] rounded-[6px] bg-[#FAFAFA] space-y-3">
                <label className="flex items-center justify-between cursor-pointer">
                  <div>
                    <div className="text-[13px] font-semibold text-[#0A0A0A]">
                      Seguimiento automático (máximo 1)
                    </div>
                    <div className="text-[12px] text-[#525252]">
                      Envía una segunda plantilla solo a quienes no respondieron.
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
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-[#E5E5E5]">
                    <select
                      value={followupTemplateId}
                      onChange={(e) => setFollowupTemplateId(e.target.value)}
                      className="h-9 px-2 text-[12px] bg-white border border-[#E5E5E5] rounded-[6px]"
                    >
                      <option value="">Plantilla de seguimiento...</option>
                      {approvedTemplates.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={followupWaitDays}
                      onChange={(e) => setFollowupWaitDays(Number(e.target.value) || 4)}
                      className="h-9 px-2.5 text-[12px] bg-white border border-[#E5E5E5] rounded-[6px] tabular-nums"
                    />
                    <select
                      value={followupTarget}
                      onChange={(e) =>
                        setFollowupTarget(e.target.value as "no_replied" | "read_no_replied")
                      }
                      className="h-9 px-2 text-[12px] bg-white border border-[#E5E5E5] rounded-[6px]"
                    >
                      <option value="no_replied">No respondieron</option>
                      <option value="read_no_replied">Leyeron y no respondieron</option>
                    </select>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* PASO 6 */}
          {step === 6 && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="p-3 border border-[#E5E5E5] rounded-[6px]">
                  <div className="text-[12px] text-[#525252]">Enviables</div>
                  <div className="text-[20px] font-semibold text-[#15803D] tabular-nums">
                    {sendableCount}
                  </div>
                </div>
                <div className="p-3 border border-[#E5E5E5] rounded-[6px]">
                  <div className="text-[12px] text-[#525252]">Excluidos pre-chequeo</div>
                  <div className="text-[20px] font-semibold text-[#B45309] tabular-nums">
                    {precheck?.excluded.length ?? 0}
                  </div>
                </div>
                <div className="p-3 border border-[#E5E5E5] rounded-[6px]">
                  <div className="text-[12px] text-[#525252]">Duración estimada</div>
                  <div className="text-[20px] font-semibold text-[#0A0A0A] tabular-nums">
                    {estimate.businessDays} días
                  </div>
                </div>
                {estimatedCost && (
                  <div className="p-3 border border-[#E5E5E5] rounded-[6px]">
                    <div className="text-[12px] text-[#525252]">Costo estimado</div>
                    <div className="text-[14px] font-semibold text-[#0A0A0A] tabular-nums mt-1">
                      {estimatedCost}
                    </div>
                  </div>
                )}
              </div>

              {precheck && Object.keys(precheck.countsByReason).length > 0 && (
                <div className="p-3.5 border border-[#E5E5E5] rounded-[6px] bg-[#FAFAFA] space-y-1.5">
                  <div className="text-[12px] font-semibold text-[#0A0A0A]">
                    Desglose de exclusiones (§6.2)
                  </div>
                  {Object.entries(precheck.countsByReason).map(([reason, cnt]) => (
                    <div key={reason} className="flex justify-between text-[12px] text-[#525252]">
                      <span>{reason}</span>
                      <span className="tabular-nums font-medium text-[#0A0A0A]">{cnt}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="p-3.5 border border-[#E5E5E5] rounded-[6px] bg-white flex items-start gap-2.5 text-[12px] text-[#525252]">
                {sendableCount > 0 ? (
                  <Check size={16} strokeWidth={1.5} className="text-[#15803D] shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle
                    size={16}
                    strokeWidth={1.5}
                    className="text-[#B45309] shrink-0 mt-0.5"
                  />
                )}
                <div>
                  Recordatorio de límite del portafolio de Meta:{" "}
                  <strong className="text-[#0A0A0A] tabular-nums">{portfolioLimit}</strong>{" "}
                  personas nuevas cada 24 h (el motor usa como máximo el 80 % y respeta el techo
                  global compartido entre las tres marcas).
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-[#E5E5E5] bg-[#FAFAFA] flex items-center justify-between">
          <div>
            {step > 1 && (
              <button
                type="button"
                onClick={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4 | 5 | 6) : s))}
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
            {step < 6 ? (
              <button
                type="button"
                onClick={handleNext}
                className="px-3 py-1.5 text-[13px] font-medium text-white bg-[#0A0A0A] rounded-[6px]"
              >
                Siguiente
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={loading || sendableCount === 0}
                  onClick={() => void handleLaunch("scheduled")}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded-[6px] disabled:opacity-40"
                >
                  <CalendarClock size={16} strokeWidth={1.5} />
                  <span>Programar</span>
                </button>
                <button
                  type="button"
                  disabled={loading || sendableCount === 0}
                  onClick={() => void handleLaunch("running")}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium text-white bg-[#0A0A0A] rounded-[6px] disabled:opacity-40"
                >
                  <Rocket size={16} strokeWidth={1.5} />
                  <span>{loading ? "Lanzando..." : "Lanzar campaña"}</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
