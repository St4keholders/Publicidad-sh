"use client";

import { useState } from "react";
import { TemplatesTab } from "@/components/dashboard/plantillas/TemplatesTab";
import type { TemplateRecord } from "@/components/dashboard/plantillas/TemplateBuilderModal";
import {
  CampaignsTab,
  type CampaignListRecord,
  type GlobalCampaignIndicator,
} from "@/components/dashboard/campanas/CampaignsTab";
import type { BrandKey } from "@/components/ui/BrandBadge";
import type { ContactFilters } from "@/lib/contacts/query";

interface BrandOption {
  id: string;
  key: BrandKey;
  name: string;
}

interface ContactFieldOption {
  key: string;
  label: string;
}

interface CampaignsModuleShellProps {
  brands: BrandOption[];
  contactFields: ContactFieldOption[];
  initialTemplates: TemplateRecord[];
  initialCampaigns: CampaignListRecord[];
  globalIndicator: GlobalCampaignIndicator;
  defaultTab?: "campanas" | "plantillas";
  initialOpenWizard?: boolean;
  initialAudience?: {
    mode: "ids" | "filter";
    contactIds?: string[];
    filters?: ContactFilters;
    brandKey?: BrandKey;
  } | null;
}

export function CampaignsModuleShell({
  brands,
  contactFields,
  initialTemplates,
  initialCampaigns,
  globalIndicator,
  defaultTab = "campanas",
  initialOpenWizard = false,
  initialAudience = null,
}: CampaignsModuleShellProps) {
  const [tab, setTab] = useState<"campanas" | "plantillas">(defaultTab);

  return (
    <div className="flex-1 flex flex-col p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E5E5] pb-4">
        <div>
          <h1 className="text-[20px] font-semibold text-[#0A0A0A]">Campañas y plantillas</h1>
          <p className="text-[13px] text-[#525252] mt-0.5">
            Gestiona envíos masivos dosificados y plantillas oficiales de Meta.
          </p>
        </div>

        <div
          role="tablist"
          className="inline-flex border border-[#E5E5E5] rounded-[6px] overflow-hidden bg-white"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "campanas"}
            onClick={() => setTab("campanas")}
            className={`px-3.5 py-1.5 text-[13px] font-medium ${
              tab === "campanas" ? "bg-[#0A0A0A] text-white" : "text-[#525252] hover:bg-[#FAFAFA]"
            }`}
          >
            Campañas ({initialCampaigns.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "plantillas"}
            onClick={() => setTab("plantillas")}
            className={`px-3.5 py-1.5 text-[13px] font-medium border-l border-[#E5E5E5] ${
              tab === "plantillas" ? "bg-[#0A0A0A] text-white" : "text-[#525252] hover:bg-[#FAFAFA]"
            }`}
          >
            Plantillas ({initialTemplates.length})
          </button>
        </div>
      </div>

      {tab === "plantillas" ? (
        <TemplatesTab
          brands={brands}
          contactFields={contactFields}
          initialTemplates={initialTemplates}
        />
      ) : (
        <CampaignsTab
          brands={brands}
          templates={initialTemplates}
          contactFields={contactFields}
          initialCampaigns={initialCampaigns}
          globalIndicator={globalIndicator}
          initialOpenWizard={initialOpenWizard}
          initialAudience={initialAudience}
        />
      )}
    </div>
  );
}
