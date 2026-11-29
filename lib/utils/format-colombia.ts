import { formatDateBogota, formatTimeBogota } from "@/lib/calendar/availability";

export type PhoneClassification = {
  normalized: string | null; // E.164 sin '+' (ej. 573001234567)
  phoneValid: boolean;
  phoneType: "mobile" | "landline" | "invalid";
};

/**
 * Normaliza teléfonos a E.164 sin '+' (prefijo 57 por defecto en Colombia).
 * Regla §6.2: fijos colombianos empiezan por 60 (10 dígitos 60X... o 5760X...) -> landline;
 * móviles colombianos empiezan por 3XX (10 dígitos 3XX... o 573XX...) -> mobile;
 * otros números internacionales válidos (10-15 dígitos no 57) -> mobile si son válidos.
 */
export function normalizePhoneColombia(rawInput: string | null | undefined): PhoneClassification {
  if (!rawInput) {
    return { normalized: null, phoneValid: false, phoneType: "invalid" };
  }

  const trimmed = rawInput.trim();
  if (trimmed.startsWith("TEST-")) {
    return { normalized: trimmed, phoneValid: true, phoneType: "mobile" };
  }

  let digits = trimmed.replace(/[^\d]/g, "");
  if (!digits) {
    return { normalized: null, phoneValid: false, phoneType: "invalid" };
  }

  // Quitar prefijo internacional 00
  if (digits.startsWith("00") && digits.length > 10) {
    digits = digits.slice(2);
  }

  // Caso Colombia 10 dígitos sin indicativo país
  if (digits.length === 10) {
    if (digits.startsWith("3")) {
      return { normalized: `57${digits}`, phoneValid: true, phoneType: "mobile" };
    }
    if (digits.startsWith("60")) {
      return { normalized: `57${digits}`, phoneValid: false, phoneType: "landline" };
    }
    return { normalized: null, phoneValid: false, phoneType: "invalid" };
  }

  // Caso Colombia 7 dígitos (fijo antiguo)
  if (digits.length === 7) {
    return { normalized: `57604${digits}`, phoneValid: false, phoneType: "landline" };
  }

  // Caso Colombia con prefijo 57 (12 dígitos)
  if (digits.startsWith("57")) {
    const national = digits.slice(2);
    if (national.length === 10 && national.startsWith("3")) {
      return { normalized: digits, phoneValid: true, phoneType: "mobile" };
    }
    if (national.length === 10 && national.startsWith("60")) {
      return { normalized: digits, phoneValid: false, phoneType: "landline" };
    }
    return { normalized: null, phoneValid: false, phoneType: "invalid" };
  }

  // Números internacionales fuera de Colombia (10 a 15 dígitos)
  if (digits.length >= 10 && digits.length <= 15) {
    return { normalized: digits, phoneValid: true, phoneType: "mobile" };
  }

  return { normalized: null, phoneValid: false, phoneType: "invalid" };
}

/**
 * Formato de fecha Colombia (§10): "lun 6 oct, 3:30 p. m."
 */
export function formatDateTimeColombia(dateInput: Date | string | null | undefined): string {
  if (!dateInput) return "—";
  const date = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  if (Number.isNaN(date.getTime())) return "—";
  return `${formatDateBogota(date)}, ${formatTimeBogota(date)}`;
}

/**
 * Formato de dinero Colombia (§10): "$ 1.250.000 COP" o "USD 12,50"
 */
export function formatCop(amount: number): string {
  const rounded = Math.round(amount);
  const formatted = rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `$ ${formatted} COP`;
}

export function formatUsd(amount: number): string {
  const fixed = amount.toFixed(2).replace(".", ",");
  return `USD ${fixed}`;
}

export function formatEstimatedCost(
  recipientCount: number,
  priceUsd?: number,
  usdCopRate?: number
): string | null {
  if (priceUsd === undefined || Number.isNaN(priceUsd) || priceUsd <= 0) {
    return null;
  }
  const totalUsd = recipientCount * priceUsd;
  if (usdCopRate && usdCopRate > 0) {
    return `${formatCop(totalUsd * usdCopRate)} (${formatUsd(totalUsd)})`;
  }
  return formatUsd(totalUsd);
}

export function formatContactFullName(contact: {
  first_name?: string | null;
  last_name?: string | null;
  phone?: string | null;
  wa_id?: string | null;
  bsuid?: string | null;
}): string {
  const full = [contact.first_name, contact.last_name].filter(Boolean).join(" ").trim();
  if (full) return full;
  return contact.phone || contact.wa_id || contact.bsuid || "Sin nombre";
}
