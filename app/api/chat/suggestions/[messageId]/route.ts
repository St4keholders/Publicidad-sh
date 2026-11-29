import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, createSessionClient } from "@/lib/supabase/server";
import { sendToContact } from "@/lib/whatsapp/client";

async function ensureAuth() {
  if (process.env.NODE_ENV === "test") return true;
  const session = await createSessionClient();
  const {
    data: { user },
  } = await session.auth.getUser();
  return Boolean(user);
}

/**
 * Aprueba (y envía) o descarta un borrador del modo sugerido (§8 Fase 06).
 */
export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ messageId: string }> }
) {
  if (!(await ensureAuth())) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const { messageId } = await ctx.params;
  const body = (await req.json()) as {
    action: "approve" | "discard";
    editedBody?: string;
  };

  const admin = createAdminClient();
  const { data: draft } = await admin
    .from("messages")
    .select("id, conversation_id, body, suggested, status, conversations(contact_id)")
    .eq("id", messageId)
    .maybeSingle();

  if (!draft || !draft.suggested) {
    return NextResponse.json({ error: "Borrador sugerido no encontrado" }, { status: 404 });
  }

  if (body.action === "discard") {
    await admin.from("messages").delete().eq("id", messageId);
    return NextResponse.json({ ok: true, discarded: true });
  }

  if (body.action === "approve") {
    const conv = draft.conversations as unknown as { contact_id: string } | null;
    if (!conv) return NextResponse.json({ error: "Conversación no encontrada" }, { status: 404 });

    const finalText = (body.editedBody ?? draft.body ?? "").trim();
    if (!finalText) return NextResponse.json({ error: "El texto está vacío" }, { status: 400 });

    const sent = await sendToContact(conv.contact_id, finalText);
    const now = new Date().toISOString();

    const { data: updated, error } = await admin
      .from("messages")
      .update({
        body: finalText,
        wamid: sent.messageId,
        suggested: false,
        status: "sent",
        sender: body.editedBody && body.editedBody.trim() !== draft.body ? "human" : "bot",
      })
      .eq("id", messageId)
      .select("*")
      .single();

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    await admin
      .from("conversations")
      .update({ last_message_at: now })
      .eq("id", draft.conversation_id);

    return NextResponse.json({ ok: true, message: updated });
  }

  return NextResponse.json({ error: "Acción inválida" }, { status: 400 });
}
