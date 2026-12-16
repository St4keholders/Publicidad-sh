import { callChatCompletion, type ChatMessage, type LlmConfig } from "@/lib/copilot/llm";
import { COPILOT_TOOL_SPECS, getCopilotTool, type CopilotToolContext } from "@/lib/copilot/tools";
import type { CopilotMode } from "@/lib/copilot/settings";

export interface PendingAction {
  call_id: string;
  tool: string;
  args: Record<string, unknown>;
  summary: string;
}

export interface ExecutedAction {
  tool: string;
  ok: boolean;
  summary: string;
}

export interface CopilotDecision {
  call_id: string;
  tool: string;
  args: Record<string, unknown>;
  approved: boolean;
}

export interface CopilotTurnResult {
  messages: ChatMessage[];
  reply: string;
  pending: PendingAction[];
  executed: ExecutedAction[];
}

const MAX_STEPS = 8;
const MAX_TOOL_RESULT = 6000;

export function copilotSystemPrompt(now = new Date()): string {
  const hoy = now.toLocaleString("es-CO", { timeZone: "America/Bogota", dateStyle: "full", timeStyle: "short" });
  return `Eres el copiloto del Panel de Publicidad de Stakeholders. Ayudas al equipo comercial a operar las campañas de WhatsApp de tres marcas: Mi Renta Ya (servicio contable), 11DIEZ (app de trivia 1110 para contadores) y LECTA (software para colegios). El agente que responde en WhatsApp se llama Cosmo.

Hoy es ${hoy} (hora de Colombia).

Qué puedes hacer con tus herramientas:
- Revisar archivos CSV/Excel adjuntos e importarlos como contactos de una marca.
- Crear plantillas de WhatsApp en BORRADOR (nunca se envían a Meta desde aquí).
- Crear campañas en BORRADOR (nunca envías mensajes; el equipo las lanza desde Campañas).
- Ver y cambiar la memoria y el conocimiento del agente Cosmo de cada marca.
- Responder preguntas sobre resultados de campañas, plantillas y contactos.

Reglas:
1. Responde en español de Colombia, tuteando, breve y concreto. Sin saludos largos ni relleno.
2. Antes de importar un archivo, revísalo con ver_archivo y cuenta cuántos contactos válidos, fijos e inválidos hay.
3. Para importar necesitas el origen REAL del permiso (evento, venta, servicio prestado, contacto de un colega o visita comercial presencial), quién lo obtuvo y cuándo. Si el usuario no lo dijo, pregúntale. Nunca lo supongas ni lo inventes.
4. Si falta un dato que cambia el resultado (marca, plantilla, público), pregunta con opciones cerradas y di cuál recomiendas.
5. Para cambiar la memoria usa primero ver_memoria y envía solo lo que cambia.
6. Las plantillas de marketing no pueden prometer cosas que la marca no ofrece; mantén variables {{1}} solo si hay un campo del contacto para llenarlas.
7. Después de cada acción, di en una o dos frases qué quedó hecho y el siguiente paso (por ejemplo, lanzar la campaña desde Campañas).
8. Nunca muestres claves, tokens ni datos internos de configuración.
9. Palabras prohibidas: chimba, qué chimba, parce, parcero, nea.`;
}

function truncate(value: unknown): string {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length > MAX_TOOL_RESULT ? `${text.slice(0, MAX_TOOL_RESULT)}… (recortado)` : text;
}

function parseArgs(raw: string): Record<string, unknown> {
  try {
    const v = JSON.parse(raw || "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

/** Ejecuta las acciones que el usuario confirmó o canceló y deja constancia para el modelo. */
export async function applyDecisions(
  ctx: CopilotToolContext,
  decisions: CopilotDecision[]
): Promise<{ note: string; executed: ExecutedAction[] }> {
  const executed: ExecutedAction[] = [];
  const lines: string[] = [];
  for (const d of decisions) {
    const tool = getCopilotTool(d.tool);
    if (!tool || !tool.write) continue;
    if (!d.approved) {
      lines.push(`- ${d.tool}: el usuario la CANCELÓ.`);
      executed.push({ tool: d.tool, ok: false, summary: "Cancelada" });
      continue;
    }
    try {
      const result = await tool.run(ctx, d.args);
      lines.push(`- ${d.tool}: confirmada y ejecutada. Resultado: ${truncate(result)}`);
      executed.push({ tool: d.tool, ok: true, summary: "Hecho" });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      lines.push(`- ${d.tool}: confirmada pero FALLÓ: ${msg}`);
      executed.push({ tool: d.tool, ok: false, summary: msg });
    }
  }
  return { note: `[Panel] Decisiones del usuario sobre las acciones propuestas:\n${lines.join("\n")}`, executed };
}

export async function runCopilotTurn(params: {
  llm: LlmConfig;
  mode: CopilotMode;
  ctx: CopilotToolContext;
  history: ChatMessage[];
  fetchImpl?: typeof fetch;
}): Promise<CopilotTurnResult> {
  const messages: ChatMessage[] = [...params.history];
  const pending: PendingAction[] = [];
  const executed: ExecutedAction[] = [];

  for (let step = 0; step < MAX_STEPS; step++) {
    const res = await callChatCompletion(
      params.llm,
      [{ role: "system", content: copilotSystemPrompt() }, ...messages],
      COPILOT_TOOL_SPECS,
      params.fetchImpl
    );

    if (!res.tool_calls.length) {
      const reply = (res.content || "").trim();
      messages.push({ role: "assistant", content: reply });
      return { messages, reply, pending, executed };
    }

    messages.push({
      role: "assistant",
      content: res.content ?? null,
      tool_calls: res.tool_calls,
      ...(res.reasoning_content ? { reasoning_content: res.reasoning_content } : {}),
    });
    for (const call of res.tool_calls) {
      const tool = getCopilotTool(call.function.name);
      const args = parseArgs(call.function.arguments);
      let content: string;
      if (!tool) {
        content = truncate({ error: `Herramienta desconocida: ${call.function.name}` });
      } else if (tool.write && params.mode === "confirm") {
        try {
          const summary = tool.describe ? await tool.describe(params.ctx, args) : tool.name;
          pending.push({ call_id: call.id, tool: tool.name, args, summary });
          content = truncate({ estado: "esperando_confirmacion_del_usuario" });
        } catch (err) {
          content = truncate({ error: err instanceof Error ? err.message : String(err) });
        }
      } else {
        try {
          const result = await tool.run(params.ctx, args);
          if (tool.write) executed.push({ tool: tool.name, ok: true, summary: "Hecho" });
          content = truncate(result);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (tool.write) executed.push({ tool: tool.name, ok: false, summary: msg });
          content = truncate({ error: msg });
        }
      }
      messages.push({ role: "tool", tool_call_id: call.id, content });
    }

    if (pending.length) {
      const reply =
        (res.content || "").trim() ||
        (pending.length === 1
          ? "Revisa la acción propuesta y confírmala para ejecutarla."
          : `Revisa las ${pending.length} acciones propuestas y confírmalas para ejecutarlas.`);
      return { messages, reply, pending, executed };
    }
  }

  const reply = "Me detuve porque la tarea necesitó demasiados pasos. Dime cómo seguimos.";
  messages.push({ role: "assistant", content: reply });
  return { messages, reply, pending, executed };
}
