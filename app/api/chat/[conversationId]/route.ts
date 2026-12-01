import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, createSessionClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/database.types";

async function ensureAuth() {
  if (process.env.NODE_ENV === "test") return true;
  const session = await createSessionClient();
  const {
    data: { user },
  } = await session.auth.getUser();
  return Boolean(user);
}

export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ conversationId: string }> }
) {
  if (!(await ensureAuth())) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const { conversationId } = await ctx.params;
  const admin = createAdminClient();

  const { data: conv } = await admin
    .from("conversations")
    .select(
      "*, contacts(*, contact_brands(brands(id, key, name))), brands(id, key, name), campaigns(id, name)"
    )
    .eq("id", conversationId)
    .maybeSingle();

  if (!conv) {
    return NextResponse.json({ error: "Conversación no encontrada" }, { status: 404 });
  }

  const [messagesRes, appointmentsRes] = await Promise.all([
    admin
      .from("messages")
      .select("*")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .limit(200),
    admin
      .from("appointments")
      .select("id, service, start_at, end_at, modality, status, meet_link, brands(key, name)")
      .eq("contact_id", conv.contact_id)
      .order("start_at", { ascending: false })
      .limit(20),
  ]);

  // Marcar conversación como leída al abrirla
  if (conv.unread_count > 0) {
    await admin.from("conversations").update({ unread_count: 0 }).eq("id", conversationId);
  }

  return NextResponse.json({
    conversation: { ...conv, unread_count: 0 },
    messages: messagesRes.data || [],
    appointments: appointmentsRes.data || [],
  });
}

export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ conversationId: string }> }
) {
  if (!(await ensureAuth())) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const { conversationId } = await ctx.params;
  const body = (await req.json()) as {
    bot_enabled?: boolean;
    bot_mode_override?: "auto" | "suggest" | "off" | null;
    needs_human?: boolean;
    bot_paused_until?: string | null;
    lead_status?: string;
    contact_id?: string;
  };

  const admin = createAdminClient();
  const patch: Database["public"]["Tables"]["conversations"]["Update"] = {};
  if (body.bot_enabled !== undefined) patch.bot_enabled = body.bot_enabled;
  if (body.bot_mode_override !== undefined) patch.bot_mode_override = body.bot_mode_override;
  if (body.needs_human !== undefined) patch.needs_human = body.needs_human;
  if (body.bot_paused_until !== undefined) patch.bot_paused_until = body.bot_paused_until;

  if (Object.keys(patch).length > 0) {
    const { error } = await admin.from("conversations").update(patch).eq("id", conversationId);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }

  if (body.lead_status && body.contact_id) {
    await admin
      .from("contacts")
      .update({
        lead_status: body.lead_status,
        updated_at: new Date().toISOString(),
      })
      .eq("id", body.contact_id);
  }

  return NextResponse.json({ ok: true });
}

/**
 * Borra el historial del chat para que el agente olvide la conversación.
 * Se conservan el contacto, sus citas y su historial de campañas.
 */
export async function DELETE(
  _req: NextRequest,
  ctx: { params: Promise<{ conversationId: string }> }
) {
  if (!(await ensureAuth())) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const { conversationId } = await ctx.params;
  const admin = createAdminClient();

  const { data: conv } = await admin
    .from("conversations")
    .select("id")
    .eq("id", conversationId)
    .maybeSingle();
  if (!conv) {
    return NextResponse.json({ error: "Conversación no encontrada" }, { status: 404 });
  }

  const { error: deleteError } = await admin.from("messages").delete().eq("conversation_id", conversationId);
  if (deleteError) {
    return NextResponse.json({ error: "No se pudo borrar el historial." }, { status: 500 });
  }

  await admin
    .from("conversations")
    .update({
      summary: null,
      active_brand_id: null,
      active_campaign_id: null,
      needs_human: false,
      bot_paused_until: null,
      unread_count: 0,
    })
    .eq("id", conversationId);

  return NextResponse.json({ ok: true });
}
