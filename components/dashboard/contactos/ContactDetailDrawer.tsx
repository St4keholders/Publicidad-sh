"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { X, MessageSquare, Save } from "lucide-react";
import { BrandBadge, StatusBadge, type BrandKey } from "@/components/ui/BrandBadge";
import { formatDateTimeColombia } from "@/lib/utils/format-colombia";

interface BrandOption {
  id: string;
  key: BrandKey;
  name: string;
}

interface ContactFieldItem {
  id: string;
  key: string;
  label: string;
  type: string;
}

interface ContactDetailPayload {
  contact: {
    id: string;
    wa_id: string | null;
    phone: string | null;
    bsuid: string | null;
    first_name: string | null;
    last_name: string | null;
    company: string | null;
    role: string | null;
    city: string | null;
    email: string | null;
    notes: string | null;
    consent_status: "opted_in" | "opted_out";
    consent_origin: string | null;
    opt_out_reason: string | null;
    lead_status: string;
    custom_fields: Record<string, unknown>;
  };
  brands: Array<{
    brand_id: string;
    brands: { id: string; key: BrandKey; name: string } | null;
    imports: {
      file_name: string;
      consent_source: string;
      consent_obtained_by: string;
      consent_period: string;
      created_at: string;
    } | null;
  }>;
  campaigns: Array<{
    id: string;
    status: string;
    button_clicked: string | null;
    lead_status: string;
    sent_at: string | null;
    campaigns: { id: string; name: string; brands: { key: BrandKey; name: string } | null } | null;
  }>;
  appointments: Array<{
    id: string;
    service: string;
    start_at: string;
    modality: string;
    status: string;
    brands: { key: BrandKey; name: string } | null;
  }>;
  conversation: { id: string } | null;
}

interface ContactDetailDrawerProps {
  contactId: string;
  brands: BrandOption[];
  contactFields: ContactFieldItem[];
  onClose: () => void;
  onSaved: () => void;
}

export function ContactDetailDrawer({
  contactId,
  brands,
  contactFields,
  onClose,
  onSaved,
}: ContactDetailDrawerProps) {
  const [detail, setDetail] = useState<ContactDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [company, setCompany] = useState("");
  const [role, setRole] = useState("");
  const [city, setCity] = useState("");
  const [email, setEmail] = useState("");
  const [notes, setNotes] = useState("");
  const [leadStatus, setLeadStatus] = useState("sin_respuesta");
  const [selectedBrandIds, setSelectedBrandIds] = useState<string[]>([]);
  const [customFields, setCustomFields] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      const res = await fetch(`/api/contacts/${contactId}`);
      if (!res.ok || cancelled) {
        setLoading(false);
        return;
      }
      const data = (await res.json()) as ContactDetailPayload;
      if (cancelled) return;
      setDetail(data);
      setFirstName(data.contact.first_name || "");
      setLastName(data.contact.last_name || "");
      setCompany(data.contact.company || "");
      setRole(data.contact.role || "");
      setCity(data.contact.city || "");
      setEmail(data.contact.email || "");
      setNotes(data.contact.notes || "");
      setLeadStatus(data.contact.lead_status || "sin_respuesta");
      setSelectedBrandIds(data.brands.map((b) => b.brand_id));
      const cf: Record<string, string> = {};
      for (const [k, v] of Object.entries(data.contact.custom_fields || {})) {
        cf[k] = String(v ?? "");
      }
      setCustomFields(cf);
      setLoading(false);
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [contactId]);

  async function handleSave() {
    setSaving(true);
    try {
      const res = await fetch(`/api/contacts/${contactId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          first_name: firstName || null,
          last_name: lastName || null,
          company: company || null,
          role: role || null,
          city: city || null,
          email: email || null,
          notes: notes || null,
          lead_status: leadStatus,
          brand_ids: selectedBrandIds,
          custom_fields: customFields,
        }),
      });
      if (res.ok) {
        onSaved();
        onClose();
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Detalle del contacto"
      className="fixed inset-0 z-50 flex justify-end bg-black/30"
    >
      <div className="w-full max-w-lg bg-white h-full border-l border-[#E5E5E5] flex flex-col">
        <div className="px-5 py-4 border-b border-[#E5E5E5] flex items-center justify-between">
          <div>
            <h3 className="text-[14px] font-semibold text-[#0A0A0A]">Ficha del contacto</h3>
            <p className="text-[12px] text-[#525252] tabular-nums">
              {detail?.contact.phone || detail?.contact.wa_id || detail?.contact.bsuid || ""}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href={`/dashboard/chat?contactId=${contactId}`}
              className="inline-flex items-center gap-1.5 h-8 px-3 text-[12px] font-medium text-white bg-[#0A0A0A] rounded-[6px]"
            >
              <MessageSquare size={16} strokeWidth={1.5} />
              <span>Ir al chat</span>
            </Link>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar ficha"
              className="p-1.5 text-[#525252] hover:text-[#0A0A0A] border border-[#E5E5E5] rounded-[6px]"
            >
              <X size={16} strokeWidth={1.5} />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {loading || !detail ? (
            <div className="text-[13px] text-[#525252]">Cargando datos del contacto...</div>
          ) : (
            <>
              {/* Consentimiento */}
              <div className="p-3 rounded-[6px] bg-[#FAFAFA] border border-[#E5E5E5] space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-semibold text-[#0A0A0A]">Consentimiento</span>
                  <StatusBadge tone={detail.contact.consent_status === "opted_in" ? "green" : "red"}>
                    {detail.contact.consent_status === "opted_in" ? "Autorizado" : "Dado de baja"}
                  </StatusBadge>
                </div>
                {detail.brands.some((b) => b.imports) ? (
                  detail.brands
                    .filter((b) => b.imports)
                    .map((b, i) => (
                      <div key={i} className="text-[12px] text-[#525252]">
                        Origen: <strong className="text-[#0A0A0A]">{b.imports!.consent_source}</strong> ·
                        Obtenido por {b.imports!.consent_obtained_by} ({b.imports!.consent_period}) ·
                        Archivo {b.imports!.file_name}
                      </div>
                    ))
                ) : (
                  <div className="text-[12px] text-[#525252]">
                    Origen: {detail.contact.consent_origin || "Sin registro de importación"}
                  </div>
                )}
                {detail.contact.opt_out_reason && (
                  <div className="text-[12px] text-[#B91C1C]">
                    Motivo de baja: {detail.contact.opt_out_reason}
                  </div>
                )}
              </div>

              {/* Etiquetas / Marcas */}
              <div>
                <span className="block text-[12px] font-medium text-[#525252] mb-1.5">
                  Etiquetas (marcas)
                </span>
                <div className="flex flex-wrap gap-2">
                  {brands.map((b) => {
                    const active = selectedBrandIds.includes(b.id);
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() =>
                          setSelectedBrandIds((prev) =>
                            active ? prev.filter((id) => id !== b.id) : [...prev, b.id]
                          )
                        }
                        className={`px-2.5 py-1 text-[12px] font-medium rounded-[4px] border ${
                          active
                            ? "bg-[#0A0A0A] text-white border-[#0A0A0A]"
                            : "bg-[#FAFAFA] text-[#525252] border-[#E5E5E5]"
                        }`}
                      >
                        {b.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Datos básicos */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] text-[#525252] mb-1">Nombre</label>
                  <input
                    type="text"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    className="w-full h-8 px-2.5 text-[13px] border border-[#E5E5E5] rounded-[6px]"
                  />
                </div>
                <div>
                  <label className="block text-[12px] text-[#525252] mb-1">Apellido</label>
                  <input
                    type="text"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    className="w-full h-8 px-2.5 text-[13px] border border-[#E5E5E5] rounded-[6px]"
                  />
                </div>
                <div>
                  <label className="block text-[12px] text-[#525252] mb-1">Empresa / colegio</label>
                  <input
                    type="text"
                    value={company}
                    onChange={(e) => setCompany(e.target.value)}
                    className="w-full h-8 px-2.5 text-[13px] border border-[#E5E5E5] rounded-[6px]"
                  />
                </div>
                <div>
                  <label className="block text-[12px] text-[#525252] mb-1">Cargo</label>
                  <input
                    type="text"
                    value={role}
                    onChange={(e) => setRole(e.target.value)}
                    className="w-full h-8 px-2.5 text-[13px] border border-[#E5E5E5] rounded-[6px]"
                  />
                </div>
                <div>
                  <label className="block text-[12px] text-[#525252] mb-1">Ciudad</label>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full h-8 px-2.5 text-[13px] border border-[#E5E5E5] rounded-[6px]"
                  />
                </div>
                <div>
                  <label className="block text-[12px] text-[#525252] mb-1">Correo</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full h-8 px-2.5 text-[13px] border border-[#E5E5E5] rounded-[6px]"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-[12px] text-[#525252] mb-1">Estado del lead</label>
                  <select
                    value={leadStatus}
                    onChange={(e) => setLeadStatus(e.target.value)}
                    className="w-full h-8 px-2.5 text-[13px] bg-white border border-[#E5E5E5] rounded-[6px]"
                  >
                    <option value="sin_respuesta">Sin respuesta</option>
                    <option value="respondio">Respondió</option>
                    <option value="interesado">Interesado</option>
                    <option value="cita_agendada">Cita agendada</option>
                    <option value="confirmo_evento">Confirmó evento</option>
                    <option value="no_interesado">No interesado</option>
                    <option value="no_contactar">No contactar</option>
                  </select>
                </div>
              </div>

              {/* Campos personalizados */}
              {contactFields.length > 0 && (
                <div className="space-y-2 border-t border-[#E5E5E5] pt-3">
                  <div className="text-[12px] font-semibold text-[#0A0A0A]">
                    Campos personalizados
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    {contactFields.map((cf) => (
                      <div key={cf.key}>
                        <label className="block text-[12px] text-[#525252] mb-1">{cf.label}</label>
                        <input
                          type={cf.type === "number" ? "number" : "text"}
                          value={customFields[cf.key] || ""}
                          onChange={(e) =>
                            setCustomFields((prev) => ({ ...prev, [cf.key]: e.target.value }))
                          }
                          className="w-full h-8 px-2.5 text-[13px] border border-[#E5E5E5] rounded-[6px]"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Notas */}
              <div>
                <label className="block text-[12px] text-[#525252] mb-1">Notas</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full p-2.5 text-[13px] border border-[#E5E5E5] rounded-[6px]"
                />
              </div>

              {/* Historial de campañas */}
              <div className="border-t border-[#E5E5E5] pt-3 space-y-2">
                <div className="text-[12px] font-semibold text-[#0A0A0A]">
                  Historial de campañas ({detail.campaigns.length})
                </div>
                {detail.campaigns.length === 0 ? (
                  <p className="text-[12px] text-[#525252]">No ha participado en campañas.</p>
                ) : (
                  <div className="space-y-1.5">
                    {detail.campaigns.map((cr) => (
                      <div
                        key={cr.id}
                        className="p-2.5 border border-[#E5E5E5] rounded-[6px] bg-[#FAFAFA] text-[12px]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-[#0A0A0A]">
                            {cr.campaigns?.name || "Campaña"}
                          </span>
                          {cr.campaigns?.brands && (
                            <BrandBadge brand={cr.campaigns.brands.key} />
                          )}
                        </div>
                        <div className="text-[#525252] mt-1">
                          Envío: {cr.status} · Lead: {cr.lead_status}
                          {cr.button_clicked ? ` · Botón: "${cr.button_clicked}"` : ""}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Citas */}
              <div className="border-t border-[#E5E5E5] pt-3 space-y-2">
                <div className="text-[12px] font-semibold text-[#0A0A0A]">
                  Citas ({detail.appointments.length})
                </div>
                {detail.appointments.length === 0 ? (
                  <p className="text-[12px] text-[#525252]">Sin citas agendadas.</p>
                ) : (
                  <div className="space-y-1.5">
                    {detail.appointments.map((a) => (
                      <div
                        key={a.id}
                        className="p-2.5 border border-[#E5E5E5] rounded-[6px] bg-[#FAFAFA] text-[12px]"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-medium text-[#0A0A0A]">{a.service}</span>
                          {a.brands && <BrandBadge brand={a.brands.key} />}
                        </div>
                        <div className="text-[#525252] mt-0.5 tabular-nums">
                          {formatDateTimeColombia(a.start_at)} · {a.modality} · {a.status}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        <div className="px-5 py-3 border-t border-[#E5E5E5] bg-[#FAFAFA] flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-[13px] font-medium text-[#525252] bg-white border border-[#E5E5E5] rounded-[6px]"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={saving || loading}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium text-white bg-[#0A0A0A] rounded-[6px] disabled:opacity-50"
          >
            <Save size={16} strokeWidth={1.5} />
            <span>{saving ? "Guardando..." : "Guardar cambios"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
