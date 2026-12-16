"use client";

import { useEffect, useRef, useState } from "react";
import { Bot, Check, Paperclip, Send, Settings2, X, Loader2, FileSpreadsheet } from "lucide-react";

type Provider = "openai" | "anthropic" | "gemini" | "openrouter" | "deepseek" | "custom";
type Mode = "confirm" | "auto";

interface PublicSettings {
  configured: boolean;
  provider: Provider;
  base_url: string;
  model: string;
  mode: Mode;
  api_key_last4: string | null;
  key_unreadable: boolean;
}

type ProviderInfo = Record<Provider, { label: string; baseUrl: string; modelHint: string }>;

/** Mensajes en el formato de chat/completions (lo guarda el navegador y lo reenvía en cada turno). */
type HistoryMessage =
  | { role: "user" | "system"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: unknown[] }
  | { role: "tool"; tool_call_id: string; content: string };

interface PendingAction {
  call_id: string;
  tool: string;
  args: Record<string, unknown>;
  summary: string;
}

interface Attachment {
  file_id: string;
  name: string;
  rows: number;
}

interface Bubble {
  id: string;
  who: "user" | "copilot" | "system";
  text: string;
  files?: Attachment[];
  pending?: PendingAction[];
  decided?: "confirmed" | "cancelled";
}

const TOOL_LABELS: Record<string, string> = {
  importar_contactos: "Importar contactos",
  crear_plantilla_borrador: "Crear plantilla (borrador)",
  crear_campana_borrador: "Crear campaña (borrador)",
  actualizar_memoria: "Cambiar memoria del agente",
  guardar_conocimiento: "Guardar conocimiento",
};

const uid = () => Math.random().toString(36).slice(2);

export function CopilotWorkspace(props: { initialSettings: PublicSettings; providers: ProviderInfo }) {
  const [settings, setSettings] = useState<PublicSettings>(props.initialSettings);
  const [showSettings, setShowSettings] = useState(!props.initialSettings.configured);
  const [history, setHistory] = useState<HistoryMessage[]>([]);
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [bubbles, busy]);

  async function send(payload: { message?: string; attachments?: Attachment[]; decisions?: unknown[] }) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/copilot/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ history, ...payload }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Error del copiloto");
      setHistory(data.messages || []);
      const executed = (data.executed || []) as Array<{ tool: string; ok: boolean; summary: string }>;
      const extra: Bubble[] = executed
        .filter((e) => !e.ok && e.summary !== "Cancelada")
        .map((e) => ({ id: uid(), who: "system", text: `${TOOL_LABELS[e.tool] || e.tool}: ${e.summary}` }));
      setBubbles((b) => [
        ...b,
        ...extra,
        { id: uid(), who: "copilot", text: data.reply || "", pending: data.pending?.length ? data.pending : undefined },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error");
    } finally {
      setBusy(false);
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if ((!text && !attachments.length) || busy) return;
    setBubbles((b) => [...b, { id: uid(), who: "user", text, files: attachments.length ? attachments : undefined }]);
    const files = attachments;
    setInput("");
    setAttachments([]);
    await send({ message: text, attachments: files });
  }

  async function onFiles(list: FileList | null) {
    if (!list?.length) return;
    setUploading(true);
    setError(null);
    try {
      for (const file of Array.from(list)) {
        const form = new FormData();
        form.append("file", file);
        const res = await fetch("/api/copilot/upload", { method: "POST", body: form });
        const data = await res.json();
        if (!res.ok) throw new Error(`${file.name}: ${data.error || "no se pudo subir"}`);
        setAttachments((a) => [...a, { file_id: data.file_id, name: data.name, rows: data.rows }]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error subiendo archivo");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function decide(bubbleId: string, pending: PendingAction[], approved: boolean) {
    setBubbles((b) =>
      b.map((x) => (x.id === bubbleId ? { ...x, decided: approved ? "confirmed" : "cancelled" } : x))
    );
    await send({ decisions: pending.map((p) => ({ ...p, approved })) });
  }

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="px-6 py-4 border-b border-[#E5E5E5] flex items-center justify-between gap-4">
        <div>
          <h1 className="text-[20px] font-semibold text-[#0A0A0A]">Copiloto</h1>
          <p className="text-[13px] text-[#737373]">
            Pídele importar contactos, crear plantillas o campañas en borrador, ajustar a Cosmo o revisar resultados.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {settings.configured && (
            <span className="text-[12px] text-[#525252] border border-[#E5E5E5] rounded-full px-2.5 py-1">
              {props.providers[settings.provider]?.label} · {settings.model} ·{" "}
              {settings.mode === "auto" ? "Automático" : "Con confirmación"}
            </span>
          )}
          <button
            type="button"
            onClick={() => setShowSettings((v) => !v)}
            className="flex items-center gap-1.5 text-[13px] border border-[#E5E5E5] rounded-[6px] px-3 py-1.5 hover:bg-[#FAFAFA]"
          >
            <Settings2 size={15} strokeWidth={1.5} /> Configuración
          </button>
        </div>
      </div>

      {showSettings && (
        <SettingsPanel
          settings={settings}
          providers={props.providers}
          onSaved={(s) => {
            setSettings(s);
            if (s.configured) setShowSettings(false);
          }}
        />
      )}

      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto px-6 py-5 space-y-4 bg-[#FAFAFA]">
        {bubbles.length === 0 && (
          <div className="max-w-[640px] mx-auto text-center text-[13px] text-[#737373] pt-10 space-y-2">
            <Bot size={28} strokeWidth={1.5} className="mx-auto text-[#A3A3A3]" />
            <p>Ejemplos:</p>
            <p>“Importa estos CSV a Mi Renta Ya, los visitó el equipo comercial en diciembre.”</p>
            <p>“Crea una campaña en borrador para odontólogos con la plantilla de Mi Renta Ya, 10% diario.”</p>
            <p>“¿Cómo va la campaña de 11DIEZ?”</p>
          </div>
        )}
        {bubbles.map((b) => (
          <div key={b.id} className={`flex ${b.who === "user" ? "justify-end" : "justify-start"}`}>
            <div
              className={`max-w-[720px] rounded-[10px] px-4 py-3 text-[14px] leading-relaxed whitespace-pre-wrap ${
                b.who === "user"
                  ? "bg-[#0A0A0A] text-white"
                  : b.who === "system"
                    ? "bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA]"
                    : "bg-white border border-[#E5E5E5] text-[#0A0A0A]"
              }`}
            >
              {b.text}
              {b.files && (
                <div className="mt-2 space-y-1">
                  {b.files.map((f) => (
                    <div key={f.file_id} className="flex items-center gap-1.5 text-[12px] opacity-80">
                      <FileSpreadsheet size={14} strokeWidth={1.5} /> {f.name} · {f.rows} filas
                    </div>
                  ))}
                </div>
              )}
              {b.pending && (
                <div className="mt-3 space-y-2" data-testid="copilot-pending">
                  {b.pending.map((p) => (
                    <div key={p.call_id} className="border border-[#E5E5E5] rounded-[8px] p-3 bg-[#FAFAFA]">
                      <p className="text-[12px] font-semibold text-[#525252] mb-1">{TOOL_LABELS[p.tool] || p.tool}</p>
                      <p className="text-[13px] text-[#0A0A0A] whitespace-pre-wrap">{p.summary}</p>
                    </div>
                  ))}
                  {b.decided ? (
                    <p className="text-[12px] text-[#737373]">
                      {b.decided === "confirmed" ? "Confirmado" : "Cancelado"}
                    </p>
                  ) : (
                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => decide(b.id, b.pending!, true)}
                        className="flex items-center gap-1.5 bg-[#0A0A0A] text-white text-[13px] rounded-[6px] px-3 py-1.5 disabled:opacity-50"
                      >
                        <Check size={14} /> Confirmar
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => decide(b.id, b.pending!, false)}
                        className="flex items-center gap-1.5 border border-[#E5E5E5] text-[13px] rounded-[6px] px-3 py-1.5 bg-white disabled:opacity-50"
                      >
                        <X size={14} /> Cancelar
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        ))}
        {busy && (
          <div className="flex items-center gap-2 text-[13px] text-[#737373]">
            <Loader2 size={14} className="animate-spin" /> Trabajando…
          </div>
        )}
      </div>

      <form onSubmit={onSubmit} className="border-t border-[#E5E5E5] px-6 py-3 bg-white">
        {error && <p className="text-[13px] text-[#B91C1C] mb-2">{error}</p>}
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-2">
            {attachments.map((a) => (
              <span
                key={a.file_id}
                className="flex items-center gap-1.5 text-[12px] border border-[#E5E5E5] rounded-full px-2.5 py-1"
              >
                <FileSpreadsheet size={13} strokeWidth={1.5} /> {a.name} · {a.rows}
                <button
                  type="button"
                  aria-label={`Quitar ${a.name}`}
                  onClick={() => setAttachments((list) => list.filter((x) => x.file_id !== a.file_id))}
                >
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="flex items-end gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.xlsx,.xls"
            multiple
            className="hidden"
            onChange={(e) => onFiles(e.target.files)}
          />
          <button
            type="button"
            aria-label="Adjuntar CSV o Excel"
            disabled={uploading || !settings.configured}
            onClick={() => fileRef.current?.click()}
            className="p-2 border border-[#E5E5E5] rounded-[6px] hover:bg-[#FAFAFA] disabled:opacity-50"
          >
            {uploading ? <Loader2 size={16} className="animate-spin" /> : <Paperclip size={16} strokeWidth={1.5} />}
          </button>
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            rows={2}
            disabled={!settings.configured}
            placeholder={settings.configured ? "Escribe qué necesitas…" : "Configura el modelo para empezar"}
            className="flex-1 resize-none border border-[#E5E5E5] rounded-[6px] px-3 py-2 text-[14px] focus:outline-none focus:border-[#0A0A0A]"
          />
          <button
            type="submit"
            aria-label="Enviar"
            disabled={busy || !settings.configured}
            className="p-2 bg-[#0A0A0A] text-white rounded-[6px] disabled:opacity-50"
          >
            <Send size={16} strokeWidth={1.5} />
          </button>
        </div>
      </form>
    </div>
  );
}

function SettingsPanel(props: {
  settings: PublicSettings;
  providers: ProviderInfo;
  onSaved: (s: PublicSettings) => void;
}) {
  const [provider, setProvider] = useState<Provider>(props.settings.provider);
  const [baseUrl, setBaseUrl] = useState(props.settings.base_url);
  const [model, setModel] = useState(props.settings.model || props.providers[props.settings.provider].modelHint);
  const [mode, setMode] = useState<Mode>(props.settings.mode);
  const [apiKey, setApiKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  function pickProvider(p: Provider) {
    setProvider(p);
    if (p !== "custom") setBaseUrl(props.providers[p].baseUrl);
    if (!model || Object.values(props.providers).some((x) => x.modelHint === model)) {
      setModel(props.providers[p].modelHint);
    }
  }

  async function save() {
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch("/api/copilot/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, base_url: baseUrl, model, mode, api_key: apiKey || null }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "No se pudo guardar");
      setApiKey("");
      const test = await fetch("/api/copilot/settings", { method: "POST" });
      const t = await test.json();
      setMsg(t.ok ? { ok: true, text: "Guardado. Conexión con el modelo OK." } : { ok: false, text: `Guardado, pero la prueba falló: ${t.error}` });
      props.onSaved(data.settings);
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : "Error" });
    } finally {
      setSaving(false);
    }
  }

  const keyHint = props.settings.key_unreadable
    ? "La clave guardada ya no se puede leer. Ingrésala de nuevo."
    : props.settings.api_key_last4
      ? `Guardada: ••••${props.settings.api_key_last4}. Déjala vacía para conservarla.`
      : "Se guarda cifrada y no se vuelve a mostrar.";

  return (
    <div className="px-6 py-4 border-b border-[#E5E5E5] bg-white" data-testid="copilot-settings">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-[900px]">
        <label className="text-[13px] text-[#525252] space-y-1">
          <span className="block font-medium">Proveedor</span>
          <select
            value={provider}
            onChange={(e) => pickProvider(e.target.value as Provider)}
            className="w-full border border-[#E5E5E5] rounded-[6px] px-3 py-2 text-[14px] bg-white"
          >
            {(Object.keys(props.providers) as Provider[]).map((p) => (
              <option key={p} value={p}>
                {props.providers[p].label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-[13px] text-[#525252] space-y-1">
          <span className="block font-medium">Modelo</span>
          <input
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder={props.providers[provider].modelHint || "nombre-del-modelo"}
            className="w-full border border-[#E5E5E5] rounded-[6px] px-3 py-2 text-[14px]"
          />
        </label>
        {provider === "custom" && (
          <label className="text-[13px] text-[#525252] space-y-1 md:col-span-2">
            <span className="block font-medium">URL base (compatible con OpenAI)</span>
            <input
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://…/v1"
              className="w-full border border-[#E5E5E5] rounded-[6px] px-3 py-2 text-[14px]"
            />
          </label>
        )}
        <label className="text-[13px] text-[#525252] space-y-1">
          <span className="block font-medium">Clave API</span>
          <input
            type="password"
            autoComplete="off"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={props.settings.api_key_last4 ? `••••${props.settings.api_key_last4}` : "Pega la clave"}
            className="w-full border border-[#E5E5E5] rounded-[6px] px-3 py-2 text-[14px]"
          />
          <span className="block text-[12px] text-[#A3A3A3]">{keyHint}</span>
        </label>
        <fieldset className="text-[13px] text-[#525252] space-y-1">
          <legend className="font-medium mb-1">Modo</legend>
          <label className="flex items-start gap-2">
            <input type="radio" checked={mode === "confirm"} onChange={() => setMode("confirm")} className="mt-1" />
            <span>
              Con confirmación (recomendado)
              <span className="block text-[12px] text-[#A3A3A3]">Te muestra cada cambio y espera tu “Confirmar”.</span>
            </span>
          </label>
          <label className="flex items-start gap-2">
            <input type="radio" checked={mode === "auto"} onChange={() => setMode("auto")} className="mt-1" />
            <span>
              Automático
              <span className="block text-[12px] text-[#A3A3A3]">
                Ejecuta sin preguntar. Igual nunca envía mensajes: plantillas y campañas quedan en borrador.
              </span>
            </span>
          </label>
        </fieldset>
      </div>
      <div className="flex items-center gap-3 mt-4">
        <button
          type="button"
          onClick={save}
          disabled={saving || !model}
          className="bg-[#0A0A0A] text-white text-[13px] rounded-[6px] px-4 py-2 disabled:opacity-50"
        >
          {saving ? "Guardando…" : "Guardar y probar"}
        </button>
        {msg && <span className={`text-[13px] ${msg.ok ? "text-[#15803D]" : "text-[#B91C1C]"}`}>{msg.text}</span>}
      </div>
    </div>
  );
}
