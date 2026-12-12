import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { getCopilotActor } from "@/lib/copilot/auth";
import { parseContactsSpreadsheet } from "@/lib/contacts/import";
import { saveAttachment } from "@/lib/copilot/tools";

const MAX_BYTES = 5 * 1024 * 1024;

export async function POST(req: NextRequest) {
  const actor = await getCopilotActor();
  if (!actor.ok) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: "Archivo requerido" }, { status: 400 });
    if (!/\.(csv|xlsx|xls)$/i.test(file.name)) {
      return NextResponse.json({ error: "Solo CSV o Excel (.csv, .xlsx, .xls)." }, { status: 400 });
    }
    if (file.size > MAX_BYTES) return NextResponse.json({ error: "El archivo supera 5 MB." }, { status: 400 });
    const parsed = parseContactsSpreadsheet(Buffer.from(await file.arrayBuffer()), file.name);
    if (!parsed.headers.length) return NextResponse.json({ error: "El archivo no tiene encabezados." }, { status: 400 });
    const id = await saveAttachment(createAdminClient(), { name: file.name, headers: parsed.headers, rows: parsed.rows });
    return NextResponse.json({ ok: true, file_id: id, name: file.name, rows: parsed.rows.length });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "No se pudo leer el archivo" }, { status: 500 });
  }
}
