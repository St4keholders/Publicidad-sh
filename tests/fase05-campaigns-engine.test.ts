import { describe, it, expect, afterAll } from "vitest";
import { NextRequest } from "next/server";
import {
  computeEffectiveDailyCap,
  estimateCampaignCompletion,
  isWithinCampaignWindow,
  runCampaignCronCycle,
} from "@/lib/campaigns/engine";
import { executeCampaignButtonAction } from "@/lib/campaigns/button-actions";
import { processWebhookPayload } from "@/app/api/webhooks/whatsapp/route";
import { PATCH as campaignPatch } from "@/app/api/campaigns/[id]/route";
import { POST as cronPost } from "@/app/api/cron/campaigns/route";
import { createAdminClient } from "@/lib/supabase/server";
import { getConfig } from "@/lib/config";

const createdCampaignIds: string[] = [];
const createdContactIds: string[] = [];
const createdTemplateIds: string[] = [];

afterAll(async () => {
  const supabase = createAdminClient();
  if (createdCampaignIds.length > 0) {
    await supabase.from("campaigns").delete().in("id", createdCampaignIds);
  }
  if (createdContactIds.length > 0) {
    await supabase.from("contacts").delete().in("id", createdContactIds);
  }
  if (createdTemplateIds.length > 0) {
    await supabase.from("templates").delete().in("id", createdTemplateIds);
  }
  await supabase.from("contacts").delete().like("wa_id", "TEST-F05-%");
  // Restaurar caché de calidad a GREEN tras probar YELLOW
  await supabase.from("settings").upsert({
    key: "messaging_limit_cache",
    value: { tier: "TIER_250", limit: 250, quality_rating: "GREEN", updated_at: null },
  });
});

/**
 * Candado: estas pruebas ejecutan el cron y simulan errores de Meta (131048 pausa TODAS las
 * campañas activas). Si la base tiene campañas reales activas o programadas, no se ejecutan,
 * para no tocar envíos reales. Corren solo con la base sin campañas reales en curso.
 */
async function hasRealActiveCampaigns(): Promise<boolean> {
  const { data } = await createAdminClient()
    .from("campaigns")
    .select("id, name")
    .in("status", ["running", "scheduled", "paused", "auto_paused"]);
  return (data || []).some((c) => !c.name.startsWith("[TEST]") && !c.name.startsWith("TEST-"));
}
// Estas pruebas escriben en la base real (campañas, contactos, eventos de calidad).
// Solo corren si se pide explícitamente con ALLOW_DB_WRITE_TESTS=1 y no hay campañas reales activas.
const skipEngineTests = process.env.ALLOW_DB_WRITE_TESTS !== "1" || (await hasRealActiveCampaigns());
if (skipEngineTests) {
  console.warn("[fase05] Omitidas: hay campañas reales activas en la base. No se simulan envíos ni errores de Meta.");
}

describe.skipIf(skipEngineTests)("Fase 05 · Dosificación, techo global, concurrencia cron, errores Meta, auto-pausa y botones", () => {
  it("campaña de 1.000 destinatarios a 100/día termina en 10 días hábiles, respetando ventana y festivos", () => {
    // 1.000 contactos a 100/día sin calentamiento -> 10 días hábiles exactos
    const est = estimateCampaignCompletion({
      totalSendable: 1000,
      dailyLimit: 100,
      sendDays: [1, 2, 3, 4, 5],
      startDate: new Date("2026-07-13T10:00:00-05:00"), // incluye festivo lunes 20 de julio (Independencia)
      warmupEnabled: false,
    });
    expect(est.businessDays).toBe(10);
    // 13,14,15,16,17 (5 días), 20 festivo (saltado), 21,22,23,24 (4 días), 27 (día 10) -> 27 jul
    expect(est.estimatedEndFormatted).toBe("lun 27 jul");

    // Verificar bloqueo fuera de ventana y en festivo de Colombia (20 de julio)
    expect(
      isWithinCampaignWindow(new Date("2026-07-20T10:00:00-05:00"), {
        window_start: "08:00",
        window_end: "18:00",
        send_days: [1, 2, 3, 4, 5, 6],
      })
    ).toEqual({ allowed: false, reason: "colombia_holiday" });

    expect(
      isWithinCampaignWindow(new Date("2026-07-14T20:30:00-05:00"), {
        window_start: "08:00",
        window_end: "18:00",
        send_days: [1, 2, 3, 4, 5, 6],
      })
    ).toEqual({ allowed: false, reason: "outside_send_window" });

    expect(
      isWithinCampaignWindow(new Date("2026-07-14T10:00:00-05:00"), {
        window_start: "08:00",
        window_end: "18:00",
        send_days: [1, 2, 3, 4, 5, 6],
      })
    ).toEqual({ allowed: true });

    // Verificar calentamiento automático: día 1 máx 50, día 2 máx 100, día 3+ configurado (tope 80% portafolio)
    expect(
      computeEffectiveDailyCap({
        campaignDailyLimit: 150,
        globalCap: 200,
        portfolioLimit: 250,
        warmupEnabled: true,
        campaignDayNumber: 1,
        qualityRating: "GREEN",
      })
    ).toBe(50);
    expect(
      computeEffectiveDailyCap({
        campaignDailyLimit: 150,
        globalCap: 200,
        portfolioLimit: 250,
        warmupEnabled: true,
        campaignDayNumber: 2,
        qualityRating: "GREEN",
      })
    ).toBe(100);
    expect(
      computeEffectiveDailyCap({
        campaignDailyLimit: 250,
        globalCap: 200,
        portfolioLimit: 250,
        warmupEnabled: false,
        campaignDayNumber: 3,
        qualityRating: "GREEN",
      })
    ).toBe(200); // 80% de 250 = 200
  });

  it("cron rechaza peticiones sin Bearer CRON_SECRET válido con 401", async () => {
    const req = new NextRequest("http://localhost:3000/api/cron/campaigns", {
      method: "POST",
      headers: { Authorization: "Bearer wrong-secret" },
    });
    const res = await cronPost(req);
    expect(res.status).toBe(401);
  });

  it("dos ejecuciones simultáneas del cron no envían doble, respetan techo global y cambio de ritmo en caliente", async () => {
    const supabase = createAdminClient();
    const { data: brand } = await supabase.from("brands").select("id").eq("key", "11diez").single();
    const { data: tpl } = await supabase
      .from("templates")
      .insert({
        brand_id: brand!.id,
        name: `test_f05_tpl_${Date.now()}`,
        language: "es",
        category: "MARKETING",
        type: "standard",
        status: "APPROVED",
        body: "Hola {{nombre}}, te invitamos desde 11DIEZ.",
        variables: [{ name: "nombre", field: "first_name", example: "Ana" }],
      })
      .select("id")
      .single();
    createdTemplateIds.push(tpl!.id);

    // Crear 6 contactos de prueba
    const suffix = String(Date.now()).slice(-6);
    const contactsToInsert = Array.from({ length: 6 }, (_, i) => ({
      wa_id: `TEST-F05-57300${suffix}${i}`,
      phone: `TEST-F05-57300${suffix}${i}`,
      first_name: `Contacto ${i + 1}`,
      consent_status: "opted_in" as const,
      phone_valid: true,
      phone_type: "mobile" as const,
    }));
    const { data: insertedContacts } = await supabase
      .from("contacts")
      .insert(contactsToInsert)
      .select("id");
    const cIds = (insertedContacts || []).map((c) => c.id);
    createdContactIds.push(...cIds);

    // Campaña A con ritmo inicial = 2/día (sin calentamiento), Campaña B con ritmo = 2/día
    const validWindowNow = new Date("2026-07-14T10:30:00-05:00"); // martes no festivo dentro de 08:00-18:00
    const { data: campA } = await supabase
      .from("campaigns")
      .insert({
        brand_id: brand!.id,
        name: "TEST-F05-CampA",
        objective: "event_rsvp",
        template_id: tpl!.id,
        status: "running",
        started_at: validWindowNow.toISOString(),
        schedule: {
          mensajes_por_dia: 2,
          window_start: "08:00",
          window_end: "18:00",
          send_days: [1, 2, 3, 4, 5, 6],
          speed: "normal",
          warmup_enabled: false,
        },
      })
      .select("id")
      .single();

    const { data: campB } = await supabase
      .from("campaigns")
      .insert({
        brand_id: brand!.id,
        name: "TEST-F05-CampB",
        objective: "event_rsvp",
        template_id: tpl!.id,
        status: "running",
        started_at: validWindowNow.toISOString(),
        schedule: {
          mensajes_por_dia: 2,
          window_start: "08:00",
          window_end: "18:00",
          send_days: [1, 2, 3, 4, 5, 6],
          speed: "normal",
          warmup_enabled: false,
        },
      })
      .select("id")
      .single();
    createdCampaignIds.push(campA!.id, campB!.id);

    await supabase.from("campaign_recipients").insert([
      { campaign_id: campA!.id, contact_id: cIds[0], status: "queued" },
      { campaign_id: campA!.id, contact_id: cIds[1], status: "queued" },
      { campaign_id: campA!.id, contact_id: cIds[2], status: "queued" },
      { campaign_id: campA!.id, contact_id: cIds[3], status: "queued" },
      { campaign_id: campB!.id, contact_id: cIds[4], status: "queued" },
      { campaign_id: campB!.id, contact_id: cIds[5], status: "queued" },
    ]);

    // Ejecutar DOS ciclos del cron simultáneamente con techo global = 3:
    // - No deben enviar doble a nadie
    // - CampA (creada primero) tiene ritmo 2/día -> toma 2
    // - CampB (creada después) tiene ritmo 2/día, pero el techo global es 3 -> solo toma 1 (2 + 1 = 3)
    const [r1, r2] = await Promise.all([
      runCampaignCronCycle(supabase, {
        now: validWindowNow,
        skipDelays: true,
        overrideBatchSize: 10,
        overrideGlobalCap: 3,
      }),
      runCampaignCronCycle(supabase, {
        now: validWindowNow,
        skipDelays: true,
        overrideBatchSize: 10,
        overrideGlobalCap: 3,
      }),
    ]);

    const { data: sentA } = await supabase
      .from("campaign_recipients")
      .select("id, wamid, status")
      .eq("campaign_id", campA!.id)
      .eq("status", "sent");
    const { data: sentB } = await supabase
      .from("campaign_recipients")
      .select("id, wamid, status")
      .eq("campaign_id", campB!.id)
      .eq("status", "sent");

    // Verificar: CampA <= 2, CampA + CampB <= 3 (techo global), y cero dobles envíos
    expect(sentA?.length || 0).toBe(2);
    expect(sentB?.length || 0).toBe(1);
    expect(r1.sentCount + r2.sentCount).toBe(3);
    expect(new Set([...(sentA || []), ...(sentB || [])].map((x) => x.wamid)).size).toBe(3);

    // Cambiar el ritmo de CampA en caliente de 2 -> 4 y correr siguiente ciclo con techo normal
    const patchReq = new NextRequest(`http://localhost:3000/api/campaigns/${campA!.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "update_rate", mensajes_por_dia: 4 }),
    });
    const patchRes = await campaignPatch(patchReq, { params: Promise.resolve({ id: campA!.id }) });
    expect(patchRes.status).toBe(200);

    const r3 = await runCampaignCronCycle(supabase, {
      now: validWindowNow,
      skipDelays: true,
      overrideBatchSize: 10,
    });
    expect(r3.sentCount).toBe(3); // 2 restantes de CampA + 1 restante de CampB

    const { data: campAAfter } = await supabase
      .from("campaigns")
      .select("status")
      .eq("id", campA!.id)
      .single();
    expect(campAAfter?.status).toBe("completed");
  });

  it("webhooks de errores 131049, 131050, 131026, 131048 + calidad YELLOW y plantilla PAUSED aplican §6.4 y §6.5", async () => {
    const supabase = createAdminClient();
    const phoneId = getConfig().WHATSAPP_PHONE_NUMBER_ID;
    const { data: brand } = await supabase.from("brands").select("id").eq("key", "mirentaya").single();

    const { data: tpl } = await supabase
      .from("templates")
      .insert({
        brand_id: brand!.id,
        name: `test_f05_err_tpl_${Date.now()}`,
        language: "es",
        category: "MARKETING",
        type: "standard",
        status: "APPROVED",
        body: "Hola {{nombre}}, desde Mirentaya.",
      })
      .select("id, name")
      .single();
    createdTemplateIds.push(tpl!.id);

    const { data: camp } = await supabase
      .from("campaigns")
      .insert({
        brand_id: brand!.id,
        name: "TEST-F05-Errors",
        objective: "appointment",
        template_id: tpl!.id,
        status: "running",
      })
      .select("id")
      .single();
    createdCampaignIds.push(camp!.id);

    const suffix = String(Date.now()).slice(-6);
    const { data: cs } = await supabase
      .from("contacts")
      .insert([
        { wa_id: `TEST-F05-ERR1-${suffix}`, phone: `TEST-F05-ERR1-${suffix}`, first_name: "E1" },
        { wa_id: `TEST-F05-ERR2-${suffix}`, phone: `TEST-F05-ERR2-${suffix}`, first_name: "E2" },
        { wa_id: `TEST-F05-ERR3-${suffix}`, phone: `TEST-F05-ERR3-${suffix}`, first_name: "E3" },
        { wa_id: `TEST-F05-ERR4-${suffix}`, phone: `TEST-F05-ERR4-${suffix}`, first_name: "E4" },
      ])
      .select("id");
    const ids = (cs || []).map((c) => c.id);
    createdContactIds.push(...ids);

    const w1 = `wamid.TEST-131049-${suffix}`;
    const w2 = `wamid.TEST-131050-${suffix}`;
    const w3 = `wamid.TEST-131026-${suffix}`;
    const w4 = `wamid.TEST-131048-${suffix}`;

    await supabase.from("campaign_recipients").insert([
      { campaign_id: camp!.id, contact_id: ids[0], status: "sent", wamid: w1 },
      { campaign_id: camp!.id, contact_id: ids[1], status: "sent", wamid: w2 },
      { campaign_id: camp!.id, contact_id: ids[2], status: "sent", wamid: w3 },
      { campaign_id: camp!.id, contact_id: ids[3], status: "sent", wamid: w4 },
    ]);

    // 1. 131049 (failed sin reintento), 131050 (opted_out global), 131026 (phone_valid = false), 131048 (auto_paused)
    await processWebhookPayload({
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              field: "messages",
              value: {
                metadata: { phone_number_id: phoneId },
                statuses: [
                  { id: w1, status: "failed", errors: [{ code: 131049, title: "Ecosystem engagement limit" }] },
                  { id: w2, status: "failed", errors: [{ code: 131050, title: "User opted out of marketing" }] },
                  { id: w3, status: "failed", errors: [{ code: 131026, title: "Message undeliverable" }] },
                  { id: w4, status: "failed", errors: [{ code: 131048, title: "Spam rate limit hit" }] },
                ],
              },
            },
          ],
        },
      ],
    });

    const { data: rec1 } = await supabase.from("campaign_recipients").select("status, error_code").eq("wamid", w1).single();
    expect(rec1?.status).toBe("failed");
    expect(rec1?.error_code).toBe("131049");

    const { data: c2 } = await supabase.from("contacts").select("consent_status").eq("id", ids[1]).single();
    expect(c2?.consent_status).toBe("opted_out");

    const { data: c3 } = await supabase.from("contacts").select("phone_valid").eq("id", ids[2]).single();
    expect(c3?.phone_valid).toBe(false);

    const { data: campAfter131048 } = await supabase.from("campaigns").select("status").eq("id", camp!.id).single();
    expect(campAfter131048?.status).toBe("auto_paused");

    // 2. Reactivar y probar calidad YELLOW -> auto_paused
    await supabase.from("campaigns").update({ status: "running" }).eq("id", camp!.id);
    await processWebhookPayload({
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              field: "phone_number_quality_update",
              value: { event: "FLAGGED", new_quality_score: "YELLOW", current_limit: "TIER_250" },
            },
          ],
        },
      ],
    });
    const { data: campAfterYellow } = await supabase.from("campaigns").select("status").eq("id", camp!.id).single();
    expect(campAfterYellow?.status).toBe("auto_paused");

    // 3. Reactivar y probar plantilla PAUSED -> auto_paused
    await supabase.from("campaigns").update({ status: "running" }).eq("id", camp!.id);
    await processWebhookPayload({
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              field: "message_template_status_update",
              value: { event: "PAUSED", message_template_name: tpl!.name },
            },
          ],
        },
      ],
    });
    const { data: campAfterTplPause } = await supabase.from("campaigns").select("status").eq("id", camp!.id).single();
    expect(campAfterTplPause?.status).toBe("auto_paused");
  });

  it("un clic en cada botón ejecuta la acción configurada", async () => {
    const supabase = createAdminClient();
    const { data: brand } = await supabase.from("brands").select("id").eq("key", "11diez").single();
    const phone = `TEST-F05-BTN-${Date.now()}`;
    const { data: contact } = await supabase
      .from("contacts")
      .insert({ wa_id: phone, phone, first_name: "Botones" })
      .select("id")
      .single();
    createdContactIds.push(contact!.id);

    const { data: conv } = await supabase
      .from("conversations")
      .insert({ contact_id: contact!.id, active_brand_id: brand!.id })
      .select("id")
      .single();

    const { data: camp } = await supabase
      .from("campaigns")
      .insert({
        brand_id: brand!.id,
        name: "TEST-F05-Buttons",
        objective: "event_rsvp",
        status: "running",
      })
      .select("id")
      .single();
    createdCampaignIds.push(camp!.id);

    await supabase.from("campaign_recipients").insert({
      campaign_id: camp!.id,
      contact_id: contact!.id,
      status: "delivered",
    });

    const buttonActions = {
      "Seguir": "continue_objective",
      "Ver horarios": "offer_slots",
      "Más info": "send_info",
      "Confirmo asistencia": "confirm_attendance",
      "Hablar con asesor": "handoff_human",
      "No me interesa": "opt_out",
    };

    const fixedNow = new Date("2026-07-14T09:00:00-05:00");

    const rContinue = await executeCampaignButtonAction({
      supabase,
      campaignId: camp!.id,
      brandId: brand!.id,
      contactId: contact!.id,
      conversationId: conv!.id,
      buttonText: "Seguir",
      buttonActions,
      now: fixedNow,
      dryRun: true,
    });
    expect(rContinue.shouldRunAgent).toBe(true);

    const rSlots = await executeCampaignButtonAction({
      supabase,
      campaignId: camp!.id,
      brandId: brand!.id,
      contactId: contact!.id,
      conversationId: conv!.id,
      buttonText: "Ver horarios",
      buttonActions,
      now: fixedNow,
      dryRun: true,
    });
    expect(rSlots.handledDirectly).toBe(true);
    expect(rSlots.interactivePayload?.type).toBe("interactive_list");

    const rInfo = await executeCampaignButtonAction({
      supabase,
      campaignId: camp!.id,
      brandId: brand!.id,
      contactId: contact!.id,
      conversationId: conv!.id,
      buttonText: "Más info",
      buttonActions,
      now: fixedNow,
      dryRun: true,
    });
    expect(rInfo.handledDirectly).toBe(true);
    expect(rInfo.replyText).toContain("App para contadores");

    const rConfirm = await executeCampaignButtonAction({
      supabase,
      campaignId: camp!.id,
      brandId: brand!.id,
      contactId: contact!.id,
      conversationId: conv!.id,
      buttonText: "Confirmo asistencia",
      buttonActions,
      now: fixedNow,
      dryRun: true,
    });
    expect(rConfirm.handledDirectly).toBe(true);
    const { data: afterConfirm } = await supabase
      .from("contacts")
      .select("lead_status")
      .eq("id", contact!.id)
      .single();
    expect(afterConfirm?.lead_status).toBe("confirmo_evento");

    const rHandoff = await executeCampaignButtonAction({
      supabase,
      campaignId: camp!.id,
      brandId: brand!.id,
      contactId: contact!.id,
      conversationId: conv!.id,
      buttonText: "Hablar con asesor",
      buttonActions,
      now: fixedNow,
      dryRun: true,
    });
    expect(rHandoff.handledDirectly).toBe(true);
    const { data: afterHandoff } = await supabase
      .from("conversations")
      .select("needs_human")
      .eq("id", conv!.id)
      .single();
    expect(afterHandoff?.needs_human).toBe(true);

    const rOptOut = await executeCampaignButtonAction({
      supabase,
      campaignId: camp!.id,
      brandId: brand!.id,
      contactId: contact!.id,
      conversationId: conv!.id,
      buttonText: "No me interesa",
      buttonActions,
      now: fixedNow,
      dryRun: true,
    });
    expect(rOptOut.handledDirectly).toBe(true);
    const { data: afterOptOut } = await supabase
      .from("contacts")
      .select("consent_status")
      .eq("id", contact!.id)
      .single();
    expect(afterOptOut?.consent_status).toBe("opted_out");
  });
});
