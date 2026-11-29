"use client";

import { useState } from "react";
import { Upload, X, Plus, CheckCircle2 } from "lucide-react";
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
  const [mapping, setMapping] = useState<ColumnMapping>({ phone: "", custom: {} });
  const [fields, setFields] = useState<ContactFieldItem[]>(initialFields);

  // Nuevo campo personalizado inline (Paso 2)
  const [newFieldLabel, setNewFieldLabel] = useState("");
  const [newFieldType, setNewFieldType] = useState<"text" | "number" | "select" | "date">("text");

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
      setMapping(data.suggestedMapping || { phone: "", custom: {} });
      setStep(2);
    } finally {
      setLoading(false);
    }
  }

  async function handleCreateField() {
    if (!newFieldLabel.trim()) return;
    setError(null);
    try {
      const res = await createContactFieldAction({ label: newFieldLabel.trim(), type: newFieldType });
      setFields((prev) => [...prev, res.field]);
      setNewFieldLabel("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo crear el campo.");
    }
  }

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
              {step === 2 && "Mapea las columnas del archivo a los campos de Stakeholders."}
              {step === 3 && "Elige la marca destino y registra el origen del consentimiento."}
              {step === 4 && "Revisa el resumen de normalización E.164 (+57) y confirma."}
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
            <div className="space-y-4">
              <div className="text-[12px] text-[#525252] bg-[#FAFAFA] px-3 py-2 rounded-[6px] border border-[#E5E5E5]">
                Archivo: <strong className="text-[#0A0A0A]">{fileName}</strong> ·{" "}
                <span className="tabular-nums">{rows.length}</span> filas detectadas
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {(
                  [
                    { key: "phone", label: "Teléfono / Celular (obligatorio)" },
                    { key: "first_name", label: "Nombre" },
                    { key: "last_name", label: "Apellido" },
                    { key: "full_name", label: "Nombre completo (si viene en una columna)" },
                    { key: "company", label: "Empresa o colegio" },
                    { key: "role", label: "Cargo" },
                    { key: "city", label: "Ciudad" },
                    { key: "email", label: "Correo electrónico" },
                  ] as const
                ).map((field) => (
                  <div key={field.key}>
                    <label className="block text-[12px] font-medium text-[#525252] mb-1">
                      {field.label}
                    </label>
                    <select
                      value={(mapping[field.key] as string) || ""}
                      onChange={(e) =>
                        setMapping((prev) => ({ ...prev, [field.key]: e.target.value || undefined }))
                      }
                      className="w-full h-9 px-2.5 text-[13px] bg-white border border-[#E5E5E5] rounded-[6px]"
                    >
                      <option value="">No mapear</option>
                      {headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              {/* Campos personalizados */}
              <div className="border-t border-[#E5E5E5] pt-3 space-y-3">
                <div className="text-[13px] font-semibold text-[#0A0A0A]">
                  Campos personalizados
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {fields.map((cf) => (
                    <div key={cf.key}>
                      <label className="block text-[12px] font-medium text-[#525252] mb-1">
                        {cf.label}
                      </label>
                      <select
                        value={mapping.custom?.[cf.key] || ""}
                        onChange={(e) =>
                          setMapping((prev) => ({
                            ...prev,
                            custom: { ...(prev.custom || {}), [cf.key]: e.target.value },
                          }))
                        }
                        className="w-full h-9 px-2.5 text-[13px] bg-white border border-[#E5E5E5] rounded-[6px]"
                      >
                        <option value="">No mapear</option>
                        {headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>

                {/* Crear campo personalizado inline */}
                <div className="p-3 bg-[#FAFAFA] border border-[#E5E5E5] rounded-[6px] flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    placeholder="Nuevo campo (ej. Estudiantes de grado 11)"
                    value={newFieldLabel}
                    onChange={(e) => setNewFieldLabel(e.target.value)}
                    className="flex-1 min-w-[200px] h-8 px-2.5 text-[12px] bg-white border border-[#E5E5E5] rounded-[6px]"
                  />
                  <select
                    value={newFieldType}
                    onChange={(e) =>
                      setNewFieldType(e.target.value as "text" | "number" | "select" | "date")
                    }
                    className="h-8 px-2 text-[12px] bg-white border border-[#E5E5E5] rounded-[6px]"
                  >
                    <option value="text">Texto</option>
                    <option value="number">Número</option>
                    <option value="select">Lista</option>
                    <option value="date">Fecha</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleCreateField}
                    className="inline-flex items-center gap-1 h-8 px-2.5 text-[12px] font-medium bg-white border border-[#E5E5E5] rounded-[6px] hover:bg-[#FAFAFA]"
                  >
                    <Plus size={16} strokeWidth={1.5} />
                    <span>Crear campo</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div>
                <label className="block text-[12px] font-medium text-[#525252] mb-1.5">
                  Marca / etiqueta destino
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
                  Origen del consentimiento (obligatorio)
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
                  <div className="text-[12px] text-[#525252]">Válidos (móvil)</div>
                  <div className="text-[20px] font-semibold text-[#15803D] tabular-nums">
                    {preview.valid}
                  </div>
                </div>
                <div className="p-3 border border-[#E5E5E5] rounded-[6px] bg-white">
                  <div className="text-[12px] text-[#525252]">Duplicados archivo</div>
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
                Si un número válido ya existe en la base, se fusionarán sus datos y se agregará la
                etiqueta de la marca seleccionada sin duplicarlo.
              </div>

              <div className="border border-[#E5E5E5] rounded-[6px] overflow-hidden max-h-56 overflow-y-auto">
                <table className="w-full text-left text-[12px]">
                  <thead className="bg-[#FAFAFA] border-b border-[#E5E5E5] text-[#525252]">
                    <tr>
                      <th className="py-2 px-3">Fila</th>
                      <th className="py-2 px-3">Original</th>
                      <th className="py-2 px-3">Normalizado</th>
                      <th className="py-2 px-3">Nombre</th>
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
                          {[r.first_name, r.last_name].filter(Boolean).join(" ") || "—"}
                        </td>
                        <td className="py-1.5 px-3">{r.status}</td>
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
