import { createSessionClient } from "@/lib/supabase/server";

export async function getCopilotActor(): Promise<{ ok: true; email: string } | { ok: false }> {
  if (process.env.NODE_ENV === "test") return { ok: true, email: "test@stakeholders.com" };
  const session = await createSessionClient();
  const {
    data: { user },
  } = await session.auth.getUser();
  if (!user) return { ok: false };
  return { ok: true, email: user.email || "asesor" };
}
