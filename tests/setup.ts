import "@testing-library/jest-dom/vitest";
import dotenv from "dotenv";
import path from "path";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local"), quiet: true });

// Forzar modo simulado siempre en pruebas (§0.4 y §12.2)
process.env.WHATSAPP_DRY_RUN = "true";
process.env.CALENDAR_DRY_RUN = "true";
if (!process.env.CRON_SECRET) {
  process.env.CRON_SECRET = "test-cron-secret-0123456789abcdef";
}
