import { toWhatsAppText } from "@/lib/whatsapp/format";
import { isTesterContact, startOfTodayBogota } from "@/lib/agent/testers";
import OpenAI from "openai";
import type {
  ChatCompletionMessageParam,
  ChatCompletionToolMessageParam,
} from "openai/resources/chat/completions";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/database.types";
import { getConfig } from "@/lib/config";
import { createAdminClient } from "@/lib/supabase/server";
import {
  compileSystemPrompt,
  loadBrandMemoryForAgent,
  type PromptKnowledgeItem,
} from "@/lib/agent/prompt";
import {
  executeAgentTool,
  getAgentToolsForMemory,
  type OutboundInteractivePayload,
} from "@/lib/agent/tools";
import type { BrandKey, BrandMemoryData, GeneralMemoryData } from "@/lib/agent/memory-types";
import { withExponentialBackoff } from "@/lib/utils/retry";
import { formatError } from "@/lib/utils/format-error";
import { getBogotaDateParts } from "@/lib/calendar/availability";
import { isColombiaHoliday } from "@/lib/calendar/colombia-holidays";

export interface ExecutedToolCall {
  tool: string;
  args: Record<string, unknown>;
  result: Record<string, unknown>;
}

export interface AgentRunResult {
  reply: string;
  interactivePayload?: OutboundInteractivePayload | null;
  suggested?: boolean;
  skippedReason?: string;
  brandId?: string | null;
  brandKey?: BrandKey | null;
  memoryVersion?: number;
  compiledPrompt?: string;
  toolCallsExecuted: ExecutedToolCall[];
  tokensIn?: number;
  tokensOut?: number;
  latencyMs: number;
  error?: string;
}

export interface ResolvedBrand {
  brand: { id: string; key: BrandKey; name: string } | null;
  campaignId: string | null;
  campaignName: string | null;
  campaignObjective: string | null;
  /** Texto de la plantilla que recibió el contacto en esa campaña (para entender "Quiero más info"). */
  campaignMessage?: string | null;
  campaignAgentMode: "auto" | "suggest" | "off" | null;
  buttonClicked: string | null;
  multipleBrands: Array<{ id: string; key: BrandKey; name: string }>;
}

/**
 * Resuelve la marca activa de la conversación (§7.5):
 * 1. Campaña más reciente enviada al contacto.
 * 2. active_brand_id ya guardado en conversations.
 * 3. Etiqueta única del contacto.
 * 4. Si tiene varias marcas y no hay campaña reciente, devuelve multipleBrands para preguntar con botones.
 */
export async function resolveConversationBrand(
  supabase: SupabaseClient<Database>,
  conversationId: string,
  contactId: string,
  options?: { skipCampaign?: boolean }
): Promise<ResolvedBrand> {
  const [recentRecipientRes, convRes, contactBrandsRes, allBrandsRes] = await Promise.all([
    supabase
      .from("campaign_recipients")
      .select(
        "campaign_id, button_clicked, campaigns(id, name, objective, brand_id, agent_mode, templates(name, body, header))"
      )
      .eq("contact_id", contactId)
      .in("status", ["sent", "delivered", "read", "replied"])
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("conversations")
      .select("active_brand_id, active_campaign_id")
      .eq("id", conversationId)
      .maybeSingle(),
    supabase
      .from("contact_brands")
      .select("brand_id, brands(id, key, name)")
      .eq("contact_id", contactId),
    supabase.from("brands").select("id, key, name"),
  ]);

  const brandsMap = new Map<string, { id: string; key: BrandKey; name: string }>();
  for (const b of allBrandsRes.data || []) {
    brandsMap.set(b.id, { id: b.id, key: b.key as BrandKey, name: b.name });
  }

  // 1. Campaña más reciente
  const recentCamp = recentRecipientRes.data?.campaigns as unknown as {
    id: string;
    name: string;
    objective: string;
    brand_id: string;
    agent_mode: "auto" | "suggest" | "off" | null;
    templates?: { name: string; body: string; header: { type?: string; text?: string } | null } | null;
  } | null;

  if (!options?.skipCampaign && recentCamp && brandsMap.has(recentCamp.brand_id)) {
    const brand = brandsMap.get(recentCamp.brand_id)!;
    if (
      convRes.data?.active_brand_id !== brand.id ||
      convRes.data?.active_campaign_id !== recentCamp.id
    ) {
      await supabase
        .from("conversations")
        .update({ active_brand_id: brand.id, active_campaign_id: recentCamp.id })
        .eq("id", conversationId);
    }
    return {
      brand,
      campaignId: recentCamp.id,
      campaignName: recentCamp.name,
      campaignObjective: recentCamp.objective,
      campaignMessage: recentCamp.templates
        ? [recentCamp.templates.header?.type === "text" ? recentCamp.templates.header.text : null, recentCamp.templates.body]
            .filter(Boolean)
            .join("\n")
        : null,
      campaignAgentMode: recentCamp.agent_mode,
      buttonClicked: recentRecipientRes.data?.button_clicked || null,
      multipleBrands: [],
    };
  }

  // 2. active_brand_id persistido en la conversación
  if (convRes.data?.active_brand_id && brandsMap.has(convRes.data.active_brand_id)) {
    return {
      brand: brandsMap.get(convRes.data.active_brand_id)!,
      campaignId: convRes.data.active_campaign_id || null,
      campaignName: null,
      campaignObjective: null,
      campaignAgentMode: null,
      buttonClicked: null,
      multipleBrands: [],
    };
  }

  // 3. Etiquetas del contacto
  const contactBrands = (contactBrandsRes.data || [])
    .map((cb) => brandsMap.get(cb.brand_id))
    .filter((b): b is { id: string; key: BrandKey; name: string } => Boolean(b));

  if (contactBrands.length === 1) {
    await supabase
      .from("conversations")
      .update({ active_brand_id: contactBrands[0].id })
      .eq("id", conversationId);

    return {
      brand: contactBrands[0],
      campaignId: null,
      campaignName: null,
      campaignObjective: null,
      campaignAgentMode: null,
      buttonClicked: null,
      multipleBrands: [],
    };
  }

  if (contactBrands.length > 1) {
    return {
      brand: null,
      campaignId: null,
      campaignName: null,
      campaignObjective: null,
      campaignAgentMode: null,
      buttonClicked: null,
      multipleBrands: contactBrands,
    };
  }

  // Fallback: sin etiquetas ni campaña -> preguntar con las 3 marcas
  return {
    brand: null,
    campaignId: null,
    campaignName: null,
    campaignObjective: null,
    campaignAgentMode: null,
    buttonClicked: null,
    multipleBrands: Array.from(brandsMap.values()),
  };
}

function isWithinBusinessHours(now: Date): boolean {
  const parts = getBogotaDateParts(now);
  if (parts.dayOfWeek === 0 || parts.dayOfWeek === 6) return false;
  if (isColombiaHoliday(parts.dateString)) return false;
  return parts.hour >= 7 && parts.hour < 19;
}

function buildMockReply(brandName: string, assistantName: string, addressing: "tu" | "usted"): string {
  if (addressing === "usted") {
    return `Hola, un gusto saludarle. Soy ${assistantName} de ${brandName}. ¿En qué le puedo orientar hoy?`;
  }
  return `Hola, un gusto saludarte. Soy ${assistantName} de ${brandName}. ¿En qué te puedo ayudar hoy?`;
}

export async function runAgentConversation(
  conversationId: string,
  contactId: string,
  now = new Date(),
  options?: { mockOpenAI?: boolean; supabase?: SupabaseClient<Database> }
): Promise<AgentRunResult> {
  const result = await runAgentConversationCore(conversationId, contactId, now, options);
  return formatAgentResultForWhatsApp(result);
}

/** Aplica el formato de WhatsApp al texto y a los mensajes interactivos antes de guardar y enviar. */
export function formatAgentResultForWhatsApp(result: AgentRunResult): AgentRunResult {
  const payload = result.interactivePayload as { text?: string } | null | undefined;
  return {
    ...result,
    reply: toWhatsAppText(result.reply),
    interactivePayload:
      payload && typeof payload.text === "string"
        ? ({ ...payload, text: toWhatsAppText(payload.text) } as AgentRunResult["interactivePayload"])
        : result.interactivePayload,
  };
}

async function runAgentConversationCore(
  conversationId: string,
  contactId: string,
  now = new Date(),
  options?: { mockOpenAI?: boolean; supabase?: SupabaseClient<Database> }
): Promise<AgentRunResult> {
  const startTime = Date.now();
  const config = getConfig();
  const supabase = options?.supabase || createAdminClient();
  const useMock = options?.mockOpenAI ?? process.env.MOCK_OPENAI === "true";

  // 1. Verificar conversación y marca activa
  const { data: conv } = await supabase
    .from("conversations")
    .select("id, bot_enabled, bot_mode_override, bot_paused_until, active_brand_id, active_campaign_id, summary")
    .eq("id", conversationId)
    .maybeSingle();

  if (!conv) {
    return { reply: "", toolCallsExecuted: [], latencyMs: Date.now() - startTime, skippedReason: "conversation_not_found" };
  }

  if (conv.bot_paused_until && new Date(conv.bot_paused_until).getTime() > now.getTime()) {
    return { reply: "", toolCallsExecuted: [], latencyMs: Date.now() - startTime, skippedReason: "bot_paused_until" };
  }

  // Equipo de pruebas: el primer mensaje de cada día (hora de Bogotá) reinicia la conversación
  // y muestra los botones de las 3 marcas; el historial del agente solo incluye mensajes de hoy.
  const { data: contactIdentity } = await supabase
    .from("contacts")
    .select("phone, wa_id")
    .eq("id", contactId)
    .maybeSingle();
  const isTester = await isTesterContact(supabase, contactIdentity);
  const testerDayStart = isTester ? startOfTodayBogota(now).toISOString() : null;

  if (isTester && testerDayStart) {
    const [{ count: botMessagesToday }, { data: lastInbound }] = await Promise.all([
      supabase
        .from("messages")
        .select("id", { count: "exact", head: true })
        .eq("conversation_id", conversationId)
        .eq("direction", "out")
        .gte("created_at", testerDayStart),
      supabase
        .from("messages")
        .select("interactive")
        .eq("conversation_id", conversationId)
        .eq("direction", "in")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);
    const pickedBrandNow = JSON.stringify(lastInbound?.interactive ?? "").includes("select_brand:");

    if (!botMessagesToday && !pickedBrandNow) {
      await supabase
        .from("conversations")
        .update({ active_brand_id: null, active_campaign_id: null, summary: null })
        .eq("id", conversationId);

      const { data: allBrands } = await supabase.from("brands").select("key, name").order("name");
      const askText =
        "¡Hola! Qué gusto saludarte 😊 Soy Cosmo, del equipo de Stakeholders. ¿Sobre cuál de nuestras marcas te gustaría conversar hoy?";
      const brandButtons = (allBrands || []).slice(0, 3).map((b) => ({
        id: `select_brand:${b.key}`,
        title: b.name.slice(0, 20),
      }));
      return {
        reply: askText,
        interactivePayload:
          brandButtons.length > 0 ? { type: "interactive_buttons", text: askText, buttons: brandButtons } : null,
        brandId: null,
        brandKey: null,
        toolCallsExecuted: [],
        latencyMs: Date.now() - startTime,
      };
    }
  }

  const resolved = await resolveConversationBrand(supabase, conversationId, contactId, {
    skipCampaign: isTester,
  });

  // Si no hay marca activa y tiene varias marcas -> preguntar con botones (§7.5)
  if (!resolved.brand) {
    // No repetir el selector de marcas: si ya se envió en las últimas 12 h y la persona no eligió,
    // no se vuelve a mandar (evita responder en bucle a mensajes automáticos, imágenes o comprobantes).
    const since = new Date(now.getTime() - 12 * 60 * 60 * 1000).toISOString();
    const { data: recentOut } = await supabase
      .from("messages")
      .select("body, interactive")
      .eq("conversation_id", conversationId)
      .eq("direction", "out")
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(5);
    const pickerAlreadySent = (recentOut || []).some(
      (m) =>
        JSON.stringify(m.interactive ?? "").includes("select_brand:") ||
        (m.body || "").includes("¿Sobre cuál de nuestras marcas")
    );
    if (pickerAlreadySent && !isTester) {
      return {
        reply: "",
        brandId: null,
        brandKey: null,
        toolCallsExecuted: [],
        latencyMs: Date.now() - startTime,
        skippedReason: "brand_picker_already_sent",
      };
    }

    const brandButtons = resolved.multipleBrands.slice(0, 3).map((b) => ({
      id: `select_brand:${b.key}`,
      title: b.name.slice(0, 20),
    }));
    const askText =
      "¡Hola! Qué gusto saludarte 😊 Soy Cosmo, del equipo de Stakeholders. ¿Sobre cuál de nuestras marcas te gustaría conversar?";

    return {
      reply: askText,
      interactivePayload:
        brandButtons.length > 0
          ? { type: "interactive_buttons", text: askText, buttons: brandButtons }
          : null,
      brandId: null,
      brandKey: null,
      toolCallsExecuted: [],
      latencyMs: Date.now() - startTime,
    };
  }

  // 2. Cargar memoria y conocimiento de la marca resuelta
  const { brandMemory, generalMemory, memoryVersion, knowledgeItems } =
    await loadBrandMemoryForAgent(supabase, resolved.brand.id);

  // 3. Evaluar modo efectivo (override chat > campaña > memoria marca > general)
  const effectiveMode =
    conv.bot_mode_override ||
    resolved.campaignAgentMode ||
    brandMemory.behavior.mode ||
    generalMemory.behavior.mode ||
    "auto";

  if (effectiveMode === "off" || !conv.bot_enabled) {
    return {
      reply: "",
      brandId: resolved.brand.id,
      brandKey: resolved.brand.key,
      memoryVersion,
      toolCallsExecuted: [],
      latencyMs: Date.now() - startTime,
      skippedReason: "mode_off",
    };
  }

  if (brandMemory.behavior.schedule === "business_hours" && !isWithinBusinessHours(now)) {
    return {
      reply: "",
      brandId: resolved.brand.id,
      brandKey: resolved.brand.key,
      memoryVersion,
      toolCallsExecuted: [],
      latencyMs: Date.now() - startTime,
      skippedReason: "outside_business_hours",
    };
  }

  // 4. Verificar límite de respuestas del bot por conversación (§7.2-9)
  const { count: botReplyCount } = await supabase
    .from("messages")
    .select("id", { count: "exact", head: true })
    .eq("conversation_id", conversationId)
    .eq("direction", "out")
    .eq("sender", "bot")
    .eq("suggested", false);

  if ((botReplyCount || 0) >= brandMemory.behavior.max_bot_replies) {
    await supabase
      .from("conversations")
      .update({
        needs_human: brandMemory.handoff.mark_needs_human,
        bot_enabled: !brandMemory.handoff.pause_bot_on_transfer,
      })
      .eq("id", conversationId);

    return {
      reply: brandMemory.handoff.transfer_message,
      suggested: effectiveMode === "suggest",
      brandId: resolved.brand.id,
      brandKey: resolved.brand.key,
      memoryVersion,
      toolCallsExecuted: [],
      latencyMs: Date.now() - startTime,
    };
  }

  // 5. Cargar ficha de contacto, citas y últimos 40 mensajes
  const [{ data: contact }, { data: appointments }, { data: dbMessages }] = await Promise.all([
    supabase
      .from("contacts")
      .select("id, first_name, last_name, company, role, city, email, phone, bsuid, lead_status, custom_fields")
      .eq("id", contactId)
      .maybeSingle(),
    supabase
      .from("appointments")
      .select("id, service, start_at, modality, status")
      .eq("contact_id", contactId)
      .order("start_at", { ascending: true })
      .limit(10),
    supabase
      .from("messages")
      .select("sender, direction, body, transcript, suggested")
      .eq("conversation_id", conversationId)
      .eq("suggested", false)
      .gte("created_at", testerDayStart ?? "1970-01-01T00:00:00Z")
      .order("created_at", { ascending: false })
      .limit(40),
  ]);

  const systemPrompt = compileSystemPrompt({
    brandKey: resolved.brand.key,
    brandName: resolved.brand.name,
    brandMemory,
    generalMemory,
    knowledgeItems,
    context: {
      campaignName: resolved.campaignName,
      campaignObjective: resolved.campaignObjective,
      campaignMessage: resolved.campaignMessage || null,
      buttonClicked: resolved.buttonClicked,
      contact: contact
        ? {
            ...contact,
            custom_fields: (contact.custom_fields as Record<string, unknown> | null) || null,
          }
        : null,
      appointments: appointments || [],
      cumulativeSummary: conv.summary,
    },
    now,
  });

  // 6. Verificar disparadores por palabras clave de transferencia (§7.2-8)
  const chronological = (dbMessages || []).slice().reverse();
  const latestInbound = [...chronological].reverse().find((m) => m.direction === "in");
  const latestText = (latestInbound?.transcript || latestInbound?.body || "").toLowerCase();

  if (
    brandMemory.handoff.keywords.some(
      (kw) => kw.trim().length > 0 && latestText.includes(kw.trim().toLowerCase())
    )
  ) {
    await supabase
      .from("conversations")
      .update({
        needs_human: brandMemory.handoff.mark_needs_human,
        bot_enabled: !brandMemory.handoff.pause_bot_on_transfer,
      })
      .eq("id", conversationId);

    return {
      reply: brandMemory.handoff.transfer_message,
      suggested: effectiveMode === "suggest",
      brandId: resolved.brand.id,
      brandKey: resolved.brand.key,
      memoryVersion,
      compiledPrompt: systemPrompt,
      toolCallsExecuted: [],
      latencyMs: Date.now() - startTime,
    };
  }

  // 7. Ejecutar bucle OpenAI con tool calling
  const tools = getAgentToolsForMemory(brandMemory.allowed_actions);
  const messages: ChatCompletionMessageParam[] = [{ role: "system", content: systemPrompt }];

  for (const m of chronological) {
    const content = m.transcript || m.body;
    if (!content) continue;
    if (m.direction === "in" || m.sender === "contact") {
      messages.push({ role: "user", content });
    } else if (m.direction === "out" && (m.sender === "bot" || m.sender === "human")) {
      messages.push({ role: "assistant", content });
    }
  }

  const executedTools: ExecutedToolCall[] = [];
  const interactiveHolder: { payload: OutboundInteractivePayload | null } = { payload: null };
  let totalTokensIn = 0;
  let totalTokensOut = 0;
  let finalReply = "";

  if (useMock) {
    finalReply = buildMockReply(
      resolved.brand.name,
      brandMemory.identity.assistant_name,
      brandMemory.style.addressing
    );
    const latencyMs = Date.now() - startTime;
    await supabase.from("agent_runs").insert({
      conversation_id: conversationId,
      brand_id: resolved.brand.id,
      memory_version: memoryVersion,
      input: { message_count: messages.length, mock: true },
      output: finalReply,
      tool_calls: [] as Json,
      tokens_in: 120,
      tokens_out: 30,
      latency_ms: latencyMs,
    });
    return {
      reply: finalReply,
      interactivePayload: interactiveHolder.payload,
      suggested: effectiveMode === "suggest",
      brandId: resolved.brand.id,
      brandKey: resolved.brand.key,
      memoryVersion,
      compiledPrompt: systemPrompt,
      toolCallsExecuted: executedTools,
      tokensIn: 120,
      tokensOut: 30,
      latencyMs,
    };
  }

  const openai = new OpenAI({
    apiKey: config.OPENAI_API_KEY,
    dangerouslyAllowBrowser: process.env.NODE_ENV === "test" && typeof window !== "undefined",
  });

  try {
    for (let loop = 0; loop < 5; loop++) {
      const completion = await withExponentialBackoff(
        () =>
          openai.chat.completions.create({
            model: config.OPENAI_MODEL,
            messages,
            tools: tools.length > 0 ? tools : undefined,
            tool_choice: tools.length > 0 ? "auto" : undefined,
            temperature: 0.2,
          }),
        { maxRetries: 3, baseDelayMs: 500 }
      );

      if (completion.usage) {
        totalTokensIn += completion.usage.prompt_tokens || 0;
        totalTokensOut += completion.usage.completion_tokens || 0;
      }

      const responseMessage = completion.choices[0]?.message;
      if (!responseMessage) break;
      messages.push(responseMessage);

      if (responseMessage.tool_calls && responseMessage.tool_calls.length > 0) {
        for (const toolCall of responseMessage.tool_calls) {
          if (toolCall.type !== "function") continue;
          let parsedArgs: Record<string, unknown> = {};
          try {
            parsedArgs = JSON.parse(toolCall.function.arguments || "{}");
          } catch {
            parsedArgs = {};
          }

          const toolResult = await executeAgentTool(toolCall.function.name, parsedArgs, {
            contactId,
            conversationId,
            brandId: resolved.brand.id,
            brandName: resolved.brand.name,
            campaignId: resolved.campaignId,
            brandMemory,
            supabase,
            dryRun: effectiveMode === "suggest",
            onInteractivePayload: (payload) => {
              interactiveHolder.payload = payload;
            },
          });

          executedTools.push({
            tool: toolCall.function.name,
            args: parsedArgs,
            result: toolResult,
          });

          const toolMsg: ChatCompletionToolMessageParam = {
            role: "tool",
            tool_call_id: toolCall.id,
            content: JSON.stringify(toolResult),
          };
          messages.push(toolMsg);
        }
      } else {
        finalReply = responseMessage.content || "";
        break;
      }
    }

    if (!finalReply) {
      finalReply =
        interactiveHolder.payload?.text ||
        "Con gusto, ¿en qué más te puedo ayudar?";
    }

    const latencyMs = Date.now() - startTime;
    await supabase.from("agent_runs").insert({
      conversation_id: conversationId,
      brand_id: resolved.brand.id,
      memory_version: memoryVersion,
      input: { message_count: messages.length },
      output: finalReply,
      tool_calls: executedTools as unknown as Json,
      tokens_in: totalTokensIn,
      tokens_out: totalTokensOut,
      latency_ms: latencyMs,
    });

    return {
      reply: finalReply,
      interactivePayload: interactiveHolder.payload,
      suggested: effectiveMode === "suggest",
      brandId: resolved.brand.id,
      brandKey: resolved.brand.key,
      memoryVersion,
      compiledPrompt: systemPrompt,
      toolCallsExecuted: executedTools,
      tokensIn: totalTokensIn,
      tokensOut: totalTokensOut,
      latencyMs,
    };
  } catch (err) {
    const latencyMs = Date.now() - startTime;
    const errorMsg = formatError(err);
    const fallbackReply =
      "Hola, en este momento tuvimos una interrupción momentánea. Ya registré tu mensaje y un asesor te atenderá muy pronto.";

    await supabase.from("agent_runs").insert({
      conversation_id: conversationId,
      brand_id: resolved.brand.id,
      memory_version: memoryVersion,
      input: { message_count: messages.length },
      output: fallbackReply,
      tool_calls: executedTools as unknown as Json,
      error: errorMsg,
      latency_ms: latencyMs,
    });

    return {
      reply: fallbackReply,
      suggested: effectiveMode === "suggest",
      brandId: resolved.brand.id,
      brandKey: resolved.brand.key,
      memoryVersion,
      compiledPrompt: systemPrompt,
      toolCallsExecuted: executedTools,
      latencyMs,
      error: errorMsg,
    };
  }
}

export interface SimulationMessage {
  role: "user" | "assistant";
  content: string;
}

export async function runAgentSimulation(params: {
  brandId: string;
  brandKey: BrandKey;
  brandName: string;
  brandMemory: BrandMemoryData;
  generalMemory: GeneralMemoryData;
  knowledgeItems?: PromptKnowledgeItem[];
  simMessages: SimulationMessage[];
  campaignName?: string | null;
  buttonClicked?: string | null;
  contactName?: string | null;
  now?: Date;
  mockOpenAI?: boolean;
}): Promise<AgentRunResult> {
  const startTime = Date.now();
  const config = getConfig();
  const supabase = createAdminClient();
  const now = params.now || new Date();

  const compiledPrompt = compileSystemPrompt({
    brandKey: params.brandKey,
    brandName: params.brandName,
    brandMemory: params.brandMemory,
    generalMemory: params.generalMemory,
    knowledgeItems: params.knowledgeItems || [],
    context: {
      campaignName: params.campaignName || null,
      buttonClicked: params.buttonClicked || null,
      contact: params.contactName ? { first_name: params.contactName } : null,
    },
    now,
  });

  const tools = getAgentToolsForMemory(params.brandMemory.allowed_actions);
  const executedTools: ExecutedToolCall[] = [];
  const interactiveHolder: { payload: OutboundInteractivePayload | null } = { payload: null };

  if (params.mockOpenAI) {
    const reply = buildMockReply(
      params.brandName,
      params.brandMemory.identity.assistant_name,
      params.brandMemory.style.addressing
    );
    return {
      reply,
      compiledPrompt,
      toolCallsExecuted: executedTools,
      tokensIn: 100,
      tokensOut: 25,
      latencyMs: Date.now() - startTime,
    };
  }

  const openai = new OpenAI({
    apiKey: config.OPENAI_API_KEY,
    dangerouslyAllowBrowser: process.env.NODE_ENV === "test" && typeof window !== "undefined",
  });

  const messages: ChatCompletionMessageParam[] = [
    { role: "system", content: compiledPrompt },
    ...params.simMessages.map((m) => ({ role: m.role, content: m.content })),
  ];

  let totalTokensIn = 0;
  let totalTokensOut = 0;
  let finalReply = "";

  try {
    for (let loop = 0; loop < 5; loop++) {
      const completion = await withExponentialBackoff(
        () =>
          openai.chat.completions.create({
            model: config.OPENAI_MODEL,
            messages,
            tools: tools.length > 0 ? tools : undefined,
            tool_choice: tools.length > 0 ? "auto" : undefined,
            temperature: 0.2,
          }),
        { maxRetries: 2, baseDelayMs: 400 }
      );

      if (completion.usage) {
        totalTokensIn += completion.usage.prompt_tokens || 0;
        totalTokensOut += completion.usage.completion_tokens || 0;
      }

      const responseMessage = completion.choices[0]?.message;
      if (!responseMessage) break;
      messages.push(responseMessage);

      if (responseMessage.tool_calls && responseMessage.tool_calls.length > 0) {
        for (const toolCall of responseMessage.tool_calls) {
          if (toolCall.type !== "function") continue;
          let parsedArgs: Record<string, unknown> = {};
          try {
            parsedArgs = JSON.parse(toolCall.function.arguments || "{}");
          } catch {
            parsedArgs = {};
          }

          const toolResult = await executeAgentTool(toolCall.function.name, parsedArgs, {
            contactId: "SIMULATED-CONTACT",
            conversationId: "SIMULATED-CONVERSATION",
            brandId: params.brandId,
            brandName: params.brandName,
            brandMemory: params.brandMemory,
            supabase,
            dryRun: true,
            onInteractivePayload: (p) => {
              interactiveHolder.payload = p;
            },
          });

          executedTools.push({
            tool: toolCall.function.name,
            args: parsedArgs,
            result: toolResult,
          });

          messages.push({
            role: "tool",
            tool_call_id: toolCall.id,
            content: JSON.stringify(toolResult),
          });
        }
      } else {
        finalReply = responseMessage.content || "";
        break;
      }
    }

    return {
      reply: finalReply || interactiveHolder.payload?.text || "Entendido. ¿En qué más puedo ayudarte?",
      interactivePayload: interactiveHolder.payload,
      compiledPrompt,
      toolCallsExecuted: executedTools,
      tokensIn: totalTokensIn,
      tokensOut: totalTokensOut,
      latencyMs: Date.now() - startTime,
    };
  } catch (err) {
    return {
      reply: "Ocurrió un error ejecutando la simulación.",
      compiledPrompt,
      toolCallsExecuted: executedTools,
      latencyMs: Date.now() - startTime,
      error: formatError(err),
    };
  }
}
