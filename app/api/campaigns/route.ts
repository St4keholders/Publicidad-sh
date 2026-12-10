import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, createSessionClient } from "@/lib/supabase/server";
import { precheckCampaignRecipients, type CampaignScheduleConfig } from "@/lib/campaigns/engine";
import { dailyLimitFromPercent } from "@/lib/campaigns/schedule";
import { queryContactsFiltered, type ContactFilters } from "@/lib/contacts/query";
import { getPortfolioMessagingLimit } from "@/lib/whatsapp/client";
import { createDateFromBogota, getBogotaDateParts } from "@/lib/calendar/availability";
import { getConfig } from "@/lib/config";
import type { Database, Json } from "@/lib/database.types";

async function getActor() {
  if (process.env.NODE_ENV === "test") return { ok: true, email: "test@stakeholders.com" };
  const session = await createSessionClient();
  const {
    data: { user },
  } = await session.auth.getUser();
  if (!user) return { ok: false, email: null };
  return { ok: true, email: user.email || "asesor" };
}

export async function GET(req: NextRequest) {
  const actor = await getActor();
  if (!actor.ok) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const admin = createAdminClient();
  const brandId = req.nextUrl.searchParams.get("brandId");
  const status = req.nextUrl.searchParams.get("status");

  let query = admin
    .from("campaigns")
    .select("*, brands(id, key, name), templates(id, name, status)")
    .order("created_at", { ascending: false });

  if (brandId && brandId !== "all") query = query.eq("brand_id", brandId);
  if (status && status !== "all") query = query.eq("status", status);

  const [campsRes, limitInfo] = await Promise.all([query, getPortfolioMessagingLimit()]);
  if (campsRes.error) {
    return NextResponse.json({ error: campsRes.error.message }, { status: 500 });
  }

  const parts = getBogotaDateParts(new Date());
  const dayStartIso = createDateFromBogota(parts.year, parts.month, parts.day, 0, 0).toISOString();
  const { count: usedToday } = await admin
    .from("campaign_recipients")
    .select("id", { count: "exact", head: true })
    .gte("sent_at", dayStartIso)
    .in("status", ["sent", "delivered", "read", "replied"]);

  // Estadísticas en vivo por campaña vía RPC campaign_stats
  const items = await Promise.all(
    (campsRes.data || []).map(async (c) => {
      const { data: stats } = await admin.rpc("campaign_stats", { p_campaign_id: c.id });
      return { ...c, live_stats: stats || { total: 0, by_status: {}, by_button: {}, by_lead_status: {} } };
    })
  );

  const config = getConfig();
  return NextResponse.json({
    items,
    globalIndicator: {
      portfolioLimit: limitInfo.limit,
      portfolioTier: limitInfo.tier,
      qualityRating: limitInfo.quality_rating,
      dailyCap: config.CAMPAIGN_DAILY_CAP,
      usedToday: usedToday || 0,
      autoPausedCount: items.filter((c) => c.status === "auto_paused").length,
      priceUsd: config.WA_MARKETING_PRICE_USD ?? null,
      usdCopRate: config.USD_COP_RATE ?? null,
    },
  });
}

export async function POST(req: NextRequest) {
  const actor = await getActor();
  if (!actor.ok) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  try {
    const body = (await req.json()) as {
      name: string;
      brand_id: string;
      objective: "appointment" | "event_rsvp" | "qualify" | "info";
      template_id: string;
      launch_mode: "draft" | "scheduled" | "running";
      audience: { mode: "ids" | "filter"; contactIds?: string[]; filters?: ContactFilters };
      schedule: CampaignScheduleConfig;
      button_actions: Record<string, string>;
      variable_mapping: Record<string, { field: string; fallback: string }>;
      agent_mode?: "auto" | "suggest" | "off" | null;
      followup?: Record<string, unknown>;
    };

    const admin = createAdminClient();

    // Validar que la plantilla esté APPROVED para lanzar o programar
    if (body.launch_mode !== "draft") {
      const { data: tpl } = await admin
        .from("templates")
        .select("id, status, brand_id")
        .eq("id", body.template_id)
        .maybeSingle();
      if (!tpl || tpl.status !== "APPROVED") {
        return NextResponse.json(
          { error: "Solo se pueden lanzar campañas con plantillas aprobadas (APPROVED) en Meta." },
          { status: 400 }
        );
      }
    }

    // Resolver audiencia
    let candidateIds: string[] = [];
    if (body.audience.mode === "ids") {
      candidateIds = body.audience.contactIds || [];
    } else {
      const res = await queryContactsFiltered(admin, body.audience.filters || {}, { idsOnly: true });
      candidateIds = res.matchingIds || [];
    }

    const { data: tplCategory } = await admin
      .from("templates")
      .select("category")
      .eq("id", body.template_id)
      .maybeSingle();
    const precheck = await precheckCampaignRecipients(admin, candidateIds, {
      skipMarketingFrequency: Boolean(tplCategory && tplCategory.category !== "MARKETING"),
      allowSeries: body.schedule?.allow_series === true,
    });

    const now = new Date().toISOString();

    // Un solo criterio para el inicio: si hay fecha futura, queda programada; si no, arranca ya
    // (y el motor solo envía dentro del horario y días permitidos).
    const startAtMs = body.schedule?.start_at ? new Date(body.schedule.start_at).getTime() : NaN;
    const hasFutureStart = Number.isFinite(startAtMs) && startAtMs > Date.now();
    const launchMode: "draft" | "scheduled" | "running" =
      body.launch_mode === "draft" ? "draft" : hasFutureStart ? "scheduled" : "running";
    const schedule: CampaignScheduleConfig = {
      ...body.schedule,
      start_mode: hasFutureStart ? "scheduled" : "now",
      start_at: hasFutureStart ? new Date(startAtMs).toISOString() : null,
      warmup_enabled: body.schedule?.warmup_enabled !== false,
      mensajes_por_dia:
        typeof body.schedule?.porcentaje_diario === "number"
          ? dailyLimitFromPercent(precheck.sendableIds.length, body.schedule.porcentaje_diario)
          : body.schedule?.mensajes_por_dia || 100,
    };
    const startLabel = hasFutureStart
      ? new Date(startAtMs).toLocaleString("es-CO", {
          timeZone: "America/Bogota",
          weekday: "short",
          day: "numeric",
          month: "short",
          hour: "numeric",
          minute: "2-digit",
        })
      : "";

    const initialTimeline = [
      {
        at: now,
        event: launchMode,
        detail:
          launchMode === "running"
            ? `Campaña lanzada (${precheck.sendableIds.length} enviables, ${precheck.excluded.length} excluidos).`
            : launchMode === "scheduled"
              ? `Campaña programada para ${startLabel} (${precheck.sendableIds.length} enviables).`
              : "Borrador creado.",
      },
    ];

    const { data: campaign, error: cErr } = await admin
      .from("campaigns")
      .insert({
        brand_id: body.brand_id,
        name: body.name.trim(),
        objective: body.objective,
        template_id: body.template_id || null,
        status: launchMode,
        audience: body.audience as unknown as Json,
        schedule: schedule as unknown as Json,
        button_actions: (body.button_actions || {}) as unknown as Json,
        variable_mapping: (body.variable_mapping || {}) as unknown as Json,
        agent_mode: body.agent_mode || null,
        followup: (body.followup || {}) as unknown as Json,
        timeline: initialTimeline as unknown as Json,
        created_by: actor.email,
        started_at: launchMode === "running" ? now : null,
      })
      .select("id")
      .single();

    if (cErr || !campaign) {
      return NextResponse.json({ error: cErr?.message || "No se pudo crear la campaña" }, { status: 500 });
    }

    // Insertar destinatarios (enviables como queued + excluidos con motivo visible)
    const recipientRows: Array<Database["public"]["Tables"]["campaign_recipients"]["Insert"]> = [
      ...precheck.sendableIds.map((contact_id) => ({
        campaign_id: campaign.id,
        contact_id,
        status: "queued" as const,
      })),
      ...precheck.excluded
        .filter((e) => e.reason !== "duplicado_en_campana" && e.reason !== "no_encontrado")
        .map((e) => ({
          campaign_id: campaign.id,
          contact_id: e.contactId,
          status: "excluded" as const,
          exclusion_reason: e.reason,
        })),
    ];

    for (let i = 0; i < recipientRows.length; i += 200) {
      const chunk = recipientRows.slice(i, i + 200);
      await admin
        .from("campaign_recipients")
        .upsert(chunk, { onConflict: "campaign_id,contact_id", ignoreDuplicates: true });
    }

    return NextResponse.json({
      ok: true,
      id: campaign.id,
      status: launchMode,
      precheck,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Error creando campaña" },
      { status: 500 }
    );
  }
}
