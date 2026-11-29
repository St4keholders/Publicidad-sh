"use client";

import type { ReactNode } from "react";
import { List } from "lucide-react";
import { parseInteractivePayload } from "@/lib/whatsapp/interactive";

export interface InteractivePreviewProps {
  body: string | null;
  transcript?: string | null;
  interactive: Record<string, unknown> | null | undefined;
  isOut: boolean;
  meta?: ReactNode;
  hasHeader?: boolean;
}

/**
 * Renderiza el cuerpo y los elementos interactivos de WhatsApp (botones salientes,
 * listas salientes y respuestas entrantes button_reply / list_reply / template_button)
 * siguiendo el sistema de diseño §10. Nunca muestra JSON crudo.
 */
export function InteractivePreview({
  body,
  transcript = null,
  interactive,
  isOut,
  meta,
  hasHeader = false,
}: InteractivePreviewProps) {
  const parsed = parseInteractivePayload(interactive);
  const topPad = hasHeader ? "pt-0" : "pt-2.5";

  const dividerClass = isOut
    ? "border-[rgba(255,255,255,0.2)] divide-[rgba(255,255,255,0.2)]"
    : "border-[#E5E5E5] divide-[#E5E5E5]";

  // 1. Botones salientes (cuerpo una sola vez + filas de ancho completo de 13 px centradas)
  if (parsed?.kind === "outbound_buttons") {
    const displayBody = (transcript || body || parsed.text || "").trim();

    return (
      <div>
        <div className={`px-3.5 ${topPad} pb-2`}>
          {displayBody && <div className="whitespace-pre-wrap break-words">{displayBody}</div>}
          {meta && <div className="mt-1">{meta}</div>}
        </div>

        <div className={`border-t divide-y ${dividerClass}`}>
          {parsed.buttons.map((btn, idx) => (
            <div
              key={`${btn.id}-${idx}`}
              className={`w-full px-3.5 py-2 text-center text-[13px] font-medium ${
                isOut ? "text-white" : "text-[#0A0A0A]"
              }`}
            >
              {btn.title}
            </div>
          ))}
        </div>
      </div>
    );
  }

  // 2. Lista saliente (cuerpo + fila con ícono List y etiqueta + opciones de 12 px)
  if (parsed?.kind === "outbound_list") {
    const displayBody = (transcript || body || parsed.text || "").trim();

    return (
      <div>
        <div className={`px-3.5 ${topPad} pb-2`}>
          {displayBody && <div className="whitespace-pre-wrap break-words">{displayBody}</div>}
          {meta && <div className="mt-1">{meta}</div>}
        </div>

        <div className={`border-t divide-y ${dividerClass}`}>
          <div
            className={`w-full px-3.5 py-2 flex items-center justify-center gap-1.5 text-center text-[13px] font-medium ${
              isOut ? "text-white" : "text-[#0A0A0A]"
            }`}
          >
            <List size={16} strokeWidth={1.5} aria-hidden="true" />
            <span>{parsed.buttonLabel}</span>
          </div>

          {parsed.rows.map((row, idx) => (
            <div key={`${row.id}-${idx}`} className="w-full px-3.5 py-1.5 text-[12px]">
              <div className={isOut ? "font-medium text-white" : "font-medium text-[#0A0A0A]"}>
                {row.title}
              </div>
              {row.description && (
                <div className={isOut ? "text-white/75" : "text-[#525252]"}>
                  {row.description}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }

  // 3. Respuesta del contacto a un botón o una lista (etiqueta pequeña "Tocó: <título>" encima del texto)
  if (parsed?.kind === "inbound_reply") {
    const displayBody = (transcript || body || parsed.title || "").trim();

    return (
      <div className={`px-3.5 ${topPad} pb-2.5`}>
        <div className={`text-[12px] mb-0.5 ${isOut ? "text-white/75" : "text-[#525252]"}`}>
          Tocó: {parsed.title}
        </div>
        <div className="whitespace-pre-wrap break-words">{displayBody || "[Mensaje]"}</div>
        {parsed.description && parsed.description !== displayBody && (
          <div className={`text-[12px] mt-0.5 ${isOut ? "text-white/75" : "text-[#525252]"}`}>
            {parsed.description}
          </div>
        )}
        {meta && <div className="mt-1">{meta}</div>}
      </div>
    );
  }

  // 4. Forma desconocida o mensaje sin interactivo: mostrar únicamente el cuerpo (nunca JSON crudo)
  const fallbackBody = (transcript || body || "[Mensaje]").trim();
  return (
    <div className={`px-3.5 ${topPad} pb-2.5`}>
      <div className="whitespace-pre-wrap break-words">{fallbackBody}</div>
      {meta && <div className="mt-1">{meta}</div>}
    </div>
  );
}
