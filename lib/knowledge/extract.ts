import mammoth from "mammoth";
import { PDFParse } from "pdf-parse";

export interface ExtractedDocument {
  text: string;
  title?: string;
}

/**
 * Extrae texto limpio de un PDF, DOCX o TXT en memoria (§2 y §7.2-4).
 */
export async function extractTextFromFile(
  buffer: Buffer,
  fileName: string,
  mimeType?: string
): Promise<ExtractedDocument> {
  const lowerName = fileName.toLowerCase();
  const lowerMime = (mimeType || "").toLowerCase();

  if (lowerName.endsWith(".pdf") || lowerMime.includes("pdf")) {
    const parser = new PDFParse({ data: new Uint8Array(buffer) });
    try {
      const result = await parser.getText();
      return { text: cleanWhitespace(result.text || "") };
    } finally {
      await parser.destroy().catch(() => {});
    }
  }

  if (
    lowerName.endsWith(".docx") ||
    lowerMime.includes("wordprocessingml.document")
  ) {
    const result = await mammoth.extractRawText({ buffer });
    return { text: cleanWhitespace(result.value || "") };
  }

  if (lowerName.endsWith(".txt") || lowerMime.startsWith("text/")) {
    return { text: cleanWhitespace(buffer.toString("utf8")) };
  }

  throw new Error("Formato de archivo no soportado. Usa PDF, DOCX o TXT.");
}

function isBlockedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === "localhost" ||
    lower === "127.0.0.1" ||
    lower === "0.0.0.0" ||
    lower === "::1" ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal")
  ) {
    return true;
  }
  if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.|169\.254\.)/.test(lower)) {
    return true;
  }
  return false;
}

/**
 * Descarga una URL pública y extrae su título y contenido textual plano (§7.2-4).
 */
export async function extractTextFromUrl(rawUrl: string): Promise<ExtractedDocument> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("La URL ingresada no es válida.");
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Solo se permiten enlaces http o https.");
  }

  if (isBlockedHost(parsed.hostname)) {
    throw new Error("No se permite consultar direcciones internas o locales.");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(parsed.toString(), {
      signal: controller.signal,
      headers: {
        "User-Agent": "StakeholdersKnowledgeBot/1.0",
        Accept: "text/html, text/plain;q=0.9",
      },
    });
    if (!res.ok) {
      throw new Error(`No se pudo leer la URL (HTTP ${res.status}).`);
    }
    const html = await res.text();
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? cleanWhitespace(decodeHtmlEntities(titleMatch[1])) : parsed.hostname;
    const stripped = html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<[^>]+>/g, " ");

    const text = cleanWhitespace(decodeHtmlEntities(stripped)).slice(0, 25000);
    return { title, text };
  } finally {
    clearTimeout(timeout);
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function cleanWhitespace(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}
