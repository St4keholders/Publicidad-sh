"use client";

import { useState } from "react";
import { Plus, RefreshCw, Copy, Edit3, Eye } from "lucide-react";
import { BrandBadge, StatusBadge, type BrandKey } from "@/components/ui/BrandBadge";
import {
  TemplateBuilderModal,
  type TemplateRecord,
} from "@/components/dashboard/plantillas/TemplateBuilderModal";
import { TemplateViewModal } from "@/components/dashboard/plantillas/TemplateViewModal";

interface BrandOption {
  id: string;
  key: BrandKey;
  name: string;
}

interface ContactFieldOption {
  key: string;
  label: string;
}

interface TemplatesTabProps {
  brands: BrandOption[];
  contactFields: ContactFieldOption[];
  initialTemplates: TemplateRecord[];
}

const STATUS_LABELS: Record<TemplateRecord["status"], { label: string; tone: "neutral" | "green" | "amber" | "red" }> = {
  draft: { label: "Borrador", tone: "neutral" },
  PENDING: { label: "En revisión", tone: "amber" },
  APPROVED: { label: "Aprobada", tone: "green" },
  REJECTED: { label: "Rechazada", tone: "red" },
  PAUSED: { label: "Pausada", tone: "amber" },
  DISABLED: { label: "Deshabilitada", tone: "red" },
};

const QUALITY_TONES: Record<TemplateRecord["quality"], "neutral" | "green" | "amber" | "red"> = {
  GREEN: "green",
  YELLOW: "amber",
  RED: "red",
  UNKNOWN: "neutral",
};

export function TemplatesTab({ brands, contactFields, initialTemplates }: TemplatesTabProps) {
  const [templates, setTemplates] = useState<TemplateRecord[]>(initialTemplates);
  const [brandFilter, setBrandFilter] = useState<string>("all");
  const [editing, setEditing] = useState<TemplateRecord | null>(null);
  const [showBuilder, setShowBuilder] = useState(false);
  const [viewing, setViewing] = useState<TemplateRecord | null>(null);
  const fieldLabels: Record<string, string> = {
    first_name: "Nombre",
    last_name: "Apellido",
    company: "Empresa",
    city: "Ciudad",
    role: "Cargo",
    ...Object.fromEntries(contactFields.map((f) => [f.key, f.label])),
  };
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const visible = templates.filter((t) => brandFilter === "all" || t.brand_id === brandFilter);

  async function handleSyncMeta() {
    setSyncing(true);
    setMessage(null);
    try {
      const res = await fetch("/api/templates/sync", { method: "POST" });
      const data = (await res.json()) as { ok?: boolean; updatedCount?: number; error?: string };
      if (!res.ok) {
        setMessage(data.error || "No se pudo sincronizar con Meta.");
        return;
      }
      const listRes = await fetch("/api/templates");
      if (listRes.ok) {
        const listData = (await listRes.json()) as { items: TemplateRecord[] };
        setTemplates(listData.items);
      }
      setMessage(`Sincronización completa (${data.updatedCount ?? 0} plantillas actualizadas).`);
    } finally {
      setSyncing(false);
    }
  }

  async function handleDuplicate(tpl: TemplateRecord) {
    setMessage(null);
    const res = await fetch(`/api/templates/${tpl.id}`, { method: "POST" });
    const data = (await res.json()) as { ok?: boolean; template?: TemplateRecord; error?: string };
    if (!res.ok || !data.template) {
      setMessage(data.error || "Error duplicando plantilla.");
      return;
    }
    setTemplates((prev) => [data.template!, ...prev]);
    setEditing(data.template);
    setShowBuilder(true);
  }

  function handleSaved(saved: TemplateRecord) {
    setTemplates((prev) => {
      const exists = prev.some((t) => t.id === saved.id);
      return exists ? prev.map((t) => (t.id === saved.id ? saved : t)) : [saved, ...prev];
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setBrandFilter("all")}
            className={`h-8 px-3 text-[12px] font-medium rounded-[6px] border ${
              brandFilter === "all"
                ? "bg-[#0A0A0A] text-white border-[#0A0A0A]"
                : "bg-white text-[#525252] border-[#E5E5E5]"
            }`}
          >
            Todas
          </button>
          {brands.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => setBrandFilter(b.id)}
              className={`h-8 px-3 text-[12px] font-medium rounded-[6px] border ${
                brandFilter === b.id
                  ? "bg-[#0A0A0A] text-white border-[#0A0A0A]"
                  : "bg-white text-[#525252] border-[#E5E5E5]"
              }`}
            >
              {b.name}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={syncing}
            onClick={handleSyncMeta}
            className="inline-flex items-center gap-1.5 h-9 px-3 text-[13px] font-medium text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded-[6px] hover:bg-[#FAFAFA]"
          >
            <RefreshCw size={16} strokeWidth={1.5} />
            <span>{syncing ? "Sincronizando..." : "Sincronizar con Meta"}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setEditing(null);
              setShowBuilder(true);
            }}
            className="inline-flex items-center gap-1.5 h-9 px-3 text-[13px] font-medium text-white bg-[#0A0A0A] rounded-[6px]"
          >
            <Plus size={16} strokeWidth={1.5} />
            <span>Nueva plantilla</span>
          </button>
        </div>
      </div>

      {message && (
        <div className="px-3 py-2 rounded-[6px] bg-[#FAFAFA] border border-[#E5E5E5] text-[13px] text-[#0A0A0A]">
          {message}
        </div>
      )}

      <div className="border border-[#E5E5E5] rounded-[6px] bg-white overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead className="bg-[#FAFAFA] border-b border-[#E5E5E5] text-[12px] font-medium text-[#525252]">
            <tr>
              <th className="py-2.5 px-3">Plantilla</th>
              <th className="py-2.5 px-3">Marca</th>
              <th className="py-2.5 px-3">Categoría</th>
              <th className="py-2.5 px-3">Estado</th>
              <th className="py-2.5 px-3">Calidad</th>
              <th className="py-2.5 px-3 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E5E5E5] text-[13px]">
            {visible.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-[#525252]">
                  No hay plantillas para esta selección.
                </td>
              </tr>
            ) : (
              visible.map((tpl) => {
                const st = STATUS_LABELS[tpl.status] || STATUS_LABELS.draft;
                const brandObj = tpl.brands || brands.find((b) => b.id === tpl.brand_id);
                return (
                  <tr key={tpl.id} className="hover:bg-[#FAFAFA]">
                    <td className="py-2.5 px-3">
                      <button
                        type="button"
                        onClick={() => setViewing(tpl)}
                        className="font-medium text-[#0A0A0A] hover:underline text-left"
                      >
                        {tpl.name}
                      </button>
                      <div className="text-[12px] text-[#525252] line-clamp-1 max-w-md">
                        {tpl.body}
                      </div>
                      {tpl.rejected_reason && (
                        <div className="text-[12px] text-[#B91C1C] mt-0.5">
                          Motivo de rechazo: {tpl.rejected_reason}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      {brandObj && <BrandBadge brand={brandObj.key} />}
                    </td>
                    <td className="py-2.5 px-3 text-[12px] text-[#525252]">{tpl.category}</td>
                    <td className="py-2.5 px-3">
                      <StatusBadge tone={st.tone}>{st.label}</StatusBadge>
                    </td>
                    <td className="py-2.5 px-3">
                      <StatusBadge tone={QUALITY_TONES[tpl.quality]}>{tpl.quality}</StatusBadge>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setViewing(tpl)}
                          aria-label={`Ver plantilla ${tpl.name}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[12px] text-[#0A0A0A] border border-[#E5E5E5] rounded-[6px] bg-white hover:bg-[#FAFAFA]"
                        >
                          <Eye size={14} strokeWidth={1.5} />
                          <span>Ver</span>
                        </button>
                        {tpl.status !== "APPROVED" && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditing(tpl);
                              setShowBuilder(true);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[12px] text-[#0A0A0A] border border-[#E5E5E5] rounded-[6px] bg-white hover:bg-[#FAFAFA]"
                          >
                            <Edit3 size={14} strokeWidth={1.5} />
                            <span>Editar</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDuplicate(tpl)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[12px] text-[#525252] border border-[#E5E5E5] rounded-[6px] bg-white hover:text-[#0A0A0A]"
                        >
                          <Copy size={14} strokeWidth={1.5} />
                          <span>Duplicar y corregir</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {viewing && (
        <TemplateViewModal
          template={viewing}
          brand={viewing.brands || brands.find((b) => b.id === viewing.brand_id)}
          statusLabel={STATUS_LABELS[viewing.status] || STATUS_LABELS.draft}
          fieldLabels={fieldLabels}
          onClose={() => setViewing(null)}
          onDuplicate={() => {
            const tpl = viewing;
            setViewing(null);
            void handleDuplicate(tpl);
          }}
          onEdit={
            viewing.status !== "APPROVED"
              ? () => {
                  setEditing(viewing);
                  setViewing(null);
                  setShowBuilder(true);
                }
              : undefined
          }
        />
      )}

      {showBuilder && (
        <TemplateBuilderModal
          brands={brands}
          contactFields={contactFields}
          initialTemplate={editing}
          onClose={() => {
            setShowBuilder(false);
            setEditing(null);
          }}
          onSaved={handleSaved}
        />
      )}
    </div>
  );
}
