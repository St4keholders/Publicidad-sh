"use client";

import { ExternalLink, Phone, Copy, FileText, Image as ImageIcon, Video } from "lucide-react";
import type {
  TemplateButton,
  TemplateHeader,
  TemplateVariable,
} from "@/lib/templates/meta-builder";
import { groupTemplateButtons } from "@/lib/templates/meta-builder";

interface TemplatePhonePreviewProps {
  header: TemplateHeader;
  body: string;
  footer?: string | null;
  buttons: TemplateButton[];
  variables: TemplateVariable[];
  /** Enlace al archivo real del encabezado (imagen/video/documento), si existe. */
  mediaUrl?: string | null;
}

function interpolateExamples(text: string, variables: TemplateVariable[]): string {
  const map = new Map(variables.map((v) => [v.name.toLowerCase(), v.example]));
  return text.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, rawKey) => {
    const val = map.get(String(rawKey).toLowerCase());
    return val && val.trim() ? val.trim() : `{{${rawKey}}}`;
  });
}

export function TemplatePhonePreview({
  header,
  body,
  footer,
  buttons,
  variables,
  mediaUrl,
}: TemplatePhonePreviewProps) {
  const renderedHeaderText =
    header.type === "text" && header.text
      ? interpolateExamples(header.text, variables)
      : "";
  const renderedBody = interpolateExamples(body || "Escribe el cuerpo de tu mensaje...", variables);
  const groupedButtons = groupTemplateButtons(buttons);

  return (
    <div
      aria-label="Vista previa en vivo de WhatsApp"
      className="border border-[#E5E5E5] rounded-[6px] bg-[#FAFAFA] p-4 flex flex-col"
    >
      <div className="flex items-center justify-between pb-3 mb-3 border-b border-[#E5E5E5]">
        <div>
          <div className="text-[13px] font-semibold text-[#0A0A0A]">Stakeholders</div>
          <div className="text-[12px] text-[#A3A3A3] tabular-nums">+57 300 040 7218</div>
        </div>
        <span className="text-[12px] text-[#525252]">Vista previa</span>
      </div>

      {/* Burbuja blanca con borde sobre fondo #FAFAFA (§8 Fase 04 Paso 2) */}
      <div className="bg-white border border-[#E5E5E5] rounded-[6px] overflow-hidden">
        {/* Encabezado */}
        {header.type === "text" && renderedHeaderText && (
          <div className="px-3.5 pt-3 text-[13px] font-semibold text-[#0A0A0A]">
            {renderedHeaderText}
          </div>
        )}

        {header.type === "image" && mediaUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={mediaUrl} alt={header.file_name || "Imagen de la plantilla"} className="w-full max-h-80 object-cover border-b border-[#E5E5E5]" />
        )}

        {header.type === "video" && mediaUrl && (
          <video src={mediaUrl} controls className="w-full max-h-80 bg-black border-b border-[#E5E5E5]" />
        )}

        {header.type === "image" && !mediaUrl && (
          <div className="h-32 bg-[#FAFAFA] border-b border-[#E5E5E5] flex flex-col items-center justify-center text-[#525252] text-[12px] gap-1">
            <ImageIcon size={20} strokeWidth={1.5} />
            <span>{header.file_name || "Imagen adjunta"}</span>
          </div>
        )}

        {header.type === "video" && !mediaUrl && (
          <div className="h-32 bg-[#FAFAFA] border-b border-[#E5E5E5] flex flex-col items-center justify-center text-[#525252] text-[12px] gap-1">
            <Video size={20} strokeWidth={1.5} />
            <span>{header.file_name || "Video adjunto"}</span>
          </div>
        )}

        {header.type === "document" && (
          <div className="px-3.5 py-2.5 bg-[#FAFAFA] border-b border-[#E5E5E5] flex items-center gap-2 text-[#0A0A0A] text-[12px]">
            <FileText size={16} strokeWidth={1.5} />
            {mediaUrl ? (
              <a href={mediaUrl} target="_blank" rel="noreferrer" className="truncate underline">
                {header.file_name || "Documento PDF"}
              </a>
            ) : (
              <span className="truncate">{header.file_name || "Documento PDF"}</span>
            )}
          </div>
        )}

        {/* Cuerpo */}
        <div className="px-3.5 py-3 text-[13px] text-[#0A0A0A] leading-relaxed whitespace-pre-wrap break-words">
          {renderedBody}
        </div>

        {/* Pie */}
        {footer && footer.trim() && (
          <div className="px-3.5 pb-2.5 text-[12px] text-[#A3A3A3]">{footer}</div>
        )}

        {/* Botones como filas debajo */}
        {groupedButtons.length > 0 && (
          <div className="border-t border-[#E5E5E5] divide-y divide-[#E5E5E5]">
            {groupedButtons.map((btn, idx) => (
              <div
                key={`${btn.type}-${idx}`}
                className="px-3 py-2 text-center text-[13px] font-medium text-[#0A0A0A] flex items-center justify-center gap-1.5"
              >
                {btn.type === "URL" && <ExternalLink size={14} strokeWidth={1.5} />}
                {btn.type === "PHONE_NUMBER" && <Phone size={14} strokeWidth={1.5} />}
                {btn.type === "COPY_CODE" && <Copy size={14} strokeWidth={1.5} />}
                <span>{btn.text || "Botón"}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
