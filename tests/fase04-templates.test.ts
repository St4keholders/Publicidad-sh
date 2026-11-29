import { describe, it, expect, afterAll } from "vitest";
import {
  buildMetaTemplatePayload,
  validateTemplateForMeta,
  type TemplateDraftInput,
} from "@/lib/templates/meta-builder";
import { processWebhookPayload } from "@/app/api/webhooks/whatsapp/route";
import { createAdminClient } from "@/lib/supabase/server";

const createdTemplateIds: string[] = [];

function validBaseDraft(): TemplateDraftInput {
  return {
    brandKey: "lecta",
    name: "lecta_demo_icfes_2026",
    language: "es",
    category: "MARKETING",
    type: "standard",
    header: {
      type: "image",
      storage_path: "templates/banner.png",
      header_handle: "4::mock_handle_image_123",
    },
    body: "Hola {{nombre}}, desde LECTA ayudamos a {{empresa}} a mejorar sus resultados ICFES con simulacros adaptativos. ¿Te gustaría agendar una demo?",
    footer: "LECTA · Grupo Stakeholders",
    buttons: [
      { type: "QUICK_REPLY", text: "Quiero agendar" },
      { type: "QUICK_REPLY", text: "No me interesa" },
      {
        type: "URL",
        text: "Conocer más",
        url: "https://lecta.edu.co/demo/{{slug}}",
        url_example: "https://lecta.edu.co/demo/colegio",
      },
    ],
    variables: [
      { name: "nombre", field: "first_name", example: "Rectora Ana" },
      { name: "empresa", field: "company", example: "Colegio San José" },
    ],
  };
}

afterAll(async () => {
  if (createdTemplateIds.length > 0) {
    const supabase = createAdminClient();
    await supabase.from("templates").delete().in("id", createdTemplateIds);
  }
});

describe("Fase 04 · Checklist bloqueante de plantillas, snapshot Meta JSON y webhooks de estado", () => {
  it("cada regla de la lista de chequeo falla con input inválido y pasa con input válido", () => {
    const base = validBaseDraft();
    expect(validateTemplateForMeta(base).valid).toBe(true);

    const expectRuleFails = (ruleId: string, mutated: TemplateDraftInput) => {
      const res = validateTemplateForMeta(mutated);
      const rule = res.checks.find((c) => c.id === ruleId);
      expect(rule?.passed).toBe(false);
      expect(res.valid).toBe(false);
    };

    // 1. valid_name
    expectRuleFails("valid_name", { ...base, name: "Nombre Inválido!" });
    // 2. brand_named_at_start
    expectRuleFails("brand_named_at_start", {
      ...base,
      header: { type: "none" },
      body: "Hola {{nombre}}, queremos presentarte nuestra solución educativa para {{empresa}} hoy.",
    });
    // 3. marketing_opt_out_button
    expectRuleFails("marketing_opt_out_button", {
      ...base,
      buttons: [{ type: "QUICK_REPLY", text: "Quiero agendar" }],
    });
    // 4. variable_examples_complete
    expectRuleFails("variable_examples_complete", {
      ...base,
      variables: [{ name: "nombre", field: "first_name", example: "Ana" }], // falta ejemplo de empresa
    });
    // 5. no_boundary_or_adjacent_variables (inicio, final y adyacentes)
    expectRuleFails("no_boundary_or_adjacent_variables", {
      ...base,
      body: "{{nombre}} desde LECTA te escribimos sobre {{empresa}} para agendar.",
    });
    expectRuleFails("no_boundary_or_adjacent_variables", {
      ...base,
      body: "Hola desde LECTA, revisa {{nombre}} en {{empresa}}",
    });
    expectRuleFails("no_boundary_or_adjacent_variables", {
      ...base,
      body: "Hola desde LECTA {{nombre}} {{empresa}} te invitamos a la demo.",
    });
    // 6. character_limits (pie > 60 o con variables, o cuerpo > 1024)
    expectRuleFails("character_limits", {
      ...base,
      footer: "Pie con variable {{nombre}}",
    });
    // 7. button_rules (respuestas rápidas no contiguas o > 25 chars)
    expectRuleFails("button_rules", {
      ...base,
      buttons: [
        { type: "QUICK_REPLY", text: "Quiero agendar" },
        { type: "URL", text: "Sitio", url: "https://lecta.edu.co" },
        { type: "QUICK_REPLY", text: "No me interesa" },
      ],
    });
    // 8. header_media_present
    expectRuleFails("header_media_present", {
      ...base,
      header: { type: "image" },
    });
  });

  it("el JSON para Meta (imagen, variables nombradas, URL y respuestas rápidas) coincide con snapshot válido", () => {
    const payload = buildMetaTemplatePayload(validBaseDraft());

    expect(payload).toEqual({
      name: "lecta_demo_icfes_2026",
      language: "es",
      category: "MARKETING",
      parameter_format: "NAMED",
      components: [
        {
          type: "HEADER",
          format: "IMAGE",
          example: {
            header_handle: ["4::mock_handle_image_123"],
          },
        },
        {
          type: "BODY",
          text: "Hola {{nombre}}, desde LECTA ayudamos a {{empresa}} a mejorar sus resultados ICFES con simulacros adaptativos. ¿Te gustaría agendar una demo?",
          example: {
            body_text_named_params: [
              { param_name: "nombre", example: "Rectora Ana" },
              { param_name: "empresa", example: "Colegio San José" },
            ],
          },
        },
        {
          type: "FOOTER",
          text: "LECTA · Grupo Stakeholders",
        },
        {
          type: "BUTTONS",
          buttons: [
            { type: "QUICK_REPLY", text: "Quiero agendar" },
            { type: "QUICK_REPLY", text: "No me interesa" },
            {
              type: "URL",
              text: "Conocer más",
              url: "https://lecta.edu.co/demo/{{slug}}",
              example: ["https://lecta.edu.co/demo/colegio"],
            },
          ],
        },
      ],
    });
  });

  it("webhooks simulados de aprobación y rechazo actualizan estado y motivo en Supabase", async () => {
    const supabase = createAdminClient();
    const { data: brand } = await supabase.from("brands").select("id").eq("key", "mirentaya").single();

    const tplName = `test_tpl_webhook_${Date.now()}`;
    const { data: tpl, error } = await supabase
      .from("templates")
      .insert({
        brand_id: brand!.id,
        name: tplName,
        language: "es",
        category: "MARKETING",
        type: "standard",
        status: "PENDING",
        body: "Hola {{nombre}}, te saludamos de Mirentaya.",
      })
      .select("id")
      .single();
    expect(error).toBeNull();
    createdTemplateIds.push(tpl!.id);

    // 1. Webhook de aprobación
    await processWebhookPayload({
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              field: "message_template_status_update",
              value: {
                event: "APPROVED",
                message_template_id: "99887766",
                message_template_name: tplName,
              },
            },
          ],
        },
      ],
    });

    const { data: approved } = await supabase
      .from("templates")
      .select("status, meta_template_id, rejected_reason")
      .eq("id", tpl!.id)
      .single();
    expect(approved?.status).toBe("APPROVED");
    expect(approved?.meta_template_id).toBe("99887766");
    expect(approved?.rejected_reason).toBeNull();

    // 2. Webhook de rechazo con motivo
    await processWebhookPayload({
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              field: "message_template_status_update",
              value: {
                event: "REJECTED",
                message_template_id: "99887766",
                message_template_name: tplName,
                reason: "INVALID_FORMAT",
              },
            },
          ],
        },
      ],
    });

    const { data: rejected } = await supabase
      .from("templates")
      .select("status, rejected_reason")
      .eq("id", tpl!.id)
      .single();
    expect(rejected?.status).toBe("REJECTED");
    expect(rejected?.rejected_reason).toBe("INVALID_FORMAT");
  });
});
