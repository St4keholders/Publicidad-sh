"use client";

import { useMemo, useState } from "react";
import { Upload, X, CheckCircle2, AlertTriangle } from "lucide-react";
import {
  CONSENT_SOURCES,
  type ColumnMapping,
  type ImportPreviewSummary,
} from "@/lib/contacts/import";
import { createContactFieldAction } from "@/app/dashboard/contactos/actions";
import type { BrandKey } from "@/components/ui/BrandBadge";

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

/** Campos fijos de un contacto a los que se puede llevar una columna del archivo. */
const STANDARD_TARGETS = [
  { value: "phone", label: "Celular / WhatsApp" },
  { value: "first_name", label: "Nombre" },
  { value: "last_name", label: "Apellido" },
  { value: "full_name", label: "Nombre completo" },
  { value: "company", label: "Empresa o colegio" },
  { value: "role", label: "Cargo" },
  { value: "city", label: "Ciudad" },
  { value: "email", label: "Correo" },
  { value: "notes", label: "Notas" },
] as const;
type StandardTarget = (typeof STANDARD_TARGETS)[number]["value"];
const NEW_FIELD = "__nuevo__";

const STATUS_LABELS: Record<string, string> = {
  valid: "Se importa",
  duplicate_in_file: "Repetido en el archivo",
  landline: "Teléfono fijo (sin WhatsApp)",
  invalid: "Teléfono inválido",
};

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");

/** Columna → destino ("" = no importar, "phone", "custom:clave"…). */
export function targetsFromMapping(
  headers: string[],
  mapping: ColumnMapping,
  fields: Array<{ key: string; label: string }>
): Record<string, string> {
  const targets: Record<string, string> = Object.fromEntries(headers.map((h) => [h, ""]));
  for (const t of STANDARD_TARGETS) {
    const col = mapping[t.value];
    if (col && col in targets && !targets[col]) targets[col] = t.value;
  }
  for (const [key, col] of Object.entries(mapping.custom || {})) {
    if (col && col in targets && !targets[col]) targets[col] = `custom:${key}`;
  }
  // Columnas que se llaman igual que un campo personalizado (ej. "segmento" o "Sector").
  for (const h of headers) {
    if (targets[h]) continue;
    const f = fields.find((x) => norm(x.key) === norm(h) || norm(x.label) === norm(h));
    if (f && !Object.values(targets).includes(`custom:${f.key}`)) targets[h] = `custom:${f.key}`;
  }
  return targets;
}

export function mappingFromTargets(targets: Record<string, string>): ColumnMapping {
  const mapping: ColumnMapping = { phone: "", custom: {} };
  for (const [col, target] of Object.entries(targets)) {
    if (!target) continue;
    if (target.startsWith("custom:")) mapping.custom![target.slice(7)] = col;
    else mapping[target as StandardTarget] = col;
  }
  return mapping;
}

interface ImportContactsModalProps {
  brands: BrandOption[];
  contactFields: ContactFieldItem[];
  onClose: () => void;
  onSuccess: () => void;
}

export function ImportContactsModal({
  brands,
  contactFields: initialFields,
  onClose,
  onSuccess,
}: ImportContactsModalProps) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [fileName, setFileName] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Array<Record<string, string>>>([]);
  const [targets, setTargets] = useState<Record<string, string>>({});
  const mapping = useMemo(() => mappingFromTargets(targets), [targets]);
  const [fields, setFields] = useState<ContactFieldItem[]>(initialFields);
  const [creatingField, setCreatingField] = useState<string | null>(null);
  // Campos personalizados que no repiten un campo fijo (ej. "Cargo").
  const customOptions = fields.filter((f) => !STANDARD_TARGETS.some((t) => norm(t.label) === norm(f.label)));

  // Marca y consentimiento (Paso 3 - obligatorio §6.1)
  const [brandId, setBrandId] = useState(brands[0]?.id || "");
  const [consentSource, setConsentSource] = useState<string>("");
  const [consentObtainedBy, setConsentObtainedBy] = useState("");
  const [consentPeriod, setConsentPeriod] = useState("");
  const [consentConfirmed, setConsentConfirmed] = useState(false);

  // Vista previa (Paso 4)
  const [preview, setPreview] = useState<ImportPreviewSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setLoading(true);
    try {
      const fd = new FormData();
      fd.set("file", file);
      const res = await fetch("/api/contacts/import", { method: "POST", body: fd });
      const data = (await res.json()) as {
        ok?: boolean;
        fileName?: string;
        headers?: string[];
        rows?: Array<Record<string, string>>;
        suggestedMapping?: ColumnMapping;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setError(data.error || "Error leyendo el archivo.");
        return;
      }
      setFileName(data.fileName || file.name);
      setHeaders(data.headers || []);
      setRows(data.rows || []);
      setTargets(targetsFromMapping(data.headers || [], data.suggestedMapping || { phone: "", custom: {} }, fields));
      setStep(2);
    } finally {
      setLoading(false);
    }
  }

  /** Asigna un destino a una columna; un campo fijo solo puede venir de una columna. */
  async function handleTarget(column: string, value: string) {
    setError(null);
    let target = value;
    if (value === NEW_FIELD) {
      setCreatingField(column);
      try {
        const res = await createContactFieldAction({ label: column, type: "text" });
        setFields((prev) => (prev.some((f) => f.key === res.field.key) ? prev : [...prev, res.field]));
        target = `custom:${res.field.key}`;
      } catch (err) {
        setError(err instanceof Error ? err.message : "No se pudo crear el campo.");
        return;
      } finally {
        setCreatingField(null);
      }
    }
    setTargets((prev) => {
      const next = { ...prev };
      if (target) for (const k of Object.keys(next)) if (next[k] === target) next[k] = "";
      next[column] = target;
      return next;
    });
  }

  const samples = useMemo(() => {
    const out: Record<string, string> = {};
    for (const h of headers) {
      out[h] = rows
        .map((r) => (r[h] || "").trim())
        .filter((v, i, all) => v && all.indexOf(v) === i)
        .slice(0, 2)
        .map((v) => (v.length > 38 ? `${v.slice(0, 38)}…` : v))
        .join(" · ");
    }
    return out;
  }, [headers, rows]);

  async function handleLoadPreview() {
    setError(null);
    if (!brandId) {
      setError("Debes elegir una marca destino.");
      return;
    }
    if (!consentSource || !consentObtainedBy.trim() || !consentPeriod.trim() || !consentConfirmed) {
      setError(
        "Debes completar el origen del consentimiento, quién lo obtuvo, el periodo y marcar la confirmación obligatoria."
      );
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/contacts/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "preview",
          fileName,
          rows,
          mapping,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; preview?: ImportPreviewSummary; error?: string };
      if (!res.ok || !data.preview) {
        setError(data.error || "Error generando vista previa.");
        return;
      }
      setPreview(data.preview);
      setStep(4);
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmImport() {
    setError(null);
    if (!consentSource || !consentObtainedBy.trim() || !consentPeriod.trim() || !consentConfirmed) {
      setError("No se puede confirmar la importación sin el registro completo de consentimiento.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/contacts/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "confirm",
          fileName,
          brandId,
          rows,
          mapping,
          consent: {
            consent_source: consentSource,
            consent_obtained_by: consentObtainedBy.trim(),
            consent_period: consentPeriod.trim(),
            consent_confirmed: consentConfirmed,
          },
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error || "Error confirmando importación.");
        return;
      }
      onSuccess();
      onClose();
    } finally {
      setLoading(false);
    }
  }

  const canConfirmConsent =
    Boolean(brandId) &&
    Boolean(consentSource) &&
    consentObtainedBy.trim().length >= 2 &&
    consentPeriod.trim().length >= 2 &&
    consentConfirmed;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Importar contactos CSV o XLSX"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
    >
      <div className="bg-white border border-[#E5E5E5] rounded-[6px] shadow-sm w-full max-w-2xl max-h-[88vh] flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#E5E5E5] flex items-center justify-between">
          <div>
            <h3 className="text-[14px] font-semibold text-[#0A0A0A]">
              Importar contactos · Paso {step} de 4
            </h3>
            <p className="text-[12px] text-[#525252] mt-0.5">
              {step === 1 && "Sube un archivo CSV o XLSX."}
              {step === 2 && "Dinos qué es cada columna de tu archivo. Lo que dejes en “No importar” se ignora."}
              {step === 3 && "Elige la marca y de dónde salieron estos contactos."}
              {step === 4 && "Revisa cuántos se importan y confirma."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar importación"
            className="p-1.5 text-[#525252] hover:text-[#0A0A0A] border border-[#E5E5E5] rounded-[6px]"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 flex-1 overflow-y-auto space-y-4">
          {error && (
            <div
              role="alert"
              className="p-3 rounded-[6px] bg-[#B91C1C]/5 border border-[#B91C1C]/20 text-[13px] text-[#B91C1C]"
            >
              {error}
            </div>
          )}

          {step === 1 && (
            <label className="flex flex-col items-center justify-center gap-2 p-10 border border-dashed border-[#E5E5E5] rounded-[6px] bg-[#FAFAFA] hover:border-[#0A0A0A] cursor-pointer text-center">
              <Upload size={20} strokeWidth={1.5} className="text-[#525252]" />
              <span className="text-[13px] font-medium text-[#0A0A0A]">
                {loading ? "Leyendo archivo..." : "Seleccionar archivo CSV o XLSX"}
              </span>
              <span className="text-[12px] text-[#525252]">
                Los números colombianos se normalizan automáticamente a +57 y se filtran los fijos (60X).
              </span>
              <input
                type="file"
                accept=".csv,.xlsx,.xls"
                onChange={handleFileSelect}
                className="hidden"
              />
            </label>
          )}

          {step === 2 && (
            <div className="space-y-3">
              <div className="text-[12px] text-[#525252] bg-[#FAFAFA] px-3 py-2 rounded-[6px] border border-[#E5E5E5]">
                Archivo: <strong className="text-[#0A0A0A]">{fileName}</strong> ·{" "}
                <span className="tabular-nums">{rows.length}</span> filas
              </div>

              {!mapping.phone && (
                <div className="flex items-center gap-2 p-2.5 rounded-[6px] bg-[#B45309]/5 border border-[#B45309]/20 text-[12px] text-[#B45309]">
                  <AlertTriangle size={14} strokeWidth={1.5} />
                  Elige cuál columna tiene el celular o WhatsApp. Sin eso no se puede importar.
                </div>
              )}

              <div className="border border-[#E5E5E5] rounded-[6px] overflow-hidden" data-testid="import-columns">
                <table className="w-full text-left text-[13px]">
                  <thead className="bg-[#FAFAFA] border-b border-[#E5E5E5] text-[12px] text-[#525252]">
                    <tr>
                      <th className="py-2 px-3 font-medium">Columna de tu archivo</th>
                      <th className="py-2 px-3 font-medium">Ejemplo</th>
                      <th className="py-2 px-3 font-medium w-[220px]">Guardar como</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E5E5]">
                    {headers.map((h) => (
                      <tr key={h} className={targets[h] ? "" : "text-[#A3A3A3]"}>
                        <td className="py-2 px-3 font-medium">{h}</td>
                        <td className="py-2 px-3 text-[12px] max-w-[220px] truncate" title={samples[h]}>
                          {samples[h] || "(vacía)"}
                        </td>
                        <td className="py-1.5 px-3">
                          <select
                            aria-label={`Guardar columna ${h} como`}
                            value={targets[h] || ""}
                            disabled={creatingField === h}
                            onChange={(e) => handleTarget(h, e.target.value)}
                            className={`w-full h-8 px-2 text-[13px] bg-white border rounded-[6px] ${
                              targets[h] ? "border-[#0A0A0A] text-[#0A0A0A]" : "border-[#E5E5E5] text-[#737373]"
                            }`}
                          >
                            <option value="">No importar</option>
                            <optgroup label="Datos del contacto">
                              {STANDARD_TARGETS.map((t) => (
                                <option key={t.value} value={t.value}>
                                  {t.label}
                                </option>
                              ))}
                            </optgroup>
                            {customOptions.length > 0 && (
                              <optgroup label="Campos personalizados">
                                {customOptions.map((f) => (
                                  <option key={f.key} value={`custom:${f.key}`}>
                                    {f.label}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                            <option value={NEW_FIELD}>+ Crear campo “{h}”</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-[12px] text-[#737373]">
                Los celulares se pasan a formato +57 y los fijos se descartan solos. Usa “Crear campo” para guardar
                datos extra (ej. sector) y luego filtrar por ellos en campañas.
              </p>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div>
                <label className="block text-[12px] font-medium text-[#525252] mb-1.5">
                  Marca
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {brands.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setBrandId(b.id)}
                      className={`py-2 px-3 text-[13px] font-medium rounded-[6px] border ${
                        brandId === b.id
                          ? "border-[#0A0A0A] bg-[#0A0A0A] text-white"
                          : "border-[#E5E5E5] bg-white text-[#525252]"
                      }`}
                    >
                      {b.name}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label
                  htmlFor="consent_source"
                  className="block text-[12px] font-medium text-[#525252] mb-1"
                >
                  ¿De dónde salieron estos contactos? (obligatorio)
                </label>
                <select
                  id="consent_source"
                  value={consentSource}
                  onChange={(e) => setConsentSource(e.target.value)}
                  className="w-full h-9 px-3 text-[13px] bg-white border border-[#E5E5E5] rounded-[6px]"
                >
                  <option value="">Seleccionar origen...</option>
                  {CONSENT_SOURCES.map((src) => (
                    <option key={src.value} value={src.value}>
                      {src.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="consent_obtained_by"
                    className="block text-[12px] font-medium text-[#525252] mb-1"
                  >
                    Quién obtuvo el consentimiento
                  </label>
                  <input
                    id="consent_obtained_by"
                    type="text"
                    placeholder="Ej. Equipo comercial / Juan"
                    value={consentObtainedBy}
                    onChange={(e) => setConsentObtainedBy(e.target.value)}
                    className="w-full h-9 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="consent_period"
                    className="block text-[12px] font-medium text-[#525252] mb-1"
                  >
                    Fecha o periodo aproximado
                  </label>
                  <input
                    id="consent_period"
                    type="text"
                    placeholder="Ej. Septiembre - Octubre 2026"
                    value={consentPeriod}
                    onChange={(e) => setConsentPeriod(e.target.value)}
                    className="w-full h-9 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px]"
                  />
                </div>
              </div>

              <label className="flex items-start gap-2.5 p-3 bg-[#FAFAFA] border border-[#E5E5E5] rounded-[6px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={consentConfirmed}
                  onChange={(e) => setConsentConfirmed(e.target.checked)}
                  className="mt-0.5 accent-[#0A0A0A]"
                />
                <span className="text-[13px] text-[#0A0A0A]">
                  Estas personas autorizaron que las contactemos por WhatsApp.
                </span>
              </label>
            </div>
          )}

          {step === 4 && preview && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="p-3 border border-[#E5E5E5] rounded-[6px] bg-white">
                  <div className="text-[12px] text-[#525252]">Se importan</div>
                  <div className="text-[20px] font-semibold text-[#15803D] tabular-nums">
                    {preview.valid}
                  </div>
                </div>
                <div className="p-3 border border-[#E5E5E5] rounded-[6px] bg-white">
                  <div className="text-[12px] text-[#525252]">Repetidos</div>
                  <div className="text-[20px] font-semibold text-[#B45309] tabular-nums">
                    {preview.duplicatesInFile}
                  </div>
                </div>
                <div className="p-3 border border-[#E5E5E5] rounded-[6px] bg-white">
                  <div className="text-[12px] text-[#525252]">Teléfonos fijos</div>
                  <div className="text-[20px] font-semibold text-[#B45309] tabular-nums">
                    {preview.landlines}
                  </div>
                </div>
                <div className="p-3 border border-[#E5E5E5] rounded-[6px] bg-white">
                  <div className="text-[12px] text-[#525252]">Inválidos</div>
                  <div className="text-[20px] font-semibold text-[#B91C1C] tabular-nums">
                    {preview.invalid}
                  </div>
                </div>
              </div>

              <div className="text-[12px] text-[#525252]">
                Si un celular ya existe en la base no se duplica: se completan sus datos y se le agrega la
                marca elegida.
              </div>

              <div className="border border-[#E5E5E5] rounded-[6px] overflow-hidden max-h-56 overflow-y-auto">
                <table className="w-full text-left text-[12px]">
                  <thead className="bg-[#FAFAFA] border-b border-[#E5E5E5] text-[#525252]">
                    <tr>
                      <th className="py-2 px-3">Fila</th>
                      <th className="py-2 px-3">Teléfono</th>
                      <th className="py-2 px-3">Queda como</th>
                      <th className="py-2 px-3">Nombre / empresa</th>
                      <th className="py-2 px-3">Estado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E5E5]">
                    {preview.rows.slice(0, 50).map((r) => (
                      <tr key={r.rowIndex}>
                        <td className="py-1.5 px-3 tabular-nums text-[#525252]">{r.rowIndex}</td>
                        <td className="py-1.5 px-3 tabular-nums">{r.rawPhone || "—"}</td>
                        <td className="py-1.5 px-3 tabular-nums">{r.normalizedPhone || "—"}</td>
                        <td className="py-1.5 px-3">
                          {[r.first_name, r.last_name].filter(Boolean).join(" ") || r.company || "—"}
                        </td>
                        <td className={`py-1.5 px-3 ${r.status === "valid" ? "text-[#15803D]" : "text-[#B45309]"}`}>
                          {STATUS_LABELS[r.status] || r.status}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[#E5E5E5] bg-[#FAFAFA] flex items-center justify-between">
          <div>
            {step > 1 && (
              <button
                type="button"
                onClick={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4) : s))}
                className="px-3 py-1.5 text-[13px] font-medium text-[#525252] bg-white border border-[#E5E5E5] rounded-[6px]"
              >
                Atrás
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-[13px] font-medium text-[#525252] bg-white border border-[#E5E5E5] rounded-[6px]"
            >
              Cancelar
            </button>
            {step === 2 && (
              <button
                type="button"
                disabled={!mapping.phone}
                onClick={() => setStep(3)}
                className="px-3 py-1.5 text-[13px] font-medium text-white bg-[#0A0A0A] rounded-[6px] disabled:opacity-50"
              >
                Continuar
              </button>
            )}
            {step === 3 && (
              <button
                type="button"
                disabled={!canConfirmConsent || loading}
                onClick={handleLoadPreview}
                className="px-3 py-1.5 text-[13px] font-medium text-white bg-[#0A0A0A] rounded-[6px] disabled:opacity-50"
              >
                {loading ? "Analizando..." : "Ver vista previa"}
              </button>
            )}
            {step === 4 && (
              <button
                type="button"
                disabled={!canConfirmConsent || loading}
                onClick={handleConfirmImport}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium text-white bg-[#0A0A0A] rounded-[6px] disabled:opacity-50"
              >
                <CheckCircle2 size={16} strokeWidth={1.5} />
                <span>{loading ? "Importando..." : "Confirmar importación"}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
