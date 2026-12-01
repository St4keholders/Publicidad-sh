import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import type { TemplateHeader } from "@/lib/templates/meta-builder";

const MEDIA_TYPES = new Set(["image", "video", "document"]);
const SIGNED_URL_SECONDS = 60 * 60 * 24 * 7;
const urlCache = new Map<string, { url: string; expiresAt: number }>();

/**
 * Meta exige que, al ENVIAR una plantilla con encabezado de imagen, video o documento,
 * cada mensaje incluya el componente "header" con el medio. El header_handle solo sirve
 * para crear la plantilla, no para enviarla. Aquí se agrega un enlace firmado al archivo
 * guardado en Storage, si el llamador no envió ya un componente "header".
 */
export async function withTemplateMediaHeader(
  supabase: SupabaseClient<Database>,
  templateName: string,
  components: Record<string, unknown>[]
): Promise<Record<string, unknown>[]> {
  if (components.some((c) => (c as { type?: string }).type === "header")) return components;

  const { data: tpl } = await supabase
    .from("templates")
    .select("header")
    .eq("name", templateName)
    .limit(1)
    .maybeSingle();

  const header = (tpl?.header ?? null) as TemplateHeader | null;
  if (!header || !MEDIA_TYPES.has(header.type) || !header.storage_path) return components;

  const link = await getSignedMediaUrl(supabase, header.storage_path);
  return [buildMediaHeaderComponent(header, link), ...components];
}

export function buildMediaHeaderComponent(header: TemplateHeader, link: string): Record<string, unknown> {
  const media =
    header.type === "document"
      ? { link, filename: header.file_name || "documento.pdf" }
      : { link };
  return { type: "header", parameters: [{ type: header.type, [header.type]: media }] };
}

async function getSignedMediaUrl(supabase: SupabaseClient<Database>, storagePath: string): Promise<string> {
  const cached = urlCache.get(storagePath);
  if (cached && cached.expiresAt > Date.now() + 60 * 60 * 1000) return cached.url;

  const { data, error } = await supabase.storage.from("media").createSignedUrl(storagePath, SIGNED_URL_SECONDS);
  if (error || !data?.signedUrl) {
    throw new Error(`No se pudo generar el enlace del archivo del encabezado (${storagePath}).`);
  }
  urlCache.set(storagePath, { url: data.signedUrl, expiresAt: Date.now() + SIGNED_URL_SECONDS * 1000 });
  return data.signedUrl;
}
