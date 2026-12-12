import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { getCopilotActor } from "@/lib/copilot/auth";
import {
  COPILOT_PROVIDERS,
  getPublicCopilotSettings,
  resolveCopilotSettings,
  saveCopilotSettings,
  type CopilotMode,
  type CopilotProvider,
} from "@/lib/copilot/settings";
import { callChatCompletion } from "@/lib/copilot/llm";

export async function GET() {
  const actor = await getCopilotActor();
  if (!actor.ok) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  const settings = await getPublicCopilotSettings(createAdminClient());
  return NextResponse.json({ settings, providers: COPILOT_PROVIDERS });
}

export async function PUT(req: NextRequest) {
  const actor = await getCopilotActor();
  if (!actor.ok) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  try {
    const body = (await req.json()) as {
      provider: CopilotProvider;
      base_url: string;
      model: string;
      mode: CopilotMode;
      api_key?: string | null;
    };
    const settings = await saveCopilotSettings(createAdminClient(), body, actor.email);
    return NextResponse.json({ ok: true, settings });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "No se pudo guardar" }, { status: 400 });
  }
}

/** Probar conexión con el modelo configurado. */
export async function POST() {
  const actor = await getCopilotActor();
  if (!actor.ok) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  const cfg = await resolveCopilotSettings(createAdminClient());
  if (!cfg) return NextResponse.json({ ok: false, error: "Falta configurar la clave o el modelo." }, { status: 400 });
  try {
    const res = await callChatCompletion(
      cfg,
      [{ role: "user", content: "Responde solo: ok" }],
      [
        {
          type: "function",
          function: { name: "ping", description: "Prueba", parameters: { type: "object", properties: {} } },
        },
      ]
    );
    return NextResponse.json({ ok: true, sample: (res.content || "ok").slice(0, 40) });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : "Error" }, { status: 400 });
  }
}
