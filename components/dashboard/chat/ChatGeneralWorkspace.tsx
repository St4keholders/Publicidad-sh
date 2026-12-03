"use client";

import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import {
  Search,
  Send,
  Mic,
  FileText,
  Check,
  CheckCheck,
  AlertCircle,
  Edit3,
  Trash2,
  RotateCcw,
  Download,
} from "lucide-react";
import { createBrowserClient } from "@/lib/supabase/client";
import { BrandBadge, StatusBadge, type BrandKey } from "@/components/ui/BrandBadge";
import { InteractivePreview } from "@/components/dashboard/chat/InteractivePreview";
import { formatMessageErrorDetail } from "@/lib/whatsapp/interactive";
import { isViewableMediaType } from "@/lib/whatsapp/media-types";
import { formatContactFullName, formatDateTimeColombia } from "@/lib/utils/format-colombia";

export interface ChatConversationItem {
  id: string;
  contact_id: string;
  active_brand_id: string | null;
  active_campaign_id: string | null;
  bot_enabled: boolean;
  bot_mode_override: "auto" | "suggest" | "off" | null;
  bot_paused_until: string | null;
  last_inbound_at: string | null;
  last_message_at: string;
  unread_count: number;
  needs_human: boolean;
  has_pending_suggestion?: boolean;
  contacts: {
    id: string;
    first_name: string | null;
    last_name: string | null;
    phone: string | null;
    wa_id: string | null;
    bsuid: string | null;
    company: string | null;
    role: string | null;
    city: string | null;
    email: string | null;
    lead_status: string;
    consent_status: string;
    custom_fields: Record<string, unknown>;
    contact_brands?: Array<{ brands: { id: string; key: BrandKey; name: string } | null }>;
  } | null;
  brands?: { id: string; key: BrandKey; name: string } | null;
  campaigns?: { id: string; name: string } | null;
}

export interface ChatMessageRecord {
  id: string;
  conversation_id: string;
  direction: "in" | "out";
  sender: "contact" | "bot" | "human" | "system";
  type: string;
  body: string | null;
  transcript: string | null;
  template_name: string | null;
  interactive: Record<string, unknown> | null;
  status: "draft" | "sent" | "delivered" | "read" | "failed";
  error?: string | null;
  error_code: string | null;
  suggested: boolean;
  created_at: string;
  raw?: Record<string, unknown> | null;
}

export interface ChatAppointmentItem {
  id: string;
  service: string;
  start_at: string;
  modality: string;
  status: string;
  brands?: { key: BrandKey; name: string } | null;
}

export interface ApprovedTemplateOption {
  id: string;
  name: string;
  brand_id: string;
  body: string;
}

interface ChatGeneralWorkspaceProps {
  brands: Array<{ id: string; key: BrandKey; name: string }>;
  campaigns: Array<{ id: string; name: string }>;
  approvedTemplates: ApprovedTemplateOption[];
  initialConversations: ChatConversationItem[];
  initialSelectedConversationId?: string | null;
  initialMessages?: ChatMessageRecord[];
  initialAppointments?: ChatAppointmentItem[];
  disableRealtime?: boolean;
  nowMsOverride?: number;
  initialNowMs?: number;
}

const WINDOW_24H_MS = 24 * 60 * 60 * 1000;
const REALTIME_DEBOUNCE_MS = 300;
const FALLBACK_POLL_MS = 15_000;
const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 30_000;

export function isWindow24hOpen(lastInboundAt: string | null | undefined, nowMs: number): boolean {
  if (!lastInboundAt) return false;
  const ts = new Date(lastInboundAt).getTime();
  if (Number.isNaN(ts)) return false;
  return nowMs - ts < WINDOW_24H_MS;
}

/**
 * Ordena siempre los mensajes por `created_at` ascendente y desempata por `id` ascendente,
 * deduplicando por `id` para evitar duplicados o desorden tras eventos de Realtime.
 */
export function sortChatMessages(list: ChatMessageRecord[]): ChatMessageRecord[] {
  const byId = new Map<string, ChatMessageRecord>();
  for (const msg of list) {
    byId.set(msg.id, msg);
  }
  return Array.from(byId.values()).sort((a, b) => {
    const ta = Date.parse(a.created_at);
    const tb = Date.parse(b.created_at);
    if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) {
      return ta - tb;
    }
    if (a.created_at !== b.created_at) {
      return a.created_at.localeCompare(b.created_at);
    }
    return a.id.localeCompare(b.id);
  });
}

export function ChatGeneralWorkspace({
  brands,
  campaigns,
  approvedTemplates,
  initialConversations,
  initialSelectedConversationId = null,
  initialMessages = [],
  initialAppointments = [],
  disableRealtime = false,
  nowMsOverride,
  initialNowMs,
}: ChatGeneralWorkspaceProps) {
  const [conversations, setConversations] = useState<ChatConversationItem[]>(initialConversations);
  const [selectedId, setSelectedId] = useState<string | null>(
    initialSelectedConversationId || initialConversations[0]?.id || null
  );
  const [messages, setMessages] = useState<ChatMessageRecord[]>(() =>
    sortChatMessages(initialMessages)
  );
  const [appointments, setAppointments] = useState<ChatAppointmentItem[]>(initialAppointments);

  // Filtros de bandeja (§8 Fase 06)
  const [search, setSearch] = useState("");
  const [brandFilter, setBrandFilter] = useState("all");
  const [campaignFilter, setCampaignFilter] = useState("all");
  const [leadFilter, setLeadFilter] = useState("all");
  const [needsHumanOnly, setNeedsHumanOnly] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [suggestionsOnly, setSuggestionsOnly] = useState(false);

  // Composer, modo sugerido y reintento de fallidos
  const [draftInput, setDraftInput] = useState("");
  const [selectedTemplateId, setSelectedTemplateId] = useState(approvedTemplates[0]?.id || "");
  const [editingSuggestionId, setEditingSuggestionId] = useState<string | null>(null);
  const [editingSuggestionText, setEditingSuggestionText] = useState("");
  const [sending, setSending] = useState(false);
  const [retryingMessageId, setRetryingMessageId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Referencias estables para el canal Realtime (evita destruir el canal al cambiar filtros o chat)
  const selectedIdRef = useRef<string | null>(selectedId);
  const nowMsOverrideRef = useRef<number | undefined>(nowMsOverride);
  const filtersRef = useRef({
    brandFilter,
    campaignFilter,
    leadFilter,
    needsHumanOnly,
    unreadOnly,
    suggestionsOnly,
    search,
  });
  const threadRequestSeqRef = useRef(0);
  const threadScrollRef = useRef<HTMLDivElement | null>(null);
  const lastScrolledRef = useRef<{ id: string | null; count: number; pending: boolean }>({
    id: null,
    count: 0,
    pending: true,
  });

  // Al abrir un chat (cuando cargan sus mensajes) o llegar un mensaje nuevo, mostrar el final.
  useEffect(() => {
    const el = threadScrollRef.current;
    const state = lastScrolledRef.current;
    if (state.id !== selectedId) {
      state.id = selectedId;
      state.pending = true;
    }
    if (!el) return;
    const grew = messages.length > state.count;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
    if (state.pending || (grew && nearBottom)) {
      el.scrollTop = el.scrollHeight;
      if (messages.length > 0 && messages[messages.length - 1].conversation_id === selectedId) {
        state.pending = false;
      }
    }
    state.count = messages.length;
  }, [selectedId, messages]);
  const inboxRequestSeqRef = useRef(0);

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  useEffect(() => {
    nowMsOverrideRef.current = nowMsOverride;
  }, [nowMsOverride]);

  useEffect(() => {
    filtersRef.current = {
      brandFilter,
      campaignFilter,
      leadFilter,
      needsHumanOnly,
      unreadOnly,
      suggestionsOnly,
      search,
    };
  }, [brandFilter, campaignFilter, leadFilter, needsHumanOnly, unreadOnly, suggestionsOnly, search]);

  const selectedConv = useMemo(
    () => conversations.find((c) => c.id === selectedId) || null,
    [conversations, selectedId]
  );

  const [clockMs, setClockMs] = useState<number>(() => nowMsOverride ?? initialNowMs ?? Date.now());
  const windowOpen = isWindow24hOpen(selectedConv?.last_inbound_at, nowMsOverride ?? clockMs);

  const pendingSuggestions = useMemo(
    () => messages.filter((m) => m.suggested && m.status === "draft"),
    [messages]
  );
  const regularMessages = useMemo(
    () => sortChatMessages(messages.filter((m) => !(m.suggested && m.status === "draft"))),
    [messages]
  );

  const loadInbox = useCallback(async () => {
    const f = filtersRef.current;
    const sp = new URLSearchParams();
    if (f.brandFilter !== "all") sp.set("brandId", f.brandFilter);
    if (f.campaignFilter !== "all") sp.set("campaignId", f.campaignFilter);
    if (f.leadFilter !== "all") sp.set("leadStatus", f.leadFilter);
    if (f.needsHumanOnly) sp.set("needsHuman", "true");
    if (f.unreadOnly) sp.set("unreadOnly", "true");
    if (f.suggestionsOnly) sp.set("hasSuggestions", "true");
    if (f.search.trim()) sp.set("search", f.search.trim());

    const reqSeq = ++inboxRequestSeqRef.current;
    try {
      const res = await fetch(`/api/chat?${sp.toString()}`);
      if (!res.ok) return;
      const data = (await res.json()) as { items?: ChatConversationItem[] };
      if (reqSeq !== inboxRequestSeqRef.current || !Array.isArray(data.items)) return;
      setConversations(data.items);
    } catch {
      // Ignorar fallo transitorio de red en recarga en segundo plano
    }
  }, []);

  const loadThread = useCallback(
    async (convId: string) => {
      const reqSeq = ++threadRequestSeqRef.current;
      try {
        const res = await fetch(`/api/chat/${convId}`);
        if (!res.ok) return;
        const data = (await res.json()) as {
          conversation?: Partial<ChatConversationItem>;
          messages?: ChatMessageRecord[];
          appointments?: ChatAppointmentItem[];
        };
        if (reqSeq !== threadRequestSeqRef.current || selectedIdRef.current !== convId) return;

        const sorted = sortChatMessages(Array.isArray(data.messages) ? data.messages : []);
        setMessages(sorted);
        if (Array.isArray(data.appointments)) {
          setAppointments(data.appointments);
        }
        if (nowMsOverrideRef.current === undefined) {
          setClockMs(Date.now());
        }
        setConversations((prev) =>
          prev.map((c) => {
            if (c.id !== convId) return c;
            const nextConv = data.conversation;
            return {
              ...c,
              ...(nextConv?.last_inbound_at !== undefined
                ? { last_inbound_at: nextConv.last_inbound_at }
                : {}),
              ...(nextConv?.last_message_at !== undefined
                ? { last_message_at: nextConv.last_message_at }
                : {}),
              ...(nextConv?.needs_human !== undefined ? { needs_human: nextConv.needs_human } : {}),
              ...(nextConv?.bot_enabled !== undefined ? { bot_enabled: nextConv.bot_enabled } : {}),
              ...(nextConv?.bot_mode_override !== undefined
                ? { bot_mode_override: nextConv.bot_mode_override }
                : {}),
              unread_count: 0,
              has_pending_suggestion: sorted.some((m) => m.suggested && m.status === "draft"),
            };
          })
        );
      } catch {
        // Ignorar fallo transitorio de red en recarga en segundo plano
      }
    },
    []
  );

  const [clearingChat, setClearingChat] = useState(false);

  const handleClearChat = async (convId: string) => {
    const ok = window.confirm(
      "¿Borrar todos los mensajes de este chat? El agente olvidará la conversación y empezará de cero. El contacto, sus citas y sus campañas se conservan."
    );
    if (!ok) return;
    setClearingChat(true);
    try {
      const res = await fetch(`/api/chat/${convId}`, { method: "DELETE" });
      if (res.ok) {
        await Promise.all([loadThread(convId), loadInbox()]);
      }
    } finally {
      setClearingChat(false);
    }
  };


  // Suscripción Supabase Realtime creada una sola vez al montar + debounce 300 ms + reconexión backoff + respaldo 15 s
  useEffect(() => {
    if (disableRealtime || typeof window === "undefined") return;
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) return;

    const supabase = createBrowserClient();
    let isDisposed = false;
    let activeChannel: ReturnType<typeof supabase.channel> | null = null;
    let reconnectAttempt = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let threadDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    let inboxDebounceTimer: ReturnType<typeof setTimeout> | null = null;

    const scheduleInboxReload = () => {
      if (isDisposed) return;
      if (inboxDebounceTimer) clearTimeout(inboxDebounceTimer);
      inboxDebounceTimer = setTimeout(() => {
        inboxDebounceTimer = null;
        if (!isDisposed) {
          void loadInbox();
        }
      }, REALTIME_DEBOUNCE_MS);
    };

    const scheduleThreadReload = (convId: string) => {
      if (isDisposed) return;
      if (threadDebounceTimer) clearTimeout(threadDebounceTimer);
      threadDebounceTimer = setTimeout(() => {
        threadDebounceTimer = null;
        if (!isDisposed && selectedIdRef.current === convId) {
          void loadThread(convId);
        }
      }, REALTIME_DEBOUNCE_MS);
    };

    const scheduleReconnect = () => {
      if (isDisposed || reconnectTimer) return;
      const delayMs = Math.min(RECONNECT_BASE_MS * 2 ** reconnectAttempt, RECONNECT_MAX_MS);
      reconnectAttempt += 1;
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        if (!isDisposed) {
          connectChannel();
        }
      }, delayMs);
    };

    const connectChannel = () => {
      if (isDisposed) return;
      if (activeChannel) {
        const previous = activeChannel;
        activeChannel = null;
        void supabase.removeChannel(previous);
      }

      const channel = supabase
        .channel("chat-general-realtime")
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "messages" },
          (payload) => {
            const newRow = payload.new as Partial<ChatMessageRecord> | undefined;
            const oldRow = payload.old as Partial<ChatMessageRecord> | undefined;
            const convId = newRow?.conversation_id || oldRow?.conversation_id;
            const currentSelected = selectedIdRef.current;

            if (currentSelected && (!convId || convId === currentSelected)) {
              scheduleThreadReload(currentSelected);
            }
            scheduleInboxReload();
          }
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "conversations" },
          () => {
            scheduleInboxReload();
          }
        );

      activeChannel = channel;

      channel.subscribe((status) => {
        if (isDisposed || activeChannel !== channel) return;
        if (status === "SUBSCRIBED") {
          const wasReconnecting = reconnectAttempt > 0;
          reconnectAttempt = 0;
          if (wasReconnecting) {
            scheduleInboxReload();
            if (selectedIdRef.current) {
              scheduleThreadReload(selectedIdRef.current);
            }
          }
        } else if (
          status === "CHANNEL_ERROR" ||
          status === "TIMED_OUT" ||
          status === "CLOSED"
        ) {
          scheduleReconnect();
        }
      });
    };

    connectChannel();

    // Respaldo cada 15 s mientras la pestaña esté visible
    const pollInterval = setInterval(() => {
      if (isDisposed) return;
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      void loadInbox();
      if (selectedIdRef.current) {
        void loadThread(selectedIdRef.current);
      }
    }, FALLBACK_POLL_MS);

    const handleVisibilityChange = () => {
      if (isDisposed) return;
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        void loadInbox();
        if (selectedIdRef.current) {
          void loadThread(selectedIdRef.current);
        }
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      isDisposed = true;
      clearInterval(pollInterval);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (threadDebounceTimer) clearTimeout(threadDebounceTimer);
      if (inboxDebounceTimer) clearTimeout(inboxDebounceTimer);
      if (activeChannel) {
        const ch = activeChannel;
        activeChannel = null;
        void supabase.removeChannel(ch);
      }
    };
  }, [disableRealtime, loadInbox, loadThread]);

  async function handleSelectConversation(convId: string) {
    selectedIdRef.current = convId;
    setSelectedId(convId);
    setFeedback(null);
    setEditingSuggestionId(null);
    await loadThread(convId);
  }

  async function handleSendText(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedConv || !windowOpen || !draftInput.trim() || sending) return;
    setSending(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/chat/${selectedConv.id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "text", text: draftInput.trim() }),
      });
      const data = (await res.json()) as { ok?: boolean; message?: ChatMessageRecord; error?: string };
      if (!res.ok || !data.message) {
        setFeedback(data.error || "No se pudo enviar el mensaje.");
        return;
      }
      setMessages((prev) => sortChatMessages([...prev, data.message!]));
      setDraftInput("");
    } finally {
      setSending(false);
    }
  }

  async function handleSendTemplate() {
    if (!selectedConv || !selectedTemplateId || sending) return;
    setSending(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/chat/${selectedConv.id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "template", templateId: selectedTemplateId }),
      });
      const data = (await res.json()) as { ok?: boolean; message?: ChatMessageRecord; error?: string };
      if (!res.ok || !data.message) {
        setFeedback(data.error || "No se pudo enviar la plantilla.");
        return;
      }
      setMessages((prev) => sortChatMessages([...prev, data.message!]));
    } finally {
      setSending(false);
    }
  }

  async function handleRetryMessage(msg: ChatMessageRecord) {
    if (!selectedConv || !windowOpen || retryingMessageId || sending) return;
    setRetryingMessageId(msg.id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/chat/${selectedConv.id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "retry", messageId: msg.id }),
      });
      const data = (await res.json()) as { ok?: boolean; message?: ChatMessageRecord; error?: string };
      if (!res.ok || !data.message) {
        setFeedback(data.error || "No se pudo reintentar el envío del mensaje.");
        return;
      }
      setMessages((prev) => sortChatMessages([...prev, data.message!]));
    } finally {
      setRetryingMessageId(null);
    }
  }

  async function handleSuggestionAction(
    msg: ChatMessageRecord,
    action: "approve" | "discard",
    editedBody?: string
  ) {
    setSending(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/chat/suggestions/${msg.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, editedBody }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        discarded?: boolean;
        message?: ChatMessageRecord;
        error?: string;
      };
      if (!res.ok) {
        setFeedback(data.error || "No se pudo procesar la sugerencia.");
        return;
      }
      if (action === "discard") {
        setMessages((prev) => prev.filter((m) => m.id !== msg.id));
      } else if (data.message) {
        setMessages((prev) =>
          sortChatMessages(prev.map((m) => (m.id === msg.id ? data.message! : m)))
        );
      }
      setEditingSuggestionId(null);
    } finally {
      setSending(false);
    }
  }

  async function handleUpdateConversation(patch: Record<string, unknown>) {
    if (!selectedConv) return;
    const res = await fetch(`/api/chat/${selectedConv.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...patch, contact_id: selectedConv.contact_id }),
    });
    if (res.ok) {
      setConversations((prev) =>
        prev.map((c) => {
          if (c.id !== selectedConv.id) return c;
          return {
            ...c,
            ...(patch.bot_enabled !== undefined ? { bot_enabled: Boolean(patch.bot_enabled) } : {}),
            ...(patch.bot_mode_override !== undefined
              ? { bot_mode_override: patch.bot_mode_override as "auto" | "suggest" | "off" | null }
              : {}),
            ...(patch.needs_human !== undefined ? { needs_human: Boolean(patch.needs_human) } : {}),
            contacts:
              patch.lead_status && c.contacts
                ? { ...c.contacts, lead_status: String(patch.lead_status) }
                : c.contacts,
          };
        })
      );
    }
  }

  const filteredConversations = useMemo(() => {
    return conversations.filter((c) => {
      if (brandFilter !== "all" && c.active_brand_id !== brandFilter) return false;
      if (campaignFilter !== "all" && c.active_campaign_id !== campaignFilter) return false;
      if (needsHumanOnly && !c.needs_human) return false;
      if (unreadOnly && c.unread_count <= 0) return false;
      if (suggestionsOnly && !c.has_pending_suggestion) return false;
      if (leadFilter !== "all" && c.contacts?.lead_status !== leadFilter) return false;
      if (search.trim()) {
        const hay = [
          c.contacts?.first_name,
          c.contacts?.last_name,
          c.contacts?.phone,
          c.contacts?.company,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(search.trim().toLowerCase())) return false;
      }
      return true;
    });
  }, [
    conversations,
    brandFilter,
    campaignFilter,
    needsHumanOnly,
    unreadOnly,
    suggestionsOnly,
    leadFilter,
    search,
  ]);

  return (
    <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 lg:grid-rows-1 lg:min-h-0 lg:overflow-hidden">
      {/* COLUMNA 1: Bandeja */}
      <aside className="lg:col-span-3 border-r border-[#E5E5E5] bg-white flex flex-col min-h-0">
        <div className="p-3 border-b border-[#E5E5E5] bg-[#FAFAFA] space-y-2">
          <div className="relative">
            <Search size={16} strokeWidth={1.5} className="absolute left-2.5 top-2 text-[#A3A3A3]" />
            <input
              type="text"
              placeholder="Buscar conversación..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full h-8 pl-8 pr-2.5 text-[12px] bg-white border border-[#E5E5E5] rounded-[6px]"
            />
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <select
              aria-label="Filtrar chats por marca"
              value={brandFilter}
              onChange={(e) => setBrandFilter(e.target.value)}
              className="h-7 px-1.5 text-[12px] bg-white border border-[#E5E5E5] rounded-[4px]"
            >
              <option value="all">Todas marcas</option>
              {brands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Filtrar chats por campaña"
              value={campaignFilter}
              onChange={(e) => setCampaignFilter(e.target.value)}
              className="h-7 px-1.5 text-[12px] bg-white border border-[#E5E5E5] rounded-[4px]"
            >
              <option value="all">Todas campañas</option>
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <select
            aria-label="Filtrar chats por estado del lead"
            value={leadFilter}
            onChange={(e) => setLeadFilter(e.target.value)}
            className="w-full h-7 px-1.5 text-[12px] bg-white border border-[#E5E5E5] rounded-[4px]"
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

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setNeedsHumanOnly((v) => !v)}
              className={`px-2 py-0.5 text-[12px] rounded-[4px] border ${
                needsHumanOnly
                  ? "bg-[#0A0A0A] text-white border-[#0A0A0A]"
                  : "bg-white text-[#525252] border-[#E5E5E5]"
              }`}
            >
              Necesita humano
            </button>
            <button
              type="button"
              onClick={() => setUnreadOnly((v) => !v)}
              className={`px-2 py-0.5 text-[12px] rounded-[4px] border ${
                unreadOnly
                  ? "bg-[#0A0A0A] text-white border-[#0A0A0A]"
                  : "bg-white text-[#525252] border-[#E5E5E5]"
              }`}
            >
              Sin leer
            </button>
            <button
              type="button"
              onClick={() => setSuggestionsOnly((v) => !v)}
              className={`px-2 py-0.5 text-[12px] rounded-[4px] border ${
                suggestionsOnly
                  ? "bg-[#0A0A0A] text-white border-[#0A0A0A]"
                  : "bg-white text-[#525252] border-[#E5E5E5]"
              }`}
            >
              Sugerencias
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[#E5E5E5]">
          {filteredConversations.length === 0 ? (
            <div className="p-6 text-center text-[13px] text-[#525252]">
              No hay conversaciones con estos filtros.
            </div>
          ) : (
            filteredConversations.map((c) => {
              const isSelected = c.id === selectedId;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => void handleSelectConversation(c.id)}
                  className={`w-full text-left p-3 transition-colors ${
                    isSelected ? "bg-[#FAFAFA] border-l-2 border-l-[#0A0A0A]" : "bg-white hover:bg-[#FAFAFA]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold text-[#0A0A0A] truncate">
                      {c.contacts ? formatContactFullName(c.contacts) : "Contacto"}
                    </span>
                    {c.unread_count > 0 && (
                      <span className="px-1.5 py-0.5 text-[12px] font-semibold bg-[#0A0A0A] text-white rounded-[4px] tabular-nums">
                        {c.unread_count}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1 mt-1">
                    {c.brands && <BrandBadge brand={c.brands.key} />}
                    {c.needs_human && <StatusBadge tone="red">Humano</StatusBadge>}
                    {c.has_pending_suggestion && <StatusBadge tone="amber">Sugerencia</StatusBadge>}
                  </div>

                  <div className="text-[12px] text-[#A3A3A3] mt-1 tabular-nums">
                    {formatDateTimeColombia(c.last_message_at)}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* COLUMNA 2: Hilo y compositor */}
      <section className="lg:col-span-6 flex flex-col bg-[#FAFAFA] min-h-0">
        {!selectedConv ? (
          <div className="flex-1 flex items-center justify-center text-[13px] text-[#525252]">
            Selecciona una conversación en la bandeja.
          </div>
        ) : (
          <>
            {/* Header del hilo */}
            <div className="px-4 py-3 bg-white border-b border-[#E5E5E5] flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-[14px] font-semibold text-[#0A0A0A]">
                    {selectedConv.contacts
                      ? formatContactFullName(selectedConv.contacts)
                      : "Contacto"}
                  </h2>
                  {selectedConv.brands && <BrandBadge brand={selectedConv.brands.key} />}
                </div>
                <div className="text-[12px] text-[#525252] tabular-nums">
                  {selectedConv.contacts?.phone ||
                    selectedConv.contacts?.wa_id ||
                    selectedConv.contacts?.bsuid ||
                    ""}
                  {selectedConv.campaigns?.name ? ` · Campaña: ${selectedConv.campaigns.name}` : ""}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <StatusBadge tone={windowOpen ? "green" : "amber"}>
                  {windowOpen ? "Ventana 24 h abierta" : "Ventana 24 h cerrada"}
                </StatusBadge>
                <button
                  type="button"
                  onClick={() => void handleClearChat(selectedConv.id)}
                  disabled={clearingChat}
                  title="Borra los mensajes para que el agente olvide esta conversación"
                  className="h-7 px-2 inline-flex items-center gap-1.5 rounded-[6px] border border-[#E5E5E5] text-[12px] text-[#525252] hover:text-[#B91C1C] hover:border-[#B91C1C]/30 disabled:opacity-50"
                >
                  <Trash2 size={14} strokeWidth={1.5} />
                  {clearingChat ? "Borrando…" : "Borrar chat"}
                </button>
              </div>
            </div>

            {/* Mensajes */}
            <div ref={threadScrollRef} className="flex-1 min-h-0 p-4 overflow-y-auto space-y-3" data-testid="chat-thread-messages">
              {regularMessages.map((m) => {
                const isOut = m.direction === "out";
                const hasHeader = Boolean(
                  (m.type === "template" && m.template_name) || m.type === "audio"
                );
                const errorDetail =
                  isOut && m.status === "failed"
                    ? formatMessageErrorDetail(m.error, m.error_code)
                    : null;

                return (
                  <div
                    key={m.id}
                    data-testid="chat-message-item"
                    data-message-id={m.id}
                    className={`flex flex-col ${isOut ? "items-end" : "items-start"}`}
                  >
                    <div
                      className={`max-w-[82%] rounded-[6px] overflow-hidden text-[13px] leading-relaxed ${
                        isOut
                          ? "bg-[#0A0A0A] text-white"
                          : "bg-white text-[#0A0A0A] border border-[#E5E5E5]"
                      }`}
                    >
                      {hasHeader && (
                        <div className="px-3.5 pt-2.5">
                          {m.type === "template" && m.template_name && (
                            <div className="flex items-center gap-1 text-[12px] opacity-80 mb-1">
                              <FileText size={14} strokeWidth={1.5} />
                              <span>Plantilla: {m.template_name}</span>
                            </div>
                          )}

                          {m.type === "audio" && (
                            <div
                              className={`flex items-center gap-1 text-[12px] mb-1 ${
                                isOut ? "text-white/75" : "text-[#525252]"
                              }`}
                            >
                              <Mic size={14} strokeWidth={1.5} />
                              <span>Nota de voz transcrita</span>
                            </div>
                          )}
                        </div>
                      )}

                      {!isOut && isViewableMediaType(m.type) && <InboundMedia message={m} />}

                      <InteractivePreview
                        body={isViewableMediaType(m.type) ? mediaCaption(m.body) : m.body}
                        transcript={m.transcript}
                        interactive={m.interactive}
                        isOut={isOut}
                        hasHeader={hasHeader}
                        meta={
                          <div className="flex items-center justify-end gap-1.5 text-[12px] opacity-75 tabular-nums">
                            <span>{formatDateTimeColombia(m.created_at)}</span>
                            {isOut && m.status === "sent" && <Check size={14} strokeWidth={1.5} />}
                            {isOut && (m.status === "delivered" || m.status === "read") && (
                              <CheckCheck size={14} strokeWidth={1.5} />
                            )}
                            {isOut && m.status === "failed" && (
                              <AlertCircle size={14} strokeWidth={1.5} aria-hidden="true" />
                            )}
                          </div>
                        }
                      />
                    </div>

                    {isOut && m.status === "failed" && errorDetail && (
                      <div className="mt-1 flex items-center justify-end gap-2 text-[12px]">
                        <div className="relative group inline-flex items-center">
                          <button
                            type="button"
                            title={errorDetail}
                            aria-describedby={`msg-err-${m.id}`}
                            className="inline-flex items-center gap-1 text-[#B91C1C] focus:outline-none focus:underline"
                          >
                            <AlertCircle size={14} strokeWidth={1.5} />
                            <span>{m.error_code ? `Error ${m.error_code}` : "No enviado"}</span>
                          </button>
                          <span
                            id={`msg-err-${m.id}`}
                            role="tooltip"
                            className="pointer-events-none hidden group-hover:block group-focus-within:block absolute bottom-full right-0 mb-1.5 z-20 w-72 max-w-[75vw] rounded-[6px] border border-[#E5E5E5] bg-white px-2.5 py-2 text-[12px] text-[#0A0A0A] shadow-sm whitespace-pre-wrap break-words text-left"
                          >
                            {errorDetail}
                          </span>
                        </div>

                        {windowOpen && (
                          <button
                            type="button"
                            disabled={retryingMessageId === m.id || sending}
                            onClick={() => void handleRetryMessage(m)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 text-[12px] font-medium text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded-[4px] hover:border-[#0A0A0A] disabled:opacity-40"
                          >
                            <RotateCcw size={14} strokeWidth={1.5} />
                            <span>{retryingMessageId === m.id ? "Reenviando..." : "Reintentar"}</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Borrador del modo sugerido encima del campo de texto (§8 Fase 06) */}
            {pendingSuggestions.map((sug) => (
              <div
                key={sug.id}
                aria-label="Borrador sugerido por el bot"
                className="mx-4 mb-2 p-3 bg-white border border-[#0A0A0A] rounded-[6px] space-y-2"
              >
                <div className="flex items-center justify-between">
                  <StatusBadge tone="amber">Sugerencia del bot (sin enviar)</StatusBadge>
                  <div className="flex items-center gap-1.5">
                    {editingSuggestionId === sug.id ? (
                      <button
                        type="button"
                        disabled={sending}
                        onClick={() =>
                          void handleSuggestionAction(sug, "approve", editingSuggestionText)
                        }
                        className="px-2.5 py-1 text-[12px] font-medium text-white bg-[#0A0A0A] rounded-[4px]"
                      >
                        Enviar editado
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={sending}
                          onClick={() => void handleSuggestionAction(sug, "approve")}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[12px] font-medium text-white bg-[#0A0A0A] rounded-[4px]"
                        >
                          <Send size={14} strokeWidth={1.5} />
                          <span>Enviar</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSuggestionId(sug.id);
                            setEditingSuggestionText(sug.body || "");
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[12px] border border-[#E5E5E5] rounded-[4px] bg-white"
                        >
                          <Edit3 size={14} strokeWidth={1.5} />
                          <span>Editar</span>
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      disabled={sending}
                      onClick={() => void handleSuggestionAction(sug, "discard")}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[12px] text-[#B91C1C] border border-[#B91C1C]/20 rounded-[4px] bg-white"
                    >
                      <Trash2 size={14} strokeWidth={1.5} />
                      <span>Descartar</span>
                    </button>
                  </div>
                </div>

                {editingSuggestionId === sug.id ? (
                  <textarea
                    rows={3}
                    value={editingSuggestionText}
                    onChange={(e) => setEditingSuggestionText(e.target.value)}
                    className="w-full p-2 text-[13px] border border-[#E5E5E5] rounded-[6px]"
                  />
                ) : (
                  <p className="text-[13px] text-[#0A0A0A] whitespace-pre-wrap">{sug.body}</p>
                )}
              </div>
            ))}

            {feedback && (
              <div className="mx-4 mb-2 px-3 py-2 rounded-[6px] bg-[#B91C1C]/5 border border-[#B91C1C]/20 text-[12px] text-[#B91C1C]">
                {feedback}
              </div>
            )}

            {/* Compositor (bloqueado fuera de 24 h -> solo plantillas aprobadas) */}
            <div className="p-3 bg-white border-t border-[#E5E5E5] space-y-2">
              {windowOpen ? (
                <form onSubmit={handleSendText} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={draftInput}
                    onChange={(e) => setDraftInput(e.target.value)}
                    placeholder="Responder al contacto (pausa el bot según la memoria)..."
                    aria-label="Responder al contacto"
                    className="flex-1 h-9 px-3 text-[13px] border border-[#E5E5E5] rounded-[6px] focus:outline-none focus:border-[#0A0A0A]"
                  />
                  <button
                    type="submit"
                    disabled={sending || !draftInput.trim()}
                    className="inline-flex items-center gap-1.5 h-9 px-3 text-[13px] font-medium text-white bg-[#0A0A0A] rounded-[6px] disabled:opacity-40"
                  >
                    <Send size={16} strokeWidth={1.5} />
                    <span>Enviar</span>
                  </button>
                </form>
              ) : null}
              {windowOpen ? (
                <details className="text-[12px] text-[#525252]">
                  <summary className="cursor-pointer select-none">Enviar una plantilla aprobada</summary>
                  <div className="pt-2">
                      <div className="flex items-center gap-2">
                        <select
                          aria-label="Seleccionar plantilla aprobada"
                          value={selectedTemplateId}
                          onChange={(e) => setSelectedTemplateId(e.target.value)}
                          className="flex-1 h-9 px-3 text-[13px] bg-white border border-[#E5E5E5] rounded-[6px]"
                        >
                          {approvedTemplates.length === 0 ? (
                            <option value="">No hay plantillas aprobadas</option>
                          ) : (
                            approvedTemplates.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.name}
                              </option>
                            ))
                          )}
                        </select>
                        <button
                          type="button"
                          disabled={sending || !selectedTemplateId}
                          onClick={() => void handleSendTemplate()}
                          className="h-9 px-3 text-[13px] font-medium text-white bg-[#0A0A0A] rounded-[6px] disabled:opacity-40"
                        >
                          Enviar plantilla
                        </button>
                      </div>
                  </div>
                </details>
              ) : (
                <div className="space-y-2">
                  <div className="text-[12px] text-[#B45309] bg-[#B45309]/5 border border-[#B45309]/20 rounded-[6px] px-3 py-2">
                    Fuera de la ventana de 24 horas. El campo de texto está bloqueado; envía una
                    plantilla aprobada por Meta para reabrir la conversación.
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      disabled
                      aria-label="Responder al contacto"
                      placeholder="Bloqueado fuera de ventana de 24 h"
                      className="hidden"
                    />
                    <select
                      aria-label="Seleccionar plantilla aprobada"
                      value={selectedTemplateId}
                      onChange={(e) => setSelectedTemplateId(e.target.value)}
                      className="flex-1 h-9 px-3 text-[13px] bg-white border border-[#E5E5E5] rounded-[6px]"
                    >
                      {approvedTemplates.length === 0 ? (
                        <option value="">No hay plantillas aprobadas</option>
                      ) : (
                        approvedTemplates.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))
                      )}
                    </select>
                    <button
                      type="button"
                      disabled={sending || !selectedTemplateId}
                      onClick={() => void handleSendTemplate()}
                      className="h-9 px-3 text-[13px] font-medium text-white bg-[#0A0A0A] rounded-[6px] disabled:opacity-40"
                    >
                      Enviar plantilla
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </section>

      {/* COLUMNA 3: Panel lateral del contacto y bot por chat */}
      <aside className="lg:col-span-3 border-l border-[#E5E5E5] bg-white p-4 space-y-5 overflow-y-auto">
        {!selectedConv || !selectedConv.contacts ? (
          <div className="text-[13px] text-[#525252]">Sin contacto seleccionado.</div>
        ) : (
          <>
            {/* Controles del bot por chat */}
            <div className="p-3 border border-[#E5E5E5] rounded-[6px] bg-[#FAFAFA] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-semibold text-[#0A0A0A]">Bot en este chat</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={selectedConv.bot_enabled}
                  aria-label="Activar o pausar bot en este chat"
                  onClick={() =>
                    void handleUpdateConversation({
                      bot_enabled: !selectedConv.bot_enabled,
                      bot_paused_until: null,
                    })
                  }
                  className={`relative inline-flex h-5 w-9 items-center rounded-full ${
                    selectedConv.bot_enabled ? "bg-[#0A0A0A]" : "bg-[#E5E5E5]"
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                      selectedConv.bot_enabled ? "translate-x-4" : "translate-x-1"
                    }`}
                  />
                </button>
              </div>

              <div>
                <label className="block text-[12px] text-[#525252] mb-1">Modo del bot</label>
                <select
                  aria-label="Modo del bot para este chat"
                  value={selectedConv.bot_mode_override || "inherit"}
                  onChange={(e) =>
                    void handleUpdateConversation({
                      bot_mode_override: e.target.value === "inherit" ? null : e.target.value,
                    })
                  }
                  className="w-full h-8 px-2 text-[12px] bg-white border border-[#E5E5E5] rounded-[6px]"
                >
                  <option value="inherit">Heredar de la marca</option>
                  <option value="auto">Automático</option>
                  <option value="suggest">Sugerido</option>
                  <option value="off">Apagado</option>
                </select>
              </div>

              {selectedConv.needs_human && (
                <button
                  type="button"
                  onClick={() => void handleUpdateConversation({ needs_human: false })}
                  className="w-full h-8 text-[12px] font-medium text-[#0A0A0A] bg-white border border-[#E5E5E5] rounded-[6px]"
                >
                  Marcar alerta humano como resuelta
                </button>
              )}
            </div>

            {/* Estado del lead editable */}
            <div>
              <label className="block text-[12px] font-medium text-[#525252] mb-1">
                Estado del lead
              </label>
              <select
                aria-label="Estado del lead"
                value={selectedConv.contacts.lead_status}
                onChange={(e) => void handleUpdateConversation({ lead_status: e.target.value })}
                className="w-full h-9 px-2.5 text-[13px] bg-white border border-[#E5E5E5] rounded-[6px]"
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

            {/* Datos y etiquetas */}
            <div className="space-y-2 text-[12px]">
              <div className="font-semibold text-[#0A0A0A]">Datos del contacto</div>
              <div className="flex flex-wrap gap-1">
                {(selectedConv.contacts.contact_brands || []).map((cb, idx) =>
                  cb.brands ? <BrandBadge key={idx} brand={cb.brands.key} /> : null
                )}
              </div>
              <div className="space-y-1 text-[#525252]">
                <div>Empresa: {selectedConv.contacts.company || "—"}</div>
                <div>Cargo: {selectedConv.contacts.role || "—"}</div>
                <div>Ciudad: {selectedConv.contacts.city || "—"}</div>
                <div>Correo: {selectedConv.contacts.email || "—"}</div>
              </div>
            </div>

            {/* Campos personalizados */}
            {selectedConv.contacts.custom_fields &&
              Object.keys(selectedConv.contacts.custom_fields).length > 0 && (
                <div className="space-y-1.5 text-[12px] border-t border-[#E5E5E5] pt-3">
                  <div className="font-semibold text-[#0A0A0A]">Campos personalizados</div>
                  {Object.entries(selectedConv.contacts.custom_fields).map(([k, v]) => (
                    <div key={k} className="flex justify-between text-[#525252]">
                      <span>{k}</span>
                      <span className="font-medium text-[#0A0A0A]">{String(v)}</span>
                    </div>
                  ))}
                </div>
              )}

            {/* Citas */}
            <div className="space-y-2 text-[12px] border-t border-[#E5E5E5] pt-3">
              <div className="font-semibold text-[#0A0A0A]">Citas ({appointments.length})</div>
              {appointments.length === 0 ? (
                <p className="text-[#525252]">Sin citas registradas.</p>
              ) : (
                appointments.map((a) => (
                  <div key={a.id} className="p-2 border border-[#E5E5E5] rounded-[6px] bg-[#FAFAFA]">
                    <div className="font-medium text-[#0A0A0A]">{a.service}</div>
                    <div className="text-[#525252] tabular-nums mt-0.5">
                      {formatDateTimeColombia(a.start_at)} · {a.status}
                    </div>
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </aside>
    </div>
  );
}

/** Quita la etiqueta ([Imagen], [Documento: x]...) y deja solo el texto que escribió el contacto. */
function mediaCaption(body: string | null): string | null {
  if (!body) return null;
  const rest = body.replace(/^\[(Imagen|Video|Sticker|Documento[^\]]*|Mensaje de tipo [a-z]+)\]\s*/i, "").trim();
  return rest || null;
}

function InboundMedia({ message }: { message: ChatMessageRecord }) {
  const url = `/api/media/message/${message.id}`;
  const raw = (message.raw || {}) as Record<string, { filename?: string } | undefined>;
  const filename = raw[message.type]?.filename || null;
  const [failed, setFailed] = useState(false);

  const downloadLink = (
    <a
      href={`${url}?download=1`}
      className="inline-flex items-center gap-1 text-[12px] font-medium text-[#0A0A0A] underline underline-offset-2"
    >
      <Download size={14} strokeWidth={1.5} />
      Descargar
    </a>
  );

  if (message.type === "document") {
    return (
      <div className="px-3.5 pt-2.5 flex items-center gap-2.5">
        <FileText size={20} strokeWidth={1.5} className="shrink-0 text-[#525252]" />
        <div className="min-w-0">
          <div className="text-[13px] font-medium text-[#0A0A0A] truncate">{filename || "Documento"}</div>
          <div className="flex items-center gap-3 mt-0.5">
            <a href={url} target="_blank" rel="noopener noreferrer" className="text-[12px] text-[#0A0A0A] underline underline-offset-2">
              Abrir
            </a>
            {downloadLink}
          </div>
        </div>
      </div>
    );
  }

  if (message.type === "video") {
    return (
      <div className="px-3.5 pt-2.5 space-y-1.5">
        <video controls preload="metadata" src={url} className="max-h-80 max-w-full rounded-[4px] bg-black" />
        {downloadLink}
      </div>
    );
  }

  return (
    <div className="px-3.5 pt-2.5 space-y-1.5">
      {failed ? (
        <div className="text-[12px] text-[#B45309]">No se pudo cargar la imagen. Intenta descargarla.</div>
      ) : (
        <a href={url} target="_blank" rel="noopener noreferrer" title="Abrir en tamaño completo">
          {/* eslint-disable-next-line @next/next/no-img-element -- archivo privado servido por la API */}
          <img
            src={url}
            alt="Imagen enviada por el contacto"
            loading="lazy"
            onError={() => setFailed(true)}
            className={`${message.type === "sticker" ? "max-h-32" : "max-h-80"} max-w-full rounded-[4px] border border-[#E5E5E5]`}
          />
        </a>
      )}
      {downloadLink}
    </div>
  );
}
