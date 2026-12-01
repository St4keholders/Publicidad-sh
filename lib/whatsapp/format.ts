/**
 * Convierte texto con estilo Markdown al formato que entiende WhatsApp.
 * - [texto](https://url) -> "texto: https://url" (o solo la URL si el texto ya es la URL)
 * - **negrita** -> *negrita* y __cursiva__ -> _cursiva_
 * - Quita encabezados "#" y saltos de línea repetidos.
 */
export function toWhatsAppText(text: string): string {
  if (!text) return text;
  return text
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, label: string, url: string) => {
      const cleanLabel = label.trim();
      return cleanLabel === url || /^https?:\/\//i.test(cleanLabel) ? url : `${cleanLabel}: ${url}`;
    })
    .replace(/\*\*(.+?)\*\*/g, "*$1*")
    .replace(/__(.+?)__/g, "_$1_")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
