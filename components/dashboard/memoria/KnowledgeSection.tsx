"use client";

import { useState } from "react";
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
import { GripVertical, Plus, Trash2, Upload, Link2, RefreshCw } from "lucide-react";
import {
  PRESET_OBJECTIONS,
  type BrandMemoryData,
  type EventConfig,
} from "@/lib/agent/memory-types";
import {
  deleteKnowledgeItemAction,
  importKnowledgeUrlAction,
  reorderKnowledgeItemsAction,
  toggleKnowledgeItemAction,
  upsertKnowledgeItemAction,
} from "@/app/dashboard/memoria/actions";

export interface KnowledgeItemRecord {
  id: string;
  brand_id: string;
  kind: "servicio" | "faq" | "objecion" | "documento" | "enlace";
  title: string;
  content: string;
  metadata: Record<string, unknown> | null;
  active: boolean;
  position: number;
  updated_at: string;
}

interface SortableCardProps {
  id: string;
  active: boolean;
  onToggle: () => void;
  onDelete: () => void;
  children: React.ReactNode;
}

function SortableKnowledgeCard({ id, active, onToggle, onDelete, children }: SortableCardProps) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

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
        aria-label="Reordenar elemento"
        className="mt-1 text-[#A3A3A3] hover:text-[#0A0A0A] cursor-grab"
      >
        <GripVertical size={16} strokeWidth={1.5} />
      </button>
      <div className="flex-1 min-w-0">{children}</div>
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onToggle}
          aria-pressed={active}
          aria-label="Activar o desactivar elemento"
          className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
            active ? "bg-[#0A0A0A]" : "bg-[#E5E5E5]"
          }`}
        >
          <span
            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
              active ? "translate-x-4" : "translate-x-1"
            }`}
          />
        </button>
        <button
          type="button"
          onClick={onDelete}
          aria-label="Eliminar elemento"
          className="p-1 text-[#525252] hover:text-[#B91C1C] rounded-[4px]"
        >
          <Trash2 size={16} strokeWidth={1.5} />
        </button>
      </div>
    </div>
  );
}

interface KnowledgeSectionProps {
  brandId: string;
  memory: BrandMemoryData;
  onChangeMemory: (next: BrandMemoryData) => void;
  items: KnowledgeItemRecord[];
  onChangeItems: (next: KnowledgeItemRecord[]) => void;
}

export function KnowledgeSection({
  brandId,
  memory,
  onChangeMemory,
  items,
  onChangeItems,
}: KnowledgeSectionProps) {
  const [subTab, setSubTab] = useState<"ficha" | "servicios" | "faqs" | "objeciones" | "documentos" | "evento">("ficha");

  // Form states
  const [srvTitle, setSrvTitle] = useState("");
  const [srvDesc, setSrvDesc] = useState("");
  const [srvPrice, setSrvPrice] = useState("");
  const [srvPriceMode, setSrvPriceMode] = useState<"mostrar" | "desde" | "nunca">("nunca");

  const [faqQ, setFaqQ] = useState("");
  const [faqA, setFaqA] = useState("");

  const [objTitle, setObjTitle] = useState("");
  const [objReply, setObjReply] = useState("");

  const [urlInput, setUrlInput] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const services = items.filter((i) => i.kind === "servicio").sort((a, b) => a.position - b.position);
  const faqs = items.filter((i) => i.kind === "faq").sort((a, b) => a.position - b.position);
  const objections = items.filter((i) => i.kind === "objecion").sort((a, b) => a.position - b.position);
  const docsAndLinks = items
    .filter((i) => i.kind === "documento" || i.kind === "enlace")
    .sort((a, b) => a.position - b.position);

  async function handleReorder(list: KnowledgeItemRecord[], event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIdx = list.findIndex((i) => i.id === active.id);
    const newIdx = list.findIndex((i) => i.id === over.id);
    if (oldIdx < 0 || newIdx < 0) return;

    const reordered = arrayMove(list, oldIdx, newIdx).map((item, idx) => ({
      ...item,
      position: idx,
    }));
    const reorderedMap = new Map(reordered.map((r) => [r.id, r]));
    onChangeItems(items.map((i) => reorderedMap.get(i.id) || i));
    await reorderKnowledgeItemsAction(reordered.map((r) => r.id));
  }

  async function handleToggle(item: KnowledgeItemRecord) {
    const nextActive = !item.active;
    onChangeItems(items.map((i) => (i.id === item.id ? { ...i, active: nextActive } : i)));
    await toggleKnowledgeItemAction(item.id, nextActive);
  }

  async function handleDelete(id: string) {
    onChangeItems(items.filter((i) => i.id !== id));
    await deleteKnowledgeItemAction(id);
  }

  async function handleAddService() {
    if (!srvTitle.trim()) return;
    setBusyAction("add_service");
    setFeedback(null);
    try {
      const res = await upsertKnowledgeItemAction({
        brandId,
        kind: "servicio",
        title: srvTitle.trim(),
        content: srvDesc.trim().slice(0, 200),
        metadata: { price: srvPrice.trim(), price_mode: srvPriceMode },
      });
      onChangeItems([...items, res.item as unknown as KnowledgeItemRecord]);
      setSrvTitle("");
      setSrvDesc("");
      setSrvPrice("");
      setSrvPriceMode("nunca");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAddFaq() {
    if (!faqQ.trim() || !faqA.trim()) return;
    setBusyAction("add_faq");
    try {
      const res = await upsertKnowledgeItemAction({
        brandId,
        kind: "faq",
        title: faqQ.trim(),
        content: faqA.trim(),
      });
      onChangeItems([...items, res.item as unknown as KnowledgeItemRecord]);
      setFaqQ("");
      setFaqA("");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAddObjection() {
    if (!objTitle.trim() || !objReply.trim()) return;
    setBusyAction("add_obj");
    try {
      const res = await upsertKnowledgeItemAction({
        brandId,
        kind: "objecion",
        title: objTitle.trim(),
        content: objReply.trim(),
      });
      onChangeItems([...items, res.item as unknown as KnowledgeItemRecord]);
      setObjTitle("");
      setObjReply("");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusyAction("upload");
    setFeedback(null);
    try {
      const formData = new FormData();
      formData.set("file", file);
      formData.set("brand_id", brandId);
      const res = await fetch("/api/knowledge/upload", { method: "POST", body: formData });
      const data = (await res.json()) as { ok?: boolean; item?: KnowledgeItemRecord; error?: string };
      if (!res.ok || !data.item) {
        setFeedback(data.error || "Error subiendo documento");
      } else {
        onChangeItems([...items, data.item]);
        setFeedback(`Documento "${file.name}" indexado para búsqueda.`);
      }
    } finally {
      setBusyAction(null);
      e.target.value = "";
    }
  }

  async function handleAddUrl() {
    if (!urlInput.trim()) return;
    setBusyAction("url");
    setFeedback(null);
    try {
      const res = await importKnowledgeUrlAction({ brandId, url: urlInput.trim() });
      onChangeItems([...items, res.item as unknown as KnowledgeItemRecord]);
      setUrlInput("");
      setFeedback("Enlace leído e indexado en el conocimiento.");
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "No se pudo leer el enlace.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRefreshUrl(item: KnowledgeItemRecord) {
    const url = String((item.metadata as { url?: string } | null)?.url || "");
    if (!url) return;
    setBusyAction(`refresh-${item.id}`);
    setFeedback(null);
    try {
      const res = await importKnowledgeUrlAction({ brandId, url, existingId: item.id });
      const updated = res.item as unknown as KnowledgeItemRecord;
      onChangeItems(items.map((i) => (i.id === item.id ? updated : i)));
      setFeedback(`Enlace "${updated.title}" actualizado.`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Error actualizando enlace.");
    } finally {
      setBusyAction(null);
    }
  }

  const eventData: EventConfig = memory.event || {
    name: "",
    date: "",
    time: "",
    modality: "presencial",
    location_or_link: "",
    capacity: 0,
    allow_guests: false,
    max_guests: 1,
    cost: "Gratis",
  };

  function updateEvent(patch: Partial<EventConfig>) {
    onChangeMemory({
      ...memory,
      event: { ...eventData, ...patch },
    });
  }

  const tabs: Array<{ id: typeof subTab; label: string; show?: boolean }> = [
    { id: "ficha", label: "Ficha" },
    { id: "servicios", label: `Servicios (${services.length})` },
    { id: "faqs", label: `Preguntas (${faqs.length})` },
    { id: "objeciones", label: `Objeciones (${objections.length})` },
    { id: "documentos", label: `Docs y enlaces (${docsAndLinks.length})` },
    { id: "evento", label: "Evento", show: memory.objective.primary === "confirmar_evento" },
  ];

  return (
    <div className="border border-[#E5E5E5] rounded-[6px] bg-white p-5 space-y-4">
      <div>
        <h3 className="text-[14px] font-semibold text-[#0A0A0A]">4. Conocimiento</h3>
        <p className="text-[12px] text-[#525252] mt-0.5">
          Información oficial que el agente puede compartir y consultar por búsqueda.
        </p>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-[#E5E5E5] pb-3">
        {tabs
          .filter((t) => t.show !== false)
          .map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-2.5 py-1 text-[12px] font-medium rounded-[6px] border transition-colors ${
                subTab === t.id
                  ? "bg-[#0A0A0A] text-white border-[#0A0A0A]"
                  : "bg-white text-[#525252] border-[#E5E5E5] hover:bg-[#FAFAFA]"
              }`}
            >
              {t.label}
            </button>
          ))}
      </div>

      {feedback && (
        <div className="px-3 py-2 rounded-[6px] bg-[#FAFAFA] border border-[#E5E5E5] text-[12px] text-[#0A0A0A]">
          {feedback}
        </div>
      )}

      {/* Ficha de marca */}
      {subTab === "ficha" && (
        <div className="space-y-3">
          <div>
            <label className="block text-[12px] font-medium text-[#525252] mb-1">
              Descripción en una línea (máx. 160 caracteres)
            </label>
            <input
              type="text"
              maxLength={160}
              value={memory.brand_profile.tagline}
              onChange={(e) =>
                onChangeMemory({
                  ...memory,
                  brand_profile: { ...memory.brand_profile, tagline: e.target.value },
                })
              }
              className="w-full h-9 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px] focus:outline-none focus:border-[#0A0A0A]"
            />
            <span className="text-[12px] text-[#A3A3A3] tabular-nums">
              {memory.brand_profile.tagline.length}/160
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-medium text-[#525252] mb-1">Sitio web</label>
              <input
                type="url"
                placeholder="https://..."
                value={memory.brand_profile.website}
                onChange={(e) =>
                  onChangeMemory({
                    ...memory,
                    brand_profile: { ...memory.brand_profile, website: e.target.value },
                  })
                }
                className="w-full h-9 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px] focus:outline-none focus:border-[#0A0A0A]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#525252] mb-1">Cobertura</label>
              <select
                value={memory.brand_profile.coverage}
                onChange={(e) =>
                  onChangeMemory({
                    ...memory,
                    brand_profile: {
                      ...memory.brand_profile,
                      coverage: e.target.value as BrandMemoryData["brand_profile"]["coverage"],
                    },
                  })
                }
                className="w-full h-9 px-3 text-[13px] bg-white border border-[#E5E5E5] rounded-[6px] focus:outline-none focus:border-[#0A0A0A]"
              >
                <option value="Medellín">Medellín</option>
                <option value="Colombia">Colombia</option>
                <option value="Latinoamérica">Latinoamérica</option>
              </select>
            </div>
          </div>
        </div>
      )}

      {/* Servicios */}
      {subTab === "servicios" && (
        <div className="space-y-3">
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={(e) => handleReorder(services, e)}
          >
            <SortableContext items={services.map((s) => s.id)} strategy={verticalListSortingStrategy}>
              <div className="space-y-2">
                {services.map((srv) => {
                  const meta = (srv.metadata || {}) as { price?: string; price_mode?: string };
                  return (
                    <SortableKnowledgeCard
                      key={srv.id}
                      id={srv.id}
                      active={srv.active}
                      onToggle={() => handleToggle(srv)}
                      onDelete={() => handleDelete(srv.id)}
                    >
                      <div className="text-[13px] font-semibold text-[#0A0A0A]">{srv.title}</div>
                      <p className="text-[12px] text-[#525252] mt-0.5">{srv.content}</p>
                      <div className="text-[12px] text-[#A3A3A3] mt-1">
                        Manejo de precio:{" "}
                        {meta.price_mode === "mostrar"
                          ? `Mostrar (${meta.price || "sin valor"})`
                          : meta.price_mode === "desde"
                            ? `Solo "desde" (${meta.price || "sin valor"})`
                            : "Nunca, se habla en la cita"}
                      </div>
                    </SortableKnowledgeCard>
                  );
                })}
              </div>
            </SortableContext>
          </DndContext>

          <div className="p-3 bg-[#FAFAFA] border border-[#E5E5E5] rounded-[6px] space-y-2.5">
            <div className="text-[12px] font-medium text-[#0A0A0A]">Agregar servicio o producto</div>
            <input
              type="text"
              placeholder="Nombre del servicio o producto"
              value={srvTitle}
              onChange={(e) => setSrvTitle(e.target.value)}
              className="w-full h-9 px-3 text-[13px] bg-white border border-[#E5E5E5] rounded-[6px]"
            />
            <input
              type="text"
              maxLength={200}
              placeholder="Descripción corta (máx. 200 caracteres)"
              value={srvDesc}
              onChange={(e) => setSrvDesc(e.target.value)}
              className="w-full h-9 px-3 text-[13px] bg-white border border-[#E5E5E5] rounded-[6px]"
            />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="Precio (ej. $ 450.000 COP / mes)"
                value={srvPrice}
                onChange={(e) => setSrvPrice(e.target.value)}
                className="h-9 px-3 text-[13px] bg-white border border-[#E5E5E5] rounded-[6px]"
              />
              <div className="grid grid-cols-3 border border-[#E5E5E5] rounded-[6px] overflow-hidden bg-white">
                {(
                  [
                    { id: "mostrar", label: "Mostrar" },
                    { id: "desde", label: "Desde" },
                    { id: "nunca", label: "En cita" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSrvPriceMode(opt.id)}
                    className={`text-[12px] font-medium ${
                      srvPriceMode === opt.id ? "bg-[#0A0A0A] text-white" : "text-[#525252]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              disabled={busyAction === "add_service" || !srvTitle.trim()}
              onClick={handleAddService}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium text-white bg-[#0A0A0A] rounded-[6px] disabled:opacity-50"
            >
              <Plus size={16} strokeWidth={1.5} />
              <span>Agregar servicio</span>
            </button>
          </div>
        </div>
      )}

      {/* Preguntas frecuentes */}
      {subTab === "faqs" && (
        <div className="space-y-3">
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={(e) => handleReorder(faqs, e)}
          >
            <SortableContext items={faqs.map((f) => f.id)} strategy={verticalListSortingStrategy}>
              <div className="space-y-2">
                {faqs.map((faq) => (
                  <SortableKnowledgeCard
                    key={faq.id}
                    id={faq.id}
                    active={faq.active}
                    onToggle={() => handleToggle(faq)}
                    onDelete={() => handleDelete(faq.id)}
                  >
                    <div className="text-[13px] font-semibold text-[#0A0A0A]">{faq.title}</div>
                    <p className="text-[12px] text-[#525252] mt-0.5">{faq.content}</p>
                  </SortableKnowledgeCard>
                ))}
              </div>
            </SortableContext>
          </DndContext>

          <div className="p-3 bg-[#FAFAFA] border border-[#E5E5E5] rounded-[6px] space-y-2">
            <input
              type="text"
              placeholder="Pregunta frecuente"
              value={faqQ}
              onChange={(e) => setFaqQ(e.target.value)}
              className="w-full h-9 px-3 text-[13px] bg-white border border-[#E5E5E5] rounded-[6px]"
            />
            <input
              type="text"
              placeholder="Respuesta corta"
              value={faqA}
              onChange={(e) => setFaqA(e.target.value)}
              className="w-full h-9 px-3 text-[13px] bg-white border border-[#E5E5E5] rounded-[6px]"
            />
            <button
              type="button"
              disabled={busyAction === "add_faq" || !faqQ.trim() || !faqA.trim()}
              onClick={handleAddFaq}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium text-white bg-[#0A0A0A] rounded-[6px] disabled:opacity-50"
            >
              <Plus size={16} strokeWidth={1.5} />
              <span>Agregar pregunta</span>
            </button>
          </div>
        </div>
      )}

      {/* Objeciones */}
      {subTab === "objeciones" && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {PRESET_OBJECTIONS.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={() => setObjTitle(chip.label)}
                className={`px-2.5 py-1 text-[12px] rounded-[4px] border ${
                  objTitle === chip.label
                    ? "bg-[#0A0A0A] text-white border-[#0A0A0A]"
                    : "bg-[#FAFAFA] text-[#525252] border-[#E5E5E5] hover:border-[#0A0A0A]"
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          <div className="space-y-2">
            {objections.map((obj) => (
              <SortableKnowledgeCard
                key={obj.id}
                id={obj.id}
                active={obj.active}
                onToggle={() => handleToggle(obj)}
                onDelete={() => handleDelete(obj.id)}
              >
                <div className="text-[13px] font-semibold text-[#0A0A0A]">{obj.title}</div>
                <p className="text-[12px] text-[#525252] mt-0.5">{obj.content}</p>
              </SortableKnowledgeCard>
            ))}
          </div>

          <div className="p-3 bg-[#FAFAFA] border border-[#E5E5E5] rounded-[6px] space-y-2">
            <input
              type="text"
              placeholder="Objeción (elige un chip arriba o escribe una propia)"
              value={objTitle}
              onChange={(e) => setObjTitle(e.target.value)}
              className="w-full h-9 px-3 text-[13px] bg-white border border-[#E5E5E5] rounded-[6px]"
            />
            <input
              type="text"
              placeholder="Respuesta corta sugerida"
              value={objReply}
              onChange={(e) => setObjReply(e.target.value)}
              className="w-full h-9 px-3 text-[13px] bg-white border border-[#E5E5E5] rounded-[6px]"
            />
            <button
              type="button"
              disabled={busyAction === "add_obj" || !objTitle.trim() || !objReply.trim()}
              onClick={handleAddObjection}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium text-white bg-[#0A0A0A] rounded-[6px] disabled:opacity-50"
            >
              <Plus size={16} strokeWidth={1.5} />
              <span>Guardar objeción</span>
            </button>
          </div>
        </div>
      )}

      {/* Documentos y enlaces */}
      {subTab === "documentos" && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="flex items-center justify-center gap-2 h-10 px-3 border border-dashed border-[#E5E5E5] rounded-[6px] bg-[#FAFAFA] hover:border-[#0A0A0A] cursor-pointer text-[13px] font-medium text-[#0A0A0A]">
              <Upload size={16} strokeWidth={1.5} />
              <span>{busyAction === "upload" ? "Procesando archivo..." : "Subir PDF, DOCX o TXT"}</span>
              <input
                type="file"
                accept=".pdf,.docx,.txt,application/pdf,text/plain"
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>

            <div className="flex gap-2">
              <input
                type="url"
                placeholder="https://sitio.com/info"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                className="flex-1 h-10 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px]"
              />
              <button
                type="button"
                disabled={busyAction === "url" || !urlInput.trim()}
                onClick={handleAddUrl}
                className="h-10 px-3 inline-flex items-center gap-1.5 bg-[#0A0A0A] text-white text-[12px] font-medium rounded-[6px] disabled:opacity-50"
              >
                <Link2 size={16} strokeWidth={1.5} />
                <span>Leer URL</span>
              </button>
            </div>
          </div>

          <div className="space-y-2">
            {docsAndLinks.map((doc) => {
              const meta = (doc.metadata || {}) as { url?: string; chars?: number };
              return (
                <SortableKnowledgeCard
                  key={doc.id}
                  id={doc.id}
                  active={doc.active}
                  onToggle={() => handleToggle(doc)}
                  onDelete={() => handleDelete(doc.id)}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[13px] font-semibold text-[#0A0A0A] truncate">
                      {doc.title}
                    </div>
                    {doc.kind === "enlace" && meta.url && (
                      <button
                        type="button"
                        disabled={busyAction === `refresh-${doc.id}`}
                        onClick={() => handleRefreshUrl(doc)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 text-[12px] text-[#525252] border border-[#E5E5E5] rounded-[4px] hover:text-[#0A0A0A]"
                      >
                        <RefreshCw size={16} strokeWidth={1.5} />
                        <span>Actualizar</span>
                      </button>
                    )}
                  </div>
                  <p className="text-[12px] text-[#525252] mt-1 line-clamp-2">{doc.content}</p>
                  <div className="text-[12px] text-[#A3A3A3] mt-1 tabular-nums">
                    {doc.kind === "enlace" ? meta.url : "Documento"} · {doc.content.length} caracteres indexados
                  </div>
                </SortableKnowledgeCard>
              );
            })}
          </div>
        </div>
      )}

      {/* Tarjeta de Evento (§7.2-4, solo si objetivo = confirmar_evento) */}
      {subTab === "evento" && memory.objective.primary === "confirmar_evento" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="md:col-span-2">
            <label className="block text-[12px] font-medium text-[#525252] mb-1">Nombre del evento</label>
            <input
              type="text"
              value={eventData.name}
              onChange={(e) => updateEvent({ name: e.target.value })}
              placeholder="Ej. Lanzamiento 11DIEZ para contadores"
              className="w-full h-9 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px]"
            />
          </div>
          <div>
            <label className="block text-[12px] font-medium text-[#525252] mb-1">Fecha</label>
            <input
              type="date"
              value={eventData.date}
              onChange={(e) => updateEvent({ date: e.target.value })}
              className="w-full h-9 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px]"
            />
          </div>
          <div>
            <label className="block text-[12px] font-medium text-[#525252] mb-1">Hora</label>
            <input
              type="time"
              value={eventData.time}
              onChange={(e) => updateEvent({ time: e.target.value })}
              className="w-full h-9 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px]"
            />
          </div>
          <div>
            <label className="block text-[12px] font-medium text-[#525252] mb-1">Modalidad</label>
            <div className="grid grid-cols-2 border border-[#E5E5E5] rounded-[6px] overflow-hidden h-9">
              {(["presencial", "virtual"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => updateEvent({ modality: m })}
                  className={`text-[12px] font-medium capitalize ${
                    eventData.modality === m ? "bg-[#0A0A0A] text-white" : "text-[#525252]"
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-[12px] font-medium text-[#525252] mb-1">
              {eventData.modality === "presencial" ? "Lugar" : "Enlace"}
            </label>
            <input
              type="text"
              value={eventData.location_or_link}
              onChange={(e) => updateEvent({ location_or_link: e.target.value })}
              className="w-full h-9 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px]"
            />
          </div>
          <div>
            <label className="block text-[12px] font-medium text-[#525252] mb-1">Cupos</label>
            <input
              type="number"
              min={0}
              value={eventData.capacity}
              onChange={(e) => updateEvent({ capacity: Number(e.target.value) || 0 })}
              className="w-full h-9 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px] tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[12px] font-medium text-[#525252] mb-1">Costo</label>
            <input
              type="text"
              value={eventData.cost}
              onChange={(e) => updateEvent({ cost: e.target.value })}
              placeholder="Gratis o valor"
              className="w-full h-9 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px]"
            />
          </div>
          <div className="md:col-span-2 flex items-center justify-between p-3 bg-[#FAFAFA] border border-[#E5E5E5] rounded-[6px]">
            <span className="text-[13px] text-[#0A0A0A]">Permite acompañantes</span>
            <div className="flex items-center gap-3">
              {eventData.allow_guests && (
                <input
                  type="number"
                  min={1}
                  max={10}
                  aria-label="Máximo acompañantes"
                  value={eventData.max_guests}
                  onChange={(e) => updateEvent({ max_guests: Number(e.target.value) || 1 })}
                  className="w-16 h-8 px-2 text-[12px] bg-white border border-[#E5E5E5] rounded-[6px] tabular-nums"
                />
              )}
              <button
                type="button"
                onClick={() => updateEvent({ allow_guests: !eventData.allow_guests })}
                aria-pressed={eventData.allow_guests}
                className={`relative inline-flex h-5 w-9 items-center rounded-full ${
                  eventData.allow_guests ? "bg-[#0A0A0A]" : "bg-[#E5E5E5]"
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                    eventData.allow_guests ? "translate-x-4" : "translate-x-1"
                  }`}
                />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
