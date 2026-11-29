// scripts/check-env.js
// Valida las variables de entorno en .env.local sin imprimir nunca sus valores.

const fs = require("fs");
const path = require("path");
const dotenv = require("dotenv");

const envPath = path.resolve(process.cwd(), ".env.local");
if (fs.existsSync(envPath)) {
  dotenv.config({ path: envPath, quiet: true });
}

const REQUIRED_CORE = [
  "WHATSAPP_PHONE_NUMBER_ID",
  "WHATSAPP_BUSINESS_ACCOUNT_ID",
  "META_BUSINESS_PORTFOLIO_ID",
  "META_APP_ID",
  "META_APP_SECRET",
  "WHATSAPP_VERIFY_TOKEN",
  "GRAPH_API_VERSION",
  "OPENAI_API_KEY",
  "OPENAI_MODEL",
  "OPENAI_TRANSCRIBE_MODEL",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "GOOGLE_REFRESH_TOKEN",
  "GOOGLE_CALENDAR_ID",
  "GOOGLE_BUSY_CALENDAR_IDS",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "CRON_SECRET",
  "APP_TIMEZONE",
  "MESSAGE_DEBOUNCE_MS",
  "CAMPAIGN_DAILY_CAP",
  "CAMPAIGN_SEND_WINDOW_START",
  "CAMPAIGN_SEND_WINDOW_END",
  "CAMPAIGN_SEND_DAYS",
  "CAMPAIGN_BATCH_SIZE",
  "CAMPAIGN_MIN_DELAY_MS",
  "CAMPAIGN_MAX_DELAY_MS",
  "CAMPAIGN_FREQUENCY_CAP_DAYS",
  "CAMPAIGN_AUTOPAUSE_OPTOUT_RATE",
  "CAMPAIGN_AUTOPAUSE_FAIL_RATE",
];

const PENDING_ALLOWED_CREDENTIALS = ["WHATSAPP_TOKEN"];

const OPTIONAL_VARS = [
  "APP_BASE_URL",
  "WA_MARKETING_PRICE_USD",
  "USD_COP_RATE",
  "WHATSAPP_DRY_RUN",
  "CALENDAR_DRY_RUN",
  "GITHUB_TOKEN",
];

const missing = [];
const pending = [];

for (const key of REQUIRED_CORE) {
  const val = process.env[key];
  if (!val || val.trim() === "") {
    missing.push(key);
  }
}

for (const key of PENDING_ALLOWED_CREDENTIALS) {
  const val = process.env[key];
  if (!val || val.trim() === "") {
    pending.push(key);
  }
}

if (missing.length > 0) {
  console.error("ERROR [check:env]: Faltan variables obligatorias en .env.local:");
  for (const k of missing) {
    console.error(`  - ${k}`);
  }
  process.exit(1);
}

console.log(`OK [check:env]: ${REQUIRED_CORE.length} variables obligatorias presentes.`);

for (const k of pending) {
  console.warn(`AVISO [check:env]: PENDIENTE (credencial: ${k}) - modo simulado activo para Meta.`);
}

const presentOpt = OPTIONAL_VARS.filter((k) => Boolean(process.env[k]?.trim()));
console.log(`Opcionales definidas: ${presentOpt.length}/${OPTIONAL_VARS.length}`);
process.exit(0);
