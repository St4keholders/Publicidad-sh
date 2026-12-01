import { assertWhatsAppToken, getConfig } from "@/lib/config";
import { withExponentialBackoff } from "@/lib/utils/retry";
import { sendToContact } from "@/lib/whatsapp/client";
import { createAdminClient } from "@/lib/supabase/server";
import { withTemplateMediaHeader } from "@/lib/templates/media-header";

export interface SendMarketingTemplateParams {
  contactId: string;
  toOrRecipient?: string;
  templateName: string;
  languageCode?: string;
  components?: Record<string, unknown>[];
}

export interface SendMarketingTemplateResult {
  messageId: string;
  provider: "cloud_api" | "mm_lite";
}

/**
 * Interfaz única para envío de plantillas de marketing (§6.8).
 * Permite migrar de Cloud API (/messages) a Marketing Messages API for WhatsApp (/marketing_messages)
 * cambiando únicamente WHATSAPP_MARKETING_API_MODE=mm_lite.
 */
export async function sendMarketingTemplate(
  params: SendMarketingTemplateParams
): Promise<SendMarketingTemplateResult> {
  const config = getConfig();
  const mode = config.WHATSAPP_MARKETING_API_MODE;

  if (mode === "cloud_api") {
    const res = await sendToContact(params.contactId, {
      type: "template",
      templateName: params.templateName,
      languageCode: params.languageCode || "es",
      components: params.components || [],
    });
    return { messageId: res.messageId, provider: "cloud_api" };
  }

  // Modo mm_lite (Marketing Messages API for WhatsApp)
  if (process.env.NODE_ENV === "test" && !config.WHATSAPP_DRY_RUN) {
    throw new Error("Hard guard: WHATSAPP_DRY_RUN must be active in test environment");
  }

  const target = params.toOrRecipient || "";
  if (config.WHATSAPP_DRY_RUN || target.startsWith("TEST-") || target.includes("TEST")) {
    return {
      messageId: `wamid.HBgM${Date.now()}MMLITE${Math.random().toString(36).slice(2, 6)}`,
      provider: "mm_lite",
    };
  }

  const token = assertWhatsAppToken(config);
  const mmComponents = await withTemplateMediaHeader(
    createAdminClient(),
    params.templateName,
    params.components || []
  );
  const url = `https://graph.facebook.com/${config.GRAPH_API_VERSION}/${config.WHATSAPP_PHONE_NUMBER_ID}/marketing_messages`;
  const isBsuid = /^[A-Za-z]{2}\.[A-Za-z0-9_-]+$/.test(target) || !/^\+?\d+$/.test(target);
  const targetPayload = isBsuid ? { recipient: target } : { to: target.replace(/^\+/, "") };

  const messageId = await withExponentialBackoff(
    async () => {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          ...targetPayload,
          type: "template",
          template: {
            name: params.templateName,
            language: { code: params.languageCode || "es" },
            components: mmComponents,
          },
        }),
      });

      if (!response.ok) {
        const body = await response.text();
        const err = new Error(`MM Lite send failed (${response.status}): ${body}`) as Error & {
          status: number;
        };
        err.status = response.status;
        throw err;
      }

      const data = (await response.json()) as { messages: Array<{ id: string }> };
      return data.messages[0].id;
    },
    { maxRetries: 3, baseDelayMs: 500 }
  );

  return { messageId, provider: "mm_lite" };
}
