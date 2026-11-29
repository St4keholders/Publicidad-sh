import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, createSessionClient } from "@/lib/supabase/server";

async function ensureAuth() {
  if (process.env.NODE_ENV === "test") return true;
  const session = await createSessionClient();
  const {
    data: { user },
  } = await session.auth.getUser();
  return Boolean(user);
}

export async function GET(req: NextRequest) {
  if (!(await ensureAuth())) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const sp = req.nextUrl.searchParams;
  const brandId = sp.get("brandId");
  const campaignId = sp.get("campaignId");
  const needsHuman = sp.get("needsHuman") === "true";
  const unreadOnly = sp.get("unreadOnly") === "true";
  const hasSuggestions = sp.get("hasSuggestions") === "true";
  const leadStatus = sp.get("leadStatus");
  const search = sp.get("search")?.trim().toLowerCase() || "";

  const admin = createAdminClient();
  let query = admin
    .from("conversations")
    .select(
      "id, contact_id, active_brand_id, active_campaign_id, bot_enabled, bot_mode_override, bot_paused_until, status, last_inbound_at, last_message_at, unread_count, needs_human, contacts(id, first_name, last_name, phone, wa_id, bsuid, company, role, city, email, lead_status, consent_status, custom_fields, contact_brands(brands(id, key, name))), brands(id, key, name), campaigns(id, name)"
    )
    .order("last_message_at", { ascending: false })
    .limit(100);

  if (brandId && brandId !== "all") query = query.eq("active_brand_id", brandId);
  if (campaignId && campaignId !== "all") query = query.eq("active_campaign_id", campaignId);
  if (needsHuman) query = query.eq("needs_human", true);
  if (unreadOnly) query = query.gt("unread_count", 0);

  const [convsRes, pendingDraftsRes] = await Promise.all([
    query,
    admin
      .from("messages")
      .select("conversation_id")
      .eq("suggested", true)
      .eq("status", "draft"),
  ]);

  if (convsRes.error) {
    return NextResponse.json({ error: convsRes.error.message }, { status: 500 });
  }

  const draftConvIds = new Set((pendingDraftsRes.data || []).map((m) => m.conversation_id));

  const items = (convsRes.data || [])
    .map((c) => ({
      ...c,
      has_pending_suggestion: draftConvIds.has(c.id),
    }))
    .filter((c) => {
      if (hasSuggestions && !c.has_pending_suggestion) return false;
      const contact = c.contacts as unknown as {
        first_name: string | null;
        last_name: string | null;
        phone: string | null;
        wa_id: string | null;
        company: string | null;
        lead_status: string;
      } | null;
      if (leadStatus && leadStatus !== "all" && contact?.lead_status !== leadStatus) {
        return false;
      }
      if (search) {
        const hay = [
          contact?.first_name,
          contact?.last_name,
          contact?.phone,
          contact?.wa_id,
          contact?.company,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

  return NextResponse.json({ items });
}
