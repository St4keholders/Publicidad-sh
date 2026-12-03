/** Tipos de mensaje entrante que traen un archivo que se puede ver o descargar (seguro para el cliente). */
export const VIEWABLE_MEDIA_TYPES = ["image", "document", "video", "sticker"] as const;
export type ViewableMediaType = (typeof VIEWABLE_MEDIA_TYPES)[number];

export function isViewableMediaType(type: string | null | undefined): type is ViewableMediaType {
  return VIEWABLE_MEDIA_TYPES.includes(type as ViewableMediaType);
}
