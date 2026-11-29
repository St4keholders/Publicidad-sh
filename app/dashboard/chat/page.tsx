import { Suspense } from "react";
import { connection } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import {
  ChatGeneralWorkspace,
  type ApprovedTemplateOption,
  type ChatAppointmentItem,
  type ChatConversationItem,
  type ChatMessageRecord,
} from "@/components/dashboard/chat/ChatGeneralWorkspace";
import type { BrandKey } from "@/components/ui/BrandBadge";

async function loadChatData(sp: Record<string, string | string[] | undefined>) {
  const admin = createAdminClient();
  const initialNowMs = Date.now();

  const [brandsRes, campsRes, templatesRes, convsRes, draftsRes] = await Promise.all([
    admin.from("brands").select("id, key, name"),
    admin.from("campaigns").select("id, name").order("created_at", { ascending: false }).limit(50),
    admin.from("templates").select("id, name, brand_id, body").eq("status", "APPROVED"),
    admin
      .from("conversations")
      .select(
        "id, contact_id, active_brand_id, active_campaign_id, bot_enabled, bot_mode_override, bot_paused_until, last_inbound_at, last_message_at, unread_count, needs_human, contacts(id, first_name, last_name, phone, wa_id, bsuid, company, role, city, email, lead_status, consent_status, custom_fields, contact_brands(brands(id, key, name))), brands(id, key, name), campaigns(id, name)"
      )
      .order("last_message_at", { ascending: false })
      .limit(100),
    admin.from("messages").select("conversation_id").eq("suggested", true).eq("status", "draft"),
  ]);

  const draftIds = new Set((draftsRes.data || []).map((d) => d.conversation_id));
  const conversations: ChatConversationItem[] = (
    (convsRes.data || []) as unknown as ChatConversationItem[]
  ).map((c) => ({
    ...c,
    has_pending_suggestion: draftIds.has(c.id),
  }));

  const targetContactId = typeof sp.contactId === "string" ? sp.contactId : null;
  const initialSelected =
    (targetContactId && conversations.find((c) => c.contact_id === targetContactId)?.id) ||
    conversations[0]?.id ||
    null;

  let initialMessages: ChatMessageRecord[] = [];
  let initialAppointments: ChatAppointmentItem[] = [];

  if (initialSelected) {
    const selectedObj = conversations.find((c) => c.id === initialSelected);
    const [mRes, aRes] = await Promise.all([
      admin
        .from("messages")
        .select("*")
        .eq("conversation_id", initialSelected)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .limit(200),
      selectedObj
        ? admin
            .from("appointments")
            .select("id, service, start_at, modality, status, brands(key, name)")
            .eq("contact_id", selectedObj.contact_id)
            .order("start_at", { ascending: false })
            .limit(20)
        : Promise.resolve({ data: [] }),
    ]);
    initialMessages = (mRes.data || []) as unknown as ChatMessageRecord[];
    initialAppointments = (aRes.data || []) as unknown as ChatAppointmentItem[];
  }

  const order: BrandKey[] = ["mirentaya", "11diez", "lecta"];
  const brands = ((brandsRes.data || []) as Array<{ id: string; key: BrandKey; name: string }>).sort(
    (a, b) => order.indexOf(a.key) - order.indexOf(b.key)
  );

  return {
    brands,
    campaigns: campsRes.data || [],
    approvedTemplates: (templatesRes.data || []) as ApprovedTemplateOption[],
    conversations,
    initialSelected,
    initialMessages,
    initialAppointments,
    initialNowMs,
  };
}

async function ChatLoader({
  searchParamsPromise,
}: {
  searchParamsPromise: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const sp = await searchParamsPromise;
  const data = await loadChatData(sp);

  return (
    <ChatGeneralWorkspace
      brands={data.brands}
      campaigns={data.campaigns}
      approvedTemplates={data.approvedTemplates}
      initialConversations={data.conversations}
      initialSelectedConversationId={data.initialSelected}
      initialMessages={data.initialMessages}
      initialAppointments={data.initialAppointments}
      initialNowMs={data.initialNowMs}
    />
  );
}

export default function ChatPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense fallback={<div className="p-6 text-[13px] text-[#525252]">Cargando chat...</div>}>
      <ChatLoader searchParamsPromise={searchParams} />
    </Suspense>
  );
}
