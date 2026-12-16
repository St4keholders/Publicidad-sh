/** Cliente mínimo de chat/completions compatible con OpenAI (OpenAI, Anthropic, Gemini, OpenRouter…). */

export interface ChatToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export type ChatMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ChatToolCall[]; reasoning_content?: string }
  | { role: "tool"; tool_call_id: string; content: string };

export interface ToolSpec {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export interface LlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export async function callChatCompletion(
  cfg: LlmConfig,
  messages: ChatMessage[],
  tools: ToolSpec[],
  fetchImpl: typeof fetch = fetch
): Promise<{ content: string | null; tool_calls: ChatToolCall[]; reasoning_content?: string }> {
  const res = await fetchImpl(`${cfg.baseUrl.replace(/\/+$/, "")}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.apiKey}` },
    body: JSON.stringify({ model: cfg.model, messages, tools, tool_choice: "auto", temperature: 0.2 }),
  });
  const text = await res.text();
  const looksHtml = /^\s*</.test(text) || (res.headers.get("content-type") || "").includes("text/html");
  if (looksHtml) {
    throw new Error(
      `La URL base (${cfg.baseUrl}) es una página web, no la API del modelo. Usa la URL de la API que indica el proveedor (ej. DeepSeek: https://api.deepseek.com).`
    );
  }
  if (!res.ok) {
    let detail = text.slice(0, 300);
    try {
      const j = JSON.parse(text) as { error?: { message?: string } | string };
      detail = typeof j.error === "string" ? j.error : j.error?.message || detail;
    } catch {
      /* respuesta no JSON */
    }
    const hint =
      res.status === 401 || res.status === 403
        ? " Revisa que la clave API sea correcta y tenga saldo."
        : res.status === 404 || /model/i.test(detail)
          ? " Revisa el nombre exacto del modelo en la documentación del proveedor."
          : "";
    throw new Error(`El modelo respondió ${res.status}: ${detail}${hint}`);
  }
  const data = JSON.parse(text) as {
    choices?: Array<{ message?: { content?: string | null; tool_calls?: ChatToolCall[]; reasoning_content?: string } }>;
  };
  const msg = data.choices?.[0]?.message;
  // DeepSeek en modo "pensando" exige devolver reasoning_content en los turnos con herramientas.
  return {
    content: msg?.content ?? null,
    tool_calls: msg?.tool_calls || [],
    ...(msg?.reasoning_content ? { reasoning_content: msg.reasoning_content } : {}),
  };
}
