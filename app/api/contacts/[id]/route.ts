import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, createSessionClient } from "@/lib/supabase/server";
import type { Database, Json } from "@/lib/database.types";

async function ensureAuth() {
  if (process.env.NODE_ENV === "test") return true;
  const session = await createSessionClient();
  const {
    data: { user },
  } = await session.auth.getUser();
  return Boolean(user);
}

export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  if (!(await ensureAuth())) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const { id } = await ctx.params;
  const admin = createAdminClient();

  const [contactRes, brandsRes, campaignsRes, appointmentsRes, convRes] = await Promise.all([
    admin.from("contacts").select("*").eq("id", id).maybeSingle(),
    admin
      .from("contact_brands")
      .select(
        "brand_id, import_id, created_at, brands(id, key, name), imports(id, file_name, consent_source, consent_obtained_by, consent_period, consent_confirmed_by, created_at)"
      )
      .eq("contact_id", id),
    admin
      .from("campaign_recipients")
      .select(
        "id, campaign_id, status, button_clicked, lead_status, interest_summary, sent_at, replied_at, campaigns(id, name, brand_id, brands(key, name))"
      )
      .eq("contact_id", id)
      .order("updated_at", { ascending: false }),
    admin
      .from("appointments")
      .select("id, service, start_at, end_at, modality, status, meet_link, brands(key, name)")
      .eq("contact_id", id)
      .order("start_at", { ascending: false }),
    admin.from("conversations").select("id, bot_enabled, needs_human, last_message_at").eq("contact_id", id).maybeSingle(),
  ]);

  if (!contactRes.data) {
    return NextResponse.json({ error: "Contacto no encontrado" }, { status: 404 });
  }

  return NextResponse.json({
    contact: contactRes.data,
    brands: brandsRes.data || [],
    campaigns: campaignsRes.data || [],
    appointments: appointmentsRes.data || [],
    conversation: convRes.data || null,
  });
}

export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  if (!(await ensureAuth())) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const { id } = await ctx.params;
  const body = (await req.json()) as {
    first_name?: string | null;
    last_name?: string | null;
    company?: string | null;
    role?: string | null;
    city?: string | null;
    email?: string | null;
    notes?: string | null;
    lead_status?: string;
    consent_status?: "opted_in" | "opted_out";
    custom_fields?: Record<string, Json>;
    brand_ids?: string[];
  };

  const admin = createAdminClient();
  const patch: Database["public"]["Tables"]["contacts"]["Update"] = {
    updated_at: new Date().toISOString(),
  };

  if (body.first_name !== undefined) patch.first_name = body.first_name;
  if (body.last_name !== undefined) patch.last_name = body.last_name;
  if (body.company !== undefined) patch.company = body.company;
  if (body.role !== undefined) patch.role = body.role;
  if (body.city !== undefined) patch.city = body.city;
  if (body.email !== undefined) patch.email = body.email;
  if (body.notes !== undefined) patch.notes = body.notes;
  if (body.lead_status !== undefined) patch.lead_status = body.lead_status;
  if (body.consent_status !== undefined) {
    patch.consent_status = body.consent_status;
    if (body.consent_status === "opted_out") {
      patch.opted_out_at = new Date().toISOString();
    }
  }
  if (body.custom_fields !== undefined) patch.custom_fields = body.custom_fields as Json;

  const { error } = await admin.from("contacts").update(patch).eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  if (body.brand_ids) {
    await admin.from("contact_brands").delete().eq("contact_id", id);
    if (body.brand_ids.length > 0) {
      await admin
        .from("contact_brands")
        .insert(body.brand_ids.map((brand_id) => ({ contact_id: id, brand_id })));
    }
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  if (!(await ensureAuth())) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }
  const { id } = await ctx.params;
  const admin = createAdminClient();
  const { error } = await admin.from("contacts").delete().eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
