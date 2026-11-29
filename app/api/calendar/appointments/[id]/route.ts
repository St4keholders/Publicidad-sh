import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, createSessionClient } from "@/lib/supabase/server";
import { cancelCalendarEvent, rescheduleCalendarEvent } from "@/lib/google/calendar";
import { sendToContact } from "@/lib/whatsapp/client";
import { formatDateTimeColombia } from "@/lib/utils/format-colombia";

async function ensureAuth() {
  if (process.env.NODE_ENV === "test") return true;
  const session = await createSessionClient();
  const {
    data: { user },
  } = await session.auth.getUser();
  return Boolean(user);
}

const WINDOW_24H_MS = 24 * 60 * 60 * 1000;

export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  if (!(await ensureAuth())) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const { id } = await ctx.params;
  const body = (await req.json()) as {
    action: "reschedule" | "cancel" | "set_status";
    new_start_at?: string;
    duration_minutes?: number;
    status?: "attended" | "no_show" | "scheduled";
    reason?: string;
    notify_whatsapp?: boolean;
    template_id?: string | null;
  };

  const admin = createAdminClient();
  const { data: appt } = await admin
    .from("appointments")
    .select("*, brands(name)")
    .eq("id", id)
    .maybeSingle();

  if (!appt) {
    return NextResponse.json({ error: "Cita no encontrada" }, { status: 404 });
  }

  const { data: conv } = await admin
    .from("conversations")
    .select("id, last_inbound_at")
    .eq("contact_id", appt.contact_id)
    .maybeSingle();

  const lastInboundMs = conv?.last_inbound_at ? new Date(conv.last_inbound_at).getTime() : 0;
  const window24hOpen = lastInboundMs > 0 && Date.now() - lastInboundMs < WINDOW_24H_MS;

  let notifiedBy: "whatsapp_text" | "whatsapp_template" | "none" = "none";

  async function maybeNotifyClient(textNotice: string) {
    if (body.notify_whatsapp === false) return;

    if (window24hOpen) {
      const sent = await sendToContact(appt!.contact_id, textNotice);
      notifiedBy = "whatsapp_text";
      if (conv) {
        await admin.from("messages").insert({
          conversation_id: conv.id,
          wamid: sent.messageId,
          direction: "out",
          sender: "human",
          type: "text",
          body: textNotice,
          status: "sent",
        });
      }
      return;
    }

    if (body.template_id) {
      const { data: tpl } = await admin
        .from("templates")
        .select("name, language, status, body")
        .eq("id", body.template_id)
        .maybeSingle();

      if (tpl && tpl.status === "APPROVED") {
        const sent = await sendToContact(appt!.contact_id, {
          type: "template",
          templateName: tpl.name,
          languageCode: tpl.language || "es",
          components: [],
        });
        notifiedBy = "whatsapp_template";
        if (conv) {
          await admin.from("messages").insert({
            conversation_id: conv.id,
            wamid: sent.messageId,
            direction: "out",
            sender: "human",
            type: "template",
            template_name: tpl.name,
            body: tpl.body,
            status: "sent",
          });
        }
      }
    }
  }

  if (body.action === "reschedule") {
    const newStart = new Date(body.new_start_at || "");
    if (Number.isNaN(newStart.getTime())) {
      return NextResponse.json({ error: "Nueva fecha inválida." }, { status: 400 });
    }
    const existingDurationMs =
      new Date(appt.end_at).getTime() - new Date(appt.start_at).getTime();
    const durationMs = body.duration_minutes
      ? body.duration_minutes * 60 * 1000
      : Math.max(15 * 60 * 1000, existingDurationMs);
    const newEnd = new Date(newStart.getTime() + durationMs);

    if (appt.google_event_id) {
      await rescheduleCalendarEvent(appt.google_event_id, newStart, newEnd);
    }

    const { data: updated, error } = await admin
      .from("appointments")
      .update({
        start_at: newStart.toISOString(),
        end_at: newEnd.toISOString(),
        status: "rescheduled",
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select("*")
      .single();

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    await maybeNotifyClient(
      `Hola, te confirmamos que tu cita de *${appt.service}* fue reprogramada para el ${formatDateTimeColombia(newStart)} (hora Colombia).`
    );

    return NextResponse.json({
      ok: true,
      appointment: updated,
      window24hOpen,
      notifiedBy,
    });
  }

  if (body.action === "cancel") {
    if (appt.google_event_id) {
      await cancelCalendarEvent(appt.google_event_id);
    }

    const { data: updated, error } = await admin
      .from("appointments")
      .update({
        status: "cancelled",
        notes: body.reason || appt.notes,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select("*")
      .single();

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    await maybeNotifyClient(
      `Hola, te confirmamos que tu cita de *${appt.service}* programada para el ${formatDateTimeColombia(appt.start_at)} fue cancelada.${body.reason ? ` Motivo: ${body.reason}.` : ""} Si deseas reagendar, escríbenos por aquí.`
    );

    return NextResponse.json({
      ok: true,
      appointment: updated,
      window24hOpen,
      notifiedBy,
    });
  }

  if (body.action === "set_status" && body.status) {
    const { data: updated, error } = await admin
      .from("appointments")
      .update({ status: body.status, updated_at: new Date().toISOString() })
      .eq("id", id)
      .select("*")
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, appointment: updated });
  }

  return NextResponse.json({ error: "Acción inválida" }, { status: 400 });
}
