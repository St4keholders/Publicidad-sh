import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { downloadWhatsAppMedia } from "@/lib/whatsapp/client";

export { VIEWABLE_MEDIA_TYPES, isViewableMediaType, type ViewableMediaType } from "@/lib/whatsapp/media-types";

type MediaPart = { id?: string; mime_type?: string; caption?: string; filename?: string };

/** Lee el archivo de un mensaje de WhatsApp (webhook o columna raw guardada). */
export function extractInboundMedia(
  type: string,
  raw: unknown
): { mediaId: string | null; mimeType: string | null; caption: string | null; filename: string | null } {
  const part = (raw && typeof raw === "object" ? (raw as Record<string, unknown>)[type] : null) as
    | MediaPart
    | null
    | undefined;
  return {
    mediaId: part?.id || null,
    mimeType: part?.mime_type || null,
    caption: part?.caption?.trim() || null,
    filename: part?.filename?.trim() || null,
  };
}

/** Texto que se guarda como cuerpo del mensaje (lo lee el agente y la lista de chats). */
export function inboundMediaBody(type: string, caption: string | null, filename: string | null): string {
  const label =
    type === "image"
      ? "[Imagen]"
      : type === "document"
        ? `[Documento${filename ? `: ${filename}` : ""}]`
        : type === "video"
          ? "[Video]"
          : type === "sticker"
            ? "[Sticker]"
            : `[Mensaje de tipo ${type}]`;
  return caption ? `${label} ${caption}` : label;
}

const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/3gpp": "3gp",
  "application/pdf": "pdf",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "text/plain": "txt",
};

export function extensionFor(mimeType: string | null, filename: string | null): string {
  const fromName = filename?.match(/\.([a-z0-9]{1,5})$/i)?.[1];
  if (fromName) return fromName.toLowerCase();
  const base = (mimeType || "").split(";")[0].trim().toLowerCase();
  return EXT_BY_MIME[base] || "bin";
}

/**
 * Descarga el archivo desde Meta y lo guarda en Storage (bucket privado "media").
 * Meta borra los archivos a los ~30 días, así que se guarda una copia propia.
 */
export async function storeInboundMedia(
  supabase: SupabaseClient<Database>,
  params: { messageId?: string; wamid: string; mediaId: string; filename: string | null }
): Promise<{ storagePath: string; buffer: Buffer; mimeType: string }> {
  const { buffer, mimeType } = await downloadWhatsAppMedia(params.mediaId);
  const month = new Date().toISOString().slice(0, 7);
  const safeWamid = params.wamid.replace(/[^a-zA-Z0-9_-]/g, "_").slice(-80);
  const storagePath = `inbound/${month}/${safeWamid}.${extensionFor(mimeType, params.filename)}`;

  const { error } = await supabase.storage
    .from("media")
    .upload(storagePath, buffer, { contentType: mimeType, upsert: true });
  if (error) throw new Error(`No se pudo guardar el archivo (${error.message})`);

  const update = supabase.from("messages").update({ storage_path: storagePath, media_id: params.mediaId });
  await (params.messageId ? update.eq("id", params.messageId) : update.eq("wamid", params.wamid));

  return { storagePath, buffer, mimeType };
}
