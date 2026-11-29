import { describe, it, expect, afterAll } from "vitest";
import crypto from "crypto";
import { NextRequest } from "next/server";
import { GET, POST, processWebhookPayload, type WhatsAppWebhookPayload } from "@/app/api/webhooks/whatsapp/route";
import { createAdminClient } from "@/lib/supabase/server";
import { getConfig } from "@/lib/config";
import { isOptOutMessage } from "@/lib/whatsapp/opt-out";

const createdContactIds: string[] = [];
const createdCampaignIds: string[] = [];

function signBody(body: string): string {
  const secret = getConfig().META_APP_SECRET;
  return `sha256=${crypto.createHmac("sha256", secret).update(body).digest("hex")}`;
}

function makePostRequest(payload: WhatsAppWebhookPayload, signatureOverride?: string | null) {
  const raw = JSON.stringify(payload);
  const headers = new Headers({
    "content-type": "application/json",
    "x-mock-openai": "true",
  });
  if (signatureOverride !== null) {
    headers.set("x-hub-signature-256", signatureOverride ?? signBody(raw));
  }
  return new NextRequest("http://localhost:3000/api/webhooks/whatsapp", {
    method: "POST",
    headers,
    body: raw,
  });
}

afterAll(async () => {
  const supabase = createAdminClient();
  if (createdCampaignIds.length > 0) {
    await supabase.from("campaigns").delete().in("id", createdCampaignIds);
  }
  if (createdContactIds.length > 0) {
    await supabase.from("contacts").delete().in("id", createdContactIds);
  }
  // Seguridad adicional: limpiar cualquier contacto TEST- creado por esta suite
  await supabase.from("contacts").delete().like("wa_id", "TEST-F01-%");
});

describe("Fase 01 · Webhook, BSUID, memoria por marca y opt-out global", () => {
  it("GET verifica token correcto (200) e incorrecto (403)", async () => {
    const token = getConfig().WHATSAPP_VERIFY_TOKEN;
    const validReq = new NextRequest(
      `http://localhost:3000/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(token)}&hub.challenge=challenge-123`
    );
    const validRes = await GET(validReq);
    expect(validRes.status).toBe(200);
    expect(await validRes.text()).toBe("challenge-123");

    const invalidReq = new NextRequest(
      "http://localhost:3000/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong-token&hub.challenge=challenge-123"
    );
    const invalidRes = await GET(invalidReq);
    expect(invalidRes.status).toBe(403);
  });

  it("POST rechaza firma faltante o inválida con 401", async () => {
    const payload: WhatsAppWebhookPayload = { object: "whatsapp_business_account", entry: [] };
    const missingSigRes = await POST(makePostRequest(payload, null));
    expect(missingSigRes.status).toBe(401);

    const invalidSigRes = await POST(makePostRequest(payload, "sha256=0000invalid"));
    expect(invalidSigRes.status).toBe(401);
  });

  it("ignora completamente eventos de otro phone_number_id", async () => {
    const supabase = createAdminClient();
    const waId = `TEST-F01-OTHER-${Date.now()}`;
    const payload: WhatsAppWebhookPayload = {
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              field: "messages",
              value: {
                metadata: { phone_number_id: "9999999999999999" },
                contacts: [{ wa_id: waId, profile: { name: "Otro Numero" } }],
                messages: [
                  {
                    id: `wamid.TEST-OTHER-${Date.now()}`,
                    from: waId,
                    type: "text",
                    text: { body: "No debe ingresarse" },
                  },
                ],
              },
            },
          ],
        },
      ],
    };

    const res = await POST(makePostRequest(payload));
    expect(res.status).toBe(200);

    const { data: found } = await supabase
      .from("contacts")
      .select("id")
      .eq("wa_id", waId)
      .maybeSingle();
    expect(found).toBeNull();
  });

  it("ignora wamid duplicado e ingresa correctamente un contacto BSUID sin teléfono", async () => {
    const supabase = createAdminClient();
    const phoneId = getConfig().WHATSAPP_PHONE_NUMBER_ID;
    const bsuid = `TEST-F01-BSUID.${Date.now()}`;
    const wamid = `wamid.TEST-F01-DUP-${Date.now()}`;

    const payload: WhatsAppWebhookPayload = {
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              field: "messages",
              value: {
                metadata: { phone_number_id: phoneId },
                contacts: [{ user_id: bsuid, profile: { name: "Contacto BSUID", username: "usuario_bsuid" } }],
                messages: [
                  {
                    id: wamid,
                    from_user_id: bsuid,
                    type: "text",
                    text: { body: "Hola desde BSUID" },
                  },
                ],
              },
            },
          ],
        },
      ],
    };

    await processWebhookPayload(payload, { mockOpenAI: true });
    await processWebhookPayload(payload, { mockOpenAI: true });

    const { data: contact } = await supabase
      .from("contacts")
      .select("id, bsuid, consent_status, consent_origin")
      .eq("bsuid", bsuid)
      .single();

    expect(contact).toBeTruthy();
    if (!contact) throw new Error("Expected contact");
    createdContactIds.push(contact.id);
    expect(contact.consent_status).toBe("opted_in");
    expect(contact.consent_origin).toBe("escribio_primero");

    const { data: msgs } = await supabase
      .from("messages")
      .select("id, wamid, direction")
      .eq("wamid", wamid);
    expect(msgs?.length).toBe(1);
  });

  it("un contacto que responde a una campaña de LECTA recibe respuesta con la memoria de LECTA (simulado)", async () => {
    const supabase = createAdminClient();
    const phoneId = getConfig().WHATSAPP_PHONE_NUMBER_ID;
    const { data: lecta } = await supabase.from("brands").select("id").eq("key", "lecta").single();
    expect(lecta).toBeTruthy();

    const phone = `TEST-F01-57300${Math.floor(1000000 + Math.random() * 8999999)}`;
    const { data: contact, error: cErr } = await supabase
      .from("contacts")
      .insert({
        wa_id: phone,
        phone,
        first_name: "Rector",
        company: "Colegio Prueba",
        consent_status: "opted_in",
      })
      .select("id")
      .single();
    expect(cErr).toBeNull();
    createdContactIds.push(contact!.id);

    const { data: campaign, error: campErr } = await supabase
      .from("campaigns")
      .insert({
        brand_id: lecta!.id,
        name: "TEST-Campaña LECTA",
        objective: "appointment",
        status: "running",
      })
      .select("id")
      .single();
    expect(campErr).toBeNull();
    createdCampaignIds.push(campaign!.id);

    await supabase.from("campaign_recipients").insert({
      campaign_id: campaign!.id,
      contact_id: contact!.id,
      status: "delivered",
      sent_at: new Date().toISOString(),
    });

    const payload: WhatsAppWebhookPayload = {
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              field: "messages",
              value: {
                metadata: { phone_number_id: phoneId },
                contacts: [{ wa_id: phone, profile: { name: "Rector Prueba" } }],
                messages: [
                  {
                    id: `wamid.TEST-LECTA-${Date.now()}`,
                    from: phone,
                    type: "text",
                    text: { body: "Hola, quiero conocer sobre los simulacros ICFES" },
                  },
                ],
              },
            },
          ],
        },
      ],
    };

    await processWebhookPayload(payload, { mockOpenAI: true });

    const { data: conv } = await supabase
      .from("conversations")
      .select("id, active_brand_id, active_campaign_id")
      .eq("contact_id", contact!.id)
      .single();

    expect(conv?.active_brand_id).toBe(lecta!.id);
    expect(conv?.active_campaign_id).toBe(campaign!.id);

    const { data: botMessages } = await supabase
      .from("messages")
      .select("body, sender")
      .eq("conversation_id", conv!.id)
      .eq("sender", "bot");

    expect(botMessages && botMessages.length > 0).toBe(true);
    expect(botMessages![0].body).toContain("LECTA");

    const { data: runs } = await supabase
      .from("agent_runs")
      .select("brand_id")
      .eq("conversation_id", conv!.id);
    expect(runs?.[0]?.brand_id).toBe(lecta!.id);
  });

  it('"No me interesa" (botón o texto) da de baja global en las tres marcas', async () => {
    expect(isOptOutMessage("No me interesa")).toBe(true);
    expect(isOptOutMessage("STOP por favor")).toBe(true);
    expect(isOptOutMessage("Quiero eliminar mis datos")).toBe(true);
    expect(isOptOutMessage("Hola, sí me interesa")).toBe(false);

    const supabase = createAdminClient();
    const phoneId = getConfig().WHATSAPP_PHONE_NUMBER_ID;
    const { data: brands } = await supabase.from("brands").select("id, key");
    expect(brands?.length).toBe(3);

    const phone = `TEST-F01-57301${Math.floor(1000000 + Math.random() * 8999999)}`;
    const { data: contact } = await supabase
      .from("contacts")
      .insert({ wa_id: phone, phone, first_name: "Contacto OptOut", consent_status: "opted_in" })
      .select("id")
      .single();
    createdContactIds.push(contact!.id);

    // Asociar a las 3 marcas y encolarlo en 2 campañas de marcas distintas
    await supabase.from("contact_brands").insert(
      brands!.map((b) => ({ contact_id: contact!.id, brand_id: b.id }))
    );

    const mirentaya = brands!.find((b) => b.key === "mirentaya")!;
    const lecta = brands!.find((b) => b.key === "lecta")!;

    const { data: c1 } = await supabase
      .from("campaigns")
      .insert({ brand_id: mirentaya.id, name: "TEST-OptOut-Mirentaya", objective: "appointment", status: "running" })
      .select("id")
      .single();
    const { data: c2 } = await supabase
      .from("campaigns")
      .insert({ brand_id: lecta.id, name: "TEST-OptOut-LECTA", objective: "appointment", status: "running" })
      .select("id")
      .single();
    createdCampaignIds.push(c1!.id, c2!.id);

    await supabase.from("campaign_recipients").insert([
      { campaign_id: c1!.id, contact_id: contact!.id, status: "delivered", sent_at: new Date().toISOString() },
      { campaign_id: c2!.id, contact_id: contact!.id, status: "queued" },
    ]);

    const payload: WhatsAppWebhookPayload = {
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              field: "messages",
              value: {
                metadata: { phone_number_id: phoneId },
                contacts: [{ wa_id: phone }],
                messages: [
                  {
                    id: `wamid.TEST-OPTOUT-${Date.now()}`,
                    from: phone,
                    type: "button",
                    button: { text: "No me interesa", payload: "No me interesa" },
                  },
                ],
              },
            },
          ],
        },
      ],
    };

    await processWebhookPayload(payload, { mockOpenAI: true });

    const { data: updatedContact } = await supabase
      .from("contacts")
      .select("consent_status, opted_out_at, lead_status")
      .eq("id", contact!.id)
      .single();

    expect(updatedContact?.consent_status).toBe("opted_out");
    expect(updatedContact?.opted_out_at).toBeTruthy();
    expect(updatedContact?.lead_status).toBe("no_contactar");

    // Verificar que la campaña pendiente de la otra marca (LECTA) también lo excluyó
    const { data: lectaRec } = await supabase
      .from("campaign_recipients")
      .select("status, exclusion_reason")
      .eq("campaign_id", c2!.id)
      .eq("contact_id", contact!.id)
      .single();
    expect(lectaRec?.status).toBe("excluded");
    expect(lectaRec?.exclusion_reason).toBe("opted_out");
  });
});
