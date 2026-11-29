import { Suspense } from "react";
import { createAdminClient } from "@/lib/supabase/server";
import { CampaignsModuleShell } from "@/components/dashboard/campanas/CampaignsModuleShell";
import type { TemplateRecord } from "@/components/dashboard/plantillas/TemplateBuilderModal";
import type { BrandKey } from "@/components/ui/BrandBadge";

async function CampanasLoader() {
  const admin = createAdminClient();
  const [brandsRes, fieldsRes, templatesRes] = await Promise.all([
    admin.from("brands").select("id, key, name"),
    admin.from("contact_fields").select("key, label").order("label"),
    admin
      .from("templates")
      .select("*, brands(id, key, name)")
      .order("created_at", { ascending: false }),
  ]);

  const order: BrandKey[] = ["mirentaya", "11diez", "lecta"];
  const brands = ((brandsRes.data || []) as Array<{ id: string; key: BrandKey; name: string }>).sort(
    (a, b) => order.indexOf(a.key) - order.indexOf(b.key)
  );

  return (
    <CampaignsModuleShell
      brands={brands}
      contactFields={fieldsRes.data || []}
      initialTemplates={(templatesRes.data || []) as unknown as TemplateRecord[]}
    />
  );
}

export default function CampanasPage() {
  return (
    <Suspense
      fallback={<div className="p-6 text-[13px] text-[#525252]">Cargando campañas y plantillas...</div>}
    >
      <CampanasLoader />
    </Suspense>
  );
}
