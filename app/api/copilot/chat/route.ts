import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { getCopilotActor } from "@/lib/copilot/auth";
import { resolveCopilotSettings } from "@/lib/copilot/settings";
import { applyDecisions, runCopilotTurn, type CopilotDecision } from "@/lib/copilot/agent";
import type { ChatMessage } from "@/lib/copilot/llm";

export const maxDuration = 300;

const MAX_HISTORY = 60;

/** Recorta el historial sin dejar respuestas de herramienta huérfanas al inicio. */
function trimHistory(history: ChatMessage[]): ChatMessage[] {
  let h = history.slice(-MAX_HISTORY);
  while (h.length && (h[0].role === "tool" || h[0].role === "assistant")) h = h.slice(1);
  return h;
}

export async function POST(req: NextRequest) {
  const actor = await getCopilotActor();
  if (!actor.ok) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const admin = createAdminClient();
  const settings = await resolveCopilotSettings(admin);
  if (!settings) {
    return NextResponse.json(
      { error: "El copiloto no está configurado. Agrega el proveedor, el modelo y la clave en Configuración." },
      { status: 400 }
    );
  }

  try {
    const body = (await req.json()) as {
      history?: ChatMessage[];
      message?: string;
      attachments?: Array<{ file_id: string; name: string; rows: number }>;
      decisions?: CopilotDecision[];
    };
    const ctx = { admin, actorEmail: actor.email };
    const history: ChatMessage[] = Array.isArray(body.history) ? [...body.history] : [];
    let executed: Awaited<ReturnType<typeof applyDecisions>>["executed"] = [];

    if (body.decisions?.length) {
      const res = await applyDecisions(ctx, body.decisions);
      executed = res.executed;
      history.push({ role: "user", content: res.note });
    }

    const text = (body.message || "").trim();
    const files = (body.attachments || [])
      .map((a) => `[Archivo adjunto: ${a.name} · ${a.rows} filas · file_id: ${a.file_id}]`)
      .join("\n");
    if (text || files) history.push({ role: "user", content: [text, files].filter(Boolean).join("\n\n") });
    if (!history.length) return NextResponse.json({ error: "Escribe un mensaje." }, { status: 400 });

    const result = await runCopilotTurn({
      llm: settings,
      mode: settings.mode,
      ctx,
      history: trimHistory(history),
    });
    return NextResponse.json({ ...result, executed: [...executed, ...result.executed], mode: settings.mode });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Error del copiloto" }, { status: 500 });
  }
}
