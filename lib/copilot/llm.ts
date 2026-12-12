/** Cliente mínimo de chat/completions compatible con OpenAI (OpenAI, Anthropic, Gemini, OpenRouter…). */

export interface ChatToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export type ChatMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ChatToolCall[] }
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
): Promise<{ content: string | null; tool_calls: ChatToolCall[] }> {
  const res = await fetchImpl(`${cfg.baseUrl.replace(/\/+$/, "")}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.apiKey}` },
    body: JSON.stringify({ model: cfg.model, messages, tools, tool_choice: "auto", temperature: 0.2 }),
  });
  const text = await res.text();
  if (!res.ok) {
    let detail = text.slice(0, 300);
    try {
      const j = JSON.parse(text) as { error?: { message?: string } | string };
      detail = typeof j.error === "string" ? j.error : j.error?.message || detail;
    } catch {
      /* respuesta no JSON */
    }
    throw new Error(`El modelo respondió ${res.status}: ${detail}`);
  }
  const data = JSON.parse(text) as {
    choices?: Array<{ message?: { content?: string | null; tool_calls?: ChatToolCall[] } }>;
  };
  const msg = data.choices?.[0]?.message;
  return { content: msg?.content ?? null, tool_calls: msg?.tool_calls || [] };
}
