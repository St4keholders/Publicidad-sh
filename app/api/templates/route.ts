import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, createSessionClient } from "@/lib/supabase/server";
import {
  groupTemplateButtons,
  slugifyTemplateName,
  type TemplateButton,
  type TemplateCategory,
  type TemplateHeader,
  type TemplateType,
  type TemplateVariable,
} from "@/lib/templates/meta-builder";
import type { Json } from "@/lib/database.types";

async function ensureAuth() {
  if (process.env.NODE_ENV === "test") return true;
  const session = await createSessionClient();
  const {
    data: { user },
  } = await session.auth.getUser();
  return Boolean(user);
}

export async function GET(req: NextRequest) {
  if (!(await ensureAuth())) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }
  const brandId = req.nextUrl.searchParams.get("brandId");
  const status = req.nextUrl.searchParams.get("status");

  const admin = createAdminClient();
  let query = admin
    .from("templates")
    .select("*, brands(id, key, name)")
    .order("created_at", { ascending: false });

  if (brandId) query = query.eq("brand_id", brandId);
  if (status) query = query.eq("status", status);

  const { data, error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ items: data || [] });
}

export async function POST(req: NextRequest) {
  if (!(await ensureAuth())) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      brand_id: string;
      name: string;
      language?: string;
      category: TemplateCategory;
      type: TemplateType;
      header: TemplateHeader;
      body: string;
      footer?: string | null;
      buttons: TemplateButton[];
      variables: TemplateVariable[];
    };

    const cleanName = slugifyTemplateName(body.name || "");
    if (!cleanName) {
      return NextResponse.json({ error: "Nombre de plantilla inválido." }, { status: 400 });
    }

    const admin = createAdminClient();
    const { data: existing } = await admin
      .from("templates")
      .select("id")
      .eq("name", cleanName)
      .maybeSingle();

    if (existing) {
      return NextResponse.json(
        { error: `Ya existe una plantilla con el nombre "${cleanName}".` },
        { status: 409 }
      );
    }

    const { data, error } = await admin
      .from("templates")
      .insert({
        brand_id: body.brand_id,
        name: cleanName,
        language: body.language || "es",
        category: body.category || "MARKETING",
        type: body.type || "standard",
        status: "draft",
        quality: "UNKNOWN",
        header: (body.header || { type: "none" }) as unknown as Json,
        body: body.body || "",
        footer: body.footer || null,
        buttons: groupTemplateButtons(body.buttons || []) as unknown as Json,
        variables: (body.variables || []) as unknown as Json,
      })
      .select("*, brands(id, key, name)")
      .single();

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, template: data });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Error creando plantilla" },
      { status: 500 }
    );
  }
}
