import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { Database } from "@/lib/database.types";
import { getConfig } from "@/lib/config";

/**
 * Cliente de Supabase con permisos de Service Role.
 * Uso exclusivo server-side (webhooks, cron, runner, tareas en segundo plano).
 * NUNCA exponer al cliente.
 */
export function createAdminClient() {
  const config = getConfig();
  return createSupabaseClient<Database>(
    config.NEXT_PUBLIC_SUPABASE_URL,
    config.SUPABASE_SERVICE_ROLE_KEY,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    }
  );
}

/**
 * Cliente de Supabase para Server Components y Server Actions respetando la sesión del usuario.
 */
export async function createSessionClient() {
  const config = getConfig();

  let cookieStore: Awaited<ReturnType<typeof cookies>> | null = null;
  try {
    cookieStore = await cookies();
  } catch {
    // Fuera de contexto de request de Next.js (ej. pruebas unitarias)
  }

  if (!cookieStore) {
    return createAdminClient();
  }

  return createServerClient<Database>(
    config.NEXT_PUBLIC_SUPABASE_URL,
    config.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // Ignorar en Server Components de solo lectura
          }
        },
      },
    }
  );
}
