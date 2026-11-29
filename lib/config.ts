import { z } from "zod";

const booleanEnv = z.preprocess(
  (val) => val === "true" || val === true || val === "1",
  z.boolean()
);

const optionalNumberEnv = z.preprocess(
  (val) => (val === undefined || val === null || String(val).trim() === "" ? undefined : Number(val)),
  z.number().finite().nonnegative().optional()
);

export const envSchema = z.object({
  // Meta / WhatsApp
  WHATSAPP_TOKEN: z.string().default(""),
  WHATSAPP_PHONE_NUMBER_ID: z.string().min(1, "WHATSAPP_PHONE_NUMBER_ID is required"),
  WHATSAPP_BUSINESS_ACCOUNT_ID: z.string().min(1, "WHATSAPP_BUSINESS_ACCOUNT_ID is required"),
  META_BUSINESS_PORTFOLIO_ID: z.string().min(1, "META_BUSINESS_PORTFOLIO_ID is required"),
  META_APP_ID: z.string().min(1, "META_APP_ID is required"),
  META_APP_SECRET: z.string().min(1, "META_APP_SECRET is required"),
  WHATSAPP_VERIFY_TOKEN: z.string().min(1, "WHATSAPP_VERIFY_TOKEN is required"),
  GRAPH_API_VERSION: z.string().default("v25.0"),
  WHATSAPP_MARKETING_API_MODE: z.enum(["cloud_api", "mm_lite"]).default("cloud_api"),

  // OpenAI
  OPENAI_API_KEY: z.string().min(1, "OPENAI_API_KEY is required"),
  OPENAI_MODEL: z.string().default("gpt-4o-mini"),
  OPENAI_TRANSCRIBE_MODEL: z.string().default("whisper-1"),

  // Google Calendar
  GOOGLE_CLIENT_ID: z.string().min(1, "GOOGLE_CLIENT_ID is required"),
  GOOGLE_CLIENT_SECRET: z.string().min(1, "GOOGLE_CLIENT_SECRET is required"),
  GOOGLE_REFRESH_TOKEN: z.string().default(""),
  GOOGLE_CALENDAR_ID: z.string().default("primary"),
  GOOGLE_BUSY_CALENDAR_IDS: z.string().default("primary"),

  // Supabase
  NEXT_PUBLIC_SUPABASE_URL: z.string().url("NEXT_PUBLIC_SUPABASE_URL must be a valid URL"),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1, "NEXT_PUBLIC_SUPABASE_ANON_KEY is required"),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1, "SUPABASE_SERVICE_ROLE_KEY is required"),

  // App
  APP_BASE_URL: z.preprocess(
    (val) => (val === undefined || val === null || String(val).trim() === "" ? undefined : String(val).trim()),
    z.string().url().optional()
  ),
  CRON_SECRET: z.string().min(16, "CRON_SECRET is required"),
  APP_TIMEZONE: z.string().default("America/Bogota"),
  MESSAGE_DEBOUNCE_MS: z.coerce.number().int().min(0).default(6000),

  // Techos de seguridad de campañas (§4 y §6.3)
  CAMPAIGN_DAILY_CAP: z.coerce.number().int().positive().default(200),
  CAMPAIGN_SEND_WINDOW_START: z.string().regex(/^\d{2}:\d{2}$/).default("08:00"),
  CAMPAIGN_SEND_WINDOW_END: z.string().regex(/^\d{2}:\d{2}$/).default("18:00"),
  CAMPAIGN_SEND_DAYS: z.string().default("1,2,3,4,5,6"),
  CAMPAIGN_BATCH_SIZE: z.coerce.number().int().positive().default(15),
  CAMPAIGN_MIN_DELAY_MS: z.coerce.number().int().min(0).default(1500),
  CAMPAIGN_MAX_DELAY_MS: z.coerce.number().int().min(0).default(4000),
  CAMPAIGN_FREQUENCY_CAP_DAYS: z.coerce.number().int().min(0).default(7),
  CAMPAIGN_AUTOPAUSE_OPTOUT_RATE: z.coerce.number().min(0).max(1).default(0.03),
  CAMPAIGN_AUTOPAUSE_FAIL_RATE: z.coerce.number().min(0).max(1).default(0.1),

  // Costos (opcionales)
  WA_MARKETING_PRICE_USD: optionalNumberEnv,
  USD_COP_RATE: optionalNumberEnv,

  // Simulación
  WHATSAPP_DRY_RUN: booleanEnv.default(false),
  CALENDAR_DRY_RUN: booleanEnv.default(false),
});

export type AppConfig = z.infer<typeof envSchema>;

export function getConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const missingKeys = Array.from(
      new Set(parsed.error.issues.map((i) => i.path.join(".") || "env"))
    ).join(", ");
    throw new Error(`Config validation failed for environment variables: ${missingKeys}`);
  }
  return parsed.data;
}

export function assertWhatsAppToken(config: AppConfig = getConfig()): string {
  if (!config.WHATSAPP_TOKEN || config.WHATSAPP_TOKEN.trim().length === 0) {
    throw new Error("Config validation failed for environment variables: WHATSAPP_TOKEN");
  }
  return config.WHATSAPP_TOKEN.trim();
}

export function parseSendDays(raw: string): number[] {
  return raw
    .split(",")
    .map((v) => Number(v.trim()))
    .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
}
