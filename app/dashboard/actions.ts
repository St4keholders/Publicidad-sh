"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/server";

export async function toggleGlobalBotAction(enabled: boolean) {
  const supabase = createAdminClient();
  const { error } = await supabase
    .from("settings")
    .upsert({
      key: "bot_global_enabled",
      value: enabled,
      updated_at: new Date().toISOString(),
    });

  if (error) {
    throw new Error(`No se pudo actualizar el estado del bot global: ${error.message}`);
  }

  revalidatePath("/dashboard", "layout");
  return { ok: true, enabled };
}
