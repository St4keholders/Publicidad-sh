"use client";

import { useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  Search,
  Upload,
  Plus,
  Download,
  Trash2,
  Megaphone,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { BrandBadge, StatusBadge, type BrandKey } from "@/components/ui/BrandBadge";
import type { ContactFilters, ContactListItem } from "@/lib/contacts/query";
import { formatContactFullName } from "@/lib/utils/format-colombia";
import { ImportContactsModal } from "@/components/dashboard/contactos/ImportContactsModal";
import { ContactDetailDrawer } from "@/components/dashboard/contactos/ContactDetailDrawer";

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

interface ContactsContainerProps {
  brands: BrandOption[];
  contactFields: ContactFieldItem[];
  initialItems: ContactListItem[];
  initialTotal: number;
  pageSize?: number;
  onFetchOverride?: (filters: ContactFilters) => Promise<{ items: ContactListItem[]; total: number }>;
  onBulkOverride?: (payload: Record<string, unknown>) => Promise<{ ok: boolean; affected?: number }>;
}

const LEAD_LABELS: Record<string, string> = {
  sin_respuesta: "Sin respuesta",
  respondio: "Respondió",
  interesado: "Interesado",
  cita_agendada: "Cita agendada",
  confirmo_evento: "Confirmó evento",
  no_interesado: "No interesado",
  no_contactar: "No contactar",
};

export function ContactsContainer({
  brands,
  contactFields,
  initialItems,
  initialTotal,
  pageSize = 25,
  onFetchOverride,
  onBulkOverride,
}: ContactsContainerProps) {
  const router = useRouter();

  const [items, setItems] = useState<ContactListItem[]>(initialItems);
  const [total, setTotal] = useState(initialTotal);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);

  // Filtros (§8 Fase 03)
  const [search, setSearch] = useState("");
  const [selectedBrands, setSelectedBrands] = useState<BrandKey[]>([]);
  const [phoneValid, setPhoneValid] = useState<"all" | "valid" | "invalid">("all");
  const [consentStatus, setConsentStatus] = useState<"all" | "opted_in" | "opted_out">("all");
  const [leadStatus, setLeadStatus] = useState("all");
  const [neverContacted, setNeverContacted] = useState(false);
  const [replied, setReplied] = useState(false);
  const [hasAppointment, setHasAppointment] = useState(false);
  const [city, setCity] = useState("");
  const [company, setCompany] = useState("");
  const [customFieldKey, setCustomFieldKey] = useState("");
  const [customFieldValue, setCustomFieldValue] = useState("");

  // Selección masiva (página o todos los del filtro across pages!)
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectAllFiltered, setSelectAllFiltered] = useState(false);

  // Modales / Drawer
  const [showImportModal, setShowImportModal] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [activeDrawerId, setActiveDrawerId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Crear contacto rápido
  const [newPhone, setNewPhone] = useState("");
  const [newFirstName, setNewFirstName] = useState("");
  const [newCompany, setNewCompany] = useState("");
  const [newBrandId, setNewBrandId] = useState(brands[0]?.id || "");

  const currentFilters: ContactFilters = {
    search: search || undefined,
    brandKeys: selectedBrands.length > 0 ? selectedBrands : undefined,
    phoneValid,
    consentStatus,
    leadStatus,
    neverContacted,
    replied,
    hasAppointment,
    city: city || undefined,
    company: company || undefined,
    customFieldKey: customFieldKey || undefined,
    customFieldValue: customFieldValue || undefined,
    page,
    pageSize,
  };

  const fetchContacts = useCallback(
    async (nextFilters: ContactFilters) => {
      setLoading(true);
      try {
        if (onFetchOverride) {
          const data = await onFetchOverride(nextFilters);
          setItems(data.items);
          setTotal(data.total);
          return;
        }
        const sp = new URLSearchParams();
        if (nextFilters.search) sp.set("search", nextFilters.search);
        if (nextFilters.brandKeys?.length) sp.set("brands", nextFilters.brandKeys.join(","));
        if (nextFilters.phoneValid && nextFilters.phoneValid !== "all")
          sp.set("phoneValid", nextFilters.phoneValid);
        if (nextFilters.consentStatus && nextFilters.consentStatus !== "all")
          sp.set("consentStatus", nextFilters.consentStatus);
        if (nextFilters.leadStatus && nextFilters.leadStatus !== "all")
          sp.set("leadStatus", nextFilters.leadStatus);
        if (nextFilters.neverContacted) sp.set("neverContacted", "true");
        if (nextFilters.replied) sp.set("replied", "true");
        if (nextFilters.hasAppointment) sp.set("hasAppointment", "true");
        if (nextFilters.city) sp.set("city", nextFilters.city);
        if (nextFilters.company) sp.set("company", nextFilters.company);
        if (nextFilters.customFieldKey) sp.set("customFieldKey", nextFilters.customFieldKey);
        if (nextFilters.customFieldValue) sp.set("customFieldValue", nextFilters.customFieldValue);
        sp.set("page", String(nextFilters.page || 1));
        sp.set("pageSize", String(nextFilters.pageSize || pageSize));

        const res = await fetch(`/api/contacts?${sp.toString()}`);
        if (res.ok) {
          const data = (await res.json()) as { items: ContactListItem[]; total: number };
          setItems(data.items);
          setTotal(data.total);
        }
      } finally {
        setLoading(false);
      }
    },
    [onFetchOverride, pageSize]
  );

  function applyFilters(overrides?: Partial<ContactFilters>) {
    const nextPage = overrides?.page ?? 1;
    setPage(nextPage);
    setSelectedIds([]);
    setSelectAllFiltered(false);
    void fetchContacts({ ...currentFilters, ...overrides, page: nextPage });
  }

  function toggleBrandFilter(key: BrandKey) {
    const next = selectedBrands.includes(key)
      ? selectedBrands.filter((k) => k !== key)
      : [...selectedBrands, key];
    setSelectedBrands(next);
    applyFilters({ brandKeys: next.length > 0 ? next : undefined, page: 1 });
  }

  const allOnPageSelected = items.length > 0 && items.every((i) => selectedIds.includes(i.id));
  const selectedCount = selectAllFiltered ? total : selectedIds.length;

  function toggleSelectPage() {
    if (allOnPageSelected) {
      setSelectedIds([]);
      setSelectAllFiltered(false);
    } else {
      setSelectedIds(items.map((i) => i.id));
      setSelectAllFiltered(false);
    }
  }

  function toggleRow(id: string) {
    setSelectAllFiltered(false);
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function runBulkAction(
    action: "add_brand" | "remove_brand" | "set_lead_status" | "opt_out" | "pause_bot" | "delete" | "export_csv",
    extra?: { brandId?: string; leadStatus?: string }
  ) {
    setStatusMessage(null);
    const payload = {
      action,
      selectionMode: selectAllFiltered ? "all_filtered" : "ids",
      contactIds: selectedIds,
      filters: currentFilters,
      ...extra,
    };

    if (onBulkOverride) {
      const res = await onBulkOverride(payload);
      if (res.ok) {
        setStatusMessage(`Acción aplicada sobre ${res.affected ?? selectedCount} contactos.`);
        setSelectedIds([]);
        setSelectAllFiltered(false);
      }
      return;
    }

    const res = await fetch("/api/contacts/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (action === "export_csv" && res.ok) {
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "contactos-stakeholders.csv";
      a.click();
      URL.revokeObjectURL(url);
      return;
    }

    const data = (await res.json()) as { ok?: boolean; affected?: number; error?: string };
    if (!res.ok || !data.ok) {
      setStatusMessage(data.error || "No se pudo completar la acción masiva.");
      return;
    }

    setStatusMessage(`Acción aplicada sobre ${data.affected ?? selectedCount} contactos.`);
    setSelectedIds([]);
    setSelectAllFiltered(false);
    setShowDeleteConfirm(false);
    void fetchContacts(currentFilters);
  }

  function handleCreateCampaignFromSelection() {
    const params = new URLSearchParams({ new: "1" });
    if (selectAllFiltered) {
      params.set("audienceMode", "filter");
      if (selectedBrands.length === 1) params.set("brand", selectedBrands[0]);
      params.set("filterJson", JSON.stringify(currentFilters));
    } else {
      params.set("audienceMode", "ids");
      params.set("contactIds", selectedIds.join(","));
    }
    router.push(`/dashboard/campanas?${params.toString()}`);
  }

  async function handleCreateSingleContact(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/contacts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        phone: newPhone,
        first_name: newFirstName,
        company: newCompany,
        brand_ids: newBrandId ? [newBrandId] : [],
      }),
    });
    const data = (await res.json()) as { ok?: boolean; error?: string };
    if (!res.ok) {
      setStatusMessage(data.error || "Error creando contacto");
      return;
    }
    setShowCreateModal(false);
    setNewPhone("");
    setNewFirstName("");
    setNewCompany("");
    void fetchContacts(currentFilters);
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="flex-1 flex flex-col p-6 space-y-4">
      {/* Encabezado */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-semibold text-[#0A0A0A]">Contactos</h1>
          <p className="text-[13px] text-[#525252] tabular-nums">
            {total} contactos en la base de datos
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="inline-flex items-center gap-1.5 h-9 px-3 text-[13px] font-medium text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded-[6px] hover:bg-[#FAFAFA]"
          >
            <Plus size={16} strokeWidth={1.5} />
            <span>Nuevo contacto</span>
          </button>
          <button
            type="button"
            onClick={() => setShowImportModal(true)}
            className="inline-flex items-center gap-1.5 h-9 px-3 text-[13px] font-medium text-white bg-[#0A0A0A] rounded-[6px] hover:bg-[#0A0A0A]/90"
          >
            <Upload size={16} strokeWidth={1.5} />
            <span>Importar CSV / XLSX</span>
          </button>
        </div>
      </div>

      {/* Filtros */}
      <div className="p-4 border border-[#E5E5E5] rounded-[6px] bg-[#FAFAFA] space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search
              size={16}
              strokeWidth={1.5}
              className="absolute left-2.5 top-2.5 text-[#A3A3A3]"
            />
            <input
              type="text"
              placeholder="Buscar por nombre, teléfono, empresa, correo o ciudad..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && applyFilters()}
              className="w-full h-9 pl-8 pr-3 text-[13px] bg-white border border-[#E5E5E5] rounded-[6px] focus:outline-none focus:border-[#0A0A0A]"
            />
          </div>

          {/* Etiquetas de marca (múltiple) */}
          <div className="flex items-center gap-1.5">
            {brands.map((b) => {
              const active = selectedBrands.includes(b.key);
              return (
                <button
                  key={b.key}
                  type="button"
                  onClick={() => toggleBrandFilter(b.key)}
                  aria-pressed={active}
                  className={`h-9 px-2.5 text-[12px] font-medium rounded-[6px] border ${
                    active
                      ? "bg-[#0A0A0A] text-white border-[#0A0A0A]"
                      : "bg-white text-[#525252] border-[#E5E5E5] hover:border-[#0A0A0A]"
                  }`}
                >
                  {b.name}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => applyFilters()}
            className="h-9 px-3 text-[13px] font-medium text-white bg-[#0A0A0A] rounded-[6px]"
          >
            Aplicar filtros
          </button>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-6 gap-2">
          <select
            aria-label="Filtrar por teléfono válido"
            value={phoneValid}
            onChange={(e) => {
              const val = e.target.value as "all" | "valid" | "invalid";
              setPhoneValid(val);
              applyFilters({ phoneValid: val });
            }}
            className="h-8 px-2 text-[12px] bg-white border border-[#E5E5E5] rounded-[6px]"
          >
            <option value="all">Teléfono: todos</option>
            <option value="valid">Solo válidos</option>
            <option value="invalid">Inválidos / fijos</option>
          </select>

          <select
            aria-label="Filtrar por consentimiento"
            value={consentStatus}
            onChange={(e) => {
              const val = e.target.value as "all" | "opted_in" | "opted_out";
              setConsentStatus(val);
              applyFilters({ consentStatus: val });
            }}
            className="h-8 px-2 text-[12px] bg-white border border-[#E5E5E5] rounded-[6px]"
          >
            <option value="all">Consentimiento: todos</option>
            <option value="opted_in">Autorizados</option>
            <option value="opted_out">Dados de baja</option>
          </select>

          <select
            aria-label="Filtrar por estado del lead"
            value={leadStatus}
            onChange={(e) => {
              setLeadStatus(e.target.value);
              applyFilters({ leadStatus: e.target.value });
            }}
            className="h-8 px-2 text-[12px] bg-white border border-[#E5E5E5] rounded-[6px]"
          >
            <option value="all">Lead: todos</option>
            {Object.entries(LEAD_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>

          <input
            type="text"
            placeholder="Ciudad"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="h-8 px-2.5 text-[12px] bg-white border border-[#E5E5E5] rounded-[6px]"
          />

          <input
            type="text"
            placeholder="Empresa o colegio"
            value={company}
            onChange={(e) => setCompany(e.target.value)}
            className="h-8 px-2.5 text-[12px] bg-white border border-[#E5E5E5] rounded-[6px]"
          />

          <div className="flex gap-1">
            <select
              aria-label="Campo personalizado"
              value={customFieldKey}
              onChange={(e) => setCustomFieldKey(e.target.value)}
              className="w-1/2 h-8 px-1.5 text-[12px] bg-white border border-[#E5E5E5] rounded-[6px]"
            >
              <option value="">Campo...</option>
              {contactFields.map((cf) => (
                <option key={cf.key} value={cf.key}>
                  {cf.label}
                </option>
              ))}
            </select>
            <input
              type="text"
              placeholder="Valor"
              value={customFieldValue}
              onChange={(e) => setCustomFieldValue(e.target.value)}
              className="w-1/2 h-8 px-2 text-[12px] bg-white border border-[#E5E5E5] rounded-[6px]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-[12px] text-[#525252]">
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={neverContacted}
              onChange={(e) => {
                setNeverContacted(e.target.checked);
                applyFilters({ neverContacted: e.target.checked });
              }}
              className="accent-[#0A0A0A]"
            />
            <span>Nunca contactado</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={replied}
              onChange={(e) => {
                setReplied(e.target.checked);
                applyFilters({ replied: e.target.checked });
              }}
              className="accent-[#0A0A0A]"
            />
            <span>Respondió</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={hasAppointment}
              onChange={(e) => {
                setHasAppointment(e.target.checked);
                applyFilters({ hasAppointment: e.target.checked });
              }}
              className="accent-[#0A0A0A]"
            />
            <span>Con cita</span>
          </label>
        </div>
      </div>

      {statusMessage && (
        <div className="px-3 py-2 rounded-[6px] bg-[#FAFAFA] border border-[#E5E5E5] text-[13px] text-[#0A0A0A]">
          {statusMessage}
        </div>
      )}

      {/* Barra de acciones masivas */}
      {selectedCount > 0 && (
        <div className="p-3 border border-[#0A0A0A] rounded-[6px] bg-[#FAFAFA] space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[13px] font-medium text-[#0A0A0A] tabular-nums">
              {selectAllFiltered
                ? `Todos los ${total} contactos de este filtro están seleccionados.`
                : `${selectedIds.length} seleccionados en esta página.`}
              {!selectAllFiltered && allOnPageSelected && total > items.length && (
                <button
                  type="button"
                  onClick={() => setSelectAllFiltered(true)}
                  className="ml-2 underline text-[#0A0A0A] font-semibold"
                >
                  Seleccionar los {total} contactos de este filtro
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleCreateCampaignFromSelection}
                className="inline-flex items-center gap-1 h-8 px-2.5 text-[12px] font-medium text-white bg-[#0A0A0A] rounded-[6px]"
              >
                <Megaphone size={16} strokeWidth={1.5} />
                <span>Crear campaña con esta selección</span>
              </button>

              <select
                aria-label="Agregar etiqueta masiva"
                defaultValue=""
                onChange={(e) => {
                  if (e.target.value) {
                    void runBulkAction("add_brand", { brandId: e.target.value });
                    e.target.value = "";
                  }
                }}
                className="h-8 px-2 text-[12px] bg-white border border-[#E5E5E5] rounded-[6px]"
              >
                <option value="">+ Etiqueta...</option>
                {brands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Quitar etiqueta masiva"
                defaultValue=""
                onChange={(e) => {
                  if (e.target.value) {
                    void runBulkAction("remove_brand", { brandId: e.target.value });
                    e.target.value = "";
                  }
                }}
                className="h-8 px-2 text-[12px] bg-white border border-[#E5E5E5] rounded-[6px]"
              >
                <option value="">- Etiqueta...</option>
                {brands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Cambiar estado del lead masivo"
                defaultValue=""
                onChange={(e) => {
                  if (e.target.value) {
                    void runBulkAction("set_lead_status", { leadStatus: e.target.value });
                    e.target.value = "";
                  }
                }}
                className="h-8 px-2 text-[12px] bg-white border border-[#E5E5E5] rounded-[6px]"
              >
                <option value="">Estado lead...</option>
                {Object.entries(LEAD_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => void runBulkAction("opt_out")}
                className="h-8 px-2.5 text-[12px] font-medium text-[#525252] bg-white border border-[#E5E5E5] rounded-[6px] hover:text-[#0A0A0A]"
              >
                Dar de baja
              </button>

              <button
                type="button"
                onClick={() => void runBulkAction("pause_bot")}
                className="h-8 px-2.5 text-[12px] font-medium text-[#525252] bg-white border border-[#E5E5E5] rounded-[6px] hover:text-[#0A0A0A]"
              >
                Pausar bot
              </button>

              <button
                type="button"
                onClick={() => void runBulkAction("export_csv")}
                className="inline-flex items-center gap-1 h-8 px-2.5 text-[12px] font-medium text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded-[6px]"
              >
                <Download size={16} strokeWidth={1.5} />
                <span>Exportar CSV</span>
              </button>

              <button
                type="button"
                onClick={() => setShowDeleteConfirm(true)}
                className="inline-flex items-center gap-1 h-8 px-2.5 text-[12px] font-medium text-[#B91C1C] bg-white border border-[#B91C1C]/20 rounded-[6px]"
              >
                <Trash2 size={16} strokeWidth={1.5} />
                <span>Eliminar</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tabla densa */}
      <div className="border border-[#E5E5E5] rounded-[6px] bg-white overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead className="bg-[#FAFAFA] border-b border-[#E5E5E5] text-[12px] font-medium text-[#525252]">
            <tr>
              <th className="py-2.5 px-3 w-8">
                <input
                  type="checkbox"
                  aria-label="Seleccionar todos en esta página"
                  checked={allOnPageSelected}
                  onChange={toggleSelectPage}
                  className="accent-[#0A0A0A]"
                />
              </th>
              <th className="py-2.5 px-3">Contacto</th>
              <th className="py-2.5 px-3">Teléfono / ID</th>
              <th className="py-2.5 px-3">Etiquetas</th>
              <th className="py-2.5 px-3">Empresa / Ciudad</th>
              <th className="py-2.5 px-3">Lead</th>
              <th className="py-2.5 px-3">Estado</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E5E5E5] text-[13px]">
            {loading ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-[#525252]">
                  Cargando contactos...
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-[#525252]">
                  No hay contactos que coincidan con los filtros actuales.
                </td>
              </tr>
            ) : (
              items.map((c) => {
                const checked = selectAllFiltered || selectedIds.includes(c.id);
                return (
                  <tr
                    key={c.id}
                    className="hover:bg-[#FAFAFA] transition-colors cursor-pointer"
                    onClick={() => setActiveDrawerId(c.id)}
                  >
                    <td
                      className="py-2 px-3"
                      onClick={(e) => {
                        e.stopPropagation();
                      }}
                    >
                      <input
                        type="checkbox"
                        aria-label={`Seleccionar ${formatContactFullName(c)}`}
                        checked={checked}
                        onChange={() => toggleRow(c.id)}
                        className="accent-[#0A0A0A]"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <div className="font-medium text-[#0A0A0A]">{formatContactFullName(c)}</div>
                      {c.email && <div className="text-[12px] text-[#525252]">{c.email}</div>}
                    </td>
                    <td className="py-2 px-3 tabular-nums text-[#525252]">
                      {c.phone || c.wa_id || c.bsuid || "—"}
                    </td>
                    <td className="py-2 px-3">
                      <div className="flex flex-wrap gap-1">
                        {c.brands.map((bk) => (
                          <BrandBadge key={bk} brand={bk} />
                        ))}
                      </div>
                    </td>
                    <td className="py-2 px-3 text-[#525252]">
                      <div>{c.company || "—"}</div>
                      {c.city && <div className="text-[12px] text-[#A3A3A3]">{c.city}</div>}
                    </td>
                    <td className="py-2 px-3">
                      <StatusBadge
                        tone={
                          c.lead_status === "cita_agendada" || c.lead_status === "confirmo_evento"
                            ? "green"
                            : c.lead_status === "no_contactar"
                              ? "red"
                              : c.lead_status === "interesado"
                                ? "amber"
                                : "neutral"
                        }
                      >
                        {LEAD_LABELS[c.lead_status] || c.lead_status}
                      </StatusBadge>
                    </td>
                    <td className="py-2 px-3">
                      {c.consent_status === "opted_out" ? (
                        <StatusBadge tone="red">Baja</StatusBadge>
                      ) : !c.phone_valid ? (
                        <StatusBadge tone="amber">
                          {c.phone_type === "landline" ? "Fijo" : "Inválido"}
                        </StatusBadge>
                      ) : (
                        <StatusBadge tone="green">Válido</StatusBadge>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Paginación del lado del servidor */}
      <div className="flex items-center justify-between text-[12px] text-[#525252]">
        <span className="tabular-nums">
          Página {page} de {totalPages} · Total {total}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={page <= 1 || loading}
            onClick={() => applyFilters({ page: page - 1 })}
            className="inline-flex items-center gap-1 h-8 px-2.5 bg-white border border-[#E5E5E5] rounded-[6px] text-[#0A0A0A] disabled:opacity-40"
          >
            <ChevronLeft size={16} strokeWidth={1.5} />
            <span>Anterior</span>
          </button>
          <button
            type="button"
            disabled={page >= totalPages || loading}
            onClick={() => applyFilters({ page: page + 1 })}
            className="inline-flex items-center gap-1 h-8 px-2.5 bg-white border border-[#E5E5E5] rounded-[6px] text-[#0A0A0A] disabled:opacity-40"
          >
            <span>Siguiente</span>
            <ChevronRight size={16} strokeWidth={1.5} />
          </button>
        </div>
      </div>

      {showImportModal && (
        <ImportContactsModal
          brands={brands}
          contactFields={contactFields}
          onClose={() => setShowImportModal(false)}
          onSuccess={() => void fetchContacts({ ...currentFilters, page: 1 })}
        />
      )}

      {activeDrawerId && (
        <ContactDetailDrawer
          contactId={activeDrawerId}
          brands={brands}
          contactFields={contactFields}
          onClose={() => setActiveDrawerId(null)}
          onSaved={() => void fetchContacts(currentFilters)}
        />
      )}

      {showCreateModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
        >
          <form
            onSubmit={handleCreateSingleContact}
            className="w-full max-w-md p-5 bg-white border border-[#E5E5E5] rounded-[6px] shadow-sm space-y-3"
          >
            <h3 className="text-[14px] font-semibold text-[#0A0A0A]">Nuevo contacto</h3>
            <div>
              <label className="block text-[12px] text-[#525252] mb-1">Teléfono celular</label>
              <input
                type="text"
                required
                placeholder="3001234567"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                className="w-full h-9 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px]"
              />
            </div>
            <div>
              <label className="block text-[12px] text-[#525252] mb-1">Nombre</label>
              <input
                type="text"
                value={newFirstName}
                onChange={(e) => setNewFirstName(e.target.value)}
                className="w-full h-9 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px]"
              />
            </div>
            <div>
              <label className="block text-[12px] text-[#525252] mb-1">Empresa o colegio</label>
              <input
                type="text"
                value={newCompany}
                onChange={(e) => setNewCompany(e.target.value)}
                className="w-full h-9 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px]"
              />
            </div>
            <div>
              <label className="block text-[12px] text-[#525252] mb-1">Etiqueta inicial</label>
              <select
                value={newBrandId}
                onChange={(e) => setNewBrandId(e.target.value)}
                className="w-full h-9 px-3 text-[13px] bg-white border border-[#E5E5E5] rounded-[6px]"
              >
                {brands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="px-3 py-1.5 text-[13px] border border-[#E5E5E5] rounded-[6px]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-3 py-1.5 text-[13px] font-medium text-white bg-[#0A0A0A] rounded-[6px]"
              >
                Guardar
              </button>
            </div>
          </form>
        </div>
      )}

      {showDeleteConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
        >
          <div className="w-full max-w-sm p-5 bg-white border border-[#E5E5E5] rounded-[6px] shadow-sm space-y-3">
            <h3 className="text-[14px] font-semibold text-[#0A0A0A]">
              ¿Eliminar {selectedCount} contactos?
            </h3>
            <p className="text-[13px] text-[#525252]">
              Esta acción elimina los contactos seleccionados y sus historiales asociados. No se
              puede deshacer.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(false)}
                className="px-3 py-1.5 text-[13px] border border-[#E5E5E5] rounded-[6px]"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void runBulkAction("delete")}
                className="px-3 py-1.5 text-[13px] font-medium text-white bg-[#B91C1C] rounded-[6px]"
              >
                Confirmar eliminación
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
