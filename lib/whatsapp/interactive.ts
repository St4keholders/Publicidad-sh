import type { InteractiveButtonOption, InteractiveListRow } from "@/lib/whatsapp/client";

export type ParsedInteractive =
  | {
      kind: "outbound_buttons";
      text: string | null;
      buttons: InteractiveButtonOption[];
    }
  | {
      kind: "outbound_list";
      text: string | null;
      buttonLabel: string;
      rows: InteractiveListRow[];
    }
  | {
      kind: "inbound_reply";
      replyKind: "button_reply" | "list_reply" | "template_button";
      title: string;
      id: string | null;
      description: string | null;
    }
  | {
      kind: "unknown";
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readNonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function extractBodyText(obj: Record<string, unknown>): string | null {
  const direct = readNonEmptyString(obj.text);
  if (direct) return direct;
  if (isRecord(obj.body)) {
    return readNonEmptyString(obj.body.text);
  }
  return readNonEmptyString(obj.body);
}

function extractButtons(rawList: unknown): InteractiveButtonOption[] {
  if (!Array.isArray(rawList)) return [];
  const result: InteractiveButtonOption[] = [];
  for (let i = 0; i < rawList.length; i++) {
    const item = rawList[i];
    if (!isRecord(item)) continue;
    const replyObj = isRecord(item.reply) ? item.reply : item;
    const title = readNonEmptyString(replyObj.title) || readNonEmptyString(item.text);
    if (!title) continue;
    const id = readNonEmptyString(replyObj.id) || readNonEmptyString(item.id) || `btn_${i + 1}`;
    result.push({ id, title });
  }
  return result;
}

function extractListRows(rawList: unknown): InteractiveListRow[] {
  if (!Array.isArray(rawList)) return [];
  const result: InteractiveListRow[] = [];
  for (let i = 0; i < rawList.length; i++) {
    const item = rawList[i];
    if (!isRecord(item)) continue;
    const title = readNonEmptyString(item.title);
    if (!title) continue;
    const id = readNonEmptyString(item.id) || `row_${i + 1}`;
    const description = readNonEmptyString(item.description) || undefined;
    result.push({ id, title, ...(description ? { description } : {}) });
  }
  return result;
}

/**
 * Parsea de forma segura `messages.interactive` cubriendo todas las formas reales
 * guardadas por el webhook (entrantes) y por el motor del agente / Cloud API (salientes).
 * Devuelve `null` si no hay datos interactivos (null o `{}`).
 */
export function parseInteractivePayload(raw: unknown): ParsedInteractive | null {
  if (!isRecord(raw) || Object.keys(raw).length === 0) {
    return null;
  }

  // 1. Respuesta entrante a botón interactivo (Meta webhook: { type: "button_reply", button_reply: { id, title } })
  if (raw.type === "button_reply" || isRecord(raw.button_reply)) {
    const reply = isRecord(raw.button_reply) ? raw.button_reply : raw;
    const title = readNonEmptyString(reply.title) || readNonEmptyString(raw.title);
    if (title) {
      return {
        kind: "inbound_reply",
        replyKind: "button_reply",
        title,
        id: readNonEmptyString(reply.id) || readNonEmptyString(raw.id),
        description: null,
      };
    }
  }

  // 2. Respuesta entrante a lista interactiva (Meta webhook: { type: "list_reply", list_reply: { id, title, description } })
  if (raw.type === "list_reply" || isRecord(raw.list_reply)) {
    const reply = isRecord(raw.list_reply) ? raw.list_reply : raw;
    const title = readNonEmptyString(reply.title) || readNonEmptyString(raw.title);
    if (title) {
      return {
        kind: "inbound_reply",
        replyKind: "list_reply",
        title,
        id: readNonEmptyString(reply.id) || readNonEmptyString(raw.id),
        description: readNonEmptyString(reply.description),
      };
    }
  }

  // 3. Respuesta entrante a botón rápido de plantilla (webhook: { kind: "template_button", text, payload })
  if (raw.kind === "template_button") {
    const title = readNonEmptyString(raw.text) || readNonEmptyString(raw.payload);
    if (title) {
      return {
        kind: "inbound_reply",
        replyKind: "template_button",
        title,
        id: readNonEmptyString(raw.payload) || readNonEmptyString(raw.text),
        description: null,
      };
    }
  }

  // 4. Botones salientes (OutboundInteractivePayload o formato Cloud API)
  const actionObj = isRecord(raw.action) ? raw.action : null;
  if (
    raw.type === "interactive_buttons" ||
    raw.type === "button" ||
    Array.isArray(raw.buttons) ||
    (actionObj && Array.isArray(actionObj.buttons))
  ) {
    const buttons = extractButtons(raw.buttons ?? actionObj?.buttons);
    if (buttons.length > 0) {
      return {
        kind: "outbound_buttons",
        text: extractBodyText(raw),
        buttons,
      };
    }
  }

  // 5. Lista saliente (OutboundInteractivePayload o formato Cloud API con sections[].rows)
  if (
    raw.type === "interactive_list" ||
    raw.type === "list" ||
    Array.isArray(raw.listRows) ||
    Array.isArray(raw.rows) ||
    (actionObj && Array.isArray(actionObj.sections))
  ) {
    let rows = extractListRows(raw.listRows ?? raw.rows);
    if (rows.length === 0 && actionObj && Array.isArray(actionObj.sections)) {
      const collected: InteractiveListRow[] = [];
      for (const sec of actionObj.sections) {
        if (isRecord(sec) && Array.isArray(sec.rows)) {
          collected.push(...extractListRows(sec.rows));
        }
      }
      rows = collected;
    }

    if (rows.length > 0) {
      const buttonLabel =
        readNonEmptyString(raw.listButtonLabel) ||
        readNonEmptyString(raw.button_label) ||
        readNonEmptyString(actionObj?.button) ||
        readNonEmptyString(raw.button) ||
        "Ver opciones";

      return {
        kind: "outbound_list",
        text: extractBodyText(raw),
        buttonLabel,
        rows,
      };
    }
  }

  return { kind: "unknown" };
}

/**
 * Formatea el error guardado en `messages.error` (texto plano o JSON de errores de Meta)
 * en un mensaje legible para mostrar en tooltip.
 */
export function formatMessageErrorDetail(
  error: string | null | undefined,
  errorCode?: string | null
): string {
  const raw = typeof error === "string" ? error.trim() : "";

  if (raw) {
    if (raw.startsWith("[") || raw.startsWith("{")) {
      try {
        const parsed: unknown = JSON.parse(raw);
        const list = Array.isArray(parsed) ? parsed : [parsed];
        const parts: string[] = [];

        for (const item of list) {
          if (!isRecord(item)) continue;
          const code =
            item.code !== undefined && item.code !== null ? String(item.code) : null;
          const title = readNonEmptyString(item.title);
          const message = readNonEmptyString(item.message);
          const errorData = isRecord(item.error_data) ? item.error_data : null;
          const details = readNonEmptyString(errorData?.details);

          const textPieces: string[] = [];
          if (title) textPieces.push(title);
          if (message && message !== title) textPieces.push(message);
          if (details && details !== message && details !== title) textPieces.push(details);

          const combined = textPieces.join(" — ");
          if (code && combined) {
            parts.push(`Código ${code}: ${combined}`);
          } else if (combined) {
            parts.push(combined);
          } else if (code) {
            parts.push(`Código ${code}`);
          }
        }

        if (parts.length > 0) {
          return parts.join(" | ");
        }
      } catch {
        // Si no es JSON válido, mostrar el texto tal cual
      }
    }

    return raw;
  }

  if (errorCode && errorCode.trim()) {
    return `Error al enviar el mensaje (código ${errorCode.trim()}).`;
  }

  return "Error al enviar el mensaje por WhatsApp.";
}
