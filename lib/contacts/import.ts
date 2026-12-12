import Papa from "papaparse";
import * as XLSX from "xlsx";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/database.types";
import { normalizePhoneColombia } from "@/lib/utils/format-colombia";

export const CONSENT_SOURCES = [
  { value: "evento", label: "Evento" },
  { value: "venta", label: "Venta" },
  { value: "servicio_prestado", label: "Servicio prestado" },
  { value: "contacto_de_colega", label: "Contacto de un colega" },
  { value: "visita_comercial", label: "Visita presencial del equipo comercial" },
] as const;

export const consentSchema = z.object({
  consent_source: z.enum(["evento", "venta", "servicio_prestado", "contacto_de_colega", "visita_comercial"], {
    message: "Debes seleccionar el origen del consentimiento.",
  }),
  consent_obtained_by: z
    .string()
    .trim()
    .min(2, "Indica quién obtuvo el consentimiento."),
  consent_period: z
    .string()
    .trim()
    .min(2, "Indica la fecha o periodo aproximado del consentimiento."),
  consent_confirmed: z.literal(true, {
    message: "Debes confirmar que las personas autorizaron el contacto por WhatsApp.",
  }),
});

export type ImportConsentInput = z.infer<typeof consentSchema>;

export interface ColumnMapping {
  phone: string;
  first_name?: string;
  last_name?: string;
  full_name?: string;
  company?: string;
  role?: string;
  city?: string;
  email?: string;
  notes?: string;
  custom?: Record<string, string>; // custom_field_key -> csv column header
}

export interface ParsedSpreadsheet {
  headers: string[];
  rows: Array<Record<string, string>>;
}

export interface AnalyzedRow {
  rowIndex: number;
  rawPhone: string;
  normalizedPhone: string | null;
  status: "valid" | "duplicate_in_file" | "landline" | "invalid";
  first_name: string | null;
  last_name: string | null;
  company: string | null;
  role: string | null;
  city: string | null;
  email: string | null;
  notes: string | null;
  custom_fields: Record<string, string>;
}

export interface ImportPreviewSummary {
  totalRows: number;
  valid: number;
  duplicatesInFile: number;
  landlines: number;
  invalid: number;
  rows: AnalyzedRow[];
}

export function parseContactsSpreadsheet(
  buffer: Buffer,
  fileName: string
): ParsedSpreadsheet {
  const lower = fileName.toLowerCase();

  if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) {
    const wb = XLSX.read(buffer, { type: "buffer" });
    const firstSheetName = wb.SheetNames[0];
    if (!firstSheetName) return { headers: [], rows: [] };
    const sheet = wb.Sheets[firstSheetName];
    const jsonRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
      defval: "",
      raw: false,
    });
    const headers = jsonRows.length > 0 ? Object.keys(jsonRows[0]) : [];
    const rows = jsonRows.map((r) => {
      const clean: Record<string, string> = {};
      for (const h of headers) {
        clean[h] = String(r[h] ?? "").trim();
      }
      return clean;
    });
    return { headers, rows };
  }

  // CSV por defecto
  const csvText = buffer.toString("utf8").replace(/^\uFEFF/, "");
  const parsed = Papa.parse<Record<string, string>>(csvText, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim(),
  });
  const headers = parsed.meta.fields || [];
  const rows = (parsed.data || []).map((r) => {
    const clean: Record<string, string> = {};
    for (const h of headers) {
      clean[h] = String(r[h] ?? "").trim();
    }
    return clean;
  });
  return { headers, rows };
}

export function autoGuessColumnMapping(headers: string[]): ColumnMapping {
  const find = (patterns: RegExp[]) =>
    headers.find((h) => patterns.some((p) => p.test(h.toLowerCase()))) || "";

  const phone = find([/tel[eé]fono/, /celular/, /whatsapp/, /phone/, /m[oó]vil/, /wa_id/]);
  const firstName = find([/^nombre$/, /first_name/, /primer.?nombre/]);
  const lastName = find([/apellido/, /last_name/]);
  const fullName = !firstName ? find([/nombre.?completo/, /contacto/, /^name$/, /gerente/, /due[nñ]o/, /representante/]) : "";
  const company = find([/empresa/, /colegio/, /instituci[oó]n/, /company/, /organizaci[oó]n/]);
  const role = find([/cargo/, /rol/, /puesto/, /role/]);
  const city = find([/ciudad/, /municipio/, /city/]);
  const email = find([/correo/, /email/, /e-mail/, /mail/]);
  const notes = find([/nota/, /observaci[oó]n/, /notes/]);

  return {
    phone,
    first_name: firstName || undefined,
    last_name: lastName || undefined,
    full_name: fullName || undefined,
    company: company || undefined,
    role: role || undefined,
    city: city || undefined,
    email: email || undefined,
    notes: notes || undefined,
    custom: {},
  };
}

export function analyzeImportRows(
  rows: Array<Record<string, string>>,
  mapping: ColumnMapping
): ImportPreviewSummary {
  const seenPhones = new Set<string>();
  const analyzed: AnalyzedRow[] = [];
  let valid = 0;
  let duplicatesInFile = 0;
  let landlines = 0;
  let invalid = 0;

  rows.forEach((row, index) => {
    const rawPhone = mapping.phone ? (row[mapping.phone] || "").trim() : "";
    const classification = normalizePhoneColombia(rawPhone);

    let firstName = mapping.first_name ? (row[mapping.first_name] || "").trim() : "";
    let lastName = mapping.last_name ? (row[mapping.last_name] || "").trim() : "";
    if (!firstName && mapping.full_name) {
      const full = (row[mapping.full_name] || "").trim();
      const parts = full.split(/\s+/);
      firstName = parts[0] || "";
      lastName = parts.slice(1).join(" ");
    }

    const customFields: Record<string, string> = {};
    if (mapping.custom) {
      for (const [fieldKey, colHeader] of Object.entries(mapping.custom)) {
        if (colHeader && row[colHeader]?.trim()) {
          customFields[fieldKey] = row[colHeader].trim();
        }
      }
    }

    let status: AnalyzedRow["status"] = "invalid";
    if (classification.phoneType === "landline") {
      status = "landline";
      landlines++;
    } else if (!classification.phoneValid || !classification.normalized) {
      status = "invalid";
      invalid++;
    } else if (seenPhones.has(classification.normalized)) {
      status = "duplicate_in_file";
      duplicatesInFile++;
    } else {
      seenPhones.add(classification.normalized);
      status = "valid";
      valid++;
    }

    analyzed.push({
      rowIndex: index + 1,
      rawPhone,
      normalizedPhone: classification.normalized,
      status,
      first_name: firstName || null,
      last_name: lastName || null,
      company: mapping.company ? row[mapping.company]?.trim() || null : null,
      role: mapping.role ? row[mapping.role]?.trim() || null : null,
      city: mapping.city ? row[mapping.city]?.trim() || null : null,
      email: mapping.email ? row[mapping.email]?.trim() || null : null,
      notes: mapping.notes ? row[mapping.notes]?.trim() || null : null,
      custom_fields: customFields,
    });
  });

  return {
    totalRows: rows.length,
    valid,
    duplicatesInFile,
    landlines,
    invalid,
    rows: analyzed,
  };
}

export interface ExecuteImportResult {
  importId: string;
  totalRows: number;
  created: number;
  updated: number;
  duplicates: number;
  invalid: number;
  landlines: number;
}

/**
 * Ejecuta la importación en Supabase validando consentimiento obligatorio (§6.1)
 * y fusionando contactos existentes sin duplicar (§8 Fase 03).
 */
export async function executeContactsImport(params: {
  supabase: SupabaseClient<Database>;
  brandId: string;
  fileName: string;
  rows: Array<Record<string, string>>;
  mapping: ColumnMapping;
  consent: unknown;
  confirmedBy: string;
}): Promise<ExecuteImportResult> {
  // Validación estricta e ineludible del origen del consentimiento (§6.1)
  const consentParsed = consentSchema.safeParse(params.consent);
  if (!consentParsed.success) {
    throw new Error(consentParsed.error.issues[0]?.message || "Origen de consentimiento inválido.");
  }

  const consent = consentParsed.data;
  const preview = analyzeImportRows(params.rows, params.mapping);

  // Crear registro de importación inicial
  const { data: importRec, error: impErr } = await params.supabase
    .from("imports")
    .insert({
      brand_id: params.brandId,
      file_name: params.fileName,
      total_rows: preview.totalRows,
      created: 0,
      updated: 0,
      duplicates: preview.duplicatesInFile,
      invalid: preview.invalid,
      landlines: preview.landlines,
      consent_source: consent.consent_source,
      consent_obtained_by: consent.consent_obtained_by,
      consent_period: consent.consent_period,
      consent_confirmed_by: params.confirmedBy,
    })
    .select("id")
    .single();

  if (impErr || !importRec) {
    throw new Error(`No se pudo registrar la importación: ${impErr?.message}`);
  }

  const validRows = preview.rows.filter((r) => r.status === "valid" && r.normalizedPhone);
  const phones = validRows.map((r) => r.normalizedPhone!);

  // Buscar existentes en lotes de 200 por phone o wa_id
  const existingMap = new Map<
    string,
    {
      id: string;
      first_name: string | null;
      last_name: string | null;
      company: string | null;
      role: string | null;
      city: string | null;
      email: string | null;
      notes: string | null;
      custom_fields: Record<string, unknown>;
    }
  >();

  for (let i = 0; i < phones.length; i += 200) {
    const chunk = phones.slice(i, i + 200);
    const { data: found } = await params.supabase
      .from("contacts")
      .select("id, wa_id, phone, first_name, last_name, company, role, city, email, notes, custom_fields")
      .or(`phone.in.(${chunk.join(",")}),wa_id.in.(${chunk.join(",")})`);

    for (const c of found || []) {
      const record = {
        id: c.id,
        first_name: c.first_name,
        last_name: c.last_name,
        company: c.company,
        role: c.role,
        city: c.city,
        email: c.email,
        notes: c.notes,
        custom_fields: (c.custom_fields as Record<string, unknown>) || {},
      };
      if (c.phone) existingMap.set(c.phone, record);
      if (c.wa_id) existingMap.set(c.wa_id, record);
    }
  }

  let created = 0;
  let updated = 0;
  const brandLinks: Array<{ contact_id: string; brand_id: string; import_id: string }> = [];
  const now = new Date().toISOString();

  for (const row of validRows) {
    const phone = row.normalizedPhone!;
    const existing = existingMap.get(phone);

    if (existing) {
      const mergedCustom = { ...existing.custom_fields, ...row.custom_fields };
      await params.supabase
        .from("contacts")
        .update({
          first_name: row.first_name || existing.first_name,
          last_name: row.last_name || existing.last_name,
          company: row.company || existing.company,
          role: row.role || existing.role,
          city: row.city || existing.city,
          email: row.email || existing.email,
          notes: row.notes || existing.notes,
          custom_fields: mergedCustom as Json,
          updated_at: now,
        })
        .eq("id", existing.id);

      brandLinks.push({
        contact_id: existing.id,
        brand_id: params.brandId,
        import_id: importRec.id,
      });
      updated++;
    } else {
      const { data: inserted, error: cErr } = await params.supabase
        .from("contacts")
        .insert({
          wa_id: phone,
          phone,
          first_name: row.first_name,
          last_name: row.last_name,
          company: row.company,
          role: row.role,
          city: row.city,
          email: row.email,
          notes: row.notes,
          consent_status: "opted_in",
          consent_origin: consent.consent_source,
          phone_valid: true,
          phone_type: "mobile",
          custom_fields: row.custom_fields as Json,
          updated_at: now,
        })
        .select("id")
        .single();

      if (!cErr && inserted) {
        brandLinks.push({
          contact_id: inserted.id,
          brand_id: params.brandId,
          import_id: importRec.id,
        });
        created++;
      }
    }
  }

  // Vincular etiquetas en lotes sin duplicar (PK compuesta contact_id, brand_id)
  for (let i = 0; i < brandLinks.length; i += 200) {
    const chunk = brandLinks.slice(i, i + 200);
    await params.supabase
      .from("contact_brands")
      .upsert(chunk, { onConflict: "contact_id,brand_id", ignoreDuplicates: true });
  }

  // Actualizar conteos finales en imports
  await params.supabase
    .from("imports")
    .update({
      created,
      updated,
      duplicates: preview.duplicatesInFile,
      invalid: preview.invalid,
      landlines: preview.landlines,
    })
    .eq("id", importRec.id);

  return {
    importId: importRec.id,
    totalRows: preview.totalRows,
    created,
    updated,
    duplicates: preview.duplicatesInFile,
    invalid: preview.invalid,
    landlines: preview.landlines,
  };
}
