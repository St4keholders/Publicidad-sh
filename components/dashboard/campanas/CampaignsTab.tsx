"use client";

import { useState } from "react";
import Link from "next/link";
import { Plus, AlertTriangle } from "lucide-react";
import { BrandBadge, StatusBadge, type BrandKey } from "@/components/ui/BrandBadge";
import type { TemplateRecord } from "@/components/dashboard/plantillas/TemplateBuilderModal";
import { CampaignWizardModal } from "@/components/dashboard/campanas/CampaignWizardModal";
import { formatEstimatedCost } from "@/lib/utils/format-colombia";
import type { ContactFilters } from "@/lib/contacts/query";

export interface CampaignStatsPayload {
  total: number;
  by_status: Record<string, number>;
  by_button: Record<string, number>;
  by_lead_status: Record<string, number>;
}

export interface CampaignListRecord {
  id: string;
  brand_id: string;
  name: string;
  objective: string;
  status: "draft" | "scheduled" | "running" | "paused" | "auto_paused" | "completed" | "cancelled";
  pause_reason: string | null;
  schedule: { mensajes_por_dia?: number };
  created_at: string;
  brands?: { id: string; key: BrandKey; name: string } | null;
  templates?: { id: string; name: string; status: string } | null;
  live_stats: CampaignStatsPayload;
}

export interface GlobalCampaignIndicator {
  portfolioLimit: number;
  portfolioTier: string;
  qualityRating: string;
  dailyCap: number;
  usedToday: number;
  autoPausedCount: number;
  priceUsd: number | null;
  usdCopRate: number | null;
}

interface CampaignsTabProps {
  brands: Array<{ id: string; key: BrandKey; name: string }>;
  templates: TemplateRecord[];
  contactFields: Array<{ key: string; label: string }>;
  initialCampaigns: CampaignListRecord[];
  globalIndicator: GlobalCampaignIndicator;
  initialOpenWizard?: boolean;
  initialAudience?: {
    mode: "ids" | "filter";
    contactIds?: string[];
    filters?: ContactFilters;
    brandKey?: BrandKey;
  } | null;
}

const STATUS_MAP: Record<CampaignListRecord["status"], { label: string; tone: "neutral" | "green" | "amber" | "red" }> = {
  draft: { label: "Borrador", tone: "neutral" },
  scheduled: { label: "Programada", tone: "neutral" },
  running: { label: "En curso", tone: "green" },
  paused: { label: "Pausada", tone: "amber" },
  auto_paused: { label: "Pausa automática", tone: "red" },
  completed: { label: "Completada", tone: "green" },
  cancelled: { label: "Cancelada", tone: "neutral" },
};

export function CampaignsTab({
  brands,
  templates,
  contactFields,
  initialCampaigns,
  globalIndicator,
  initialOpenWizard = false,
  initialAudience = null,
}: CampaignsTabProps) {
  const [campaigns, setCampaigns] = useState<CampaignListRecord[]>(initialCampaigns);
  const [brandFilter, setBrandFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [showWizard, setShowWizard] = useState(initialOpenWizard);

  const visible = campaigns.filter((c) => {
    if (brandFilter !== "all" && c.brand_id !== brandFilter) return false;
    if (statusFilter !== "all" && c.status !== statusFilter) return false;
    return true;
  });

  async function refreshCampaigns() {
    const res = await fetch("/api/campaigns");
    if (res.ok) {
      const data = (await res.json()) as { items: CampaignListRecord[] };
      setCampaigns(data.items);
    }
  }

  const safeCeiling = Math.min(
    globalIndicator.dailyCap,
    Math.floor(globalIndicator.portfolioLimit * 0.8)
  );
  const usedPct = safeCeiling > 0 ? Math.min(100, Math.round((globalIndicator.usedToday / safeCeiling) * 100)) : 0;

  return (
    <div className="space-y-4">
      {/* Indicador global (§8 Fase 05) */}
      <div className="p-4 border border-[#E5E5E5] rounded-[6px] bg-[#FAFAFA] grid grid-cols-1 md:grid-cols-4 gap-4 items-center">
        <div>
          <div className="text-[12px] text-[#525252]">Límite del portafolio (Meta)</div>
          <div className="text-[16px] font-semibold text-[#0A0A0A] tabular-nums">
            {globalIndicator.portfolioLimit} / 24 h
          </div>
          <div className="text-[12px] text-[#A3A3A3]">{globalIndicator.portfolioTier}</div>
        </div>

        <div>
          <div className="flex items-center justify-between text-[12px] text-[#525252] mb-1">
            <span>Usados hoy (techo {safeCeiling})</span>
            <span className="font-semibold text-[#0A0A0A] tabular-nums">
              {globalIndicator.usedToday}/{safeCeiling}
            </span>
          </div>
          <div className="h-2 w-full bg-[#E5E5E5] rounded-[4px] overflow-hidden">
            <div className="h-full bg-[#0A0A0A]" style={{ width: `${usedPct}%` }} />
          </div>
        </div>

        <div>
          <div className="text-[12px] text-[#525252] mb-1">Calidad del número</div>
          <StatusBadge
            tone={
              globalIndicator.qualityRating === "GREEN"
                ? "green"
                : globalIndicator.qualityRating === "YELLOW"
                  ? "amber"
                  : "red"
            }
          >
            {globalIndicator.qualityRating}
          </StatusBadge>
        </div>

        <div>
          <div className="text-[12px] text-[#525252] mb-1">Campañas en pausa automática</div>
          {globalIndicator.autoPausedCount > 0 ? (
            <div className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#B91C1C]">
              <AlertTriangle size={16} strokeWidth={1.5} />
              <span className="tabular-nums">{globalIndicator.autoPausedCount} pausada(s)</span>
            </div>
          ) : (
            <StatusBadge tone="green">Sin alertas</StatusBadge>
          )}
        </div>
      </div>

      {/* Filtros y botón crear */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filtrar campañas por marca"
            value={brandFilter}
            onChange={(e) => setBrandFilter(e.target.value)}
            className="h-9 px-3 text-[13px] bg-white border border-[#E5E5E5] rounded-[6px]"
          >
            <option value="all">Todas las marcas</option>
            {brands.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar campañas por estado"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 px-3 text-[13px] bg-white border border-[#E5E5E5] rounded-[6px]"
          >
            <option value="all">Todos los estados</option>
            {Object.entries(STATUS_MAP).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => setShowWizard(true)}
          className="inline-flex items-center gap-1.5 h-9 px-3 text-[13px] font-medium text-white bg-[#0A0A0A] rounded-[6px]"
        >
          <Plus size={16} strokeWidth={1.5} />
          <span>Nueva campaña</span>
        </button>
      </div>

      {/* Tabla de campañas */}
      <div className="border border-[#E5E5E5] rounded-[6px] bg-white overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead className="bg-[#FAFAFA] border-b border-[#E5E5E5] text-[12px] font-medium text-[#525252]">
            <tr>
              <th className="py-2.5 px-3">Campaña</th>
              <th className="py-2.5 px-3">Marca</th>
              <th className="py-2.5 px-3">Estado</th>
              <th className="py-2.5 px-3">Progreso</th>
              <th className="py-2.5 px-3">Ritmo</th>
              <th className="py-2.5 px-3">Entr. / Leíd. / Resp.</th>
              <th className="py-2.5 px-3">Interes. / Citas</th>
              <th className="py-2.5 px-3">Bajas / Fallos</th>
              {globalIndicator.priceUsd !== null && <th className="py-2.5 px-3">Costo est.</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E5E5E5] text-[13px]">
            {visible.length === 0 ? (
              <tr>
                <td
                  colSpan={globalIndicator.priceUsd !== null ? 9 : 8}
                  className="py-8 text-center text-[#525252]"
                >
                  No hay campañas registradas todavía.
                </td>
              </tr>
            ) : (
              visible.map((c) => {
                const st = STATUS_MAP[c.status] || STATUS_MAP.draft;
                const bs = c.live_stats?.by_status || {};
                const bl = c.live_stats?.by_lead_status || {};
                const totalValid = Math.max(0, (c.live_stats?.total || 0) - (bs.excluded || 0));
                const sent = (bs.sent || 0) + (bs.delivered || 0) + (bs.read || 0) + (bs.replied || 0);
                const delivered = (bs.delivered || 0) + (bs.read || 0) + (bs.replied || 0);
                const read = (bs.read || 0) + (bs.replied || 0);
                const replied = bs.replied || 0;
                const interested = bl.interesado || 0;
                const conversions = (bl.cita_agendada || 0) + (bl.confirmo_evento || 0);
                const optOuts = bl.no_contactar || 0;
                const failed = bs.failed || 0;
                const pct = totalValid > 0 ? Math.round((sent / totalValid) * 100) : 0;
                const cost = formatEstimatedCost(
                  totalValid,
                  globalIndicator.priceUsd ?? undefined,
                  globalIndicator.usdCopRate ?? undefined
                );

                return (
                  <tr key={c.id} className="hover:bg-[#FAFAFA]">
                    <td className="py-2.5 px-3">
                      <Link
                        href={`/dashboard/campanas/${c.id}`}
                        className="font-medium text-[#0A0A0A] hover:underline"
                      >
                        {c.name}
                      </Link>
                      {c.pause_reason && (
                        <div className="text-[12px] text-[#B91C1C] mt-0.5">{c.pause_reason}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      {c.brands && <BrandBadge brand={c.brands.key} />}
                    </td>
                    <td className="py-2.5 px-3">
                      <StatusBadge tone={st.tone}>{st.label}</StatusBadge>
                    </td>
                    <td className="py-2.5 px-3 min-w-[130px]">
                      <div className="text-[12px] tabular-nums text-[#0A0A0A]">
                        {sent} / {totalValid} ({pct}%)
                      </div>
                      <div className="h-1.5 w-full bg-[#E5E5E5] rounded-[4px] mt-1 overflow-hidden">
                        <div className="h-full bg-[#0A0A0A]" style={{ width: `${pct}%` }} />
                      </div>
                    </td>
                    <td className="py-2.5 px-3 tabular-nums text-[#525252]">
                      {c.schedule?.mensajes_por_dia || 100}/día
                    </td>
                    <td className="py-2.5 px-3 tabular-nums text-[#525252]">
                      {delivered} / {read} / {replied}
                    </td>
                    <td className="py-2.5 px-3 tabular-nums text-[#525252]">
                      {interested} / {conversions}
                    </td>
                    <td className="py-2.5 px-3 tabular-nums text-[#525252]">
                      {optOuts} / {failed}
                    </td>
                    {globalIndicator.priceUsd !== null && (
                      <td className="py-2.5 px-3 tabular-nums text-[#525252]">{cost || "—"}</td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {showWizard && (
        <CampaignWizardModal
          brands={brands}
          templates={templates}
          contactFields={contactFields}
          portfolioLimit={globalIndicator.portfolioLimit}
          priceUsd={globalIndicator.priceUsd}
          usdCopRate={globalIndicator.usdCopRate}
          initialAudience={initialAudience}
          onClose={() => setShowWizard(false)}
          onCreated={() => void refreshCampaigns()}
        />
      )}
    </div>
  );
}
