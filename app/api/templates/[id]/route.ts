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

export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  if (!(await ensureAuth())) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const { id } = await ctx.params;
  const admin = createAdminClient();
  const { data: current } = await admin
    .from("templates")
    .select("id, status")
    .eq("id", id)
    .maybeSingle();

  if (!current) {
    return NextResponse.json({ error: "Plantilla no encontrada" }, { status: 404 });
  }

  // Regla §8 Fase 04: Una plantilla aprobada no se edita; se duplica.
  if (current.status === "APPROVED") {
    return NextResponse.json(
      { error: "Una plantilla aprobada no puede editarse. Usa 'Duplicar y corregir'." },
      { status: 400 }
    );
  }

  const body = (await req.json()) as {
    name?: string;
    category?: TemplateCategory;
    type?: TemplateType;
    header?: TemplateHeader;
    body?: string;
    footer?: string | null;
    buttons?: TemplateButton[];
    variables?: TemplateVariable[];
  };

  const { data, error } = await admin
    .from("templates")
    .update({
      name: body.name ? slugifyTemplateName(body.name) : undefined,
      category: body.category,
      type: body.type,
      header: body.header ? (body.header as unknown as Json) : undefined,
      body: body.body,
      footer: body.footer,
      buttons: body.buttons ? (groupTemplateButtons(body.buttons) as unknown as Json) : undefined,
      variables: body.variables ? (body.variables as unknown as Json) : undefined,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .select("*, brands(id, key, name)")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, template: data });
}

export async function POST(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  // Duplicar y corregir (§8 Fase 04)
  if (!(await ensureAuth())) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }
  const { id } = await ctx.params;
  const admin = createAdminClient();
  const { data: source } = await admin.from("templates").select("*").eq("id", id).maybeSingle();
  if (!source) return NextResponse.json({ error: "Plantilla no encontrada" }, { status: 404 });

  const newName = slugifyTemplateName(`${source.name}_v${Date.now().toString().slice(-4)}`);
  const { data: clone, error } = await admin
    .from("templates")
    .insert({
      brand_id: source.brand_id,
      name: newName,
      language: source.language,
      category: source.category,
      type: source.type,
      status: "draft",
      quality: "UNKNOWN",
      header: source.header,
      body: source.body,
      footer: source.footer,
      buttons: source.buttons,
      variables: source.variables,
    })
    .select("*, brands(id, key, name)")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, template: clone });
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
  const { error } = await admin.from("templates").delete().eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
