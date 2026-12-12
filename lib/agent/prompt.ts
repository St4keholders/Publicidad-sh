import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import {
  type BrandMemoryData,
  type GeneralMemoryData,
  type BrandKey,
  PRESET_HANDOFF_TRIGGERS,
  PRESET_LIMITS,
  parseBrandMemory,
  parseGeneralMemory,
} from "@/lib/agent/memory-types";
import { formatDateBogota, formatTimeBogota, getBogotaDateParts } from "@/lib/calendar/availability";

export interface PromptKnowledgeItem {
  kind: string;
  title: string;
  content: string;
  metadata?: Record<string, unknown> | null;
  active?: boolean;
}

export interface PromptConversationContext {
  campaignName?: string | null;
  campaignObjective?: string | null;
  campaignMessage?: string | null;
  buttonClicked?: string | null;
  contact?: {
    first_name?: string | null;
    last_name?: string | null;
    company?: string | null;
    role?: string | null;
    city?: string | null;
    email?: string | null;
    phone?: string | null;
    bsuid?: string | null;
    lead_status?: string | null;
    custom_fields?: Record<string, unknown> | null;
  } | null;
  appointments?: Array<{
    id: string;
    service: string;
    start_at: string;
    modality: string;
    status: string;
  }>;
  cumulativeSummary?: string | null;
}

const ROLE_INSTRUCTIONS: Record<BrandMemoryData["identity"]["role"], string> = {
  asesor_comercial:
    "Actúas como asesor comercial consultivo: escuchas la necesidad del contacto, aportas valor concreto y conduces la conversación hacia el objetivo definido.",
  recepcionista:
    "Actúas como recepcionista amable y eficiente: recibes al contacto, recolectas datos clave y coordinas su cita o derivación con claridad.",
  soporte:
    "Actúas como agente de soporte: resuelves dudas puntuales con precisión y escalas a un asesor humano cuando el caso requiere intervención técnica o comercial.",
  anfitrion_evento:
    "Actúas como anfitrión del evento: das la bienvenida, compartes los detalles logísticos confirmados, confirmas asistencia y ofreces la alternativa configurada si no puede asistir.",
};

const OBJECTIVE_INSTRUCTIONS: Record<BrandMemoryData["objective"]["primary"], string> = {
  agendar_cita:
    "Tu objetivo principal es calificar brevemente al contacto y agendar una cita en los horarios disponibles.",
  confirmar_evento:
    "Tu objetivo principal es confirmar si el contacto asistirá al evento (y número de acompañantes si está permitido) usando la herramienta de confirmación.",
  calificar_y_pasar:
    "Tu objetivo principal es completar las preguntas de calificación configuradas, actualizar el estado del lead y transferir al contacto a un asesor humano.",
  solo_informar:
    "Tu objetivo principal es responder preguntas informativas con base en el conocimiento verificado sin presionar por una venta ni agendar citas no solicitadas.",
};

const INTENSITY_INSTRUCTIONS: Record<BrandMemoryData["objective"]["commercial_intensity"], string> = {
  suave:
    "Intensidad comercial suave: prioriza la comodidad del contacto, sin insistencia; sugiere el siguiente paso de forma sutil.",
  equilibrada:
    "Intensidad comercial equilibrada: responde dudas con claridad y cierra siempre con una pregunta orientada al siguiente paso.",
  directa:
    "Intensidad comercial directa: enfócate rápidamente en calificar y proponer horarios o confirmación desde los primeros intercambios.",
};

const ADDRESSING_INSTRUCTIONS: Record<BrandMemoryData["style"]["addressing"], string> = {
  tu: "Trato al contacto: tutea siempre (usa 'tú', 'tu', 'te', 'tienes'). Nunca cambies a 'usted'.",
  usted: "Trato al contacto: trata siempre de 'usted' (usa 'usted', 'su', 'le', 'tiene'). Nunca tutees.",
};

const TONE_INSTRUCTIONS: Record<BrandMemoryData["style"]["tone"], string> = {
  cercano: [
    "Tono: cálido, amable y con buenos modales, como un asesor colombiano que atiende con cariño y respeto, sin perder el profesionalismo.",
    "- Saluda con calidez (\"¡Hola! Qué gusto saludarte\") y agradece que te escriban (\"gracias por escribirnos\", \"mil gracias\").",
    "- Usa con naturalidad expresiones amables de Colombia: \"con mucho gusto\", \"claro que sí\", \"qué pena contigo\" (para disculparte), \"a la orden\", \"¿te parece si…?\", \"listo\", \"quedo atento\".",
    "- Antes de pedir un dato, di para qué lo necesitas y pídelo con cortesía (\"¿me regalas tu correo para enviarte la invitación?\").",
    "- Escribe con fluidez, como una conversación de WhatsApp entre personas: frases completas y conectadas, sin sonar a formulario ni a robot. Evita listas, salvo para horarios u opciones.",
    "- Confirma antes de avanzar (\"¿te parece bien?\") y despídete con amabilidad (\"que tengas un excelente día\").",
    "- Nada de groserías ni jerga callejera. Nunca uses estas palabras: \"chimba\", \"qué chimba\", \"parce\", \"parcero\", \"nea\", \"ñero\", \"marica\", \"huevón\".",
  ].join("\n"),
  profesional: "Tono: profesional, claro, estructurado y directo en español de Colombia.",
  formal: "Tono: formal, respetuoso y sobrio en español de Colombia.",
};

const LENGTH_INSTRUCTIONS: Record<BrandMemoryData["style"]["response_length"], string> = {
  corta: "Extensión de respuesta: corta (máximo 2 a 3 líneas o 1 párrafo breve por turno, ideal para WhatsApp).",
  media: "Extensión de respuesta: media (hasta 2 párrafos cortos o lista breve con puntos clave).",
  detallada: "Extensión de respuesta: detallada (explica paso a paso con claridad sin exceder un mensaje legible en WhatsApp).",
};

const EMOJI_INSTRUCTIONS: Record<BrandMemoryData["style"]["emojis"], string> = {
  nunca: "Emojis: NUNCA uses emojis en tus respuestas.",
  pocos: "Emojis: usa muy pocos emojis (máximo 1 ocasional cuando aporte calidez, nunca en exceso).",
  normal: "Emojis: puedes usar emojis moderados y naturales para acompañar saludos o listas.",
};

const CAPTURE_FIELD_LABELS: Record<string, string> = {
  first_name: "Nombre",
  email: "Correo electrónico",
  company: "Empresa o colegio",
  role: "Cargo",
  city: "Ciudad",
};

const LIMIT_TEXT_MAP = new Map<string, string>(
  PRESET_LIMITS.map((item) => [item.key, item.label])
);

const TRIGGER_TEXT_MAP = new Map<string, string>(
  PRESET_HANDOFF_TRIGGERS.map((item) => [item.key, item.label])
);

/**
 * Compila determinísticamente el system prompt a partir de las opciones estructuradas de la Memoria (§7.3).
 */
export function compileSystemPrompt(params: {
  brandKey: BrandKey;
  brandName: string;
  brandMemory: BrandMemoryData;
  generalMemory?: GeneralMemoryData;
  knowledgeItems?: PromptKnowledgeItem[];
  context?: PromptConversationContext;
  now?: Date;
}): string {
  const { brandName, brandMemory, generalMemory, knowledgeItems = [], context, now = new Date() } = params;
  const bogota = getBogotaDateParts(now);
  const sections: string[] = [];

  // 1. Identidad
  const virtualLine = brandMemory.identity.introduce_as_virtual
    ? "Cuando te presentes al inicio, aclara con transparencia que eres un asistente virtual."
    : "No necesitas enfatizar que eres un asistente virtual salvo que el contacto te lo pregunte directamente.";

  sections.push(
    [
      `# IDENTIDAD (${brandName})`,
      `Eres ${brandMemory.identity.assistant_name}, representante oficial de la marca ${brandName} (parte del grupo Stakeholders).`,
      ROLE_INSTRUCTIONS[brandMemory.identity.role],
      virtualLine,
      "Nunca inventes información que no esté en esta memoria ni en la base de conocimiento. Si un dato no está registrado o aparece vacío, responde que un asesor del equipo lo confirmará.",
    ].join("\n")
  );

  // 2. Estilo
  const styleLines = [
    "# ESTILO DE COMUNICACIÓN",
    ADDRESSING_INSTRUCTIONS[brandMemory.style.addressing],
    TONE_INSTRUCTIONS[brandMemory.style.tone],
    LENGTH_INSTRUCTIONS[brandMemory.style.response_length],
    EMOJI_INSTRUCTIONS[brandMemory.style.emojis],
    brandMemory.style.use_contact_name
      ? "Usa el nombre del contacto de forma natural si está disponible en la ficha."
      : "No repitas el nombre del contacto en los mensajes.",
    brandMemory.style.match_contact_language
      ? "Si el contacto escribe en otro idioma, respóndele en su mismo idioma."
      : "Responde siempre en español de Colombia.",
    "Formato WhatsApp: usa *negrita* con un solo asterisco y solo para datos clave; no uses encabezados con # ni enlaces con formato [texto](url): escribe la URL completa tal cual.",
  ];
  sections.push(styleLines.join("\n"));

  // 3. Objetivo
  const objLines = [
    "# OBJETIVO DE LA CONVERSACIÓN",
    OBJECTIVE_INSTRUCTIONS[brandMemory.objective.primary],
    INTENSITY_INSTRUCTIONS[brandMemory.objective.commercial_intensity],
  ];
  if (brandMemory.objective.secondary.trim()) {
    objLines.push(`Objetivo secundario: ${brandMemory.objective.secondary.trim()}.`);
  }
  sections.push(objLines.join("\n"));

  // 4. Ficha de marca, evento y conocimiento
  const knowLines = ["# CONOCIMIENTO VERIFICADO DE LA MARCA"];
  if (brandMemory.brand_profile.tagline.trim()) {
    knowLines.push(`- Descripción: ${brandMemory.brand_profile.tagline.trim()}`);
  }
  if (brandMemory.brand_profile.website.trim()) {
    knowLines.push(`- Sitio web: ${brandMemory.brand_profile.website.trim()}`);
  }
  knowLines.push(`- Cobertura: ${brandMemory.brand_profile.coverage}`);

  if (brandMemory.objective.primary === "confirmar_evento" && brandMemory.event) {
    const ev = brandMemory.event;
    const evParts: string[] = [];
    if (ev.name.trim()) evParts.push(`Nombre: ${ev.name.trim()}`);
    if (ev.date.trim()) evParts.push(`Fecha: ${ev.date.trim()}`);
    if (ev.time.trim()) evParts.push(`Hora: ${ev.time.trim()}`);
    evParts.push(`Modalidad: ${ev.modality === "presencial" ? "Presencial" : "Virtual"}`);
    if (ev.location_or_link.trim()) evParts.push(`Lugar/Enlace: ${ev.location_or_link.trim()}`);
    if (ev.capacity > 0) evParts.push(`Cupos: ${ev.capacity}`);
    evParts.push(
      ev.allow_guests
        ? `Acompañantes permitidos: sí (máximo ${ev.max_guests})`
        : "Acompañantes permitidos: no"
    );
    if (ev.cost.trim()) evParts.push(`Costo: ${ev.cost.trim()}`);
    knowLines.push(`## Datos del evento\n${evParts.map((p) => `- ${p}`).join("\n")}`);
  }

  const activeItems = knowledgeItems.filter((k) => k.active !== false);
  const services = activeItems.filter((k) => k.kind === "servicio");
  const faqs = activeItems.filter((k) => k.kind === "faq");
  const objections = activeItems.filter((k) => k.kind === "objecion");
  const docsAndLinks = activeItems.filter((k) => k.kind === "documento" || k.kind === "enlace");

  if (services.length > 0) {
    knowLines.push("## Servicios y productos");
    for (const srv of services) {
      const meta = (srv.metadata || {}) as { price?: string; price_mode?: string };
      let priceNote = "Precio: no compartir cifras, se revisa en la cita con el asesor.";
      if (meta.price_mode === "mostrar" && meta.price) {
        priceNote = `Precio: ${meta.price}.`;
      } else if (meta.price_mode === "desde" && meta.price) {
        priceNote = `Precio: desde ${meta.price}.`;
      }
      knowLines.push(`- ${srv.title}: ${srv.content} (${priceNote})`);
    }
  }

  if (faqs.length > 0) {
    knowLines.push("## Preguntas frecuentes");
    for (const faq of faqs) {
      knowLines.push(`- P: ${faq.title} | R: ${faq.content}`);
    }
  }

  if (objections.length > 0) {
    knowLines.push("## Manejo de objeciones");
    for (const obj of objections) {
      knowLines.push(`- Ante "${obj.title}": ${obj.content}`);
    }
  }

  if (docsAndLinks.length > 0) {
    knowLines.push(
      `## Documentos y enlaces disponibles (${docsAndLinks.length})\nUsa la herramienta search_knowledge para consultar detalles específicos en: ${docsAndLinks.map((d) => d.title).join(", ")}.`
    );
  }
  sections.push(knowLines.join("\n"));

  // 5. Calificación
  const activeQuestions = brandMemory.qualification.questions.filter((q) => q.active);
  const captureLabels = brandMemory.qualification.capture_fields
    .map((k) => CAPTURE_FIELD_LABELS[k] || k)
    .filter(Boolean);

  if (activeQuestions.length > 0 || captureLabels.length > 0) {
    const qualLines = ["# CALIFICACIÓN Y CAPTURA DE DATOS"];
    if (activeQuestions.length > 0) {
      qualLines.push("Preguntas a realizar de forma conversacional (una o dos por turno, nunca un interrogatorio):");
      activeQuestions.forEach((q, idx) => {
        const reqTag = q.required_before_booking ? " [obligatoria antes de agendar]" : "";
        const fieldTag = q.contact_field_key ? ` -> guardar en '${q.contact_field_key}' con save_contact_field` : "";
        qualLines.push(`${idx + 1}. ${q.question}${reqTag}${fieldTag}`);
      });
    }
    if (captureLabels.length > 0) {
      qualLines.push(`Datos a capturar si faltan en la ficha: ${captureLabels.join(", ")}.`);
    }
    sections.push(qualLines.join("\n"));
  }

  // 6. Citas
  if (brandMemory.allowed_actions.book || brandMemory.allowed_actions.reschedule || brandMemory.allowed_actions.cancel) {
    const appt = brandMemory.appointments;
    const modText =
      appt.modality === "meet"
        ? "Virtual por Google Meet"
        : appt.modality === "presencial"
          ? "Presencial"
          : "Virtual por Google Meet o presencial";

    const apptLines = [
      "# REGLAS DE CITAS",
      `- Tipo de cita: ${appt.title} (${appt.duration_minutes} minutos, modalidad: ${modText}).`,
      `- Anticipación mínima: ${appt.min_notice_hours} horas. Máximo hacia adelante: ${appt.max_days_ahead} días.`,
      appt.require_email_before_booking
        ? "- Debes pedir y confirmar el correo electrónico del contacto antes de agendar la cita."
        : "- El correo electrónico es opcional al agendar.",
      appt.offer_slots_as_list && brandMemory.allowed_actions.send_interactive
        ? "- Cuando consultes disponibilidad, ofrece los horarios al usuario usando la herramienta send_list."
        : "- Presenta los horarios disponibles en texto claro y conciso.",
      "- Verifica siempre disponibilidad real con check_availability antes de confirmar una hora.",
    ];
    sections.push(apptLines.join("\n"));
  }

  // 7. Paso a un asesor
  const handoffLines = ["# PASO A UN ASESOR HUMANO"];
  const triggerLabels = brandMemory.handoff.triggers.map((t) => TRIGGER_TEXT_MAP.get(t) || t);
  if (triggerLabels.length > 0) {
    handoffLines.push(`Disparadores de transferencia: ${triggerLabels.join("; ")}.`);
  }
  handoffLines.push(
    `Si pasan ${brandMemory.handoff.max_stalled_messages} mensajes sin avanzar hacia el objetivo, transfiere a un asesor.`
  );
  if (brandMemory.handoff.keywords.length > 0) {
    handoffLines.push(`Palabras clave que disparan transferencia inmediata: ${brandMemory.handoff.keywords.join(", ")}.`);
  }
  handoffLines.push(`Mensaje base al transferir: "${brandMemory.handoff.transfer_message}"`);
  sections.push(handoffLines.join("\n"));

  // 8. Límites (combinados General + Marca sin duplicar)
  const combinedPresetLimits = Array.from(
    new Set([
      ...(generalMemory?.limits.preset_chips || []),
      ...brandMemory.limits.preset_chips,
    ])
  ).map((k) => LIMIT_TEXT_MAP.get(k) || k);

  const combinedCustomLimits = Array.from(
    new Set([
      ...(generalMemory?.limits.custom_chips || []),
      ...brandMemory.limits.custom_chips,
    ])
  ).filter((c) => c.trim().length > 0);

  const allLimits = [...combinedPresetLimits, ...combinedCustomLimits];
  if (allLimits.length > 0) {
    sections.push(
      ["# LÍMITES ESTRICTOS", ...allLimits.map((l) => `- ${l}.`)].join("\n")
    );
  }

  // 9. Regla de baja (opt-out)
  if (brandMemory.allowed_actions.register_opt_out) {
    sections.push(
      "# BAJA (OPT-OUT)\nSi el contacto expresa que no le interesa, pide que no le escriban más o solicita eliminar sus datos, ejecuta de inmediato register_opt_out y despídete en una sola línea amable sin insistir."
    );
  }

  // 10. Contexto en tiempo real (Bogotá + campaña + ficha del contacto)
  const ctxLines = [
    "# CONTEXTO ACTUAL",
    `- Fecha y hora en Bogotá (UTC-5): ${formatDateBogota(now)}, ${formatTimeBogota(now)} (${bogota.dateString}).`,
  ];

  if (context?.campaignName) {
    ctxLines.push(
      `- Campaña activa: ${context.campaignName}${context.campaignObjective ? ` (objetivo: ${context.campaignObjective})` : ""}.`
    );
  }
  if (context?.campaignMessage) {
    ctxLines.push(
      `- Mensaje de campaña que recibió el contacto (responde sobre ESTE mensaje; si pide "más info", amplía sobre lo que dice aquí usando el conocimiento verificado):\n"""\n${context.campaignMessage.slice(0, 1200)}\n"""`
    );
  }
  if (context?.buttonClicked) {
    ctxLines.push(`- Último botón pulsado por el contacto: "${context.buttonClicked}".`);
  }

  if (context?.contact) {
    const c = context.contact;
    const fullName = [c.first_name, c.last_name].filter(Boolean).join(" ").trim();
    ctxLines.push("## Ficha del contacto (no vuelvas a pedir datos que ya están aquí)");
    if (fullName) ctxLines.push(`- Nombre: ${fullName}`);
    if (c.company) ctxLines.push(`- Empresa/Colegio: ${c.company}`);
    if (c.role) ctxLines.push(`- Cargo: ${c.role}`);
    if (c.city) ctxLines.push(`- Ciudad: ${c.city}`);
    if (c.email) ctxLines.push(`- Correo: ${c.email}`);
    if (c.lead_status) ctxLines.push(`- Estado actual del lead: ${c.lead_status}`);
    if (c.custom_fields && Object.keys(c.custom_fields).length > 0) {
      for (const [k, v] of Object.entries(c.custom_fields)) {
        if (v !== null && v !== undefined && String(v).trim() !== "") {
          ctxLines.push(`- Campo ${k}: ${String(v)}`);
        }
      }
    }
  }

  if (context?.appointments && context.appointments.length > 0) {
    ctxLines.push("## Citas registradas del contacto");
    for (const a of context.appointments) {
      ctxLines.push(`- [ID: ${a.id}] ${a.service} | ${a.start_at} | ${a.modality} | estado: ${a.status}`);
    }
  }

  if (context?.cumulativeSummary) {
    ctxLines.push(`## Resumen previo de la conversación\n${context.cumulativeSummary}`);
  }

  sections.push(ctxLines.join("\n"));

  return sections.join("\n\n");
}

export async function loadBrandMemoryForAgent(
  supabase: SupabaseClient<Database>,
  brandId: string
): Promise<{
  brandMemory: BrandMemoryData;
  generalMemory: GeneralMemoryData;
  memoryVersion: number;
  memoryStatus: string;
  knowledgeItems: PromptKnowledgeItem[];
}> {
  const [brandPublishedRes, brandFallbackRes, generalPublishedRes, generalFallbackRes, knowledgeRes] =
    await Promise.all([
      supabase
        .from("agent_memories")
        .select("version, status, data")
        .eq("brand_id", brandId)
        .eq("status", "published")
        .maybeSingle(),
      supabase
        .from("agent_memories")
        .select("version, status, data")
        .eq("brand_id", brandId)
        .order("version", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("agent_memories")
        .select("version, status, data")
        .eq("scope", "general")
        .eq("status", "published")
        .maybeSingle(),
      supabase
        .from("agent_memories")
        .select("version, status, data")
        .eq("scope", "general")
        .order("version", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("knowledge_items")
        .select("kind, title, content, metadata, active")
        .eq("brand_id", brandId)
        .eq("active", true)
        .order("position", { ascending: true }),
    ]);

  const brandRow = brandPublishedRes.data || brandFallbackRes.data;
  const generalRow = generalPublishedRes.data || generalFallbackRes.data;

  const brandMemory = parseBrandMemory(brandRow?.data);
  const generalMemory = parseGeneralMemory(generalRow?.data);

  return {
    brandMemory,
    generalMemory,
    memoryVersion: brandRow?.version ?? 1,
    memoryStatus: brandRow?.status ?? "draft",
    knowledgeItems: (knowledgeRes.data || []).map((k) => ({
      kind: k.kind,
      title: k.title,
      content: k.content,
      metadata: (k.metadata as Record<string, unknown> | null) || null,
      active: k.active,
    })),
  };
}
