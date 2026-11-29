import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, createSessionClient } from "@/lib/supabase/server";
import { extractTextFromFile } from "@/lib/knowledge/extract";
import type { Json } from "@/lib/database.types";

export async function POST(req: NextRequest) {
  try {
    const sessionClient = await createSessionClient();
    const {
      data: { user },
    } = await sessionClient.auth.getUser();

    if (!user && process.env.NODE_ENV !== "test") {
      return NextResponse.json({ error: "No autenticado" }, { status: 401 });
    }

    const formData = await req.formData();
    const file = formData.get("file");
    const brandId = String(formData.get("brand_id") || "").trim();
    const customTitle = String(formData.get("title") || "").trim();

    if (!brandId) {
      return NextResponse.json({ error: "brand_id es obligatorio" }, { status: 400 });
    }
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Archivo requerido" }, { status: 400 });
    }

    if (file.size > 10 * 1024 * 1024) {
      return NextResponse.json({ error: "El archivo supera el límite de 10 MB" }, { status: 400 });
    }

    const arrayBuf = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuf);
    const extracted = await extractTextFromFile(buffer, file.name, file.type);

    if (!extracted.text) {
      return NextResponse.json(
        { error: "No se pudo extraer texto del documento." },
        { status: 422 }
      );
    }

    const admin = createAdminClient();
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const storagePath = `${brandId}/${Date.now()}_${safeName}`;

    await admin.storage.from("knowledge").upload(storagePath, buffer, {
      contentType: file.type || "application/octet-stream",
      upsert: false,
    });

    const { data: existingCount } = await admin
      .from("knowledge_items")
      .select("position")
      .eq("brand_id", brandId)
      .order("position", { ascending: false })
      .limit(1);

    const nextPos = (existingCount?.[0]?.position ?? -1) + 1;

    const { data: inserted, error } = await admin
      .from("knowledge_items")
      .insert({
        brand_id: brandId,
        kind: "documento",
        title: customTitle || file.name,
        content: extracted.text.slice(0, 40000),
        metadata: {
          file_name: file.name,
          storage_path: storagePath,
          mime_type: file.type || "application/octet-stream",
          chars: extracted.text.length,
        } as Json,
        active: true,
        position: nextPos,
      })
      .select("id, brand_id, kind, title, content, metadata, active, position, updated_at")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true, item: inserted });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Error subiendo documento" },
      { status: 500 }
    );
  }
}
