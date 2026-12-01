import { z } from "zod";
import type { BrandKey } from "@/components/ui/BrandBadge";

export type { BrandKey };

export const PRESET_OBJECTIONS = [
  { key: "muy_caro", label: "Es muy caro" },
  { key: "ya_tengo_proveedor", label: "Ya tengo proveedor" },
  { key: "no_tengo_tiempo", label: "No tengo tiempo" },
  { key: "enviame_informacion", label: "Envíame información" },
  { key: "lo_tengo_que_consultar", label: "Lo tengo que consultar" },
] as const;

export const PRESET_HANDOFF_TRIGGERS = [
  { key: "pide_humano", label: "Pide hablar con una persona" },
  { key: "queja_molestia", label: "Queja o molestia" },
  { key: "precio_sin_respuesta", label: "Pregunta de precio sin respuesta configurada" },
] as const;

export const PRESET_LIMITS = [
  { key: "no_prometer_resultados", label: "No prometer resultados" },
  {
    key: "no_asesoria_legal_tributaria_definitiva",
    label: "No dar asesoría tributaria o legal definitiva",
  },
  { key: "no_hablar_competencia", label: "No hablar de la competencia" },
  { key: "no_inventar_precios_ni_datos", label: "No inventar precios ni datos" },
  { key: "no_compartir_datos_clientes", label: "No compartir datos de otros clientes" },
] as const;

export const qualificationQuestionSchema = z.object({
  id: z.string(),
  question: z.string().max(240),
  active: z.boolean().default(true),
  required_before_booking: z.boolean().default(false),
  contact_field_key: z.string().default(""),
});

export type QualificationQuestion = z.infer<typeof qualificationQuestionSchema>;

export const styleSchema = z.object({
  addressing: z.enum(["tu", "usted"]).default("tu"),
  tone: z.enum(["cercano", "profesional", "formal"]).default("cercano"),
  response_length: z.enum(["corta", "media", "detallada"]).default("corta"),
  emojis: z.enum(["nunca", "pocos", "normal"]).default("pocos"),
  use_contact_name: z.boolean().default(true),
  match_contact_language: z.boolean().default(true),
});

export const behaviorSchema = z.object({
  mode: z.enum(["auto", "suggest", "off"]).default("auto"),
  debounce_seconds: z.number().int().min(3).max(20).default(6),
  max_bot_replies: z.number().int().min(1).max(100).default(25),
  human_pause_hours: z.union([z.literal(2), z.literal(12), z.literal(24), z.literal(-1)]).default(12), // -1 = hasta reactivarlo
  schedule: z.enum(["24_7", "business_hours"]).default("24_7"),
});

export const limitsSchema = z.object({
  preset_chips: z.array(z.string()).default([
    "no_prometer_resultados",
    "no_asesoria_legal_tributaria_definitiva",
    "no_hablar_competencia",
    "no_inventar_precios_ni_datos",
    "no_compartir_datos_clientes",
  ]),
  custom_chips: z.array(z.string()).default([]),
});

export const generalMemorySchema = z.object({
  style: styleSchema.default(() => styleSchema.parse({})),
  behavior: behaviorSchema.default(() => behaviorSchema.parse({})),
  limits: limitsSchema.default(() => limitsSchema.parse({})),
});

export type GeneralMemoryData = z.infer<typeof generalMemorySchema>;

export const allowedActionsSchema = z.object({
  book: z.boolean().default(true),
  reschedule: z.boolean().default(true),
  cancel: z.boolean().default(true),
  confirm_event: z.boolean().default(false),
  update_lead: z.boolean().default(true),
  save_contact_field: z.boolean().default(true),
  send_interactive: z.boolean().default(true),
  register_opt_out: z.boolean().default(true),
  request_human: z.boolean().default(true),
});

export type AllowedActions = z.infer<typeof allowedActionsSchema>;

export const eventConfigSchema = z.object({
  name: z.string().default(""),
  date: z.string().default(""),
  time: z.string().default(""),
  modality: z.enum(["presencial", "virtual"]).default("presencial"),
  location_or_link: z.string().default(""),
  capacity: z.number().int().min(0).default(0),
  allow_guests: z.boolean().default(false),
  max_guests: z.number().int().min(0).max(10).default(1),
  cost: z.string().default("Gratis"),
});

export type EventConfig = z.infer<typeof eventConfigSchema>;

export const brandMemorySchema = z.object({
  identity: z
    .object({
      assistant_name: z.string().max(80).default("Asistente Stakeholders"),
      role: z
        .enum(["asesor_comercial", "recepcionista", "soporte", "anfitrion_evento"])
        .default("asesor_comercial"),
      introduce_as_virtual: z.boolean().default(true),
    })
    .default(() => ({
      assistant_name: "Asistente Stakeholders",
      role: "asesor_comercial" as const,
      introduce_as_virtual: true,
    })),
  style: styleSchema.default(() => styleSchema.parse({})),
  objective: z
    .object({
      primary: z
        .enum(["agendar_cita", "confirmar_evento", "calificar_y_pasar", "solo_informar"])
        .default("agendar_cita"),
      secondary: z.string().max(200).default(""),
      commercial_intensity: z.enum(["suave", "equilibrada", "directa"]).default("equilibrada"),
    })
    .default(() => ({
      primary: "agendar_cita" as const,
      secondary: "",
      commercial_intensity: "equilibrada" as const,
    })),
  brand_profile: z
    .object({
      tagline: z.string().max(160).default(""),
      website: z.string().max(200).default(""),
      coverage: z.enum(["Medellín", "Colombia", "Latinoamérica"]).default("Colombia"),
    })
    .default(() => ({
      tagline: "",
      website: "",
      coverage: "Colombia" as const,
    })),
  event: eventConfigSchema.optional(),
  qualification: z
    .object({
      questions: z.array(qualificationQuestionSchema).default([]),
      capture_fields: z.array(z.string()).default(["first_name", "email", "company"]),
    })
    .default(() => ({
      questions: [],
      capture_fields: ["first_name", "email", "company"],
    })),
  appointments: z
    .object({
      title: z.string().max(100).default("Asesoría"),
      duration_minutes: z.union([z.literal(15), z.literal(30), z.literal(45), z.literal(60)]).default(30),
      modality: z.enum(["meet", "presencial", "ambas"]).default("meet"),
      offer_slots_as_list: z.boolean().default(true),
      require_email_before_booking: z.boolean().default(true),
      min_notice_hours: z.number().int().min(1).max(72).default(2),
      max_days_ahead: z.number().int().min(1).max(60).default(14),
    })
    .default(() => ({
      title: "Asesoría",
      duration_minutes: 30 as const,
      modality: "meet" as const,
      offer_slots_as_list: true,
      require_email_before_booking: true,
      min_notice_hours: 2,
      max_days_ahead: 14,
    })),
  allowed_actions: allowedActionsSchema.default(() => allowedActionsSchema.parse({})),
  handoff: z
    .object({
      triggers: z.array(z.string()).default(["pide_humano", "queja_molestia"]),
      max_stalled_messages: z.number().int().min(2).max(30).default(6),
      keywords: z.array(z.string()).default([]),
      transfer_message: z
        .string()
        .max(160)
        .default("Con gusto te conecto con un asesor de nuestro equipo para continuar."),
      pause_bot_on_transfer: z.boolean().default(true),
      mark_needs_human: z.boolean().default(true),
    })
    .default(() => ({
      triggers: ["pide_humano", "queja_molestia"],
      max_stalled_messages: 6,
      keywords: [],
      transfer_message: "Con gusto te conecto con un asesor de nuestro equipo para continuar.",
      pause_bot_on_transfer: true,
      mark_needs_human: true,
    })),
  behavior: behaviorSchema.default(() => behaviorSchema.parse({})),
  limits: limitsSchema.default(() => limitsSchema.parse({})),
});

export type BrandMemoryData = z.infer<typeof brandMemorySchema>;

export function parseGeneralMemory(raw: unknown): GeneralMemoryData {
  const res = generalMemorySchema.safeParse(raw ?? {});
  return res.success ? res.data : generalMemorySchema.parse({});
}

export function parseBrandMemory(raw: unknown): BrandMemoryData {
  const res = brandMemorySchema.safeParse(raw ?? {});
  if (res.success) return res.data;

  // Si una sección no cumple el formato, se descarta solo esa sección (vuelve a su valor
  // por defecto) y se conserva el resto de la memoria, en vez de perderla completa.
  const invalidSections = Array.from(new Set(res.error.issues.map((i) => String(i.path[0] ?? ""))));
  console.warn(JSON.stringify({ evt: "brand_memory_invalid_sections", sections: invalidSections }));
  const cleaned: Record<string, unknown> =
    raw && typeof raw === "object" && !Array.isArray(raw) ? { ...(raw as Record<string, unknown>) } : {};
  for (const section of invalidSections) delete cleaned[section];
  const retry = brandMemorySchema.safeParse(cleaned);
  return retry.success ? retry.data : brandMemorySchema.parse({});
}
