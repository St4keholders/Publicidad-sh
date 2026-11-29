import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, createSessionClient } from "@/lib/supabase/server";
import { queryContactsFiltered, type ContactFilters } from "@/lib/contacts/query";
import { normalizePhoneColombia } from "@/lib/utils/format-colombia";
import type { BrandKey } from "@/components/ui/BrandBadge";
import type { Json } from "@/lib/database.types";

async function ensureAuth() {
  if (process.env.NODE_ENV === "test") return { ok: true, email: "test@stakeholders.com" };
  const session = await createSessionClient();
  const {
    data: { user },
  } = await session.auth.getUser();
  if (!user) return { ok: false, email: null };
  return { ok: true, email: user.email || "asesor" };
}

export async function GET(req: NextRequest) {
  const auth = await ensureAuth();
  if (!auth.ok) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const sp = req.nextUrl.searchParams;
  const brandParam = sp.get("brands");
  const filters: ContactFilters = {
    search: sp.get("search") || undefined,
    brandKeys: brandParam
      ? (brandParam.split(",").filter(Boolean) as BrandKey[])
      : undefined,
    phoneValid: (sp.get("phoneValid") as ContactFilters["phoneValid"]) || "all",
    consentStatus: (sp.get("consentStatus") as ContactFilters["consentStatus"]) || "all",
    leadStatus: sp.get("leadStatus") || "all",
    neverContacted: sp.get("neverContacted") === "true",
    replied: sp.get("replied") === "true",
    hasAppointment: sp.get("hasAppointment") === "true",
    city: sp.get("city") || undefined,
    company: sp.get("company") || undefined,
    customFieldKey: sp.get("customFieldKey") || undefined,
    customFieldValue: sp.get("customFieldValue") || undefined,
    page: Number(sp.get("page") || "1"),
    pageSize: Number(sp.get("pageSize") || "25"),
  };

  try {
    const admin = createAdminClient();
    const result = await queryContactsFiltered(admin, filters);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Error consultando contactos" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await ensureAuth();
  if (!auth.ok) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  try {
    const body = (await req.json()) as {
      phone: string;
      first_name?: string;
      last_name?: string;
      company?: string;
      role?: string;
      city?: string;
      email?: string;
      notes?: string;
      brand_ids?: string[];
      custom_fields?: Record<string, Json>;
    };

    const phoneInfo = normalizePhoneColombia(body.phone);
    if (!phoneInfo.normalized || !phoneInfo.phoneValid) {
      return NextResponse.json(
        { error: "Número inválido o fijo. Solo se permiten celulares válidos." },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    const { data: contact, error } = await admin
      .from("contacts")
      .upsert(
        {
          wa_id: phoneInfo.normalized,
          phone: phoneInfo.normalized,
          first_name: body.first_name?.trim() || null,
          last_name: body.last_name?.trim() || null,
          company: body.company?.trim() || null,
          role: body.role?.trim() || null,
          city: body.city?.trim() || null,
          email: body.email?.trim() || null,
          notes: body.notes?.trim() || null,
          consent_status: "opted_in",
          consent_origin: "registro_manual",
          phone_valid: true,
          phone_type: "mobile",
          custom_fields: (body.custom_fields || {}) as Json,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "wa_id" }
      )
      .select("id")
      .single();

    if (error || !contact) {
      return NextResponse.json({ error: error?.message || "No se pudo guardar contacto" }, { status: 500 });
    }

    if (body.brand_ids && body.brand_ids.length > 0) {
      await admin.from("contact_brands").upsert(
        body.brand_ids.map((brand_id) => ({ contact_id: contact.id, brand_id })),
        { onConflict: "contact_id,brand_id", ignoreDuplicates: true }
      );
    }

    return NextResponse.json({ ok: true, id: contact.id });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Error creando contacto" },
      { status: 500 }
    );
  }
}
