import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, createSessionClient } from "@/lib/supabase/server";
import {
  analyzeImportRows,
  autoGuessColumnMapping,
  executeContactsImport,
  parseContactsSpreadsheet,
  type ColumnMapping,
} from "@/lib/contacts/import";

async function getActor() {
  if (process.env.NODE_ENV === "test") return { ok: true, email: "test@stakeholders.com" };
  const session = await createSessionClient();
  const {
    data: { user },
  } = await session.auth.getUser();
  if (!user) return { ok: false, email: null };
  return { ok: true, email: user.email || "asesor" };
}

export async function POST(req: NextRequest) {
  const actor = await getActor();
  if (!actor.ok) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const contentType = req.headers.get("content-type") || "";

  // Paso 1: Subir archivo CSV o XLSX -> devuelve headers, sample rows y mapeo sugerido
  if (contentType.includes("multipart/form-data")) {
    try {
      const formData = await req.formData();
      const file = formData.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json({ error: "Archivo requerido" }, { status: 400 });
      }
      const buffer = Buffer.from(await file.arrayBuffer());
      const parsed = parseContactsSpreadsheet(buffer, file.name);
      if (parsed.headers.length === 0) {
        return NextResponse.json({ error: "El archivo no contiene encabezados válidos." }, { status: 400 });
      }
      const suggestedMapping = autoGuessColumnMapping(parsed.headers);
      return NextResponse.json({
        ok: true,
        fileName: file.name,
        headers: parsed.headers,
        totalRows: parsed.rows.length,
        rows: parsed.rows,
        suggestedMapping,
      });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Error leyendo archivo" },
        { status: 400 }
      );
    }
  }

  // Paso 4: preview o confirm con JSON
  try {
    const body = (await req.json()) as {
      action: "preview" | "confirm";
      fileName: string;
      brandId?: string;
      rows: Array<Record<string, string>>;
      mapping: ColumnMapping;
      consent?: unknown;
    };

    if (body.action === "preview") {
      const summary = analyzeImportRows(body.rows || [], body.mapping);
      return NextResponse.json({ ok: true, preview: summary });
    }

    if (body.action === "confirm") {
      if (!body.brandId) {
        return NextResponse.json({ error: "Debes elegir una marca para la importación." }, { status: 400 });
      }
      const admin = createAdminClient();
      const result = await executeContactsImport({
        supabase: admin,
        brandId: body.brandId,
        fileName: body.fileName || "import.csv",
        rows: body.rows || [],
        mapping: body.mapping,
        consent: body.consent,
        confirmedBy: actor.email || "asesor",
      });
      return NextResponse.json({ ok: true, result });
    }

    return NextResponse.json({ error: "Acción inválida" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Error en importación" },
      { status: 400 }
    );
  }
}
