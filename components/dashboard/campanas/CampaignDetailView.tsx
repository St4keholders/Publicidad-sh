"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Pause,
  Play,
  XCircle,
  Copy,
  Download,
  RefreshCw,
  MessageSquare,
} from "lucide-react";
import { BrandBadge, StatusBadge, type BrandKey } from "@/components/ui/BrandBadge";
import type { CampaignStatsPayload } from "@/components/dashboard/campanas/CampaignsTab";
import { formatContactFullName, formatDateTimeColombia } from "@/lib/utils/format-colombia";
import type { TimelineEntry } from "@/lib/campaigns/safety";

export interface CampaignRecipientRow {
  id: string;
  contact_id: string;
  status: string;
  exclusion_reason: string | null;
  error_code: string | null;
  error_title: string | null;
  button_clicked: string | null;
  lead_status: string;
  interest_summary: string | null;
  sent_at: string | null;
  replied_at: string | null;
  contacts: {
    id: string;
    first_name: string | null;
    last_name: string | null;
    phone: string | null;
    wa_id: string | null;
    company: string | null;
    city: string | null;
  } | null;
}

export interface CampaignDetailRecord {
  id: string;
  name: string;
  objective: string;
  status: "draft" | "scheduled" | "running" | "paused" | "auto_paused" | "completed" | "cancelled";
  pause_reason: string | null;
  schedule: {
    mensajes_por_dia?: number;
    porcentaje_diario?: number;
    optout_autopause?: boolean;
    window_start?: string;
    window_end?: string;
    start_at?: string | null;
    send_days?: number[];
  };
  timeline: TimelineEntry[];
  brands: { id: string; key: BrandKey; name: string } | null;
  templates: { id: string; name: string; body: string } | null;
}

interface CampaignDetailViewProps {
  campaign: CampaignDetailRecord;
  stats: CampaignStatsPayload;
  recipients: CampaignRecipientRow[];
}

const STATUS_LABELS: Record<CampaignDetailRecord["status"], { label: string; tone: "neutral" | "green" | "amber" | "red" }> = {
  draft: { label: "Borrador", tone: "neutral" },
  scheduled: { label: "Programada", tone: "neutral" },
  running: { label: "En curso", tone: "green" },
  paused: { label: "Pausada", tone: "amber" },
  auto_paused: { label: "Pausada automáticamente", tone: "red" },
  completed: { label: "Completada", tone: "green" },
  cancelled: { label: "Cancelada", tone: "neutral" },
};

function hhmmLabel(hhmm?: string): string {
  if (!hhmm) return "";
  const h = Number(hhmm.split(":")[0]);
  if (h === 12) return "12:00 m.";
  return h < 12 ? `${h}:00 a. m.` : `${h - 12}:00 p. m.`;
}

export function CampaignDetailView({
  campaign: initialCampaign,
  stats,
  recipients: initialRecipients,
}: CampaignDetailViewProps) {
  const [campaign, setCampaign] = useState(initialCampaign);
  const [recipients, setRecipients] = useState(initialRecipients);
  const totalRecipients = Math.max(
    0,
    (stats.total || 0) - ((stats.by_status || {}).excluded || 0)
  );
  const [rateInput, setRateInput] = useState(() => {
    const sch = initialCampaign.schedule || {};
    if (typeof sch.porcentaje_diario === "number") return sch.porcentaje_diario;
    if (totalRecipients > 0 && sch.mensajes_por_dia) {
      return Math.min(100, Math.max(1, Math.round((sch.mensajes_por_dia / totalRecipients) * 100)));
    }
    return 10;
  });
  const perDayPreview = Math.max(1, Math.ceil((totalRecipients * rateInput) / 100));
  const [statusFilter, setStatusFilter] = useState("all");
  const [leadFilter, setLeadFilter] = useState("all");
  const [buttonFilter, setButtonFilter] = useState("all");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const bs = stats.by_status || {};
  const bl = stats.by_lead_status || {};
  const bb = stats.by_button || {};

  const queued = bs.queued || 0;
  const sent = (bs.sent || 0) + (bs.delivered || 0) + (bs.read || 0) + (bs.replied || 0);
  const delivered = (bs.delivered || 0) + (bs.read || 0) + (bs.replied || 0);
  const read = (bs.read || 0) + (bs.replied || 0);
  const replied = bs.replied || 0;
  const interested = bl.interesado || 0;
  const converted = (bl.cita_agendada || 0) + (bl.confirmo_evento || 0);

  const funnelBase = Math.max(1, queued + sent);
  const funnelSteps = [
    { label: "En cola", count: queued },
    { label: "Enviados", count: sent },
    { label: "Entregados", count: delivered },
    { label: "Leídos", count: read },
    { label: "Respondieron", count: replied },
    { label: "Interesados", count: interested },
    { label: "Cita / Confirmación", count: converted },
  ];

  const buttonEntries = Object.entries(bb).sort((a, b) => b[1] - a[1]);
  const maxBtnClicks = Math.max(1, ...buttonEntries.map(([, c]) => c));

  const visibleRecipients = recipients.filter((r) => {
    if (statusFilter !== "all" && r.status !== statusFilter) return false;
    if (leadFilter !== "all" && r.lead_status !== leadFilter) return false;
    if (buttonFilter !== "all" && (r.button_clicked || "") !== buttonFilter) return false;
    return true;
  });

  async function runAction(action: string, extra?: Record<string, unknown>) {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/campaigns/${campaign.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...extra }),
      });
      const data = (await res.json()) as { ok?: boolean; status?: CampaignDetailRecord["status"]; requeued?: number; error?: string };
      if (!res.ok) {
        setNotice(data.error || "No se pudo ejecutar la acción.");
        return;
      }
      if (data.status) {
        setCampaign((prev) => ({ ...prev, status: data.status! }));
      }
      if (action === "update_rate") {
        setCampaign((prev) => ({
          ...prev,
          schedule: { ...prev.schedule, porcentaje_diario: rateInput, mensajes_por_dia: perDayPreview },
        }));
        setNotice(`Ritmo actualizado: ${rateInput} % diario (unos ${perDayPreview} mensajes por día).`);
      } else if (action === "update_optout_autopause") {
        const enabled = extra?.enabled === true;
        setCampaign((prev) => ({ ...prev, schedule: { ...prev.schedule, optout_autopause: enabled } }));
        setNotice(enabled ? "Pausa por \"No me interesa\" activada." : "Pausa por \"No me interesa\" desactivada.");
      } else if (action === "retry_failed") {
        setNotice(`Se reencolaron ${data.requeued ?? 0} fallidos elegibles.`);
      } else if (action === "bulk_recipients") {
        setSelectedIds([]);
        const detailRes = await fetch(`/api/campaigns/${campaign.id}`);
        if (detailRes.ok) {
          const fresh = (await detailRes.json()) as { recipients: CampaignRecipientRow[] };
          setRecipients(fresh.recipients);
        }
        setNotice("Acción aplicada a los destinatarios seleccionados.");
      } else {
        setNotice("Campaña actualizada.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex-1 p-6 space-y-6">
      {/* Header + acciones */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E5E5E5] pb-4">
        <div>
          <Link
            href="/dashboard/campanas"
            className="inline-flex items-center gap-1 text-[12px] text-[#525252] hover:text-[#0A0A0A] mb-1"
          >
            <ArrowLeft size={14} strokeWidth={1.5} />
            <span>Volver a campañas</span>
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[20px] font-semibold text-[#0A0A0A]">{campaign.name}</h1>
            {campaign.brands && <BrandBadge brand={campaign.brands.key} />}
            <StatusBadge tone={STATUS_LABELS[campaign.status]?.tone || "neutral"}>
              {STATUS_LABELS[campaign.status]?.label || campaign.status}
            </StatusBadge>
          </div>
          <p className="text-[12px] text-[#525252] mt-1" data-testid="campaign-schedule-summary">
            {typeof campaign.schedule?.porcentaje_diario === "number"
              ? `${campaign.schedule.porcentaje_diario} % diario (unos ${perDayPreview} por día)`
              : `${campaign.schedule?.mensajes_por_dia || 100} por día`}
            {campaign.schedule?.window_start && campaign.schedule?.window_end
              ? ` · de ${hhmmLabel(campaign.schedule.window_start)} a ${hhmmLabel(campaign.schedule.window_end)}`
              : ""}
            {campaign.status === "scheduled" && campaign.schedule?.start_at
              ? ` · empieza el ${new Date(campaign.schedule.start_at).toLocaleString("es-CO", {
                  timeZone: "America/Bogota",
                  weekday: "long",
                  day: "numeric",
                  month: "long",
                  hour: "numeric",
                  minute: "2-digit",
                })}`
              : ""}
          </p>
          {campaign.pause_reason && (
            <p className="text-[13px] text-[#B91C1C] mt-1">{campaign.pause_reason}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label
            className="flex items-center gap-2 border border-[#E5E5E5] rounded-[6px] px-2 py-1 bg-[#FAFAFA] text-[12px] text-[#525252] cursor-pointer"
            title="Si está activo, la campaña se pausa cuando más del 3 % de los entregados (desde 50) oprime No me interesa."
          >
            <input
              type="checkbox"
              aria-label="Pausar por No me interesa"
              checked={campaign.schedule?.optout_autopause === true}
              disabled={busy}
              onChange={(e) => void runAction("update_optout_autopause", { enabled: e.target.checked })}
              className="accent-[#0A0A0A]"
            />
            Pausar por &quot;No me interesa&quot;
          </label>

          {/* Editar ritmo en caliente */}
          <div className="flex items-center gap-1 border border-[#E5E5E5] rounded-[6px] px-2 py-1 bg-[#FAFAFA]">
            <span className="text-[12px] text-[#525252]">% diario:</span>
            <input
              type="number"
              min={1}
              max={100}
              aria-label="Editar porcentaje diario"
              value={rateInput}
              onChange={(e) => setRateInput(Math.min(100, Math.max(1, Number(e.target.value) || 1)))}
              className="w-14 h-7 px-1.5 text-[12px] bg-white border border-[#E5E5E5] rounded-[4px] tabular-nums"
            />
            <span className="text-[11px] text-[#A3A3A3] tabular-nums">≈{perDayPreview}/día</span>
            <button
              type="button"
              disabled={busy}
              onClick={() => void runAction("update_rate", { porcentaje_diario: rateInput })}
              className="h-7 px-2 text-[12px] font-medium text-white bg-[#0A0A0A] rounded-[4px]"
            >
              Aplicar
            </button>
          </div>

          {campaign.status === "running" ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void runAction("pause")}
              className="inline-flex items-center gap-1 h-9 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px] bg-white"
            >
              <Pause size={16} strokeWidth={1.5} />
              <span>Pausar</span>
            </button>
          ) : (
            ["paused", "auto_paused", "draft"].includes(campaign.status) && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void runAction("resume")}
                className="inline-flex items-center gap-1 h-9 px-3 text-[13px] font-medium text-white bg-[#0A0A0A] rounded-[6px]"
              >
                <Play size={16} strokeWidth={1.5} />
                <span>{campaign.status === "draft" ? "Lanzar" : "Reanudar"}</span>
              </button>
            )
          )}

          <button
            type="button"
            disabled={busy}
            onClick={() => void runAction("retry_failed")}
            className="inline-flex items-center gap-1 h-9 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px] bg-white"
          >
            <RefreshCw size={16} strokeWidth={1.5} />
            <span>Reintentar fallidos</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => void runAction("duplicate")}
            className="inline-flex items-center gap-1 h-9 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px] bg-white"
          >
            <Copy size={16} strokeWidth={1.5} />
            <span>Duplicar</span>
          </button>

          <a
            href={`/api/campaigns/${campaign.id}/export`}
            className="inline-flex items-center gap-1 h-9 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px] bg-white"
          >
            <Download size={16} strokeWidth={1.5} />
            <span>Exportar CSV</span>
          </a>

          {campaign.status !== "cancelled" && campaign.status !== "completed" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void runAction("cancel")}
              className="inline-flex items-center gap-1 h-9 px-3 text-[13px] text-[#B91C1C] border border-[#B91C1C]/20 rounded-[6px] bg-white"
            >
              <XCircle size={16} strokeWidth={1.5} />
              <span>Cancelar</span>
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div className="px-3 py-2 rounded-[6px] bg-[#FAFAFA] border border-[#E5E5E5] text-[13px] text-[#0A0A0A]">
          {notice}
        </div>
      )}

      {/* Embudo + Clics por botón (barras horizontales negro y grises §10) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 p-5 border border-[#E5E5E5] rounded-[6px] bg-white space-y-3">
          <h2 className="text-[14px] font-semibold text-[#0A0A0A]">Embudo de campaña</h2>
          <div className="space-y-2.5">
            {funnelSteps.map((st) => {
              const widthPct = Math.round((st.count / funnelBase) * 100);
              return (
                <div key={st.label} className="space-y-1">
                  <div className="flex justify-between text-[12px]">
                    <span className="text-[#525252]">{st.label}</span>
                    <span className="font-semibold text-[#0A0A0A] tabular-nums">{st.count}</span>
                  </div>
                  <div className="h-2 w-full bg-[#FAFAFA] border border-[#E5E5E5] rounded-[4px] overflow-hidden">
                    <div className="h-full bg-[#0A0A0A]" style={{ width: `${widthPct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-5 space-y-4">
          <div className="p-5 border border-[#E5E5E5] rounded-[6px] bg-white space-y-3">
            <h2 className="text-[14px] font-semibold text-[#0A0A0A]">Clics por botón</h2>
            {buttonEntries.length === 0 ? (
              <p className="text-[12px] text-[#525252]">Aún no hay clics registrados.</p>
            ) : (
              <div className="space-y-2.5">
                {buttonEntries.map(([label, cnt]) => (
                  <div key={label} className="space-y-1">
                    <div className="flex justify-between text-[12px]">
                      <span className="text-[#0A0A0A]">{label}</span>
                      <span className="font-semibold tabular-nums">{cnt}</span>
                    </div>
                    <div className="h-2 w-full bg-[#FAFAFA] border border-[#E5E5E5] rounded-[4px] overflow-hidden">
                      <div
                        className="h-full bg-[#525252]"
                        style={{ width: `${Math.round((cnt / maxBtnClicks) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="p-5 border border-[#E5E5E5] rounded-[6px] bg-white space-y-2.5">
            <h2 className="text-[14px] font-semibold text-[#0A0A0A]">Línea de tiempo</h2>
            {(campaign.timeline || []).length === 0 ? (
              <p className="text-[12px] text-[#525252]">Sin eventos registrados.</p>
            ) : (
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {(campaign.timeline || []).map((ev, i) => (
                  <div key={i} className="text-[12px] border-l-2 border-[#E5E5E5] pl-2.5">
                    <div className="font-medium text-[#0A0A0A]">{ev.detail}</div>
                    <div className="text-[#A3A3A3] tabular-nums">
                      {formatDateTimeColombia(ev.at)} · {ev.event}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Tabla de destinatarios */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filtrar destinatarios por estado de envío"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-8 px-2.5 text-[12px] bg-white border border-[#E5E5E5] rounded-[6px]"
            >
              <option value="all">Envío: todos</option>
              <option value="queued">En cola</option>
              <option value="sent">Enviado</option>
              <option value="delivered">Entregado</option>
              <option value="read">Leído</option>
              <option value="replied">Respondió</option>
              <option value="failed">Fallido</option>
              <option value="excluded">Excluido</option>
            </select>

            <select
              aria-label="Filtrar destinatarios por estado de lead"
              value={leadFilter}
              onChange={(e) => setLeadFilter(e.target.value)}
              className="h-8 px-2.5 text-[12px] bg-white border border-[#E5E5E5] rounded-[6px]"
            >
              <option value="all">Lead: todos</option>
              <option value="sin_respuesta">Sin respuesta</option>
              <option value="respondio">Respondió</option>
              <option value="interesado">Interesado</option>
              <option value="cita_agendada">Cita agendada</option>
              <option value="confirmo_evento">Confirmó evento</option>
              <option value="no_interesado">No interesado</option>
              <option value="no_contactar">No contactar</option>
            </select>

            <select
              aria-label="Filtrar destinatarios por botón pulsado"
              value={buttonFilter}
              onChange={(e) => setButtonFilter(e.target.value)}
              className="h-8 px-2.5 text-[12px] bg-white border border-[#E5E5E5] rounded-[6px]"
            >
              <option value="all">Botón: todos</option>
              {buttonEntries.map(([b]) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>

          {selectedIds.length > 0 && (
            <div className="flex items-center gap-2">
              <span className="text-[12px] font-medium tabular-nums">
                {selectedIds.length} seleccionados
              </span>
              <button
                type="button"
                onClick={() =>
                  void runAction("bulk_recipients", {
                    recipientIds: selectedIds,
                    leadStatus: "interesado",
                  })
                }
                className="h-8 px-2.5 text-[12px] border border-[#E5E5E5] rounded-[6px] bg-white"
              >
                Marcar interesados
              </button>
              <button
                type="button"
                onClick={() =>
                  void runAction("bulk_recipients", {
                    recipientIds: selectedIds,
                    handoffHuman: true,
                  })
                }
                className="h-8 px-2.5 text-[12px] text-white bg-[#0A0A0A] rounded-[6px]"
              >
                Pasar a asesor
              </button>
            </div>
          )}
        </div>

        <div className="border border-[#E5E5E5] rounded-[6px] bg-white overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-[#FAFAFA] border-b border-[#E5E5E5] text-[12px] font-medium text-[#525252]">
              <tr>
                <th className="py-2 px-3 w-8"></th>
                <th className="py-2 px-3">Contacto</th>
                <th className="py-2 px-3">Estado envío</th>
                <th className="py-2 px-3">Botón pulsado</th>
                <th className="py-2 px-3">Estado lead</th>
                <th className="py-2 px-3">Resumen / Error</th>
                <th className="py-2 px-3">Hora</th>
                <th className="py-2 px-3 text-right">Chat</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E5E5] text-[13px]">
              {visibleRecipients.map((r) => (
                <tr key={r.id} className="hover:bg-[#FAFAFA]">
                  <td className="py-2 px-3">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(r.id)}
                      onChange={() =>
                        setSelectedIds((prev) =>
                          prev.includes(r.id) ? prev.filter((x) => x !== r.id) : [...prev, r.id]
                        )
                      }
                      className="accent-[#0A0A0A]"
                    />
                  </td>
                  <td className="py-2 px-3">
                    <div className="font-medium text-[#0A0A0A]">
                      {r.contacts ? formatContactFullName(r.contacts) : r.contact_id}
                    </div>
                    <div className="text-[12px] text-[#525252] tabular-nums">
                      {r.contacts?.phone || r.contacts?.wa_id || ""}
                    </div>
                  </td>
                  <td className="py-2 px-3">
                    <StatusBadge
                      tone={
                        r.status === "replied" || r.status === "read" || r.status === "delivered"
                          ? "green"
                          : r.status === "failed"
                            ? "red"
                            : "neutral"
                      }
                    >
                      {r.status}
                    </StatusBadge>
                  </td>
                  <td className="py-2 px-3 text-[12px] text-[#0A0A0A]">
                    {r.button_clicked || "—"}
                  </td>
                  <td className="py-2 px-3 text-[12px] text-[#525252]">{r.lead_status}</td>
                  <td className="py-2 px-3 text-[12px] text-[#525252] max-w-xs truncate">
                    {r.interest_summary || r.exclusion_reason || (r.error_code ? `Error ${r.error_code}: ${r.error_title || ""}` : "—")}
                  </td>
                  <td className="py-2 px-3 text-[12px] text-[#525252] tabular-nums">
                    {formatDateTimeColombia(r.replied_at || r.sent_at)}
                  </td>
                  <td className="py-2 px-3 text-right">
                    <Link
                      href={`/dashboard/chat?contactId=${r.contact_id}`}
                      aria-label="Abrir chat"
                      className="inline-flex items-center gap-1 px-2 py-1 text-[12px] border border-[#E5E5E5] rounded-[4px] bg-white hover:border-[#0A0A0A]"
                    >
                      <MessageSquare size={14} strokeWidth={1.5} />
                      <span>Chat</span>
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
