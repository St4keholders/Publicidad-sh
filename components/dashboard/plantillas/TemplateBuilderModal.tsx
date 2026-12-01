"use client";

import { useState, useMemo } from "react";
import { X, Sparkles, Plus, Trash2, Upload, Check, AlertCircle, Send } from "lucide-react";
import {
  extractTemplateVariables,
  groupTemplateButtons,
  slugifyTemplateName,
  slugifyTemplateNameWhileTyping,
  validateTemplateForMeta,
  type TemplateButton,
  type TemplateCategory,
  type TemplateHeader,
  type TemplateType,
  type TemplateVariable,
} from "@/lib/templates/meta-builder";
import { TemplatePhonePreview } from "@/components/dashboard/plantillas/TemplatePhonePreview";
import type { BrandKey } from "@/components/ui/BrandBadge";

export interface TemplateRecord {
  id: string;
  brand_id: string;
  name: string;
  language: string;
  category: TemplateCategory;
  type: TemplateType;
  status: "draft" | "PENDING" | "APPROVED" | "REJECTED" | "PAUSED" | "DISABLED";
  quality: "GREEN" | "YELLOW" | "RED" | "UNKNOWN";
  header: TemplateHeader;
  body: string;
  footer: string | null;
  buttons: TemplateButton[];
  variables: TemplateVariable[];
  meta_template_id: string | null;
  rejected_reason: string | null;
  submitted_at: string | null;
  synced_at: string | null;
  created_at: string;
  brands?: { id: string; key: BrandKey; name: string } | null;
}

interface BrandOption {
  id: string;
  key: BrandKey;
  name: string;
}

interface ContactFieldOption {
  key: string;
  label: string;
}

interface TemplateBuilderModalProps {
  brands: BrandOption[];
  contactFields: ContactFieldOption[];
  initialTemplate?: TemplateRecord | null;
  onClose: () => void;
  onSaved: (tpl: TemplateRecord) => void;
}

export function TemplateBuilderModal({
  brands,
  contactFields,
  initialTemplate,
  onClose,
  onSaved,
}: TemplateBuilderModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(initialTemplate ? 2 : 1);
  const [templateId, setTemplateId] = useState<string | null>(initialTemplate?.id || null);

  // Paso 1 · Tipo
  const [brandId, setBrandId] = useState(initialTemplate?.brand_id || brands[0]?.id || "");
  const [category, setCategory] = useState<TemplateCategory>(
    initialTemplate?.category || "MARKETING"
  );
  const [type, setType] = useState<TemplateType>(initialTemplate?.type || "standard");

  // Paso 2 · Contenido
  const [name, setName] = useState(initialTemplate?.name || "");
  const [header, setHeader] = useState<TemplateHeader>(
    initialTemplate?.header || { type: "none" }
  );
  const [body, setBody] = useState(initialTemplate?.body || "");
  const [footer, setFooter] = useState(initialTemplate?.footer || "");
  const [buttons, setButtons] = useState<TemplateButton[]>(
    initialTemplate?.buttons || [
      { type: "QUICK_REPLY", text: "Quiero agendar" },
      { type: "QUICK_REPLY", text: "No me interesa" },
    ]
  );
  const [variables, setVariables] = useState<TemplateVariable[]>(
    initialTemplate?.variables || []
  );

  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const selectedBrand = brands.find((b) => b.id === brandId) || brands[0];

  // Sincronizar variables detectadas en encabezado y cuerpo
  const detectedVarNames = useMemo(() => {
    const hVars = header.type === "text" ? extractTemplateVariables(header.text || "") : [];
    const bVars = extractTemplateVariables(body);
    return Array.from(new Set([...hVars, ...bVars]));
  }, [header, body]);

  const effectiveVariables: TemplateVariable[] = useMemo(() => {
    const existingMap = new Map(variables.map((v) => [v.name.toLowerCase(), v]));
    return detectedVarNames.map((vn) => {
      const ex = existingMap.get(vn);
      return (
        ex || {
          name: vn,
          field:
            vn === "nombre"
              ? "first_name"
              : vn === "empresa"
                ? "company"
                : vn === "ciudad"
                  ? "city"
                  : vn === "cargo"
                    ? "role"
                    : vn,
          example: "",
        }
      );
    });
  }, [detectedVarNames, variables]);

  const checklist = useMemo(() => {
    return validateTemplateForMeta({
      brandKey: selectedBrand?.key || "mirentaya",
      name: slugifyTemplateName(name),
      language: "es",
      category,
      type,
      header,
      body,
      footer,
      buttons: groupTemplateButtons(buttons),
      variables: effectiveVariables,
    });
  }, [selectedBrand, name, category, type, header, body, footer, buttons, effectiveVariables]);

  function handleCategoryChange(nextCat: TemplateCategory) {
    setCategory(nextCat);
    if (nextCat === "MARKETING") {
      const hasOptOut = buttons.some(
        (b) => b.type === "QUICK_REPLY" && b.text.toLowerCase().trim() === "no me interesa"
      );
      if (!hasOptOut) {
        setButtons((prev) => groupTemplateButtons([...prev, { type: "QUICK_REPLY", text: "No me interesa" }]));
      }
    }
  }

  function handleTypeChange(nextType: TemplateType) {
    setType(nextType);
    if (nextType === "coupon") {
      const hasCopy = buttons.some((b) => b.type === "COPY_CODE");
      if (!hasCopy) {
        setButtons((prev) =>
          groupTemplateButtons([
            ...prev,
            { type: "COPY_CODE", text: "Copiar código", coupon_code: "PROMO2026" },
          ])
        );
      }
    } else {
      setButtons((prev) => prev.filter((b) => b.type !== "COPY_CODE"));
    }
  }

  function insertFormat(token: "*" | "_" | "~") {
    setBody((prev) => `${prev}${prev.endsWith(" ") || prev === "" ? "" : " "}${token}texto${token}`);
  }

  function insertVariableChip(varName: string, fieldKey: string, defaultExample: string) {
    setBody((prev) => `${prev}${prev.endsWith(" ") || prev === "" ? "" : " "}{{${varName}}}`);
    setVariables((prev) => {
      if (prev.some((v) => v.name === varName)) return prev;
      return [...prev, { name: varName, field: fieldKey, example: defaultExample }];
    });
  }

  function updateVariableExample(varName: string, example: string) {
    setVariables((prev) => {
      const exists = prev.some((v) => v.name === varName);
      if (exists) {
        return prev.map((v) => (v.name === varName ? { ...v, example } : v));
      }
      return [...prev, { name: varName, field: varName, example }];
    });
  }

  async function handleMediaUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy("media");
    setError(null);
    try {
      const fd = new FormData();
      fd.set("file", file);
      const res = await fetch("/api/templates/media", { method: "POST", body: fd });
      const data = (await res.json()) as {
        ok?: boolean;
        storage_path?: string;
        file_name?: string;
        mime_type?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setError(data.error || "Error subiendo archivo multimedia.");
        return;
      }
      setHeader((prev) => ({
        ...prev,
        storage_path: data.storage_path,
        file_name: data.file_name,
        mime_type: data.mime_type,
      }));
    } finally {
      setBusy(null);
      e.target.value = "";
    }
  }

  async function handleGenerateWithAI() {
    if (!selectedBrand) return;
    setBusy("ai");
    setError(null);
    try {
      const res = await fetch("/api/templates/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brandId: selectedBrand.id,
          brandKey: selectedBrand.key,
          category,
          objective: type === "coupon" ? "promoción con cupón" : "invitación comercial",
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        proposal?: {
          headerText?: string;
          body?: string;
          footer?: string;
          buttons?: TemplateButton[];
        };
      };
      if (data.proposal) {
        if (data.proposal.headerText) {
          setHeader({ type: "text", text: data.proposal.headerText.slice(0, 60) });
        }
        if (data.proposal.body) setBody(data.proposal.body);
        if (data.proposal.footer) setFooter(data.proposal.footer.slice(0, 60));
        if (data.proposal.buttons && data.proposal.buttons.length > 0) {
          setButtons(groupTemplateButtons(data.proposal.buttons));
        }
        if (!name.trim()) {
          setName(slugifyTemplateName(`${selectedBrand.key}_campana_${Date.now().toString().slice(-4)}`));
        }
      }
    } finally {
      setBusy(null);
    }
  }

  async function persistDraft(): Promise<TemplateRecord | null> {
    setError(null);
    const cleanName = slugifyTemplateName(name);
    if (!cleanName) {
      setError("Ingresa un nombre válido para la plantilla.");
      return null;
    }

    const payload = {
      brand_id: brandId,
      name: cleanName,
      language: "es",
      category,
      type,
      header,
      body,
      footer: footer || null,
      buttons: groupTemplateButtons(buttons),
      variables: effectiveVariables,
    };

    const url = templateId ? `/api/templates/${templateId}` : "/api/templates";
    const method = templateId ? "PATCH" : "POST";
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as { ok?: boolean; template?: TemplateRecord; error?: string };
    if (!res.ok || !data.template) {
      setError(data.error || "Error guardando plantilla.");
      return null;
    }
    setTemplateId(data.template.id);
    setName(data.template.name);
    return data.template;
  }

  async function handleSaveDraft() {
    setBusy("save");
    try {
      const saved = await persistDraft();
      if (saved) {
        onSaved(saved);
        onClose();
      }
    } finally {
      setBusy(null);
    }
  }

  async function handleSubmitToMeta() {
    if (!checklist.valid) return;
    setBusy("submit");
    setError(null);
    try {
      const saved = await persistDraft();
      if (!saved) return;

      const res = await fetch(`/api/templates/${saved.id}/submit`, { method: "POST" });
      const data = (await res.json()) as { ok?: boolean; template?: TemplateRecord; error?: string };
      if (!res.ok || !data.template) {
        setError(data.error || "Meta rechazó el envío de la plantilla.");
        return;
      }
      onSaved(data.template);
      onClose();
    } finally {
      setBusy(null);
    }
  }

  const baseChips = [
    { name: "nombre", field: "first_name", label: "Nombre", example: "Carlos" },
    { name: "empresa", field: "company", label: "Empresa/Colegio", example: "Colegio San José" },
    { name: "ciudad", field: "city", label: "Ciudad", example: "Medellín" },
    { name: "cargo", field: "role", label: "Cargo", example: "Rector" },
  ];
  const baseChipKeys = new Set(baseChips.map((c) => c.name));
  const variableChips = [
    ...baseChips,
    ...contactFields
      .filter((cf) => !baseChipKeys.has(cf.key))
      .map((cf) => ({
        name: cf.key,
        field: cf.key,
        label: cf.label,
        example: "Ejemplo",
      })),
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Creador de plantillas de WhatsApp"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
    >
      <div className="bg-white border border-[#E5E5E5] rounded-[6px] shadow-sm w-full max-w-5xl max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#E5E5E5] flex items-center justify-between">
          <div>
            <h3 className="text-[14px] font-semibold text-[#0A0A0A]">
              Creador de plantillas · Paso {step} de 3
            </h3>
            <p className="text-[12px] text-[#525252] mt-0.5">
              {step === 1 && "Define marca, categoría y tipo de plantilla."}
              {step === 2 && "Diseña encabezado, cuerpo, variables y botones con vista previa en vivo."}
              {step === 3 && "Revisión bloqueante antes de enviar a Meta."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar creador de plantillas"
            className="p-1.5 text-[#525252] hover:text-[#0A0A0A] border border-[#E5E5E5] rounded-[6px]"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {error && (
            <div
              role="alert"
              className="mb-4 p-3 rounded-[6px] bg-[#B91C1C]/5 border border-[#B91C1C]/20 text-[13px] text-[#B91C1C]"
            >
              {error}
            </div>
          )}

          {step === 1 && (
            <div className="max-w-xl space-y-5">
              <div>
                <span className="block text-[12px] font-medium text-[#525252] mb-1.5">Marca</span>
                <div className="grid grid-cols-3 gap-2">
                  {brands.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setBrandId(b.id)}
                      className={`py-2.5 px-3 text-[13px] font-medium rounded-[6px] border ${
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
                <span className="block text-[12px] font-medium text-[#525252] mb-1.5">
                  Categoría en Meta
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      {
                        id: "MARKETING",
                        label: "Marketing",
                        desc: 'Invitaciones, ofertas y demos. Exige botón "No me interesa".',
                      },
                      {
                        id: "UTILITY",
                        label: "Utilidad",
                        desc: "Confirmaciones, recordatorios o seguimiento operativo.",
                      },
                    ] as const
                  ).map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => handleCategoryChange(cat.id)}
                      className={`p-3 text-left rounded-[6px] border ${
                        category === cat.id
                          ? "border-[#0A0A0A] bg-[#FAFAFA]"
                          : "border-[#E5E5E5] bg-white"
                      }`}
                    >
                      <div className="text-[13px] font-semibold text-[#0A0A0A]">{cat.label}</div>
                      <div className="text-[12px] text-[#525252] mt-0.5">{cat.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="block text-[12px] font-medium text-[#525252] mb-1.5">Tipo</span>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: "standard", label: "Estándar", desc: "Texto, multimedia y botones." },
                      {
                        id: "coupon",
                        label: "Cupón",
                        desc: 'Incluye botón especial "Copiar código".',
                      },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => handleTypeChange(t.id)}
                      className={`p-3 text-left rounded-[6px] border ${
                        type === t.id
                          ? "border-[#0A0A0A] bg-[#FAFAFA]"
                          : "border-[#E5E5E5] bg-white"
                      }`}
                    >
                      <div className="text-[13px] font-semibold text-[#0A0A0A]">{t.label}</div>
                      <div className="text-[12px] text-[#525252] mt-0.5">{t.desc}</div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 space-y-4">
                {/* Nombre + Generar con IA */}
                <div className="flex flex-wrap items-end gap-2">
                  <div className="flex-1 min-w-[220px]">
                    <label
                      htmlFor="template_name"
                      className="block text-[12px] font-medium text-[#525252] mb-1"
                    >
                      Nombre único (minúsculas y guiones bajos)
                    </label>
                    <input
                      id="template_name"
                      type="text"
                      value={name}
                      onChange={(e) => setName(slugifyTemplateNameWhileTyping(e.target.value))}
                      onBlur={() => setName((current) => slugifyTemplateName(current))}
                      placeholder={`${selectedBrand?.key || "marca"}_campana_octubre`}
                      className="w-full h-9 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px]"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={busy === "ai"}
                    onClick={handleGenerateWithAI}
                    className="inline-flex items-center gap-1.5 h-9 px-3 text-[12px] font-medium text-[#0A0A0A] bg-[#FAFAFA] border border-[#E5E5E5] rounded-[6px] hover:border-[#0A0A0A]"
                  >
                    <Sparkles size={16} strokeWidth={1.5} />
                    <span>{busy === "ai" ? "Generando..." : "Generar con IA"}</span>
                  </button>
                </div>

                {/* Encabezado */}
                <div className="space-y-2">
                  <span className="block text-[12px] font-medium text-[#525252]">Encabezado</span>
                  <div className="grid grid-cols-5 border border-[#E5E5E5] rounded-[6px] overflow-hidden">
                    {(
                      [
                        { id: "none", label: "Ninguno" },
                        { id: "text", label: "Texto" },
                        { id: "image", label: "Imagen" },
                        { id: "video", label: "Video" },
                        { id: "document", label: "Doc" },
                      ] as const
                    ).map((h) => (
                      <button
                        key={h.id}
                        type="button"
                        onClick={() => setHeader({ type: h.id })}
                        className={`py-1.5 text-[12px] font-medium ${
                          header.type === h.id
                            ? "bg-[#0A0A0A] text-white"
                            : "bg-white text-[#525252]"
                        }`}
                      >
                        {h.label}
                      </button>
                    ))}
                  </div>

                  {header.type === "text" && (
                    <div>
                      <input
                        type="text"
                        maxLength={60}
                        placeholder={`${selectedBrand?.name || "Marca"} · Título breve`}
                        value={header.text || ""}
                        onChange={(e) => setHeader({ ...header, text: e.target.value })}
                        className="w-full h-9 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px]"
                      />
                      <span className="text-[12px] text-[#A3A3A3] tabular-nums">
                        {(header.text || "").length}/60 caracteres
                      </span>
                    </div>
                  )}

                  {["image", "video", "document"].includes(header.type) && (
                    <label className="flex items-center justify-center gap-2 h-10 px-3 border border-dashed border-[#E5E5E5] rounded-[6px] bg-[#FAFAFA] cursor-pointer text-[12px] text-[#0A0A0A]">
                      <Upload size={16} strokeWidth={1.5} />
                      <span>
                        {busy === "media"
                          ? "Subiendo..."
                          : header.file_name
                            ? `Archivo cargado: ${header.file_name}`
                            : `Subir ${header.type}`}
                      </span>
                      <input
                        type="file"
                        accept={
                          header.type === "image"
                            ? "image/png,image/jpeg"
                            : header.type === "video"
                              ? "video/mp4"
                              : "application/pdf"
                        }
                        onChange={handleMediaUpload}
                        className="hidden"
                      />
                    </label>
                  )}
                </div>

                {/* Cuerpo */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label htmlFor="template_body" className="text-[12px] font-medium text-[#525252]">
                      Cuerpo del mensaje
                    </label>
                    <span className="text-[12px] text-[#A3A3A3] tabular-nums">
                      {body.length}/1024
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => insertFormat("*")}
                      className="px-2 py-0.5 text-[12px] font-semibold border border-[#E5E5E5] rounded-[4px] bg-[#FAFAFA]"
                    >
                      Negrita
                    </button>
                    <button
                      type="button"
                      onClick={() => insertFormat("_")}
                      className="px-2 py-0.5 text-[12px] italic border border-[#E5E5E5] rounded-[4px] bg-[#FAFAFA]"
                    >
                      Cursiva
                    </button>
                    <button
                      type="button"
                      onClick={() => insertFormat("~")}
                      className="px-2 py-0.5 text-[12px] line-through border border-[#E5E5E5] rounded-[4px] bg-[#FAFAFA]"
                    >
                      Tachado
                    </button>
                    <span className="text-[12px] text-[#A3A3A3] mx-1">|</span>
                    {variableChips.slice(0, 6).map((chip) => (
                      <button
                        key={chip.name}
                        type="button"
                        onClick={() => insertVariableChip(chip.name, chip.field, chip.example)}
                        className="px-2 py-0.5 text-[12px] border border-[#E5E5E5] rounded-[4px] bg-white hover:border-[#0A0A0A]"
                      >
                        + {chip.label}
                      </button>
                    ))}
                  </div>

                  <textarea
                    id="template_body"
                    rows={5}
                    maxLength={1024}
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    placeholder={`Hola {{nombre}}, te saludamos de ${selectedBrand?.name || "Stakeholders"}...`}
                    className="w-full p-3 text-[13px] border border-[#E5E5E5] rounded-[6px] focus:outline-none focus:border-[#0A0A0A]"
                  />

                  {/* Ejemplos de variables */}
                  {effectiveVariables.length > 0 && (
                    <div className="p-3 bg-[#FAFAFA] border border-[#E5E5E5] rounded-[6px] space-y-2">
                      <div className="text-[12px] font-medium text-[#0A0A0A]">
                        Valores de ejemplo (obligatorios para Meta)
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        {effectiveVariables.map((v) => (
                          <div key={v.name} className="flex items-center gap-2">
                            <span className="text-[12px] text-[#525252] w-24 truncate">
                              {`{{${v.name}}}`}
                            </span>
                            <input
                              type="text"
                              placeholder={`Ejemplo de ${v.name}`}
                              value={v.example}
                              onChange={(e) => updateVariableExample(v.name, e.target.value)}
                              className="flex-1 h-8 px-2 text-[12px] bg-white border border-[#E5E5E5] rounded-[4px]"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Pie */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="template_footer" className="text-[12px] font-medium text-[#525252]">
                      Pie (opcional, sin variables)
                    </label>
                    <span className="text-[12px] text-[#A3A3A3] tabular-nums">{footer.length}/60</span>
                  </div>
                  <input
                    id="template_footer"
                    type="text"
                    maxLength={60}
                    value={footer}
                    onChange={(e) => setFooter(e.target.value)}
                    placeholder="Grupo Stakeholders"
                    className="w-full h-9 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px]"
                  />
                </div>

                {/* Botones */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-medium text-[#525252]">
                      Botones ({buttons.length}/10 · respuestas rápidas se agrupan juntas)
                    </span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setButtons((prev) =>
                            groupTemplateButtons([...prev, { type: "QUICK_REPLY", text: "" }])
                          )
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 text-[12px] border border-[#E5E5E5] rounded-[4px] bg-white"
                      >
                        <Plus size={14} strokeWidth={1.5} />
                        <span>Respuesta rápida</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setButtons((prev) =>
                            groupTemplateButtons([
                              ...prev,
                              { type: "URL", text: "Ver sitio", url: "https://" },
                            ])
                          )
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 text-[12px] border border-[#E5E5E5] rounded-[4px] bg-white"
                      >
                        <Plus size={14} strokeWidth={1.5} />
                        <span>URL</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setButtons((prev) =>
                            groupTemplateButtons([
                              ...prev,
                              { type: "PHONE_NUMBER", text: "Llamar", phone_number: "+573000407218" },
                            ])
                          )
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 text-[12px] border border-[#E5E5E5] rounded-[4px] bg-white"
                      >
                        <Plus size={14} strokeWidth={1.5} />
                        <span>Llamar</span>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {buttons.map((btn, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 border border-[#E5E5E5] rounded-[6px] bg-[#FAFAFA] flex flex-wrap items-center gap-2"
                      >
                        <span className="text-[12px] font-medium text-[#525252] w-24">
                          {btn.type === "QUICK_REPLY"
                            ? "Respuesta"
                            : btn.type === "URL"
                              ? "Sitio web"
                              : btn.type === "PHONE_NUMBER"
                                ? "Llamar"
                                : "Cupón"}
                        </span>
                        <input
                          type="text"
                          maxLength={25}
                          placeholder="Texto botón (máx 25)"
                          value={btn.text}
                          onChange={(e) =>
                            setButtons((prev) =>
                              prev.map((b, i) => (i === idx ? { ...b, text: e.target.value } : b))
                            )
                          }
                          className="flex-1 min-w-[140px] h-8 px-2 text-[12px] bg-white border border-[#E5E5E5] rounded-[4px]"
                        />
                        {btn.type === "URL" && (
                          <input
                            type="url"
                            placeholder="https://..."
                            value={btn.url || ""}
                            onChange={(e) =>
                              setButtons((prev) =>
                                prev.map((b, i) => (i === idx ? { ...b, url: e.target.value } : b))
                              )
                            }
                            className="flex-1 min-w-[160px] h-8 px-2 text-[12px] bg-white border border-[#E5E5E5] rounded-[4px]"
                          />
                        )}
                        {btn.type === "PHONE_NUMBER" && (
                          <input
                            type="text"
                            placeholder="+57300..."
                            value={btn.phone_number || ""}
                            onChange={(e) =>
                              setButtons((prev) =>
                                prev.map((b, i) =>
                                  i === idx ? { ...b, phone_number: e.target.value } : b
                                )
                              )
                            }
                            className="w-36 h-8 px-2 text-[12px] bg-white border border-[#E5E5E5] rounded-[4px]"
                          />
                        )}
                        {btn.type === "COPY_CODE" && (
                          <input
                            type="text"
                            placeholder="Código ejemplo"
                            value={btn.coupon_code || ""}
                            onChange={(e) =>
                              setButtons((prev) =>
                                prev.map((b, i) =>
                                  i === idx ? { ...b, coupon_code: e.target.value } : b
                                )
                              )
                            }
                            className="w-32 h-8 px-2 text-[12px] bg-white border border-[#E5E5E5] rounded-[4px]"
                          />
                        )}
                        <button
                          type="button"
                          onClick={() => setButtons((prev) => prev.filter((_, i) => i !== idx))}
                          aria-label="Eliminar botón"
                          className="p-1 text-[#525252] hover:text-[#B91C1C]"
                        >
                          <Trash2 size={16} strokeWidth={1.5} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Vista previa en vivo tipo teléfono a la derecha */}
              <div className="lg:col-span-5 sticky top-0">
                <TemplatePhonePreview
                  header={header}
                  body={body}
                  footer={footer}
                  buttons={buttons}
                  variables={effectiveVariables}
                />
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 space-y-3">
                <h4 className="text-[14px] font-semibold text-[#0A0A0A]">
                  Lista de chequeo bloqueante para Meta
                </h4>
                <div className="divide-y divide-[#E5E5E5] border border-[#E5E5E5] rounded-[6px]">
                  {checklist.checks.map((chk) => (
                    <div key={chk.id} className="p-3 flex items-start gap-2.5 bg-white">
                      {chk.passed ? (
                        <Check size={16} strokeWidth={1.5} className="text-[#15803D] mt-0.5 shrink-0" />
                      ) : (
                        <AlertCircle
                          size={16}
                          strokeWidth={1.5}
                          className="text-[#B91C1C] mt-0.5 shrink-0"
                        />
                      )}
                      <div>
                        <div className="text-[13px] font-medium text-[#0A0A0A]">{chk.label}</div>
                        {chk.detail && (
                          <div className="text-[12px] text-[#B91C1C] mt-0.5">{chk.detail}</div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-5">
                <TemplatePhonePreview
                  header={header}
                  body={body}
                  footer={footer}
                  buttons={buttons}
                  variables={effectiveVariables}
                />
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
                onClick={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3) : s))}
                className="px-3 py-1.5 text-[13px] font-medium text-[#525252] bg-white border border-[#E5E5E5] rounded-[6px]"
              >
                Atrás
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy !== null}
              onClick={handleSaveDraft}
              className="px-3 py-1.5 text-[13px] font-medium text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded-[6px]"
            >
              {busy === "save" ? "Guardando..." : "Guardar borrador"}
            </button>
            {step < 3 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s < 3 ? ((s + 1) as 1 | 2 | 3) : s))}
                className="px-3 py-1.5 text-[13px] font-medium text-white bg-[#0A0A0A] rounded-[6px]"
              >
                Siguiente
              </button>
            ) : (
              <button
                type="button"
                disabled={!checklist.valid || busy !== null}
                onClick={handleSubmitToMeta}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium text-white bg-[#0A0A0A] rounded-[6px] disabled:opacity-40"
              >
                <Send size={16} strokeWidth={1.5} />
                <span>{busy === "submit" ? "Enviando..." : "Enviar a Meta"}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
