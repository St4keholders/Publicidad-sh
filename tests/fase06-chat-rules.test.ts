import { describe, it, expect, afterAll } from "vitest";
import { NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { processWebhookPayload } from "@/app/api/webhooks/whatsapp/route";
import { POST as sendChatMsg } from "@/app/api/chat/[conversationId]/messages/route";
import { POST as suggestionAction } from "@/app/api/chat/suggestions/[messageId]/route";
import { getConfig } from "@/lib/config";

const createdContactIds: string[] = [];

afterAll(async () => {
  if (createdContactIds.length > 0) {
    const supabase = createAdminClient();
    await supabase.from("contacts").delete().in("id", createdContactIds);
  }
});

describe("Fase 06 · Ventana 24 h y modo sugerido (sin envío hasta aprobar)", () => {
  it("fuera de 24 h el endpoint rechaza mensajes de texto libre con 400", async () => {
    const supabase = createAdminClient();
    const phone = `TEST-F06-24H-${Date.now()}`;
    const { data: contact } = await supabase
      .from("contacts")
      .insert({ wa_id: phone, phone, first_name: "Ventana Cerrada" })
      .select("id")
      .single();
    createdContactIds.push(contact!.id);

    const oldInbound = new Date(Date.now() - 26 * 60 * 60 * 1000).toISOString();
    const { data: conv } = await supabase
      .from("conversations")
      .insert({ contact_id: contact!.id, last_inbound_at: oldInbound })
      .select("id")
      .single();

    const req = new NextRequest(`http://localhost:3000/api/chat/${conv!.id}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "text", text: "Intento fuera de 24 horas" }),
    });
    const res = await sendChatMsg(req, { params: Promise.resolve({ conversationId: conv!.id }) });
    expect(res.status).toBe(400);
  });

  it("en modo sugerido el bot guarda borrador sin enviar a WhatsApp hasta aprobar manualmente", async () => {
    const supabase = createAdminClient();
    const phoneId = getConfig().WHATSAPP_PHONE_NUMBER_ID;
    const { data: mirentaya } = await supabase.from("brands").select("id").eq("key", "mirentaya").single();

    const phone = `TEST-F06-SUG-${Date.now()}`;
    const { data: contact } = await supabase
      .from("contacts")
      .insert({ wa_id: phone, phone, first_name: "Cliente Sugerido" })
      .select("id")
      .single();
    createdContactIds.push(contact!.id);

    const { data: conv } = await supabase
      .from("conversations")
      .insert({
        contact_id: contact!.id,
        active_brand_id: mirentaya!.id,
        bot_enabled: true,
        bot_mode_override: "suggest",
      })
      .select("id")
      .single();

    await processWebhookPayload(
      {
        object: "whatsapp_business_account",
        entry: [
          {
            changes: [
              {
                field: "messages",
                value: {
                  metadata: { phone_number_id: phoneId },
                  contacts: [{ wa_id: phone, profile: { name: "Cliente Sugerido" } }],
                  messages: [
                    {
                      id: `wamid.TEST-SUG-${Date.now()}`,
                      from: phone,
                      type: "text",
                      text: { body: "Quiero información de Mirentaya" },
                    },
                  ],
                },
              },
            ],
          },
        ],
      },
      { mockOpenAI: true }
    );

    // Debe haber 1 mensaje draft sugerido sin wamid (NO enviado todavía)
    const { data: drafts } = await supabase
      .from("messages")
      .select("id, body, suggested, status, wamid")
      .eq("conversation_id", conv!.id)
      .eq("direction", "out");

    expect(drafts?.length).toBe(1);
    expect(drafts![0].suggested).toBe(true);
    expect(drafts![0].status).toBe("draft");
    expect(drafts![0].wamid).toBeNull();

    // Aprobar sugerencia -> ahora sí se envía y obtiene wamid + status 'sent'
    const approveReq = new NextRequest(
      `http://localhost:3000/api/chat/suggestions/${drafts![0].id}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "approve" }),
      }
    );
    const approveRes = await suggestionAction(approveReq, {
      params: Promise.resolve({ messageId: drafts![0].id }),
    });
    expect(approveRes.status).toBe(200);

    const { data: sentMsg } = await supabase
      .from("messages")
      .select("suggested, status, wamid")
      .eq("id", drafts![0].id)
      .single();
    expect(sentMsg?.suggested).toBe(false);
    expect(sentMsg?.status).toBe("sent");
    expect(sentMsg?.wamid).toBeTruthy();
  });
});
