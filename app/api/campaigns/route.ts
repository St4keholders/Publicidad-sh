import { NextRequest, NextResponse } from "next/server";
import { createCampaignsFromBody, type CreateCampaignBody } from "@/lib/campaigns/create";
import { createAdminClient, createSessionClient } from "@/lib/supabase/server";
import { getPortfolioMessagingLimit } from "@/lib/whatsapp/client";
import { createDateFromBogota, getBogotaDateParts } from "@/lib/calendar/availability";
import { getConfig } from "@/lib/config";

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
    const body = (await req.json()) as CreateCampaignBody;
    const result = await createCampaignsFromBody(createAdminClient(), actor.email || "asesor", body);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Error creando campaña" },
      { status: 500 }
    );
  }
}

