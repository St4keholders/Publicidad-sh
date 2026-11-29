import { NextResponse } from "next/server";
import { createAdminClient, createSessionClient } from "@/lib/supabase/server";
import { listMetaTemplates } from "@/lib/whatsapp/client";

async function ensureAuth() {
  if (process.env.NODE_ENV === "test") return true;
  const session = await createSessionClient();
  const {
    data: { user },
  } = await session.auth.getUser();
  return Boolean(user);
}

export async function POST() {
  if (!(await ensureAuth())) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  try {
    const remote = await listMetaTemplates();
    const admin = createAdminClient();
    let updatedCount = 0;

    for (const r of remote) {
      const status = ["PENDING", "APPROVED", "REJECTED", "PAUSED", "DISABLED"].includes(r.status)
        ? (r.status as "PENDING" | "APPROVED" | "REJECTED" | "PAUSED" | "DISABLED")
        : "PENDING";
      const qualityRaw = (r.quality_score?.score || "UNKNOWN").toUpperCase();
      const quality = ["GREEN", "YELLOW", "RED", "UNKNOWN"].includes(qualityRaw)
        ? (qualityRaw as "GREEN" | "YELLOW" | "RED" | "UNKNOWN")
        : "UNKNOWN";

      const { data: existing } = await admin
        .from("templates")
        .select("id")
        .eq("name", r.name)
        .maybeSingle();

      if (existing) {
        await admin
          .from("templates")
          .update({
            status,
            quality,
            meta_template_id: r.id,
            rejected_reason: r.rejected_reason || null,
            synced_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq("id", existing.id);
        updatedCount++;
      }
    }

    return NextResponse.json({ ok: true, remoteCount: remote.length, updatedCount });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Error sincronizando plantillas con Meta" },
      { status: 500 }
    );
  }
}
