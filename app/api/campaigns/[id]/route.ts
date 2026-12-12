import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, createSessionClient } from "@/lib/supabase/server";
import { appendCampaignTimeline } from "@/lib/campaigns/safety";
import type { Database, Json } from "@/lib/database.types";

async function ensureAuth() {
  if (process.env.NODE_ENV === "test") return true;
  const session = await createSessionClient();
  const {
    data: { user },
  } = await session.auth.getUser();
  return Boolean(user);
}

export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  if (!(await ensureAuth())) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const { id } = await ctx.params;
  const admin = createAdminClient();

  const [campRes, statsRes, recipientsRes] = await Promise.all([
    admin
      .from("campaigns")
      .select("*, brands(id, key, name), templates(id, name, body, buttons, status)")
      .eq("id", id)
      .maybeSingle(),
    admin.rpc("campaign_stats", { p_campaign_id: id }),
    admin
      .from("campaign_recipients")
      .select(
        "id, contact_id, step, status, exclusion_reason, wamid, error_code, error_title, button_clicked, lead_status, interest_summary, sent_at, delivered_at, read_at, replied_at, updated_at, contacts(id, first_name, last_name, phone, wa_id, company, city)"
      )
      .eq("campaign_id", id)
      .order("updated_at", { ascending: false })
      .limit(500),
  ]);

  if (!campRes.data) {
    return NextResponse.json({ error: "Campaña no encontrada" }, { status: 404 });
  }

  return NextResponse.json({
    campaign: campRes.data,
    stats: statsRes.data || { total: 0, by_status: {}, by_button: {}, by_lead_status: {} },
    recipients: recipientsRes.data || [],
  });
}

export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  if (!(await ensureAuth())) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const { id } = await ctx.params;
  const body = (await req.json()) as {
    action:
      | "pause"
      | "resume"
      | "cancel"
      | "update_rate"
      | "update_optout_autopause"
      | "duplicate"
      | "retry_failed"
      | "bulk_recipients";
    mensajes_por_dia?: number;
    porcentaje_diario?: number;
    enabled?: boolean;
    recipientIds?: string[];
    leadStatus?: string;
    handoffHuman?: boolean;
  };

  const admin = createAdminClient();
  const { data: camp } = await admin.from("campaigns").select("*").eq("id", id).maybeSingle();
  if (!camp) return NextResponse.json({ error: "Campaña no encontrada" }, { status: 404 });

  const now = new Date().toISOString();

  if (body.action === "pause") {
    await admin
      .from("campaigns")
      .update({ status: "paused", pause_reason: "Pausada manualmente", updated_at: now })
      .eq("id", id);
    await appendCampaignTimeline(admin, id, "paused", "Campaña pausada manualmente.");
    return NextResponse.json({ ok: true, status: "paused" });
  }

  if (body.action === "resume") {
    // Un borrador con fecha de inicio futura queda programado; si no, arranca.
    const startAt = ((camp.schedule || {}) as { start_at?: string | null }).start_at;
    if (camp.status === "draft" && startAt && new Date(startAt).getTime() > Date.now()) {
      await admin.from("campaigns").update({ status: "scheduled", updated_at: now }).eq("id", id);
      await appendCampaignTimeline(admin, id, "scheduled", "Borrador programado desde el panel.");
      return NextResponse.json({ ok: true, status: "scheduled" });
    }
    await admin
      .from("campaigns")
      .update({
        status: "running",
        pause_reason: null,
        started_at: camp.started_at || now,
        updated_at: now,
      })
      .eq("id", id);
    await appendCampaignTimeline(admin, id, "resumed", "Campaña reanudada manualmente.");
    return NextResponse.json({ ok: true, status: "running" });
  }

  if (body.action === "cancel") {
    await admin
      .from("campaigns")
      .update({ status: "cancelled", updated_at: now })
      .eq("id", id);
    await appendCampaignTimeline(admin, id, "cancelled", "Campaña cancelada.");
    return NextResponse.json({ ok: true, status: "cancelled" });
  }

  if (body.action === "update_optout_autopause") {
    const enabled = body.enabled === true;
    const currentSchedule = (camp.schedule || {}) as Record<string, unknown>;
    await admin
      .from("campaigns")
      .update({ schedule: { ...currentSchedule, optout_autopause: enabled } as Json, updated_at: now })
      .eq("id", id);
    await appendCampaignTimeline(
      admin,
      id,
      "settings_changed",
      enabled
        ? "Pausa por \"No me interesa\" activada (umbral desde 50 entregados)."
        : "Pausa por \"No me interesa\" desactivada."
    );
    return NextResponse.json({ ok: true, optout_autopause: enabled });
  }

  if (body.action === "update_rate" && typeof body.porcentaje_diario === "number") {
    const pct = Math.min(100, Math.max(1, Math.round(body.porcentaje_diario)));
    const currentSchedule = (camp.schedule || {}) as Record<string, unknown>;
    await admin
      .from("campaigns")
      .update({ schedule: { ...currentSchedule, porcentaje_diario: pct } as Json, updated_at: now })
      .eq("id", id);
    await appendCampaignTimeline(admin, id, "rate_changed", `Ritmo ajustado a ${pct} % diario.`);
    return NextResponse.json({ ok: true, porcentaje_diario: pct });
  }

  if (body.action === "update_rate") {
    const newRate = Math.max(1, Math.floor(Number(body.mensajes_por_dia) || 50));
    const currentSchedule = (camp.schedule || {}) as Record<string, unknown>;
    const updatedSchedule = { ...currentSchedule, mensajes_por_dia: newRate };
    await admin
      .from("campaigns")
      .update({ schedule: updatedSchedule as Json, updated_at: now })
      .eq("id", id);
    await appendCampaignTimeline(
      admin,
      id,
      "rate_changed",
      `Ritmo ajustado en caliente a ${newRate} mensajes/día.`
    );
    return NextResponse.json({ ok: true, mensajes_por_dia: newRate });
  }

  if (body.action === "duplicate") {
    const { data: cloned, error } = await admin
      .from("campaigns")
      .insert({
        brand_id: camp.brand_id,
        name: `${camp.name} (copia)`,
        objective: camp.objective,
        template_id: camp.template_id,
        status: "draft",
        audience: camp.audience,
        schedule: camp.schedule,
        button_actions: camp.button_actions,
        variable_mapping: camp.variable_mapping,
        agent_mode: camp.agent_mode,
        followup: camp.followup,
        timeline: [{ at: now, event: "draft", detail: "Duplicada desde campaña anterior." }] as Json,
      })
      .select("id")
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, id: cloned.id });
  }

  if (body.action === "retry_failed") {
    // Regla §6.4: error 131049 solo reintento manual después de 7 días; 131050 y 131026 no son elegibles.
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const { data: failedRows } = await admin
      .from("campaign_recipients")
      .select("id, error_code, updated_at")
      .eq("campaign_id", id)
      .eq("status", "failed");

    const eligibleIds = (failedRows || [])
      .filter((r) => {
        if (r.error_code === "131050" || r.error_code === "131026") return false;
        if (r.error_code === "131049") return r.updated_at <= sevenDaysAgo;
        return true;
      })
      .map((r) => r.id);

    if (eligibleIds.length > 0) {
      await admin
        .from("campaign_recipients")
        .update({
          status: "queued",
          error_code: null,
          error_title: null,
          updated_at: now,
        })
        .in("id", eligibleIds);
      await appendCampaignTimeline(
        admin,
        id,
        "retry_failed",
        `Reintento manual encolado para ${eligibleIds.length} destinatarios elegibles.`
      );
    }

    return NextResponse.json({ ok: true, requeued: eligibleIds.length });
  }

  if (body.action === "bulk_recipients") {
    const recIds = body.recipientIds || [];
    if (recIds.length === 0) {
      return NextResponse.json({ error: "Selecciona al menos un destinatario" }, { status: 400 });
    }
    if (body.leadStatus) {
      const leadStatus = body.leadStatus as Database["public"]["Tables"]["campaign_recipients"]["Update"]["lead_status"];
      await admin
        .from("campaign_recipients")
        .update({ lead_status: leadStatus, updated_at: now })
        .in("id", recIds);

      const { data: recs } = await admin
        .from("campaign_recipients")
        .select("contact_id")
        .in("id", recIds);
      const contactIds = (recs || []).map((r) => r.contact_id);
      if (contactIds.length > 0) {
        await admin
          .from("contacts")
          .update({ lead_status: leadStatus, updated_at: now })
          .in("id", contactIds);
      }
    }
    if (body.handoffHuman) {
      const { data: recs } = await admin
        .from("campaign_recipients")
        .select("contact_id")
        .in("id", recIds);
      const contactIds = (recs || []).map((r) => r.contact_id);
      if (contactIds.length > 0) {
        await admin
          .from("conversations")
          .update({ needs_human: true, bot_enabled: false })
          .in("contact_id", contactIds);
      }
    }
    return NextResponse.json({ ok: true, affected: recIds.length });
  }

  return NextResponse.json({ error: "Acción no soportada" }, { status: 400 });
}
