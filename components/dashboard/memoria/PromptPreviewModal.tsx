"use client";

import { useState } from "react";
import { Copy, Check, X } from "lucide-react";

interface PromptPreviewModalProps {
  prompt: string;
  onClose: () => void;
}

export function PromptPreviewModal({ prompt, onClose }: PromptPreviewModalProps) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors in jsdom
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Vista previa del prompt generado"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
    >
      <div className="bg-white border border-[#E5E5E5] rounded-[6px] shadow-sm w-full max-w-3xl max-h-[85vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#E5E5E5]">
          <div>
            <h3 className="text-[14px] font-semibold text-[#0A0A0A]">
              Prompt compilado (solo lectura)
            </h3>
            <p className="text-[12px] text-[#525252] mt-0.5">
              Generado automáticamente desde las opciones de la Memoria y la pestaña General.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar vista previa"
            className="p-1.5 text-[#525252] hover:text-[#0A0A0A] border border-[#E5E5E5] rounded-[6px] hover:bg-[#FAFAFA]"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        <div className="p-5 flex-1 overflow-y-auto">
          <pre className="text-[12px] leading-relaxed text-[#0A0A0A] bg-[#FAFAFA] p-4 rounded-[6px] border border-[#E5E5E5] whitespace-pre-wrap break-words select-text font-sans">
            {prompt}
          </pre>
        </div>

        <div className="flex items-center justify-between px-5 py-3 border-t border-[#E5E5E5] bg-[#FAFAFA]">
          <span className="text-[12px] text-[#525252] tabular-nums">
            {prompt.length} caracteres
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded-[6px] hover:bg-[#FAFAFA]"
            >
              {copied ? <Check size={16} strokeWidth={1.5} /> : <Copy size={16} strokeWidth={1.5} />}
              <span>{copied ? "Copiado" : "Copiar prompt"}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-[13px] font-medium text-white bg-[#0A0A0A] rounded-[6px] hover:bg-[#0A0A0A]/90"
            >
              Cerrar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
