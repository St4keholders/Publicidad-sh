import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

/** Clave en la tabla settings con los números del equipo que prueban el bot. */
export const TESTER_SETTINGS_KEY = "tester_numbers";

export function normalizePhoneDigits(value?: string | null): string {
  const digits = (value || "").replace(/\D/g, "");
  return digits.length === 10 && digits.startsWith("3") ? `57${digits}` : digits;
}

/** Medianoche de hoy en Bogotá (UTC-5, sin horario de verano), expresada en UTC. */
export function startOfTodayBogota(now: Date): Date {
  const shifted = new Date(now.getTime() - 5 * 60 * 60 * 1000);
  return new Date(
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate(), 5, 0, 0, 0)
  );
}

export function readTesterNumbers(value: unknown): string[] {
  const raw = Array.isArray(value)
    ? value
    : value && typeof value === "object" && Array.isArray((value as { numbers?: unknown }).numbers)
      ? (value as { numbers: unknown[] }).numbers
      : [];
  return raw.map((n) => normalizePhoneDigits(String(n))).filter(Boolean);
}

export async function isTesterContact(
  supabase: SupabaseClient<Database>,
  contact: { phone?: string | null; wa_id?: string | null } | null
): Promise<boolean> {
  if (!contact) return false;
  const { data } = await supabase
    .from("settings")
    .select("value")
    .eq("key", TESTER_SETTINGS_KEY)
    .maybeSingle();
  const testers = readTesterNumbers(data?.value);
  if (testers.length === 0) return false;
  const candidates = [normalizePhoneDigits(contact.phone), normalizePhoneDigits(contact.wa_id)].filter(Boolean);
  return candidates.some((c) => testers.includes(c));
}
