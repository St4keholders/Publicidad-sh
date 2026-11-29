import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, createSessionClient } from "@/lib/supabase/server";
import {
  buildMetaTemplatePayload,
  validateTemplateForMeta,
  type TemplateButton,
  type TemplateCategory,
  type TemplateHeader,
  type TemplateType,
  type TemplateVariable,
} from "@/lib/templates/meta-builder";
import { createMetaTemplate, uploadMediaResumable } from "@/lib/whatsapp/client";
import type { BrandKey } from "@/components/ui/BrandBadge";
import type { Json } from "@/lib/database.types";

async function ensureAuth() {
  if (process.env.NODE_ENV === "test") return true;
  const session = await createSessionClient();
  const {
    data: { user },
  } = await session.auth.getUser();
  return Boolean(user);
}

export async function POST(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  if (!(await ensureAuth())) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const { id } = await ctx.params;
  const admin = createAdminClient();
  const { data: tpl, error } = await admin
    .from("templates")
    .select("*, brands(key, name)")
    .eq("id", id)
    .maybeSingle();

  if (error || !tpl) {
    return NextResponse.json({ error: "Plantilla no encontrada" }, { status: 404 });
  }

  const brand = tpl.brands as unknown as { key: BrandKey; name: string };
  const header = (tpl.header || { type: "none" }) as unknown as TemplateHeader;
  const buttons = (tpl.buttons || []) as unknown as TemplateButton[];
  const variables = (tpl.variables || []) as unknown as TemplateVariable[];

  const draftInput = {
    brandKey: brand.key,
    name: tpl.name,
    language: tpl.language,
    category: tpl.category as TemplateCategory,
    type: tpl.type as TemplateType,
    header,
    body: tpl.body,
    footer: tpl.footer,
    buttons,
    variables,
  };

  const validation = validateTemplateForMeta(draftInput);
  if (!validation.valid) {
    const failed = validation.checks.filter((c) => !c.passed);
    return NextResponse.json(
      {
        error: "La plantilla no supera la lista de chequeo bloqueante.",
        failedChecks: failed,
      },
      { status: 400 }
    );
  }

  try {
    let headerHandle = header.header_handle;

    // Si hay archivo multimedia en Storage sin handle, subir a Resumable Upload API
    if (
      ["image", "video", "document"].includes(header.type) &&
      !headerHandle &&
      header.storage_path
    ) {
      const { data: fileBlob, error: dlErr } = await admin.storage
        .from("media")
        .download(header.storage_path);
      if (dlErr || !fileBlob) {
        return NextResponse.json(
          { error: "No se pudo leer el archivo multimedia desde Storage." },
          { status: 500 }
        );
      }
      const buffer = Buffer.from(await fileBlob.arrayBuffer());
      const uploaded = await uploadMediaResumable({
        fileBuffer: buffer,
        fileName: header.file_name || "media",
        mimeType: header.mime_type || "application/octet-stream",
      });
      headerHandle = uploaded.handle;
    }

    const metaPayload = buildMetaTemplatePayload(draftInput, headerHandle);
    const created = await createMetaTemplate(metaPayload);

    const updatedHeader: TemplateHeader = {
      ...header,
      ...(headerHandle ? { header_handle: headerHandle } : {}),
    };

    const { data: updated } = await admin
      .from("templates")
      .update({
        status: (created.status as "PENDING" | "APPROVED") || "PENDING",
        meta_template_id: created.id,
        header: updatedHeader as unknown as Json,
        rejected_reason: null,
        submitted_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select("*, brands(id, key, name)")
      .single();

    return NextResponse.json({
      ok: true,
      template: updated,
      metaPayload,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Error enviando plantilla a Meta" },
      { status: 500 }
    );
  }
}
