// scripts/check-secrets.js
// Escanea archivos rastreados o en stage de git buscando fugas de secretos de .env.local o patrones conocidos.
// NUNCA imprime valores de secretos; solo reporta archivo, línea y regla.

const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

const NON_SECRET_KEYS = new Set([
  "GRAPH_API_VERSION",
  "WHATSAPP_MARKETING_API_MODE",
  "OPENAI_MODEL",
  "OPENAI_TRANSCRIBE_MODEL",
  "GOOGLE_CALENDAR_ID",
  "GOOGLE_BUSY_CALENDAR_IDS",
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
  "WA_MARKETING_PRICE_USD",
  "USD_COP_RATE",
  "WHATSAPP_DRY_RUN",
  "CALENDAR_DRY_RUN",
  "APP_BASE_URL",
]);

const SECRET_PATTERNS = [
  { name: "OpenAI API Key (sk-)", regex: /\bsk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{20,}\b/ },
  { name: "Meta Access Token (EAA)", regex: /\bEAA[A-Za-z0-9]{20,}\b/ },
  { name: "Supabase Secret Key (sb_secret_)", regex: /\bsb_secret_[A-Za-z0-9_-]{12,}\b/ },
  { name: "Supabase PAT (sbp_)", regex: /\bsbp_[A-Za-z0-9]{20,}\b/ },
  { name: "Google OAuth Secret (GOCSPX-)", regex: /\bGOCSPX-[A-Za-z0-9_-]{12,}\b/ },
  { name: "GitHub PAT (ghp_)", regex: /\bghp_[A-Za-z0-9]{20,}\b/ },
  { name: "GitHub Fine-grained PAT (github_pat_)", regex: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/ },
  {
    name: "Supabase JWT",
    regex: /\beyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\b/,
  },
];

function getEnvSecrets() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  const secrets = [];
  if (!fs.existsSync(envPath)) return secrets;

  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (NON_SECRET_KEYS.has(key)) continue;
    if (val.length > 8) {
      secrets.push({ key, val });
    }
  }
  return secrets;
}

function getGitFiles() {
  const files = new Set();
  const commands = ["git ls-files", "git diff --cached --name-only --diff-filter=ACMR"];
  for (const cmd of commands) {
    try {
      const out = execSync(cmd, { encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] });
      for (const line of out.split(/\r?\n/)) {
        const clean = line.trim();
        if (clean) files.add(clean);
      }
    } catch {
      // ignore if repo has no commits yet for diff --cached
    }
  }
  return Array.from(files);
}

const files = getGitFiles();
const secrets = getEnvSecrets();
const violations = [];

for (const relPath of files) {
  const base = path.basename(relPath);
  if (
    (base.startsWith(".env") && base !== ".env.example") ||
    base === "env.local"
  ) {
    violations.push(`${relPath}:1 - Archivo de entorno prohibido en git (${base})`);
    continue;
  }

  const fullPath = path.resolve(process.cwd(), relPath);
  if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) continue;

  // Skip binary files
  const buf = fs.readFileSync(fullPath);
  if (buf.includes(0)) continue;

  const content = buf.toString("utf8");
  const lines = content.split(/\r?\n/);
  const isSelf = relPath.replace(/\\/g, "/") === "scripts/check-secrets.js";

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    for (const s of secrets) {
      if (line.includes(s.val)) {
        violations.push(`${relPath}:${i + 1} - Coincide con valor sensible de .env.local (${s.key})`);
      }
    }

    if (!isSelf) {
      for (const pat of SECRET_PATTERNS) {
        if (pat.regex.test(line)) {
          violations.push(`${relPath}:${i + 1} - Patrón sensible detectado: ${pat.name}`);
        }
      }
    }
  }
}

if (violations.length > 0) {
  console.error("ERROR [check:secrets]: Se detectaron posibles fugas de secretos:");
  for (const v of violations) {
    console.error("  - " + v);
  }
  process.exit(1);
} else {
  console.log(
    `OK [check:secrets]: ${files.length} archivos revisados sin fugas de secretos ni archivos .env indebidos.`
  );
  process.exit(0);
}
