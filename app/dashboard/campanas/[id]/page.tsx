import { Suspense } from "react";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/server";
import {
  CampaignDetailView,
  type CampaignDetailRecord,
  type CampaignRecipientRow,
} from "@/components/dashboard/campanas/CampaignDetailView";
import type { CampaignStatsPayload } from "@/components/dashboard/campanas/CampaignsTab";

async function CampaignDetailLoader({
  paramsPromise,
}: {
  paramsPromise: Promise<{ id: string }>;
}) {
  await connection();
  const { id } = await paramsPromise;
  const admin = createAdminClient();

  const [campRes, statsRes, recsRes] = await Promise.all([
    admin
      .from("campaigns")
      .select("*, brands(id, key, name), templates(id, name, body)")
      .eq("id", id)
      .maybeSingle(),
    admin.rpc("campaign_stats", { p_campaign_id: id }),
    admin
      .from("campaign_recipients")
      .select(
        "id, contact_id, status, exclusion_reason, error_code, error_title, button_clicked, lead_status, interest_summary, sent_at, replied_at, contacts(id, first_name, last_name, phone, wa_id, company, city)"
      )
      .eq("campaign_id", id)
      .order("updated_at", { ascending: false })
      .limit(500),
  ]);

  if (!campRes.data) notFound();

  return (
    <CampaignDetailView
      campaign={campRes.data as unknown as CampaignDetailRecord}
      stats={
        (statsRes.data as unknown as CampaignStatsPayload) || {
          total: 0,
          by_status: {},
          by_button: {},
          by_lead_status: {},
        }
      }
      recipients={(recsRes.data || []) as unknown as CampaignRecipientRow[]}
    />
  );
}

export default function CampaignDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<div className="p-6 text-[13px] text-[#525252]">Cargando campaña...</div>}>
      <CampaignDetailLoader paramsPromise={params} />
    </Suspense>
  );
}
