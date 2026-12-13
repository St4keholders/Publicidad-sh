"use client";

import { X, Copy, Edit3, ExternalLink } from "lucide-react";
import { BrandBadge, StatusBadge, type BrandKey } from "@/components/ui/BrandBadge";
import { TemplatePhonePreview } from "@/components/dashboard/plantillas/TemplatePhonePreview";
import type { TemplateRecord } from "@/components/dashboard/plantillas/TemplateBuilderModal";

interface Props {
  template: TemplateRecord;
  brand?: { key: BrandKey; name: string } | null;
  statusLabel: { label: string; tone: "neutral" | "green" | "amber" | "red" };
  fieldLabels: Record<string, string>;
  onClose: () => void;
  onDuplicate: () => void;
  onEdit?: () => void;
}

const CATEGORY_LABELS: Record<string, string> = {
  MARKETING: "Marketing (promoción)",
  UTILITY: "Utilidad (información de servicio)",
  AUTHENTICATION: "Autenticación",
};

const BUTTON_LABELS: Record<string, string> = {
  QUICK_REPLY: "Respuesta rápida",
  URL: "Enlace",
  PHONE_NUMBER: "Llamar",
  COPY_CODE: "Copiar código",
};

function fmt(date: string | null) {
  if (!date) return "—";
  return new Date(date).toLocaleString("es-CO", { timeZone: "America/Bogota", dateStyle: "medium", timeStyle: "short" });
}

export function TemplateViewModal({ template, brand, statusLabel, fieldLabels, onClose, onDuplicate, onEdit }: Props) {
  const hasMedia = ["image", "video", "document"].includes(template.header?.type) && Boolean(template.header?.storage_path);
  const mediaUrl = hasMedia ? `/api/templates/${template.id}/media` : null;
  const variables = template.variables || [];
  const buttons = template.buttons || [];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Plantilla ${template.name}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="bg-white border border-[#E5E5E5] rounded-[6px] shadow-sm w-full max-w-4xl max-h-[90vh] flex flex-col">
        <div className="px-5 py-4 border-b border-[#E5E5E5] flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-[15px] font-semibold text-[#0A0A0A] truncate">{template.name}</h3>
            <div className="flex flex-wrap items-center gap-2 mt-1.5">
              {brand && <BrandBadge brand={brand.key} />}
              <StatusBadge tone={statusLabel.tone}>{statusLabel.label}</StatusBadge>
              <span className="text-[12px] text-[#525252]">{CATEGORY_LABELS[template.category] || template.category}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar plantilla"
            className="p-1.5 text-[#525252] hover:text-[#0A0A0A] border border-[#E5E5E5] rounded-[6px]"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        <div className="p-5 flex-1 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-5">
          <TemplatePhonePreview
            header={template.header || { type: "none" }}
            body={template.body}
            footer={template.footer}
            buttons={buttons}
            variables={variables}
            mediaUrl={mediaUrl}
          />

          <div className="space-y-4 text-[13px]">
            {template.rejected_reason && (
              <div className="p-3 rounded-[6px] bg-[#B91C1C]/5 border border-[#B91C1C]/20 text-[#B91C1C]">
                Motivo de rechazo: {template.rejected_reason}
              </div>
            )}

            <section>
              <h4 className="text-[12px] font-semibold text-[#525252] mb-1.5">Texto completo</h4>
              <p className="whitespace-pre-wrap text-[#0A0A0A] bg-[#FAFAFA] border border-[#E5E5E5] rounded-[6px] p-3">
                {template.body}
              </p>
            </section>

            {variables.length > 0 && (
              <section>
                <h4 className="text-[12px] font-semibold text-[#525252] mb-1.5">Variables</h4>
                <ul className="space-y-1">
                  {variables.map((v) => (
                    <li key={v.name} className="flex gap-2">
                      <code className="text-[12px] bg-[#FAFAFA] border border-[#E5E5E5] rounded px-1">{`{{${v.name}}}`}</code>
                      <span className="text-[#525252]">
                        {fieldLabels[v.field] || v.field} · ej. “{v.example}”
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {buttons.length > 0 && (
              <section>
                <h4 className="text-[12px] font-semibold text-[#525252] mb-1.5">Botones</h4>
                <ul className="space-y-1">
                  {buttons.map((b, i) => (
                    <li key={i} className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-[#0A0A0A]">{b.text}</span>
                      <span className="text-[12px] text-[#737373]">{BUTTON_LABELS[b.type] || b.type}</span>
                      {b.url && (
                        <a href={b.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[12px] underline text-[#525252] break-all">
                          {b.url} <ExternalLink size={12} />
                        </a>
                      )}
                      {b.phone_number && <span className="text-[12px] text-[#525252]">{b.phone_number}</span>}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {hasMedia && (
              <section>
                <h4 className="text-[12px] font-semibold text-[#525252] mb-1.5">Archivo del encabezado</h4>
                <a href={mediaUrl!} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline text-[#0A0A0A]">
                  {template.header.file_name || "Abrir archivo"} <ExternalLink size={12} />
                </a>
              </section>
            )}

            <section className="grid grid-cols-2 gap-x-3 gap-y-1 text-[12px] text-[#525252]">
              <span>Idioma</span>
              <span className="text-[#0A0A0A]">{template.language}</span>
              <span>Enviada a Meta</span>
              <span className="text-[#0A0A0A]">{fmt(template.submitted_at)}</span>
              <span>Última sincronización</span>
              <span className="text-[#0A0A0A]">{fmt(template.synced_at)}</span>
              <span>Creada</span>
              <span className="text-[#0A0A0A]">{fmt(template.created_at)}</span>
            </section>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-[#E5E5E5] bg-[#FAFAFA] flex items-center justify-end gap-2">
          {onEdit && (
            <button
              type="button"
              onClick={onEdit}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-[13px] text-[#0A0A0A] border border-[#E5E5E5] rounded-[6px] bg-white"
            >
              <Edit3 size={14} strokeWidth={1.5} /> Editar
            </button>
          )}
          <button
            type="button"
            onClick={onDuplicate}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-[13px] text-[#0A0A0A] border border-[#E5E5E5] rounded-[6px] bg-white"
          >
            <Copy size={14} strokeWidth={1.5} /> Duplicar y corregir
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-[13px] font-medium text-white bg-[#0A0A0A] rounded-[6px]"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}
