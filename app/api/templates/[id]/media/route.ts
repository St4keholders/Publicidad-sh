import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { getCopilotActor } from "@/lib/copilot/auth";
import type { TemplateHeader } from "@/lib/templates/meta-builder";

/** Abre la imagen, video o documento del encabezado de una plantilla (enlace firmado de 10 min). */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const actor = await getCopilotActor();
  if (!actor.ok) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  const { id } = await ctx.params;
  const admin = createAdminClient();
  const { data: tpl } = await admin.from("templates").select("header").eq("id", id).maybeSingle();
  const header = (tpl?.header || {}) as unknown as TemplateHeader;
  if (!header.storage_path) return NextResponse.json({ error: "La plantilla no tiene archivo." }, { status: 404 });
  const { data, error } = await admin.storage.from("media").createSignedUrl(header.storage_path, 600);
  if (error || !data?.signedUrl) return NextResponse.json({ error: "No se pudo abrir el archivo." }, { status: 404 });
  return NextResponse.redirect(data.signedUrl);
}
