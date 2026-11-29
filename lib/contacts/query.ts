import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import type { BrandKey } from "@/components/ui/BrandBadge";

export interface ContactFilters {
  search?: string;
  brandKeys?: BrandKey[];
  phoneValid?: "all" | "valid" | "invalid";
  consentStatus?: "all" | "opted_in" | "opted_out";
  leadStatus?: string;
  neverContacted?: boolean;
  replied?: boolean;
  hasAppointment?: boolean;
  city?: string;
  company?: string;
  customFieldKey?: string;
  customFieldValue?: string;
  page?: number;
  pageSize?: number;
}

export interface ContactListItem {
  id: string;
  wa_id: string | null;
  phone: string | null;
  bsuid: string | null;
  first_name: string | null;
  last_name: string | null;
  company: string | null;
  role: string | null;
  city: string | null;
  email: string | null;
  consent_status: "opted_in" | "opted_out";
  consent_origin: string | null;
  phone_valid: boolean;
  phone_type: "mobile" | "landline" | "invalid";
  lead_status: string;
  last_marketing_at: string | null;
  custom_fields: Record<string, unknown>;
  created_at: string;
  brands: BrandKey[];
}

export interface ContactQueryResult {
  items: ContactListItem[];
  total: number;
  page: number;
  pageSize: number;
}

/**
 * Consulta paginada y filtrada del lado del servidor para la tabla de Contactos y acciones masivas (§8 Fase 03).
 */
export async function queryContactsFiltered(
  supabase: SupabaseClient<Database>,
  filters: ContactFilters,
  options?: { idsOnly?: boolean }
): Promise<ContactQueryResult & { matchingIds?: string[] }> {
  const page = Math.max(1, filters.page || 1);
  const pageSize = Math.min(200, Math.max(1, filters.pageSize || 25));

  // Resolver conjuntos de IDs restrictivos por relaciones (marcas, respondió, con cita)
  let intersectIds: Set<string> | null = null;

  const applySet = (ids: string[]) => {
    const next = new Set(ids);
    if (intersectIds === null) {
      intersectIds = next;
    } else {
      intersectIds = new Set([...intersectIds].filter((id) => next.has(id)));
    }
  };

  if (filters.brandKeys && filters.brandKeys.length > 0) {
    const { data: brandRows } = await supabase
      .from("brands")
      .select("id")
      .in("key", filters.brandKeys);
    const brandIds = (brandRows || []).map((b) => b.id);
    if (brandIds.length === 0) {
      return { items: [], total: 0, page, pageSize, matchingIds: [] };
    }
    const { data: cbRows } = await supabase
      .from("contact_brands")
      .select("contact_id")
      .in("brand_id", brandIds);
    applySet((cbRows || []).map((r) => r.contact_id));
  }

  if (filters.replied) {
    const [{ data: crReplied }, { data: convReplied }] = await Promise.all([
      supabase.from("campaign_recipients").select("contact_id").eq("status", "replied"),
      supabase.from("conversations").select("contact_id").not("last_inbound_at", "is", null),
    ]);
    const ids = [
      ...(crReplied || []).map((r) => r.contact_id),
      ...(convReplied || []).map((r) => r.contact_id),
    ];
    applySet(ids);
  }

  if (filters.hasAppointment) {
    const { data: apptRows } = await supabase
      .from("appointments")
      .select("contact_id")
      .in("status", ["scheduled", "rescheduled", "attended"]);
    applySet((apptRows || []).map((r) => r.contact_id));
  }

  if (intersectIds !== null && (intersectIds as Set<string>).size === 0) {
    return { items: [], total: 0, page, pageSize, matchingIds: [] };
  }

  const buildBaseQuery = () => {
    let q = supabase.from("contacts").select(
      options?.idsOnly
        ? "id"
        : "id, wa_id, phone, bsuid, first_name, last_name, company, role, city, email, consent_status, consent_origin, phone_valid, phone_type, lead_status, last_marketing_at, custom_fields, created_at, contact_brands(brands(key))",
      { count: "exact" }
    );

    if (intersectIds !== null) {
      q = q.in("id", Array.from(intersectIds));
    }

    if (filters.search && filters.search.trim()) {
      const term = filters.search.trim().replace(/[,%]/g, "");
      q = q.or(
        `first_name.ilike.%${term}%,last_name.ilike.%${term}%,phone.ilike.%${term}%,company.ilike.%${term}%,email.ilike.%${term}%,city.ilike.%${term}%`
      );
    }

    if (filters.phoneValid === "valid") q = q.eq("phone_valid", true);
    else if (filters.phoneValid === "invalid") q = q.eq("phone_valid", false);

    if (filters.consentStatus && filters.consentStatus !== "all") {
      q = q.eq("consent_status", filters.consentStatus);
    }

    if (filters.leadStatus && filters.leadStatus !== "all") {
      q = q.eq("lead_status", filters.leadStatus);
    }

    if (filters.neverContacted) {
      q = q.is("last_marketing_at", null);
    }

    if (filters.city && filters.city.trim()) {
      q = q.ilike("city", `%${filters.city.trim()}%`);
    }

    if (filters.company && filters.company.trim()) {
      q = q.ilike("company", `%${filters.company.trim()}%`);
    }

    if (filters.customFieldKey && filters.customFieldValue?.trim()) {
      q = q.ilike(`custom_fields->>${filters.customFieldKey}`, `%${filters.customFieldValue.trim()}%`);
    }

    return q;
  };

  if (options?.idsOnly) {
    const { data, count, error } = await buildBaseQuery().limit(5000);
    if (error) throw new Error(error.message);
    const rows = (data || []) as unknown as Array<{ id: string }>;
    return {
      items: [],
      total: count ?? rows.length,
      page: 1,
      pageSize: rows.length,
      matchingIds: rows.map((r) => r.id),
    };
  }

  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const { data, count, error } = await buildBaseQuery()
    .order("created_at", { ascending: false })
    .range(from, to);

  if (error) throw new Error(error.message);

  const items: ContactListItem[] = ((data || []) as unknown as Array<
    Omit<ContactListItem, "brands"> & {
      contact_brands?: Array<{ brands: { key: BrandKey } | null }>;
    }
  >).map((row) => ({
    id: row.id,
    wa_id: row.wa_id,
    phone: row.phone,
    bsuid: row.bsuid,
    first_name: row.first_name,
    last_name: row.last_name,
    company: row.company,
    role: row.role,
    city: row.city,
    email: row.email,
    consent_status: row.consent_status,
    consent_origin: row.consent_origin,
    phone_valid: row.phone_valid,
    phone_type: row.phone_type,
    lead_status: row.lead_status,
    last_marketing_at: row.last_marketing_at,
    custom_fields: (row.custom_fields as Record<string, unknown>) || {},
    created_at: row.created_at,
    brands: (row.contact_brands || [])
      .map((cb) => cb.brands?.key)
      .filter((k): k is BrandKey => Boolean(k)),
  }));

  return {
    items,
    total: count ?? items.length,
    page,
    pageSize,
  };
}

export function buildContactsCsv(items: ContactListItem[]): string {
  const headers = [
    "Nombre",
    "Apellido",
    "Teléfono",
    "Correo",
    "Empresa",
    "Cargo",
    "Ciudad",
    "Marcas",
    "Estado lead",
    "Consentimiento",
    "Teléfono válido",
  ];
  const escape = (val: unknown) => {
    const str = String(val ?? "");
    if (str.includes(",") || str.includes('"') || str.includes("\n")) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [headers.join(",")];
  for (const c of items) {
    lines.push(
      [
        c.first_name || "",
        c.last_name || "",
        c.phone || c.wa_id || "",
        c.email || "",
        c.company || "",
        c.role || "",
        c.city || "",
        c.brands.join(" | "),
        c.lead_status,
        c.consent_status,
        c.phone_valid ? "Sí" : "No",
      ]
        .map(escape)
        .join(",")
    );
  }
  return `\uFEFF${lines.join("\n")}`;
}
