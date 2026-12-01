import type { BrandKey } from "@/components/ui/BrandBadge";
import { getBrandLabel } from "@/components/ui/BrandBadge";

export type TemplateCategory = "MARKETING" | "UTILITY";
export type TemplateType = "standard" | "coupon";
export type TemplateStatus = "draft" | "PENDING" | "APPROVED" | "REJECTED" | "PAUSED" | "DISABLED";
export type TemplateQuality = "GREEN" | "YELLOW" | "RED" | "UNKNOWN";

export interface TemplateHeader {
  type: "none" | "text" | "image" | "video" | "document";
  text?: string;
  storage_path?: string;
  file_name?: string;
  mime_type?: string;
  header_handle?: string;
}

export interface TemplateButton {
  type: "QUICK_REPLY" | "URL" | "PHONE_NUMBER" | "COPY_CODE";
  text: string;
  url?: string;
  url_example?: string;
  phone_number?: string;
  coupon_code?: string;
}

export interface TemplateVariable {
  name: string;
  field: string; // first_name, company, city, role, o custom field key
  example: string;
}

export interface TemplateDraftInput {
  brandKey: BrandKey;
  name: string;
  language: string;
  category: TemplateCategory;
  type: TemplateType;
  header: TemplateHeader;
  body: string;
  footer?: string | null;
  buttons: TemplateButton[];
  variables: TemplateVariable[];
}

export interface ChecklistRuleResult {
  id:
    | "valid_name"
    | "brand_named_at_start"
    | "marketing_opt_out_button"
    | "variable_examples_complete"
    | "no_boundary_or_adjacent_variables"
    | "character_limits"
    | "button_rules"
    | "header_media_present";
  label: string;
  passed: boolean;
  detail?: string;
}

/**
 * Versión para usar mientras el usuario escribe: no quita el "_" del final,
 * para que se pueda escribir "marca_" y seguir con la siguiente palabra.
 * Antes de guardar o enviar se aplica slugifyTemplateName completo.
 */
export function slugifyTemplateNameWhileTyping(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+/, "")
    .slice(0, 64);
}

export function slugifyTemplateName(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);
}

export function extractTemplateVariables(text: string): string[] {
  const matches = text.matchAll(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g);
  const found: string[] = [];
  for (const m of matches) {
    const key = m[1].toLowerCase();
    if (!found.includes(key)) found.push(key);
  }
  return found;
}

/**
 * Agrupa las respuestas rápidas contiguas primero, seguido de los botones CTA, como exige Meta.
 */
export function groupTemplateButtons(buttons: TemplateButton[]): TemplateButton[] {
  const quickReplies = buttons.filter((b) => b.type === "QUICK_REPLY");
  const others = buttons.filter((b) => b.type !== "QUICK_REPLY");
  return [...quickReplies, ...others];
}

function areQuickRepliesContiguous(buttons: TemplateButton[]): boolean {
  let seenQuick = false;
  let leftQuick = false;
  for (const b of buttons) {
    if (b.type === "QUICK_REPLY") {
      if (leftQuick) return false;
      seenQuick = true;
    } else if (seenQuick) {
      leftQuick = true;
    }
  }
  return true;
}

/**
 * Ejecuta la lista de chequeo bloqueante antes de enviar a Meta (§8 Fase 04 Paso 3).
 */
export function validateTemplateForMeta(input: TemplateDraftInput): {
  valid: boolean;
  checks: ChecklistRuleResult[];
} {
  const checks: ChecklistRuleResult[] = [];
  const brandLabel = getBrandLabel(input.brandKey).toLowerCase();

  // 1. Nombre válido
  const nameValid = /^[a-z][a-z0-9_]{2,511}$/.test(input.name);
  checks.push({
    id: "valid_name",
    label: "Nombre válido en minúsculas con guiones bajos",
    passed: nameValid,
    detail: nameValid ? undefined : "Debe iniciar con letra y usar solo minúsculas, números y '_'.",
  });

  // 2. Marca nombrada en el encabezado o primera línea del cuerpo (§6.7)
  // Se compara sin espacios, tildes ni mayúsculas: "Mi Renta Ya", "MiRentaYa" y "Mirentaya" cuentan igual.
  const normalizeBrandText = (value: string) =>
    value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const brandKeyText = normalizeBrandText(brandLabel);
  const headerText = input.header.type === "text" ? normalizeBrandText(input.header.text || "") : "";
  const firstLine = normalizeBrandText((input.body || "").split(/\r?\n/)[0] || "");
  const brandNamed =
    brandKeyText.length > 0 && (headerText.includes(brandKeyText) || firstLine.includes(brandKeyText));
  checks.push({
    id: "brand_named_at_start",
    label: `Marca (${getBrandLabel(input.brandKey)}) nombrada en encabezado o primera línea`,
    passed: brandNamed,
    detail: brandNamed
      ? undefined
      : `El número es compartido: incluye "${getBrandLabel(input.brandKey)}" al inicio.`,
  });

  // 3. Botón "No me interesa" obligatorio en MARKETING (§6.6)
  const hasOptOutBtn = input.buttons.some(
    (b) =>
      b.type === "QUICK_REPLY" &&
      b.text
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .trim()
        .toLowerCase() === "no me interesa"
  );
  const optOutOk = input.category !== "MARKETING" || hasOptOutBtn;
  checks.push({
    id: "marketing_opt_out_button",
    label: 'Botón "No me interesa" presente (obligatorio en Marketing)',
    passed: optOutOk,
    detail: optOutOk
      ? undefined
      : 'Agrega un botón de respuesta rápida con el texto exacto "No me interesa".',
  });

  // 4. Ejemplos en todas las variables
  const headerVars = input.header.type === "text" ? extractTemplateVariables(input.header.text || "") : [];
  const bodyVars = extractTemplateVariables(input.body || "");
  const allVars = Array.from(new Set([...headerVars, ...bodyVars]));
  const varMap = new Map(input.variables.map((v) => [v.name.toLowerCase(), v]));
  const missingExamples = allVars.filter((v) => !varMap.get(v)?.example?.trim());
  checks.push({
    id: "variable_examples_complete",
    label: "Ejemplos definidos para todas las variables",
    passed: missingExamples.length === 0,
    detail:
      missingExamples.length === 0
        ? undefined
        : `Faltan ejemplos para: ${missingExamples.map((v) => `{{${v}}}`).join(", ")}`,
  });

  // 5. Ninguna variable al principio ni al final del cuerpo, ni dos seguidas
  const trimmedBody = (input.body || "").trim();
  const startsWithVar = /^\{\{\s*[a-zA-Z0-9_]+\s*\}\}/.test(trimmedBody);
  const endsWithVar = /\{\{\s*[a-zA-Z0-9_]+\s*\}\}[.!?]?$/.test(trimmedBody) &&
    /\{\{\s*[a-zA-Z0-9_]+\s*\}\}$/.test(trimmedBody);
  const adjacentVars = /\{\{\s*[a-zA-Z0-9_]+\s*\}\}[\s,;:-]*\{\{\s*[a-zA-Z0-9_]+\s*\}\}/.test(trimmedBody);
  const varPlacementOk = !startsWithVar && !endsWithVar && !adjacentVars;
  checks.push({
    id: "no_boundary_or_adjacent_variables",
    label: "Sin variables al inicio/final del cuerpo ni dos seguidas",
    passed: varPlacementOk,
    detail: varPlacementOk
      ? undefined
      : startsWithVar
        ? "El cuerpo no puede empezar con una variable."
        : endsWithVar
          ? "El cuerpo no puede terminar con una variable."
          : "No puede haber dos variables seguidas sin texto entre ellas.",
  });

  // 6. Límites de caracteres (header <= 60 & <= 1 var, body 1..1024, footer <= 60 & 0 vars)
  const headerTextLenOk =
    input.header.type !== "text" ||
    ((input.header.text || "").trim().length > 0 &&
      (input.header.text || "").length <= 60 &&
      headerVars.length <= 1);
  const bodyLenOk = trimmedBody.length >= 1 && (input.body || "").length <= 1024;
  const footerStr = input.footer || "";
  const footerVars = extractTemplateVariables(footerStr);
  const footerLenOk = footerStr.length <= 60 && footerVars.length === 0;
  const limitsOk = headerTextLenOk && bodyLenOk && footerLenOk;
  checks.push({
    id: "character_limits",
    label: "Límites de caracteres y variables en encabezado, cuerpo y pie",
    passed: limitsOk,
    detail: limitsOk
      ? undefined
      : !headerTextLenOk
        ? "Encabezado de texto: 1–60 caracteres y máximo 1 variable."
        : !bodyLenOk
          ? "Cuerpo: entre 1 y 1.024 caracteres."
          : "Pie: máximo 60 caracteres y sin variables.",
  });

  // 7. Reglas de botones
  const totalBtns = input.buttons.length;
  const quickCount = input.buttons.filter((b) => b.type === "QUICK_REPLY").length;
  const urlCount = input.buttons.filter((b) => b.type === "URL").length;
  const phoneCount = input.buttons.filter((b) => b.type === "PHONE_NUMBER").length;
  const copyCount = input.buttons.filter((b) => b.type === "COPY_CODE").length;
  const textLensOk = input.buttons.every((b) => b.text.trim().length > 0 && b.text.length <= 25);
  const couponRuleOk =
    (copyCount === 0 || (input.type === "coupon" && copyCount === 1)) &&
    (input.type !== "coupon" || copyCount === 1);
  const urlsValid = input.buttons
    .filter((b) => b.type === "URL")
    .every((b) => {
      if (!b.url || !/^https?:\/\//i.test(b.url)) return false;
      const vars = extractTemplateVariables(b.url);
      return vars.length <= 1;
    });
  const phonesValid = input.buttons
    .filter((b) => b.type === "PHONE_NUMBER")
    .every((b) => Boolean(b.phone_number && b.phone_number.replace(/[^\d+]/g, "").length >= 7));
  const groupedOk = areQuickRepliesContiguous(input.buttons);

  const buttonsOk =
    totalBtns <= 10 &&
    quickCount <= 10 &&
    urlCount <= 2 &&
    phoneCount <= 1 &&
    copyCount <= 1 &&
    textLensOk &&
    couponRuleOk &&
    urlsValid &&
    phonesValid &&
    groupedOk;

  checks.push({
    id: "button_rules",
    label: "Reglas de botones de Meta (límites, agrupación y tipo)",
    passed: buttonsOk,
    detail: buttonsOk
      ? undefined
      : !groupedOk
        ? "Las respuestas rápidas deben ir agrupadas juntas."
        : !couponRuleOk
          ? 'El botón "Copiar código" es exclusivo y obligatorio para plantillas tipo Cupón.'
          : !textLensOk
            ? "Cada botón debe tener entre 1 y 25 caracteres."
            : "Verifica límites: máx. 10 botones, 2 URLs y 1 teléfono válido.",
  });

  // 8. Medio de encabezado presente si es imagen/video/documento
  const isMediaHeader = ["image", "video", "document"].includes(input.header.type);
  const mediaOk =
    !isMediaHeader || Boolean(input.header.storage_path || input.header.header_handle);
  checks.push({
    id: "header_media_present",
    label: "Archivo multimedia cargado para el encabezado",
    passed: mediaOk,
    detail: mediaOk
      ? undefined
      : `Debes subir un archivo de tipo ${input.header.type} para el encabezado.`,
  });

  return {
    valid: checks.every((c) => c.passed),
    checks,
  };
}

/**
 * Genera el JSON exacto que espera Meta Graph API (`POST /{WABA_ID}/message_templates`).
 */
export function buildMetaTemplatePayload(
  input: TemplateDraftInput,
  resolvedHeaderHandle?: string
): Record<string, unknown> {
  const headerVars = input.header.type === "text" ? extractTemplateVariables(input.header.text || "") : [];
  const bodyVars = extractTemplateVariables(input.body || "");
  const hasNamedParams = [...headerVars, ...bodyVars].some((v) => !/^\d+$/.test(v));
  const varMap = new Map(input.variables.map((v) => [v.name.toLowerCase(), v]));

  const components: Record<string, unknown>[] = [];

  // HEADER
  if (input.header.type === "text" && input.header.text?.trim()) {
    const headerComp: Record<string, unknown> = {
      type: "HEADER",
      format: "TEXT",
      text: input.header.text.trim(),
    };
    if (headerVars.length > 0) {
      headerComp.example = hasNamedParams
        ? {
            header_text_named_params: headerVars.map((v) => ({
              param_name: v,
              example: varMap.get(v)?.example || "Ejemplo",
            })),
          }
        : {
            header_text: headerVars.map((v) => varMap.get(v)?.example || "Ejemplo"),
          };
    }
    components.push(headerComp);
  } else if (
    input.header.type === "image" ||
    input.header.type === "video" ||
    input.header.type === "document"
  ) {
    const handle = resolvedHeaderHandle || input.header.header_handle || "";
    components.push({
      type: "HEADER",
      format: input.header.type.toUpperCase(),
      example: {
        header_handle: [handle],
      },
    });
  }

  // BODY
  const bodyComp: Record<string, unknown> = {
    type: "BODY",
    text: input.body.trim(),
  };
  if (bodyVars.length > 0) {
    bodyComp.example = hasNamedParams
      ? {
          body_text_named_params: bodyVars.map((v) => ({
            param_name: v,
            example: varMap.get(v)?.example || "Ejemplo",
          })),
        }
      : {
          body_text: [bodyVars.map((v) => varMap.get(v)?.example || "Ejemplo")],
        };
  }
  components.push(bodyComp);

  // FOOTER
  if (input.footer && input.footer.trim()) {
    components.push({
      type: "FOOTER",
      text: input.footer.trim(),
    });
  }

  // BUTTONS (siempre agrupados con QUICK_REPLY juntos)
  const groupedButtons = groupTemplateButtons(input.buttons);
  if (groupedButtons.length > 0) {
    const mappedButtons = groupedButtons.map((b) => {
      if (b.type === "QUICK_REPLY") {
        return { type: "QUICK_REPLY", text: b.text.trim() };
      }
      if (b.type === "URL") {
        const urlVars = extractTemplateVariables(b.url || "");
        const btn: Record<string, unknown> = {
          type: "URL",
          text: b.text.trim(),
          url: (b.url || "").trim(),
        };
        if (urlVars.length > 0) {
          btn.example = [b.url_example || "https://stakeholders.com/demo"];
        }
        return btn;
      }
      if (b.type === "PHONE_NUMBER") {
        return {
          type: "PHONE_NUMBER",
          text: b.text.trim(),
          phone_number: (b.phone_number || "").trim(),
        };
      }
      return {
        type: "COPY_CODE",
        example: (b.coupon_code || "PROMO2026").trim(),
      };
    });

    components.push({
      type: "BUTTONS",
      buttons: mappedButtons,
    });
  }

  return {
    name: input.name,
    language: input.language || "es",
    category: input.category,
    ...(hasNamedParams ? { parameter_format: "NAMED" } : {}),
    components,
  };
}
