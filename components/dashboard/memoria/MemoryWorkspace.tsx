"use client";

import { useState, useMemo } from "react";
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
  useSortable,
  arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Eye,
  History,
  Save,
  CheckCircle2,
  GripVertical,
  Plus,
  Trash2,
} from "lucide-react";
import {
  PRESET_HANDOFF_TRIGGERS,
  PRESET_LIMITS,
  parseBrandMemory,
  parseGeneralMemory,
  type AllowedActions,
  type BrandKey,
  type BrandMemoryData,
  type GeneralMemoryData,
  type QualificationQuestion,
} from "@/lib/agent/memory-types";
import { compileSystemPrompt } from "@/lib/agent/prompt";
import { StatusBadge } from "@/components/ui/BrandBadge";
import { PromptPreviewModal } from "@/components/dashboard/memoria/PromptPreviewModal";
import {
  VersionHistoryModal,
  type MemoryVersionSummary,
} from "@/components/dashboard/memoria/VersionHistoryModal";
import {
  MemorySimulator,
  type SimulatorCampaignOption,
  type SimulatorToolCall,
} from "@/components/dashboard/memoria/MemorySimulator";
import {
  KnowledgeSection,
  type KnowledgeItemRecord,
} from "@/components/dashboard/memoria/KnowledgeSection";
import {
  publishMemoryAction,
  restoreMemoryVersionAction,
  saveMemoryDraftAction,
} from "@/app/dashboard/memoria/actions";
import type { SimulationMessage } from "@/lib/agent/runner";

export interface BrandRecord {
  id: string;
  key: BrandKey;
  name: string;
}

export interface MemoryRecord extends MemoryVersionSummary {
  brand_id: string | null;
  scope: "general" | "brand";
  data: unknown;
}

export interface ContactFieldOption {
  key: string;
  label: string;
  type: string;
}

interface SwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}

function ToggleSwitch({ checked, onChange, label }: SwitchProps) {
  return (
    <label className="flex items-center justify-between gap-3 py-1.5 cursor-pointer">
      <span className="text-[13px] text-[#0A0A0A]">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
          checked ? "bg-[#0A0A0A]" : "bg-[#E5E5E5]"
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
            checked ? "translate-x-4" : "translate-x-1"
          }`}
        />
      </button>
    </label>
  );
}

function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (next: T) => void;
}) {
  return (
    <div>
      <span className="block text-[12px] font-medium text-[#525252] mb-1.5">{label}</span>
      <div
        role="group"
        aria-label={label}
        className="inline-flex w-full border border-[#E5E5E5] rounded-[6px] overflow-hidden bg-white"
      >
        {options.map((opt) => (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            aria-pressed={value === opt.value}
            className={`flex-1 py-1.5 px-2 text-[12px] font-medium transition-colors ${
              value === opt.value
                ? "bg-[#0A0A0A] text-white"
                : "text-[#525252] hover:bg-[#FAFAFA]"
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function SortableQuestionItem({
  question,
  contactFields,
  onUpdate,
  onRemove,
}: {
  question: QualificationQuestion;
  contactFields: ContactFieldOption[];
  onUpdate: (patch: Partial<QualificationQuestion>) => void;
  onRemove: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({
    id: question.id,
  });
  const style = { transform: CSS.Transform.toString(transform), transition };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="flex items-start gap-2.5 p-3 border border-[#E5E5E5] rounded-[6px] bg-white"
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-label="Reordenar pregunta"
        className="mt-2 text-[#A3A3A3] hover:text-[#0A0A0A] cursor-grab"
      >
        <GripVertical size={16} strokeWidth={1.5} />
      </button>

      <div className="flex-1 space-y-2">
        <input
          type="text"
          value={question.question}
          onChange={(e) => onUpdate({ question: e.target.value })}
          placeholder="Pregunta de calificación"
          className="w-full h-8 px-2.5 text-[13px] border border-[#E5E5E5] rounded-[6px] focus:outline-none focus:border-[#0A0A0A]"
        />
        <div className="flex flex-wrap items-center gap-3 text-[12px]">
          <label className="inline-flex items-center gap-1.5 text-[#525252]">
            <input
              type="checkbox"
              checked={question.active}
              onChange={(e) => onUpdate({ active: e.target.checked })}
              className="accent-[#0A0A0A]"
            />
            <span>Activa</span>
          </label>
          <label className="inline-flex items-center gap-1.5 text-[#525252]">
            <input
              type="checkbox"
              checked={question.required_before_booking}
              onChange={(e) => onUpdate({ required_before_booking: e.target.checked })}
              className="accent-[#0A0A0A]"
            />
            <span>Obligatoria antes de agendar</span>
          </label>
          <select
            aria-label="Campo donde guardar respuesta"
            value={question.contact_field_key}
            onChange={(e) => onUpdate({ contact_field_key: e.target.value })}
            className="h-7 px-2 text-[12px] bg-white border border-[#E5E5E5] rounded-[4px] text-[#0A0A0A]"
          >
            <option value="">No guardar en campo</option>
            <option value="company">Empresa o colegio</option>
            <option value="role">Cargo</option>
            <option value="city">Ciudad</option>
            <option value="email">Correo</option>
            {contactFields.map((cf) => (
              <option key={cf.key} value={cf.key}>
                {cf.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <button
        type="button"
        onClick={onRemove}
        aria-label="Eliminar pregunta"
        className="mt-1.5 p-1 text-[#525252] hover:text-[#B91C1C]"
      >
        <Trash2 size={16} strokeWidth={1.5} />
      </button>
    </div>
  );
}

interface MemoryWorkspaceProps {
  brands: BrandRecord[];
  initialMemories: MemoryRecord[];
  initialKnowledge: KnowledgeItemRecord[];
  contactFields: ContactFieldOption[];
  campaigns: SimulatorCampaignOption[];
  onSimulateOverride?: (params: {
    simMessages: SimulationMessage[];
    campaignName?: string | null;
    buttonClicked?: string | null;
  }) => Promise<{ reply: string; toolCallsExecuted: SimulatorToolCall[]; latencyMs: number }>;
}

export function MemoryWorkspace({
  brands,
  initialMemories,
  initialKnowledge,
  contactFields,
  campaigns,
  onSimulateOverride,
}: MemoryWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<string>(brands[0]?.key || "mirentaya");
  const [memories, setMemories] = useState<MemoryRecord[]>(initialMemories);
  const [knowledge, setKnowledge] = useState<KnowledgeItemRecord[]>(initialKnowledge);

  // Estado local editable por marca y general
  const [generalDraft, setGeneralDraft] = useState<GeneralMemoryData>(() => {
    const row =
      initialMemories.find((m) => m.scope === "general" && m.status === "draft") ||
      initialMemories.find((m) => m.scope === "general" && m.status === "published") ||
      initialMemories.find((m) => m.scope === "general");
    return parseGeneralMemory(row?.data);
  });

  const [brandDrafts, setBrandDrafts] = useState<Record<string, BrandMemoryData>>(() => {
    const map: Record<string, BrandMemoryData> = {};
    for (const b of brands) {
      const row =
        initialMemories.find((m) => m.brand_id === b.id && m.status === "draft") ||
        initialMemories.find((m) => m.brand_id === b.id && m.status === "published") ||
        initialMemories.find((m) => m.brand_id === b.id);
      map[b.key] = parseBrandMemory(row?.data);
    }
    return map;
  });

  const [newKeyword, setNewKeyword] = useState("");
  const [newLimitChip, setNewLimitChip] = useState("");
  const [showPromptModal, setShowPromptModal] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const isGeneralTab = activeTab === "general";
  const currentBrand = brands.find((b) => b.key === activeTab) || brands[0];
  const currentBrandData = currentBrand
    ? brandDrafts[currentBrand.key] || parseBrandMemory({})
    : parseBrandMemory({});

  const currentVersions = useMemo(() => {
    return memories
      .filter((m) =>
        isGeneralTab ? m.scope === "general" : m.scope === "brand" && m.brand_id === currentBrand?.id
      )
      .sort((a, b) => b.version - a.version);
  }, [memories, isGeneralTab, currentBrand]);

  const currentStatus = useMemo(() => {
    if (currentVersions.some((v) => v.status === "draft")) return "draft";
    if (currentVersions.some((v) => v.status === "published")) return "published";
    return "draft";
  }, [currentVersions]);

  const currentBrandKnowledge = useMemo(
    () => (currentBrand ? knowledge.filter((k) => k.brand_id === currentBrand.id) : []),
    [knowledge, currentBrand]
  );

  const compiledPromptPreview = useMemo(() => {
    const targetBrand = currentBrand || brands[0];
    if (!targetBrand) return "";
    return compileSystemPrompt({
      brandKey: targetBrand.key,
      brandName: targetBrand.name,
      brandMemory: brandDrafts[targetBrand.key] || parseBrandMemory({}),
      generalMemory: generalDraft,
      knowledgeItems: knowledge.filter((k) => k.brand_id === targetBrand.id),
    });
  }, [currentBrand, brands, brandDrafts, generalDraft, knowledge]);

  function updateCurrentBrand(next: BrandMemoryData) {
    if (!currentBrand) return;
    setBrandDrafts((prev) => ({ ...prev, [currentBrand.key]: next }));
  }

  async function handleSaveDraft() {
    setSaving(true);
    setToast(null);
    try {
      const res = await saveMemoryDraftAction({
        scope: isGeneralTab ? "general" : "brand",
        brandId: isGeneralTab ? null : currentBrand.id,
        data: isGeneralTab ? generalDraft : currentBrandData,
      });
      const saved = res.memory;
      setMemories((prev) => {
        const filtered = prev.filter((m) => m.id !== saved.id);
        return [
          {
            ...saved,
            scope: isGeneralTab ? "general" : "brand",
            brand_id: isGeneralTab ? null : currentBrand.id,
            data: isGeneralTab ? generalDraft : currentBrandData,
          },
          ...filtered,
        ];
      });
      setToast("Borrador guardado correctamente.");
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Error guardando borrador.");
    } finally {
      setSaving(false);
    }
  }

  async function handlePublish() {
    setPublishing(true);
    setToast(null);
    try {
      const res = await publishMemoryAction({
        scope: isGeneralTab ? "general" : "brand",
        brandId: isGeneralTab ? null : currentBrand.id,
        data: isGeneralTab ? generalDraft : currentBrandData,
      });
      const pub = res.memory;
      setMemories((prev) => {
        const updated = prev.map((m) => {
          const sameScope = isGeneralTab
            ? m.scope === "general"
            : m.scope === "brand" && m.brand_id === currentBrand.id;
          return sameScope ? { ...m, status: "archived" } : m;
        });
        return [
          {
            ...pub,
            scope: isGeneralTab ? "general" : "brand",
            brand_id: isGeneralTab ? null : currentBrand.id,
            data: isGeneralTab ? generalDraft : currentBrandData,
          },
          ...updated,
        ];
      });
      setToast(`Versión ${pub.version} publicada.`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Error publicando memoria.");
    } finally {
      setPublishing(false);
    }
  }

  async function handleRestore(versionId: string) {
    setRestoring(true);
    try {
      const source = memories.find((m) => m.id === versionId);
      const res = await restoreMemoryVersionAction(versionId);
      if (source) {
        if (isGeneralTab) {
          setGeneralDraft(parseGeneralMemory(source.data));
        } else {
          updateCurrentBrand(parseBrandMemory(source.data));
        }
      }
      setMemories((prev) => [
        {
          ...res.memory,
          scope: isGeneralTab ? "general" : "brand",
          brand_id: isGeneralTab ? null : currentBrand.id,
          data: source?.data,
        },
        ...prev.filter((m) => m.id !== res.memory.id),
      ]);
      setShowHistoryModal(false);
      setToast("Versión restaurada como borrador.");
    } finally {
      setRestoring(false);
    }
  }

  function handleQuestionsDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const list = currentBrandData.qualification.questions;
    const oldIdx = list.findIndex((q) => q.id === active.id);
    const newIdx = list.findIndex((q) => q.id === over.id);
    if (oldIdx < 0 || newIdx < 0) return;
    updateCurrentBrand({
      ...currentBrandData,
      qualification: {
        ...currentBrandData.qualification,
        questions: arrayMove(list, oldIdx, newIdx),
      },
    });
  }

  function toggleChip(list: string[], key: string): string[] {
    return list.includes(key) ? list.filter((i) => i !== key) : [...list, key];
  }

  const simBrand = currentBrand || brands[0];

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Barra superior (§7.1) */}
      <div className="border-b border-[#E5E5E5] bg-white px-6 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div
            role="tablist"
            aria-label="Selector de marca de memoria"
            className="inline-flex border border-[#E5E5E5] rounded-[6px] overflow-hidden bg-white"
          >
            {brands.map((b) => (
              <button
                key={b.key}
                type="button"
                role="tab"
                aria-selected={activeTab === b.key}
                onClick={() => setActiveTab(b.key)}
                className={`px-3 py-1.5 text-[13px] font-medium transition-colors ${
                  activeTab === b.key
                    ? "bg-[#0A0A0A] text-white"
                    : "text-[#525252] hover:bg-[#FAFAFA]"
                }`}
              >
                {b.name}
              </button>
            ))}
            <button
              type="button"
              role="tab"
              aria-selected={isGeneralTab}
              onClick={() => setActiveTab("general")}
              className={`px-3 py-1.5 text-[13px] font-medium border-l border-[#E5E5E5] transition-colors ${
                isGeneralTab
                  ? "bg-[#0A0A0A] text-white"
                  : "text-[#525252] hover:bg-[#FAFAFA]"
              }`}
            >
              General
            </button>
          </div>

          <StatusBadge tone={currentStatus === "published" ? "green" : "amber"}>
            {currentStatus === "published" ? "Publicada" : "Borrador"}
          </StatusBadge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowPromptModal(true)}
            className="inline-flex items-center gap-1.5 h-8 px-3 text-[13px] font-medium text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded-[6px] hover:bg-[#FAFAFA]"
          >
            <Eye size={16} strokeWidth={1.5} />
            <span>Ver prompt generado</span>
          </button>
          <button
            type="button"
            onClick={() => setShowHistoryModal(true)}
            className="inline-flex items-center gap-1.5 h-8 px-3 text-[13px] font-medium text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded-[6px] hover:bg-[#FAFAFA]"
          >
            <History size={16} strokeWidth={1.5} />
            <span>Historial</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveDraft}
            className="inline-flex items-center gap-1.5 h-8 px-3 text-[13px] font-medium text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded-[6px] hover:bg-[#FAFAFA] disabled:opacity-50"
          >
            <Save size={16} strokeWidth={1.5} />
            <span>{saving ? "Guardando..." : "Guardar borrador"}</span>
          </button>
          <button
            type="button"
            disabled={publishing}
            onClick={handlePublish}
            className="inline-flex items-center gap-1.5 h-8 px-3 text-[13px] font-medium text-white bg-[#0A0A0A] rounded-[6px] hover:bg-[#0A0A0A]/90 disabled:opacity-50"
          >
            <CheckCircle2 size={16} strokeWidth={1.5} />
            <span>{publishing ? "Publicando..." : "Publicar"}</span>
          </button>
        </div>
      </div>

      {toast && (
        <div className="mx-6 mt-3 px-3 py-2 rounded-[6px] bg-[#FAFAFA] border border-[#E5E5E5] text-[13px] text-[#0A0A0A]">
          {toast}
        </div>
      )}

      {/* Contenido en 2 columnas: tarjetas de configuración izquierda + Probador sticky derecha */}
      <div className="flex-1 p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-4">
          {isGeneralTab ? (
            <>
              {/* Pestaña General: Estilo por defecto, Comportamiento y Límites globales */}
              <div className="border border-[#E5E5E5] rounded-[6px] bg-white p-5 space-y-4">
                <div>
                  <h3 className="text-[14px] font-semibold text-[#0A0A0A]">Estilo general</h3>
                  <p className="text-[12px] text-[#525252] mt-0.5">
                    Valores de referencia compartidos por Mirentaya, 11DIEZ y LECTA.
                  </p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <SegmentedControl
                    label="Trato"
                    value={generalDraft.style.addressing}
                    options={[
                      { value: "tu", label: "Tú" },
                      { value: "usted", label: "Usted" },
                    ]}
                    onChange={(v) =>
                      setGeneralDraft({ ...generalDraft, style: { ...generalDraft.style, addressing: v } })
                    }
                  />
                  <SegmentedControl
                    label="Tono"
                    value={generalDraft.style.tone}
                    options={[
                      { value: "cercano", label: "Cercano" },
                      { value: "profesional", label: "Profesional" },
                      { value: "formal", label: "Formal" },
                    ]}
                    onChange={(v) =>
                      setGeneralDraft({ ...generalDraft, style: { ...generalDraft.style, tone: v } })
                    }
                  />
                  <SegmentedControl
                    label="Largo de respuesta"
                    value={generalDraft.style.response_length}
                    options={[
                      { value: "corta", label: "Corta" },
                      { value: "media", label: "Media" },
                      { value: "detallada", label: "Detallada" },
                    ]}
                    onChange={(v) =>
                      setGeneralDraft({
                        ...generalDraft,
                        style: { ...generalDraft.style, response_length: v },
                      })
                    }
                  />
                  <SegmentedControl
                    label="Emojis"
                    value={generalDraft.style.emojis}
                    options={[
                      { value: "nunca", label: "Nunca" },
                      { value: "pocos", label: "Pocos" },
                      { value: "normal", label: "Normal" },
                    ]}
                    onChange={(v) =>
                      setGeneralDraft({ ...generalDraft, style: { ...generalDraft.style, emojis: v } })
                    }
                  />
                </div>
              </div>

              <div className="border border-[#E5E5E5] rounded-[6px] bg-white p-5 space-y-4">
                <h3 className="text-[14px] font-semibold text-[#0A0A0A]">Comportamiento general</h3>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: "auto", label: "Automático", desc: "Responde solo" },
                      { id: "suggest", label: "Sugerido", desc: "Redacta para aprobar" },
                      { id: "off", label: "Apagado", desc: "Sin respuestas IA" },
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() =>
                        setGeneralDraft({
                          ...generalDraft,
                          behavior: { ...generalDraft.behavior, mode: mode.id },
                        })
                      }
                      className={`p-3 text-left rounded-[6px] border transition-colors ${
                        generalDraft.behavior.mode === mode.id
                          ? "border-[#0A0A0A] bg-[#FAFAFA]"
                          : "border-[#E5E5E5] bg-white hover:bg-[#FAFAFA]"
                      }`}
                    >
                      <div className="text-[13px] font-medium text-[#0A0A0A]">{mode.label}</div>
                      <div className="text-[12px] text-[#525252] mt-0.5">{mode.desc}</div>
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-[12px] font-medium text-[#525252] mb-1">
                      Esperar antes de responder: {generalDraft.behavior.debounce_seconds} s
                    </label>
                    <input
                      type="range"
                      min={3}
                      max={20}
                      value={generalDraft.behavior.debounce_seconds}
                      onChange={(e) =>
                        setGeneralDraft({
                          ...generalDraft,
                          behavior: {
                            ...generalDraft.behavior,
                            debounce_seconds: Number(e.target.value),
                          },
                        })
                      }
                      className="w-full accent-[#0A0A0A]"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium text-[#525252] mb-1">
                      Máximo de respuestas por chat
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={generalDraft.behavior.max_bot_replies}
                      onChange={(e) =>
                        setGeneralDraft({
                          ...generalDraft,
                          behavior: {
                            ...generalDraft.behavior,
                            max_bot_replies: Number(e.target.value) || 25,
                          },
                        })
                      }
                      className="w-full h-9 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px] tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium text-[#525252] mb-1">
                      Pausa si escribe un humano
                    </label>
                    <select
                      value={generalDraft.behavior.human_pause_hours}
                      onChange={(e) =>
                        setGeneralDraft({
                          ...generalDraft,
                          behavior: {
                            ...generalDraft.behavior,
                            human_pause_hours: Number(e.target.value) as 2 | 12 | 24 | -1,
                          },
                        })
                      }
                      className="w-full h-9 px-3 text-[13px] bg-white border border-[#E5E5E5] rounded-[6px]"
                    >
                      <option value={2}>2 h</option>
                      <option value={12}>12 h</option>
                      <option value={24}>24 h</option>
                      <option value={-1}>Hasta reactivarlo</option>
                    </select>
                  </div>
                </div>
              </div>

              <div className="border border-[#E5E5E5] rounded-[6px] bg-white p-5 space-y-3">
                <h3 className="text-[14px] font-semibold text-[#0A0A0A]">Límites generales</h3>
                <div className="flex flex-wrap gap-2">
                  {PRESET_LIMITS.map((chip) => {
                    const selected = generalDraft.limits.preset_chips.includes(chip.key);
                    return (
                      <button
                        key={chip.key}
                        type="button"
                        onClick={() =>
                          setGeneralDraft({
                            ...generalDraft,
                            limits: {
                              ...generalDraft.limits,
                              preset_chips: toggleChip(generalDraft.limits.preset_chips, chip.key),
                            },
                          })
                        }
                        className={`px-2.5 py-1 text-[12px] rounded-[4px] border ${
                          selected
                            ? "bg-[#0A0A0A] text-white border-[#0A0A0A]"
                            : "bg-[#FAFAFA] text-[#525252] border-[#E5E5E5]"
                        }`}
                      >
                        {chip.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          ) : (
            <>
              {/* 1. Identidad */}
              <div className="border border-[#E5E5E5] rounded-[6px] bg-white p-5 space-y-4">
                <h3 className="text-[14px] font-semibold text-[#0A0A0A]">1. Identidad</h3>
                <div>
                  <label className="block text-[12px] font-medium text-[#525252] mb-1">
                    Nombre del asistente
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={currentBrandData.identity.assistant_name}
                    onChange={(e) =>
                      updateCurrentBrand({
                        ...currentBrandData,
                        identity: { ...currentBrandData.identity, assistant_name: e.target.value },
                      })
                    }
                    className="w-full h-9 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px] focus:outline-none focus:border-[#0A0A0A]"
                  />
                </div>
                <div>
                  <span className="block text-[12px] font-medium text-[#525252] mb-1.5">Rol</span>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                    {(
                      [
                        { id: "asesor_comercial", label: "Asesor comercial" },
                        { id: "recepcionista", label: "Recepcionista" },
                        { id: "soporte", label: "Soporte" },
                        { id: "anfitrion_evento", label: "Anfitrión de evento" },
                      ] as const
                    ).map((role) => (
                      <button
                        key={role.id}
                        type="button"
                        onClick={() =>
                          updateCurrentBrand({
                            ...currentBrandData,
                            identity: { ...currentBrandData.identity, role: role.id },
                          })
                        }
                        className={`p-2.5 text-left text-[12px] font-medium rounded-[6px] border ${
                          currentBrandData.identity.role === role.id
                            ? "border-[#0A0A0A] bg-[#FAFAFA] text-[#0A0A0A]"
                            : "border-[#E5E5E5] text-[#525252] hover:bg-[#FAFAFA]"
                        }`}
                      >
                        {role.label}
                      </button>
                    ))}
                  </div>
                </div>
                <ToggleSwitch
                  label='Presentarse como "asistente virtual"'
                  checked={currentBrandData.identity.introduce_as_virtual}
                  onChange={(v) =>
                    updateCurrentBrand({
                      ...currentBrandData,
                      identity: { ...currentBrandData.identity, introduce_as_virtual: v },
                    })
                  }
                />
              </div>

              {/* 2. Estilo */}
              <div className="border border-[#E5E5E5] rounded-[6px] bg-white p-5 space-y-4">
                <h3 className="text-[14px] font-semibold text-[#0A0A0A]">2. Estilo</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <SegmentedControl
                    label="Trato"
                    value={currentBrandData.style.addressing}
                    options={[
                      { value: "tu", label: "Tú" },
                      { value: "usted", label: "Usted" },
                    ]}
                    onChange={(v) =>
                      updateCurrentBrand({
                        ...currentBrandData,
                        style: { ...currentBrandData.style, addressing: v },
                      })
                    }
                  />
                  <SegmentedControl
                    label="Tono"
                    value={currentBrandData.style.tone}
                    options={[
                      { value: "cercano", label: "Cercano" },
                      { value: "profesional", label: "Profesional" },
                      { value: "formal", label: "Formal" },
                    ]}
                    onChange={(v) =>
                      updateCurrentBrand({
                        ...currentBrandData,
                        style: { ...currentBrandData.style, tone: v },
                      })
                    }
                  />
                  <SegmentedControl
                    label="Largo de respuesta"
                    value={currentBrandData.style.response_length}
                    options={[
                      { value: "corta", label: "Corta" },
                      { value: "media", label: "Media" },
                      { value: "detallada", label: "Detallada" },
                    ]}
                    onChange={(v) =>
                      updateCurrentBrand({
                        ...currentBrandData,
                        style: { ...currentBrandData.style, response_length: v },
                      })
                    }
                  />
                  <SegmentedControl
                    label="Emojis"
                    value={currentBrandData.style.emojis}
                    options={[
                      { value: "nunca", label: "Nunca" },
                      { value: "pocos", label: "Pocos" },
                      { value: "normal", label: "Normal" },
                    ]}
                    onChange={(v) =>
                      updateCurrentBrand({
                        ...currentBrandData,
                        style: { ...currentBrandData.style, emojis: v },
                      })
                    }
                  />
                </div>
                <div className="border-t border-[#E5E5E5] pt-2">
                  <ToggleSwitch
                    label="Usar el nombre del contacto"
                    checked={currentBrandData.style.use_contact_name}
                    onChange={(v) =>
                      updateCurrentBrand({
                        ...currentBrandData,
                        style: { ...currentBrandData.style, use_contact_name: v },
                      })
                    }
                  />
                  <ToggleSwitch
                    label="Responder en el idioma del contacto"
                    checked={currentBrandData.style.match_contact_language}
                    onChange={(v) =>
                      updateCurrentBrand({
                        ...currentBrandData,
                        style: { ...currentBrandData.style, match_contact_language: v },
                      })
                    }
                  />
                </div>
              </div>

              {/* 3. Objetivo */}
              <div className="border border-[#E5E5E5] rounded-[6px] bg-white p-5 space-y-4">
                <h3 className="text-[14px] font-semibold text-[#0A0A0A]">3. Objetivo</h3>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: "agendar_cita", label: "Agendar cita" },
                      { id: "confirmar_evento", label: "Confirmar asistencia a evento" },
                      { id: "calificar_y_pasar", label: "Calificar y pasar a un asesor" },
                      { id: "solo_informar", label: "Solo informar" },
                    ] as const
                  ).map((obj) => (
                    <button
                      key={obj.id}
                      type="button"
                      onClick={() =>
                        updateCurrentBrand({
                          ...currentBrandData,
                          objective: { ...currentBrandData.objective, primary: obj.id },
                        })
                      }
                      className={`p-3 text-left text-[13px] font-medium rounded-[6px] border ${
                        currentBrandData.objective.primary === obj.id
                          ? "border-[#0A0A0A] bg-[#FAFAFA] text-[#0A0A0A]"
                          : "border-[#E5E5E5] text-[#525252] hover:bg-[#FAFAFA]"
                      }`}
                    >
                      {obj.label}
                    </button>
                  ))}
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-[#525252] mb-1">
                    Objetivo secundario (opcional)
                  </label>
                  <select
                    value={currentBrandData.objective.secondary}
                    onChange={(e) =>
                      updateCurrentBrand({
                        ...currentBrandData,
                        objective: { ...currentBrandData.objective, secondary: e.target.value },
                      })
                    }
                    className="w-full h-9 px-3 text-[13px] bg-white border border-[#E5E5E5] rounded-[6px]"
                  >
                    <option value="">Ninguno</option>
                    <option value="si no puede asistir, ofrecer demo de 30 min por Meet">
                      Si no asiste al evento, ofrecer demo de 30 min por Meet
                    </option>
                    <option value="si no agenda hoy, calificar y dejar seguimiento">
                      Si no agenda hoy, calificar y dejar seguimiento
                    </option>
                    <option value="ofrecer asesoría con un especialista humano">
                      Ofrecer asesoría con un especialista humano
                    </option>
                  </select>
                </div>
                <div>
                  <span className="block text-[12px] font-medium text-[#525252] mb-1.5">
                    Intensidad comercial:{" "}
                    <strong className="text-[#0A0A0A] capitalize">
                      {currentBrandData.objective.commercial_intensity}
                    </strong>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={1}
                    value={
                      currentBrandData.objective.commercial_intensity === "suave"
                        ? 0
                        : currentBrandData.objective.commercial_intensity === "equilibrada"
                          ? 1
                          : 2
                    }
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      const intensity = val === 0 ? "suave" : val === 1 ? "equilibrada" : "directa";
                      updateCurrentBrand({
                        ...currentBrandData,
                        objective: { ...currentBrandData.objective, commercial_intensity: intensity },
                      });
                    }}
                    className="w-full accent-[#0A0A0A]"
                  />
                  <div className="flex justify-between text-[12px] text-[#A3A3A3]">
                    <span>Suave</span>
                    <span>Equilibrada</span>
                    <span>Directa</span>
                  </div>
                </div>
              </div>

              {/* 4. Conocimiento */}
              <KnowledgeSection
                brandId={currentBrand.id}
                memory={currentBrandData}
                onChangeMemory={updateCurrentBrand}
                items={currentBrandKnowledge}
                onChangeItems={(brandItems) => {
                  const others = knowledge.filter((k) => k.brand_id !== currentBrand.id);
                  setKnowledge([...others, ...brandItems]);
                }}
              />

              {/* 5. Calificación */}
              <div className="border border-[#E5E5E5] rounded-[6px] bg-white p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-[14px] font-semibold text-[#0A0A0A]">5. Calificación</h3>
                    <p className="text-[12px] text-[#525252] mt-0.5">
                      Preguntas ordenables y datos del contacto que el agente captura.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      updateCurrentBrand({
                        ...currentBrandData,
                        qualification: {
                          ...currentBrandData.qualification,
                          questions: [
                            ...currentBrandData.qualification.questions,
                            {
                              id: `q-${Date.now()}`,
                              question: "",
                              active: true,
                              required_before_booking: false,
                              contact_field_key: "",
                            },
                          ],
                        },
                      })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[12px] font-medium text-[#0A0A0A] border border-[#E5E5E5] rounded-[6px] hover:bg-[#FAFAFA]"
                  >
                    <Plus size={16} strokeWidth={1.5} />
                    <span>Agregar pregunta</span>
                  </button>
                </div>

                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  onDragEnd={handleQuestionsDragEnd}
                >
                  <SortableContext
                    items={currentBrandData.qualification.questions.map((q) => q.id)}
                    strategy={verticalListSortingStrategy}
                  >
                    <div className="space-y-2">
                      {currentBrandData.qualification.questions.map((q) => (
                        <SortableQuestionItem
                          key={q.id}
                          question={q}
                          contactFields={contactFields}
                          onUpdate={(patch) =>
                            updateCurrentBrand({
                              ...currentBrandData,
                              qualification: {
                                ...currentBrandData.qualification,
                                questions: currentBrandData.qualification.questions.map((item) =>
                                  item.id === q.id ? { ...item, ...patch } : item
                                ),
                              },
                            })
                          }
                          onRemove={() =>
                            updateCurrentBrand({
                              ...currentBrandData,
                              qualification: {
                                ...currentBrandData.qualification,
                                questions: currentBrandData.qualification.questions.filter(
                                  (item) => item.id !== q.id
                                ),
                              },
                            })
                          }
                        />
                      ))}
                    </div>
                  </SortableContext>
                </DndContext>

                <div className="pt-2 border-t border-[#E5E5E5]">
                  <span className="block text-[12px] font-medium text-[#525252] mb-2">
                    Datos a capturar
                  </span>
                  <div className="flex flex-wrap gap-3">
                    {[
                      { key: "first_name", label: "Nombre" },
                      { key: "email", label: "Correo" },
                      { key: "company", label: "Empresa o colegio" },
                      { key: "role", label: "Cargo" },
                      { key: "city", label: "Ciudad" },
                    ].map((field) => (
                      <label
                        key={field.key}
                        className="inline-flex items-center gap-1.5 text-[13px] text-[#0A0A0A]"
                      >
                        <input
                          type="checkbox"
                          checked={currentBrandData.qualification.capture_fields.includes(field.key)}
                          onChange={() =>
                            updateCurrentBrand({
                              ...currentBrandData,
                              qualification: {
                                ...currentBrandData.qualification,
                                capture_fields: toggleChip(
                                  currentBrandData.qualification.capture_fields,
                                  field.key
                                ),
                              },
                            })
                          }
                          className="accent-[#0A0A0A]"
                        />
                        <span>{field.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>

              {/* 6. Citas */}
              <div className="border border-[#E5E5E5] rounded-[6px] bg-white p-5 space-y-4">
                <h3 className="text-[14px] font-semibold text-[#0A0A0A]">6. Citas</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[12px] font-medium text-[#525252] mb-1">
                      Tipo de cita
                    </label>
                    <input
                      type="text"
                      value={currentBrandData.appointments.title}
                      onChange={(e) =>
                        updateCurrentBrand({
                          ...currentBrandData,
                          appointments: { ...currentBrandData.appointments, title: e.target.value },
                        })
                      }
                      className="w-full h-9 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px]"
                    />
                  </div>
                  <SegmentedControl
                    label="Duración"
                    value={String(currentBrandData.appointments.duration_minutes) as "15" | "30" | "45" | "60"}
                    options={[
                      { value: "15", label: "15 min" },
                      { value: "30", label: "30 min" },
                      { value: "45", label: "45 min" },
                      { value: "60", label: "60 min" },
                    ]}
                    onChange={(v) =>
                      updateCurrentBrand({
                        ...currentBrandData,
                        appointments: {
                          ...currentBrandData.appointments,
                          duration_minutes: Number(v) as 15 | 30 | 45 | 60,
                        },
                      })
                    }
                  />
                  <SegmentedControl
                    label="Modalidad"
                    value={currentBrandData.appointments.modality}
                    options={[
                      { value: "meet", label: "Meet" },
                      { value: "presencial", label: "Presencial" },
                      { value: "ambas", label: "Ambas" },
                    ]}
                    onChange={(v) =>
                      updateCurrentBrand({
                        ...currentBrandData,
                        appointments: { ...currentBrandData.appointments, modality: v },
                      })
                    }
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[12px] font-medium text-[#525252] mb-1">
                        Anticipación (h)
                      </label>
                      <select
                        value={currentBrandData.appointments.min_notice_hours}
                        onChange={(e) =>
                          updateCurrentBrand({
                            ...currentBrandData,
                            appointments: {
                              ...currentBrandData.appointments,
                              min_notice_hours: Number(e.target.value),
                            },
                          })
                        }
                        className="w-full h-9 px-2 text-[13px] bg-white border border-[#E5E5E5] rounded-[6px] tabular-nums"
                      >
                        <option value={1}>1 hora</option>
                        <option value={2}>2 horas</option>
                        <option value={4}>4 horas</option>
                        <option value={24}>24 horas</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[12px] font-medium text-[#525252] mb-1">
                        Días adelante
                      </label>
                      <select
                        value={currentBrandData.appointments.max_days_ahead}
                        onChange={(e) =>
                          updateCurrentBrand({
                            ...currentBrandData,
                            appointments: {
                              ...currentBrandData.appointments,
                              max_days_ahead: Number(e.target.value),
                            },
                          })
                        }
                        className="w-full h-9 px-2 text-[13px] bg-white border border-[#E5E5E5] rounded-[6px] tabular-nums"
                      >
                        <option value={7}>7 días</option>
                        <option value={14}>14 días</option>
                        <option value={30}>30 días</option>
                      </select>
                    </div>
                  </div>
                </div>
                <div className="border-t border-[#E5E5E5] pt-2">
                  <ToggleSwitch
                    label="Ofrecer horarios como lista interactiva de WhatsApp"
                    checked={currentBrandData.appointments.offer_slots_as_list}
                    onChange={(v) =>
                      updateCurrentBrand({
                        ...currentBrandData,
                        appointments: { ...currentBrandData.appointments, offer_slots_as_list: v },
                      })
                    }
                  />
                  <ToggleSwitch
                    label="Pedir correo electrónico antes de agendar"
                    checked={currentBrandData.appointments.require_email_before_booking}
                    onChange={(v) =>
                      updateCurrentBrand({
                        ...currentBrandData,
                        appointments: {
                          ...currentBrandData.appointments,
                          require_email_before_booking: v,
                        },
                      })
                    }
                  />
                </div>
              </div>

              {/* 7. Acciones permitidas */}
              <div className="border border-[#E5E5E5] rounded-[6px] bg-white p-5 space-y-2">
                <h3 className="text-[14px] font-semibold text-[#0A0A0A] mb-2">
                  7. Acciones permitidas
                </h3>
                {(
                  [
                    { key: "book", label: "Agendar citas" },
                    { key: "reschedule", label: "Reprogramar citas" },
                    { key: "cancel", label: "Cancelar citas" },
                    { key: "confirm_event", label: "Confirmar asistencia a evento" },
                    { key: "update_lead", label: "Actualizar estado del lead" },
                    { key: "save_contact_field", label: "Guardar datos del contacto" },
                    { key: "send_interactive", label: "Enviar botones o listas interactivas" },
                    { key: "register_opt_out", label: "Dar de baja (opt-out)" },
                    { key: "request_human", label: "Pasar a un asesor humano" },
                  ] as Array<{ key: keyof AllowedActions; label: string }>
                ).map((act) => (
                  <ToggleSwitch
                    key={act.key}
                    label={act.label}
                    checked={currentBrandData.allowed_actions[act.key]}
                    onChange={(v) =>
                      updateCurrentBrand({
                        ...currentBrandData,
                        allowed_actions: { ...currentBrandData.allowed_actions, [act.key]: v },
                      })
                    }
                  />
                ))}
              </div>

              {/* 8. Paso a un asesor */}
              <div className="border border-[#E5E5E5] rounded-[6px] bg-white p-5 space-y-4">
                <h3 className="text-[14px] font-semibold text-[#0A0A0A]">8. Paso a un asesor</h3>
                <div>
                  <span className="block text-[12px] font-medium text-[#525252] mb-1.5">
                    Disparadores
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {PRESET_HANDOFF_TRIGGERS.map((chip) => {
                      const active = currentBrandData.handoff.triggers.includes(chip.key);
                      return (
                        <button
                          key={chip.key}
                          type="button"
                          onClick={() =>
                            updateCurrentBrand({
                              ...currentBrandData,
                              handoff: {
                                ...currentBrandData.handoff,
                                triggers: toggleChip(currentBrandData.handoff.triggers, chip.key),
                              },
                            })
                          }
                          className={`px-2.5 py-1 text-[12px] rounded-[4px] border ${
                            active
                              ? "bg-[#0A0A0A] text-white border-[#0A0A0A]"
                              : "bg-[#FAFAFA] text-[#525252] border-[#E5E5E5]"
                          }`}
                        >
                          {chip.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[12px] font-medium text-[#525252] mb-1">
                      N mensajes sin avanzar
                    </label>
                    <input
                      type="number"
                      min={2}
                      max={30}
                      value={currentBrandData.handoff.max_stalled_messages}
                      onChange={(e) =>
                        updateCurrentBrand({
                          ...currentBrandData,
                          handoff: {
                            ...currentBrandData.handoff,
                            max_stalled_messages: Number(e.target.value) || 6,
                          },
                        })
                      }
                      className="w-full h-9 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px] tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium text-[#525252] mb-1">
                      Agregar palabra clave
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={newKeyword}
                        onChange={(e) => setNewKeyword(e.target.value)}
                        placeholder="Ej. factura, reclamo"
                        className="flex-1 h-9 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!newKeyword.trim()) return;
                          updateCurrentBrand({
                            ...currentBrandData,
                            handoff: {
                              ...currentBrandData.handoff,
                              keywords: [...currentBrandData.handoff.keywords, newKeyword.trim()],
                            },
                          });
                          setNewKeyword("");
                        }}
                        className="h-9 px-3 text-[12px] font-medium border border-[#E5E5E5] rounded-[6px] bg-[#FAFAFA]"
                      >
                        Añadir
                      </button>
                    </div>
                  </div>
                </div>

                {currentBrandData.handoff.keywords.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {currentBrandData.handoff.keywords.map((kw) => (
                      <span
                        key={kw}
                        className="inline-flex items-center gap-1 px-2 py-0.5 text-[12px] bg-[#FAFAFA] border border-[#E5E5E5] rounded-[4px]"
                      >
                        <span>{kw}</span>
                        <button
                          type="button"
                          onClick={() =>
                            updateCurrentBrand({
                              ...currentBrandData,
                              handoff: {
                                ...currentBrandData.handoff,
                                keywords: currentBrandData.handoff.keywords.filter((k) => k !== kw),
                              },
                            })
                          }
                          className="text-[#525252] hover:text-[#B91C1C]"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <div>
                  <label className="block text-[12px] font-medium text-[#525252] mb-1">
                    Mensaje de transferencia (máx. 160 caracteres)
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    value={currentBrandData.handoff.transfer_message}
                    onChange={(e) =>
                      updateCurrentBrand({
                        ...currentBrandData,
                        handoff: { ...currentBrandData.handoff, transfer_message: e.target.value },
                      })
                    }
                    className="w-full h-9 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px]"
                  />
                </div>

                <div className="border-t border-[#E5E5E5] pt-2">
                  <ToggleSwitch
                    label="Pausar el bot en ese chat al transferir"
                    checked={currentBrandData.handoff.pause_bot_on_transfer}
                    onChange={(v) =>
                      updateCurrentBrand({
                        ...currentBrandData,
                        handoff: { ...currentBrandData.handoff, pause_bot_on_transfer: v },
                      })
                    }
                  />
                  <ToggleSwitch
                    label='Marcar conversación como "necesita humano"'
                    checked={currentBrandData.handoff.mark_needs_human}
                    onChange={(v) =>
                      updateCurrentBrand({
                        ...currentBrandData,
                        handoff: { ...currentBrandData.handoff, mark_needs_human: v },
                      })
                    }
                  />
                </div>
              </div>

              {/* 9. Comportamiento */}
              <div className="border border-[#E5E5E5] rounded-[6px] bg-white p-5 space-y-4">
                <h3 className="text-[14px] font-semibold text-[#0A0A0A]">9. Comportamiento</h3>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: "auto", label: "Automático", desc: "Responde solo" },
                      { id: "suggest", label: "Sugerido", desc: "Redacta y apruebas" },
                      { id: "off", label: "Apagado", desc: "Solo humano" },
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() =>
                        updateCurrentBrand({
                          ...currentBrandData,
                          behavior: { ...currentBrandData.behavior, mode: mode.id },
                        })
                      }
                      className={`p-3 text-left rounded-[6px] border ${
                        currentBrandData.behavior.mode === mode.id
                          ? "border-[#0A0A0A] bg-[#FAFAFA]"
                          : "border-[#E5E5E5] bg-white hover:bg-[#FAFAFA]"
                      }`}
                    >
                      <div className="text-[13px] font-medium text-[#0A0A0A]">{mode.label}</div>
                      <div className="text-[12px] text-[#525252] mt-0.5">{mode.desc}</div>
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[12px] font-medium text-[#525252] mb-1">
                      Esperar antes de responder: {currentBrandData.behavior.debounce_seconds} s
                    </label>
                    <input
                      type="range"
                      min={3}
                      max={20}
                      value={currentBrandData.behavior.debounce_seconds}
                      onChange={(e) =>
                        updateCurrentBrand({
                          ...currentBrandData,
                          behavior: {
                            ...currentBrandData.behavior,
                            debounce_seconds: Number(e.target.value),
                          },
                        })
                      }
                      className="w-full accent-[#0A0A0A]"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium text-[#525252] mb-1">
                      Máximo de respuestas por conversación
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={currentBrandData.behavior.max_bot_replies}
                      onChange={(e) =>
                        updateCurrentBrand({
                          ...currentBrandData,
                          behavior: {
                            ...currentBrandData.behavior,
                            max_bot_replies: Number(e.target.value) || 25,
                          },
                        })
                      }
                      className="w-full h-9 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px] tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium text-[#525252] mb-1">
                      Si un humano escribe, pausar por
                    </label>
                    <select
                      value={currentBrandData.behavior.human_pause_hours}
                      onChange={(e) =>
                        updateCurrentBrand({
                          ...currentBrandData,
                          behavior: {
                            ...currentBrandData.behavior,
                            human_pause_hours: Number(e.target.value) as 2 | 12 | 24 | -1,
                          },
                        })
                      }
                      className="w-full h-9 px-3 text-[13px] bg-white border border-[#E5E5E5] rounded-[6px]"
                    >
                      <option value={2}>2 h</option>
                      <option value={12}>12 h</option>
                      <option value={24}>24 h</option>
                      <option value={-1}>Hasta reactivarlo</option>
                    </select>
                  </div>
                  <SegmentedControl
                    label="Horario del bot"
                    value={currentBrandData.behavior.schedule}
                    options={[
                      { value: "24_7", label: "24/7" },
                      { value: "business_hours", label: "Solo horario laboral" },
                    ]}
                    onChange={(v) =>
                      updateCurrentBrand({
                        ...currentBrandData,
                        behavior: { ...currentBrandData.behavior, schedule: v },
                      })
                    }
                  />
                </div>
              </div>

              {/* 10. Límites */}
              <div className="border border-[#E5E5E5] rounded-[6px] bg-white p-5 space-y-3">
                <h3 className="text-[14px] font-semibold text-[#0A0A0A]">10. Límites</h3>
                <div className="flex flex-wrap gap-1.5">
                  {PRESET_LIMITS.map((chip) => {
                    const selected = currentBrandData.limits.preset_chips.includes(chip.key);
                    return (
                      <button
                        key={chip.key}
                        type="button"
                        onClick={() =>
                          updateCurrentBrand({
                            ...currentBrandData,
                            limits: {
                              ...currentBrandData.limits,
                              preset_chips: toggleChip(
                                currentBrandData.limits.preset_chips,
                                chip.key
                              ),
                            },
                          })
                        }
                        className={`px-2.5 py-1 text-[12px] rounded-[4px] border ${
                          selected
                            ? "bg-[#0A0A0A] text-white border-[#0A0A0A]"
                            : "bg-[#FAFAFA] text-[#525252] border-[#E5E5E5]"
                        }`}
                      >
                        {chip.label}
                      </button>
                    );
                  })}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Agregar límite personalizado..."
                    value={newLimitChip}
                    onChange={(e) => setNewLimitChip(e.target.value)}
                    className="flex-1 h-9 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newLimitChip.trim()) return;
                      updateCurrentBrand({
                        ...currentBrandData,
                        limits: {
                          ...currentBrandData.limits,
                          custom_chips: [
                            ...currentBrandData.limits.custom_chips,
                            newLimitChip.trim(),
                          ],
                        },
                      });
                      setNewLimitChip("");
                    }}
                    className="h-9 px-3 text-[12px] font-medium border border-[#E5E5E5] rounded-[6px] bg-[#FAFAFA]"
                  >
                    Añadir límite
                  </button>
                </div>
                {currentBrandData.limits.custom_chips.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {currentBrandData.limits.custom_chips.map((c) => (
                      <span
                        key={c}
                        className="inline-flex items-center gap-1 px-2 py-0.5 text-[12px] bg-[#FAFAFA] border border-[#E5E5E5] rounded-[4px]"
                      >
                        <span>{c}</span>
                        <button
                          type="button"
                          onClick={() =>
                            updateCurrentBrand({
                              ...currentBrandData,
                              limits: {
                                ...currentBrandData.limits,
                                custom_chips: currentBrandData.limits.custom_chips.filter(
                                  (x) => x !== c
                                ),
                              },
                            })
                          }
                          className="text-[#525252] hover:text-[#B91C1C]"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Columna derecha fija: Probador (§7.4) */}
        <div className="lg:col-span-5">
          {simBrand && (
            <MemorySimulator
              brandId={simBrand.id}
              brandKey={simBrand.key}
              brandName={simBrand.name}
              brandMemory={brandDrafts[simBrand.key] || parseBrandMemory({})}
              generalMemory={generalDraft}
              campaigns={campaigns}
              onSimulateOverride={onSimulateOverride}
            />
          )}
        </div>
      </div>

      {showPromptModal && (
        <PromptPreviewModal
          prompt={compiledPromptPreview}
          onClose={() => setShowPromptModal(false)}
        />
      )}

      {showHistoryModal && (
        <VersionHistoryModal
          versions={currentVersions}
          onRestore={handleRestore}
          onClose={() => setShowHistoryModal(false)}
          isRestoring={restoring}
        />
      )}
    </div>
  );
}
