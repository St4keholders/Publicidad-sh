import crypto from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/database.types";

export const COPILOT_SETTINGS_KEY = "copilot";

/** Proveedores con API compatible con OpenAI (chat/completions con herramientas). */
export const COPILOT_PROVIDERS = {
  openai: { label: "ChatGPT (OpenAI)", baseUrl: "https://api.openai.com/v1", modelHint: "gpt-4.1-mini" },
  anthropic: { label: "Claude (Anthropic)", baseUrl: "https://api.anthropic.com/v1", modelHint: "claude-sonnet-5-5" },
  gemini: {
    label: "Gemini (Google)",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    modelHint: "gemini-2.5-flash",
  },
  openrouter: { label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", modelHint: "openai/gpt-4.1-mini" },
  deepseek: { label: "DeepSeek", baseUrl: "https://api.deepseek.com", modelHint: "deepseek-flash" },
  custom: { label: "Otro (compatible con OpenAI)", baseUrl: "", modelHint: "" },
} as const;
export type CopilotProvider = keyof typeof COPILOT_PROVIDERS;

export type CopilotMode = "confirm" | "auto";

interface StoredSettings {
  provider: CopilotProvider;
  base_url: string;
  model: string;
  mode: CopilotMode;
  api_key_enc: string | null;
  api_key_last4: string | null;
  updated_by?: string;
  updated_at?: string;
}

/** Lo que ve el panel: nunca incluye la clave. */
export interface PublicCopilotSettings {
  configured: boolean;
  provider: CopilotProvider;
  base_url: string;
  model: string;
  mode: CopilotMode;
  api_key_last4: string | null;
  key_unreadable: boolean;
}

export interface ResolvedCopilotSettings {
  provider: CopilotProvider;
  baseUrl: string;
  model: string;
  mode: CopilotMode;
  apiKey: string;
}

/**
 * Llave de cifrado: COPILOT_SECRET si existe; si no, se deriva de SUPABASE_SERVICE_ROLE_KEY.
 * Si esa clave se rota, la del modelo deja de poder leerse y hay que volver a ingresarla en el panel.
 */
function encryptionKey(): Buffer {
  const secret = process.env.COPILOT_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!secret) throw new Error("Falta COPILOT_SECRET o SUPABASE_SERVICE_ROLE_KEY para cifrar la clave del modelo.");
  return crypto.createHash("sha256").update(`copilot:${secret}`).digest();
}

export function encryptSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", iv.toString("base64"), tag.toString("base64"), enc.toString("base64")].join(".");
}

export function decryptSecret(payload: string): string | null {
  try {
    const [v, iv, tag, enc] = payload.split(".");
    if (v !== "v1") return null;
    const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(iv, "base64"));
    decipher.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(enc, "base64")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

async function readStored(supabase: SupabaseClient<Database>): Promise<StoredSettings | null> {
  const { data } = await supabase.from("settings").select("value").eq("key", COPILOT_SETTINGS_KEY).maybeSingle();
  return (data?.value as unknown as StoredSettings) || null;
}

export async function getPublicCopilotSettings(supabase: SupabaseClient<Database>): Promise<PublicCopilotSettings> {
  const s = await readStored(supabase);
  const keyUnreadable = Boolean(s?.api_key_enc && decryptSecret(s.api_key_enc) === null);
  return {
    configured: Boolean(s?.api_key_enc && s.model && s.base_url && !keyUnreadable),
    provider: s?.provider || "anthropic",
    base_url: s?.base_url || COPILOT_PROVIDERS.anthropic.baseUrl,
    model: s?.model || "",
    mode: s?.mode || "confirm",
    api_key_last4: s?.api_key_last4 || null,
    key_unreadable: keyUnreadable,
  };
}

export async function resolveCopilotSettings(
  supabase: SupabaseClient<Database>
): Promise<ResolvedCopilotSettings | null> {
  const s = await readStored(supabase);
  if (!s?.api_key_enc || !s.model || !s.base_url) return null;
  const apiKey = decryptSecret(s.api_key_enc);
  if (!apiKey) return null;
  return { provider: s.provider, baseUrl: s.base_url, model: s.model, mode: s.mode || "confirm", apiKey };
}

export async function saveCopilotSettings(
  supabase: SupabaseClient<Database>,
  input: { provider: CopilotProvider; base_url: string; model: string; mode: CopilotMode; api_key?: string | null },
  actorEmail: string
): Promise<PublicCopilotSettings> {
  const prev = await readStored(supabase);
  const provider = (Object.keys(COPILOT_PROVIDERS) as CopilotProvider[]).includes(input.provider)
    ? input.provider
    : "custom";
  const baseUrl = (input.base_url || COPILOT_PROVIDERS[provider].baseUrl).trim().replace(/\/+$/, "");
  if (!/^https:\/\//.test(baseUrl)) throw new Error("La URL base debe empezar por https://");
  const newKey = input.api_key?.trim();
  const next: StoredSettings = {
    provider,
    base_url: baseUrl,
    model: input.model.trim(),
    mode: input.mode === "auto" ? "auto" : "confirm",
    api_key_enc: newKey ? encryptSecret(newKey) : prev?.api_key_enc || null,
    api_key_last4: newKey ? newKey.slice(-4) : prev?.api_key_last4 || null,
    updated_by: actorEmail,
    updated_at: new Date().toISOString(),
  };
  if (!next.model) throw new Error("Escribe el nombre del modelo.");
  await supabase
    .from("settings")
    .upsert({ key: COPILOT_SETTINGS_KEY, value: next as unknown as Json, updated_at: next.updated_at! });
  return getPublicCopilotSettings(supabase);
}
