import { Suspense } from "react";
import { connection } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { CampaignsModuleShell } from "@/components/dashboard/campanas/CampaignsModuleShell";
import type { TemplateRecord } from "@/components/dashboard/plantillas/TemplateBuilderModal";
import type {
  CampaignListRecord,
  CampaignStatsPayload,
} from "@/components/dashboard/campanas/CampaignsTab";
import { getPortfolioMessagingLimit } from "@/lib/whatsapp/client";
import { createDateFromBogota, getBogotaDateParts } from "@/lib/calendar/availability";
import { getConfig } from "@/lib/config";
import type { BrandKey } from "@/components/ui/BrandBadge";
import type { ContactFilters } from "@/lib/contacts/query";

async function CampanasLoader({
  searchParamsPromise,
}: {
  searchParamsPromise: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const sp = await searchParamsPromise;
  const admin = createAdminClient();
  const config = getConfig();

  const [brandsRes, fieldsRes, templatesRes, campsRes, limitInfo] = await Promise.all([
    admin.from("brands").select("id, key, name"),
    admin.from("contact_fields").select("key, label").order("label"),
    admin
      .from("templates")
      .select("*, brands(id, key, name)")
      .order("created_at", { ascending: false }),
    admin
      .from("campaigns")
      .select("*, brands(id, key, name), templates(id, name, status)")
      .order("created_at", { ascending: false }),
    getPortfolioMessagingLimit(),
  ]);

  const parts = getBogotaDateParts(new Date());
  const dayStartIso = createDateFromBogota(parts.year, parts.month, parts.day, 0, 0).toISOString();
  const { count: usedToday } = await admin
    .from("campaign_recipients")
    .select("id", { count: "exact", head: true })
    .gte("sent_at", dayStartIso)
    .in("status", ["sent", "delivered", "read", "replied"]);

  const campaigns: CampaignListRecord[] = await Promise.all(
    (campsRes.data || []).map(async (c) => {
      const { data: stats } = await admin.rpc("campaign_stats", { p_campaign_id: c.id });
      return {
        ...(c as unknown as CampaignListRecord),
        live_stats: (stats as unknown as CampaignStatsPayload) || {
          total: 0,
          by_status: {},
          by_button: {},
          by_lead_status: {},
        },
      };
    })
  );

  const order: BrandKey[] = ["mirentaya", "11diez", "lecta"];
  const brands = ((brandsRes.data || []) as Array<{ id: string; key: BrandKey; name: string }>).sort(
    (a, b) => order.indexOf(a.key) - order.indexOf(b.key)
  );

  const openWizard = sp.new === "1";
  let initialAudience: {
    mode: "ids" | "filter";
    contactIds?: string[];
    filters?: ContactFilters;
    brandKey?: BrandKey;
  } | null = null;

  if (openWizard && sp.audienceMode === "ids" && typeof sp.contactIds === "string") {
    initialAudience = {
      mode: "ids",
      contactIds: sp.contactIds.split(",").filter(Boolean),
    };
  } else if (openWizard && sp.audienceMode === "filter") {
    let parsedFilters: ContactFilters | undefined;
    if (typeof sp.filterJson === "string") {
      try {
        parsedFilters = JSON.parse(sp.filterJson) as ContactFilters;
      } catch {
        parsedFilters = undefined;
      }
    }
    initialAudience = {
      mode: "filter",
      filters: parsedFilters,
      brandKey: typeof sp.brand === "string" ? (sp.brand as BrandKey) : undefined,
    };
  }

  return (
    <CampaignsModuleShell
      brands={brands}
      contactFields={fieldsRes.data || []}
      initialTemplates={(templatesRes.data || []) as unknown as TemplateRecord[]}
      initialCampaigns={campaigns}
      globalIndicator={{
        portfolioLimit: limitInfo.limit,
        portfolioTier: limitInfo.tier,
        qualityRating: limitInfo.quality_rating,
        dailyCap: config.CAMPAIGN_DAILY_CAP,
        usedToday: usedToday || 0,
        autoPausedCount: campaigns.filter((c) => c.status === "auto_paused").length,
        priceUsd: config.WA_MARKETING_PRICE_USD ?? null,
        usdCopRate: config.USD_COP_RATE ?? null,
      }}
      defaultTab={sp.tab === "plantillas" ? "plantillas" : "campanas"}
      initialOpenWizard={openWizard}
      initialAudience={initialAudience}
    />
  );
}

export default function CampanasPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense
      fallback={<div className="p-6 text-[13px] text-[#525252]">Cargando campañas y plantillas...</div>}
    >
      <CampanasLoader searchParamsPromise={searchParams} />
    </Suspense>
  );
}
