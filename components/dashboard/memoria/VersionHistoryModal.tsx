"use client";

import { RotateCcw, X } from "lucide-react";
import { StatusBadge } from "@/components/ui/BrandBadge";
import { formatDateTimeColombia } from "@/lib/utils/format-colombia";

export interface MemoryVersionSummary {
  id: string;
  version: number;
  status: string;
  created_by: string | null;
  created_at: string;
  published_at: string | null;
}

interface VersionHistoryModalProps {
  versions: MemoryVersionSummary[];
  onRestore: (versionId: string) => Promise<void>;
  onClose: () => void;
  isRestoring: boolean;
}

export function VersionHistoryModal({
  versions,
  onRestore,
  onClose,
  isRestoring,
}: VersionHistoryModalProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Historial de versiones de la Memoria"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
    >
      <div className="bg-white border border-[#E5E5E5] rounded-[6px] shadow-sm w-full max-w-2xl max-h-[85vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#E5E5E5]">
          <div>
            <h3 className="text-[14px] font-semibold text-[#0A0A0A]">
              Historial de versiones
            </h3>
            <p className="text-[12px] text-[#525252] mt-0.5">
              Restaura cualquier versión anterior como borrador editable sin perder el historial.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar historial"
            className="p-1.5 text-[#525252] hover:text-[#0A0A0A] border border-[#E5E5E5] rounded-[6px] hover:bg-[#FAFAFA]"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        <div className="p-5 flex-1 overflow-y-auto">
          {versions.length === 0 ? (
            <div className="text-center py-8 text-[13px] text-[#525252]">
              No hay versiones registradas todavía.
            </div>
          ) : (
            <div className="divide-y divide-[#E5E5E5] border border-[#E5E5E5] rounded-[6px]">
              {versions.map((v) => {
                const tone =
                  v.status === "published"
                    ? "green"
                    : v.status === "draft"
                      ? "amber"
                      : "neutral";
                const label =
                  v.status === "published"
                    ? "Publicada"
                    : v.status === "draft"
                      ? "Borrador"
                      : "Archivada";

                return (
                  <div
                    key={v.id}
                    className="flex items-center justify-between p-4 bg-white hover:bg-[#FAFAFA]"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-semibold text-[#0A0A0A] tabular-nums">
                          Versión {v.version}
                        </span>
                        <StatusBadge tone={tone}>{label}</StatusBadge>
                      </div>
                      <div className="text-[12px] text-[#525252] mt-1 tabular-nums">
                        {formatDateTimeColombia(v.published_at || v.created_at)} · Autor:{" "}
                        {v.created_by || "Sistema"}
                      </div>
                    </div>

                    {v.status !== "draft" && (
                      <button
                        type="button"
                        onClick={() => onRestore(v.id)}
                        disabled={isRestoring}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded-[6px] hover:bg-[#FAFAFA] disabled:opacity-50"
                      >
                        <RotateCcw size={16} strokeWidth={1.5} />
                        <span>{isRestoring ? "Restaurando..." : "Restaurar"}</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex justify-end px-5 py-3 border-t border-[#E5E5E5] bg-[#FAFAFA]">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-[13px] font-medium text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded-[6px] hover:bg-[#FAFAFA]"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}
