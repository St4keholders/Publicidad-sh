import crypto from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/database.types";
import {
  analyzeImportRows,
  autoGuessColumnMapping,
  executeContactsImport,
  type ColumnMapping,
} from "@/lib/contacts/import";
import { queryContactsFiltered, type ContactFilters } from "@/lib/contacts/query";
import { brandMemorySchema } from "@/lib/agent/memory-types";
import { groupTemplateButtons, slugifyTemplateName, type TemplateButton } from "@/lib/templates/meta-builder";
import { createCampaignsFromBody } from "@/lib/campaigns/create";
import type { ToolSpec } from "@/lib/copilot/llm";

type Admin = SupabaseClient<Database>;

export interface CopilotToolContext {
  admin: Admin;
  actorEmail: string;
}

export interface CopilotTool {
  name: string;
  /** true = cambia datos; en modo "confirmar" se muestra como tarjeta antes de ejecutarse. */
  write: boolean;
  description: string;
  parameters: Record<string, unknown>;
  /** Texto corto para la tarjeta de confirmación. */
  describe?: (ctx: CopilotToolContext, args: Record<string, unknown>) => Promise<string>;
  run: (ctx: CopilotToolContext, args: Record<string, unknown>) => Promise<unknown>;
}

const ATTACHMENTS_BUCKET = "media";
const attachmentPath = (id: string) => `copilot/${id}.json`;

// ───────────────────────── Utilidades ─────────────────────────

const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

export async function resolveBrand(admin: Admin, input: unknown) {
  const raw = String(input || "").trim();
  if (!raw) throw new Error("Indica la marca (Mi Renta Ya, 11DIEZ o LECTA).");
  const { data } = await admin.from("brands").select("id, key, name");
  const brands = data || [];
  const n = normalize(raw);
  const found =
    brands.find((b) => b.id === raw) ||
    brands.find((b) => normalize(b.key) === n || normalize(b.name) === n) ||
    brands.find((b) => normalize(b.name).includes(n) || n.includes(normalize(b.key)));
  if (!found) throw new Error(`No encontré la marca "${raw}". Marcas: ${brands.map((b) => b.name).join(", ")}.`);
  return found;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Mezcla profunda: los objetos se combinan; listas y valores simples se reemplazan. */
export function deepMerge(base: unknown, patch: unknown): unknown {
  if (!isPlainObject(base) || !isPlainObject(patch)) return patch === undefined ? base : patch;
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(patch)) out[k] = deepMerge(base[k], v);
  return out;
}

async function effectiveBrandMemory(admin: Admin, brandId: string) {
  const { data: published } = await admin
    .from("agent_memories")
    .select("id, version, status, data")
    .eq("brand_id", brandId)
    .eq("status", "published")
    .maybeSingle();
  const { data: latest } = await admin
    .from("agent_memories")
    .select("id, version, status, data")
    .eq("brand_id", brandId)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  return { published, latest };
}

interface StoredAttachment {
  name: string;
  headers: string[];
  rows: Array<Record<string, string>>;
}

export async function saveAttachment(admin: Admin, att: StoredAttachment): Promise<string> {
  const id = crypto.randomUUID();
  const { error } = await admin.storage
    .from(ATTACHMENTS_BUCKET)
    .upload(attachmentPath(id), Buffer.from(JSON.stringify(att)), { contentType: "application/json" });
  if (error) throw new Error(`No se pudo guardar el archivo: ${error.message}`);
  return id;
}

async function loadAttachment(admin: Admin, id: unknown): Promise<StoredAttachment> {
  const fileId = String(id || "");
  if (!/^[0-9a-f-]{36}$/.test(fileId)) throw new Error("file_id inválido.");
  const { data, error } = await admin.storage.from(ATTACHMENTS_BUCKET).download(attachmentPath(fileId));
  if (error || !data) throw new Error("No encontré ese archivo adjunto. Pide que lo vuelvan a subir.");
  return JSON.parse(await data.text()) as StoredAttachment;
}

function buildMapping(att: StoredAttachment, args: Record<string, unknown>): ColumnMapping {
  const guessed = autoGuessColumnMapping(att.headers);
  const given = isPlainObject(args.mapping) ? (args.mapping as Partial<ColumnMapping>) : {};
  const mapping: ColumnMapping = { ...guessed, ...given, custom: { ...(given.custom || {}) } };
  const check = (col?: string) => !col || att.headers.includes(col);
  const bad = Object.entries(mapping)
    .filter(([k, v]) => k !== "custom" && typeof v === "string" && !check(v))
    .map(([, v]) => v)
    .concat(Object.values(mapping.custom || {}).filter((v) => !check(v)));
  if (bad.length) throw new Error(`Estas columnas no existen en el archivo: ${bad.join(", ")}.`);
  if (!mapping.phone) throw new Error("No hay columna de teléfono. Indica cuál es en mapping.phone.");
  return mapping;
}

// ───────────────────────── Herramientas ─────────────────────────

export const COPILOT_TOOLS: CopilotTool[] = [
  {
    name: "listar_marcas",
    write: false,
    description: "Lista las marcas del panel (id, clave y nombre).",
    parameters: { type: "object", properties: {} },
    run: async ({ admin }) => (await admin.from("brands").select("id, key, name")).data || [],
  },
  {
    name: "resumen_campanas",
    write: false,
    description:
      "Resultados de campañas: estado, fechas y conteo de destinatarios por estado (enviados, entregados, leídos, respondieron, fallidos).",
    parameters: {
      type: "object",
      properties: {
        marca: { type: "string", description: "Opcional: nombre o clave de la marca." },
        limite: { type: "number", description: "Máximo de campañas (por defecto 8)." },
      },
    },
    run: async ({ admin }, args) => {
      let q = admin
        .from("campaigns")
        .select("id, name, status, created_at, started_at, completed_at, pause_reason, schedule, brands(name)")
        .order("created_at", { ascending: false })
        .limit(Math.min(20, Number(args.limite) || 8));
      if (args.marca) q = q.eq("brand_id", (await resolveBrand(admin, args.marca)).id);
      const { data: camps } = await q;
      return Promise.all(
        (camps || []).map(async (c) => {
          const { data: recips } = await admin.from("campaign_recipients").select("status").eq("campaign_id", c.id);
          const porEstado: Record<string, number> = {};
          for (const r of recips || []) porEstado[r.status] = (porEstado[r.status] || 0) + 1;
          const sched = (c.schedule || {}) as Record<string, unknown>;
          return {
            id: c.id,
            nombre: c.name,
            marca: (c.brands as { name?: string } | null)?.name,
            estado: c.status,
            creada: c.created_at,
            inicio_programado: sched.start_at || null,
            iniciada: c.started_at,
            terminada: c.completed_at,
            motivo_pausa: c.pause_reason,
            destinatarios: (recips || []).length,
            por_estado: porEstado,
          };
        })
      );
    },
  },
  {
    name: "listar_plantillas",
    write: false,
    description: "Lista plantillas de WhatsApp con su estado en Meta (draft, PENDING, APPROVED, REJECTED…).",
    parameters: {
      type: "object",
      properties: {
        marca: { type: "string" },
        estado: { type: "string", description: "Opcional: draft, PENDING, APPROVED, REJECTED." },
      },
    },
    run: async ({ admin }, args) => {
      let q = admin
        .from("templates")
        .select("id, name, status, category, body, buttons, variables, brands(name)")
        .order("created_at", { ascending: false })
        .limit(40);
      if (args.marca) q = q.eq("brand_id", (await resolveBrand(admin, args.marca)).id);
      if (args.estado) q = q.eq("status", String(args.estado));
      const { data } = await q;
      return (data || []).map((t) => ({
        id: t.id,
        nombre: t.name,
        marca: (t.brands as { name?: string } | null)?.name,
        estado: t.status,
        categoria: t.category,
        texto: (t.body || "").slice(0, 300),
        botones: t.buttons,
        variables: t.variables,
      }));
    },
  },
  {
    name: "contar_contactos",
    write: false,
    description:
      "Cuenta contactos de una marca con filtros opcionales (ciudad, empresa, campo personalizado como segmento, nunca contactados).",
    parameters: {
      type: "object",
      properties: {
        marca: { type: "string" },
        ciudad: { type: "string" },
        empresa: { type: "string" },
        campo: { type: "string", description: "Clave de campo personalizado, p. ej. segmento." },
        valor: { type: "string", description: "Valor del campo personalizado, p. ej. odontologia." },
        nunca_contactados: { type: "boolean" },
      },
      required: ["marca"],
    },
    run: async ({ admin }, args) => {
      const brand = await resolveBrand(admin, args.marca);
      const filters: ContactFilters = {
        brandKeys: [brand.key as ContactFilters["brandKeys"] extends (infer K)[] | undefined ? K : never],
        city: args.ciudad ? String(args.ciudad) : undefined,
        company: args.empresa ? String(args.empresa) : undefined,
        customFieldKey: args.campo ? String(args.campo) : undefined,
        customFieldValue: args.valor ? String(args.valor) : undefined,
        neverContacted: args.nunca_contactados === true ? true : undefined,
        pageSize: 5,
      };
      const res = await queryContactsFiltered(admin, filters);
      return {
        marca: brand.name,
        total: res.total,
        ejemplos: (res.items || []).map((c) => ({ nombre: c.first_name, empresa: c.company, telefono: c.phone })),
      };
    },
  },
  {
    name: "ver_memoria",
    write: false,
    description: "Muestra la memoria (configuración) del agente de WhatsApp de una marca.",
    parameters: { type: "object", properties: { marca: { type: "string" } }, required: ["marca"] },
    run: async ({ admin }, args) => {
      const brand = await resolveBrand(admin, args.marca);
      const { published, latest } = await effectiveBrandMemory(admin, brand.id);
      const active = published || latest;
      return {
        marca: brand.name,
        version_en_uso: active ? `v${active.version} (${active.status})` : "sin memoria",
        hay_borrador_sin_publicar: Boolean(published && latest && latest.status === "draft"),
        memoria: active?.data || null,
      };
    },
  },
  {
    name: "listar_conocimiento",
    write: false,
    description: "Lista la base de conocimiento del agente de una marca (servicios, preguntas frecuentes, objeciones).",
    parameters: { type: "object", properties: { marca: { type: "string" } }, required: ["marca"] },
    run: async ({ admin }, args) => {
      const brand = await resolveBrand(admin, args.marca);
      const { data } = await admin
        .from("knowledge_items")
        .select("id, kind, title, content, active")
        .eq("brand_id", brand.id)
        .order("position", { ascending: true });
      return (data || []).map((k) => ({ ...k, content: k.content.slice(0, 400) }));
    },
  },
  {
    name: "ver_archivo",
    write: false,
    description:
      "Revisa un CSV/Excel adjunto: columnas, primeras filas, columnas detectadas y cuántos teléfonos son válidos, fijos o duplicados.",
    parameters: { type: "object", properties: { file_id: { type: "string" } }, required: ["file_id"] },
    run: async ({ admin }, args) => {
      const att = await loadAttachment(admin, args.file_id);
      const mapping = autoGuessColumnMapping(att.headers);
      const preview = mapping.phone ? analyzeImportRows(att.rows, mapping) : null;
      return {
        nombre: att.name,
        columnas: att.headers,
        filas: att.rows.length,
        primeras_filas: att.rows.slice(0, 4),
        columnas_detectadas: mapping,
        analisis: preview
          ? {
              validos: preview.valid,
              invalidos: preview.invalid,
              fijos: preview.landlines,
              duplicados: preview.duplicatesInFile,
            }
          : "No se detectó la columna de teléfono.",
      };
    },
  },

  // ─────────────── Acciones que cambian datos ───────────────
  {
    name: "importar_contactos",
    write: true,
    description:
      "Importa los contactos de un archivo adjunto a una marca. Requiere el origen real del consentimiento; si el usuario no lo dijo, pregúntale antes. Nunca lo inventes.",
    parameters: {
      type: "object",
      properties: {
        file_id: { type: "string" },
        marca: { type: "string" },
        origen: {
          type: "string",
          enum: ["evento", "venta", "servicio_prestado", "contacto_de_colega", "visita_comercial"],
          description: "Cómo se obtuvo el permiso para escribirles por WhatsApp.",
        },
        obtenido_por: { type: "string", description: "Quién obtuvo el permiso (persona o equipo)." },
        periodo: { type: "string", description: "Fecha o periodo aproximado, p. ej. diciembre 2026." },
        mapping: {
          type: "object",
          description:
            "Opcional: columnas del archivo. Claves: phone, first_name, last_name, full_name, company, role, city, email, notes, custom (objeto campo→columna).",
        },
      },
      required: ["file_id", "marca", "origen", "obtenido_por", "periodo"],
    },
    describe: async ({ admin }, args) => {
      const att = await loadAttachment(admin, args.file_id);
      const brand = await resolveBrand(admin, args.marca);
      const p = analyzeImportRows(att.rows, buildMapping(att, args));
      return `Importar "${att.name}" a ${brand.name}: ${p.valid} contactos válidos (${p.invalid} inválidos, ${p.landlines} fijos, ${p.duplicatesInFile} duplicados se omiten). Origen: ${args.origen}, por ${args.obtenido_por}, ${args.periodo}.`;
    },
    run: async ({ admin, actorEmail }, args) => {
      const att = await loadAttachment(admin, args.file_id);
      const brand = await resolveBrand(admin, args.marca);
      const res = await executeContactsImport({
        supabase: admin,
        brandId: brand.id,
        fileName: att.name,
        rows: att.rows,
        mapping: buildMapping(att, args),
        consent: {
          consent_source: args.origen,
          consent_obtained_by: args.obtenido_por,
          consent_period: args.periodo,
          consent_confirmed: true,
        },
        confirmedBy: `${actorEmail} (copiloto)`,
      });
      return { marca: brand.name, ...res };
    },
  },
  {
    name: "crear_plantilla_borrador",
    write: true,
    description:
      "Crea una plantilla de WhatsApp como BORRADOR en el panel (no la envía a Meta; el equipo la revisa y la envía a aprobación desde Plantillas). Variables con {{1}}, {{2}}…",
    parameters: {
      type: "object",
      properties: {
        marca: { type: "string" },
        nombre: { type: "string", description: "Nombre corto, se convierte a minúsculas_con_guiones." },
        categoria: { type: "string", enum: ["MARKETING", "UTILITY"] },
        encabezado: { type: "string", description: "Opcional: encabezado de texto (máx. 60 caracteres)." },
        cuerpo: { type: "string", description: "Texto del mensaje (máx. 1024 caracteres)." },
        pie: { type: "string", description: "Opcional: pie de página (máx. 60)." },
        botones_respuesta: {
          type: "array",
          items: { type: "string" },
          description: "Opcional: hasta 3 botones de respuesta rápida (máx. 25 caracteres c/u).",
        },
        boton_url: {
          type: "object",
          properties: { texto: { type: "string" }, url: { type: "string" } },
          description: "Opcional: botón con enlace.",
        },
        variables: {
          type: "array",
          description: "Una por cada {{n}} en orden: campo del contacto (first_name, company, city…) y ejemplo.",
          items: {
            type: "object",
            properties: { campo: { type: "string" }, ejemplo: { type: "string" } },
          },
        },
      },
      required: ["marca", "nombre", "categoria", "cuerpo"],
    },
    describe: async ({ admin }, args) => {
      const brand = await resolveBrand(admin, args.marca);
      return `Crear plantilla borrador "${slugifyTemplateName(String(args.nombre))}" (${args.categoria}) para ${brand.name}:\n\n${String(args.cuerpo)}`;
    },
    run: async ({ admin }, args) => {
      const brand = await resolveBrand(admin, args.marca);
      const name = slugifyTemplateName(String(args.nombre || ""));
      if (!name) throw new Error("Nombre de plantilla inválido.");
      const { data: existing } = await admin.from("templates").select("id").eq("name", name).maybeSingle();
      if (existing) throw new Error(`Ya existe una plantilla llamada "${name}".`);
      const body = String(args.cuerpo || "");
      if (body.length > 1024) throw new Error("El cuerpo supera 1024 caracteres.");
      const buttons: TemplateButton[] = [];
      for (const t of (Array.isArray(args.botones_respuesta) ? args.botones_respuesta : []).slice(0, 3)) {
        buttons.push({ type: "QUICK_REPLY", text: String(t).slice(0, 25) });
      }
      const url = isPlainObject(args.boton_url) ? args.boton_url : null;
      if (url?.texto && url?.url) buttons.push({ type: "URL", text: String(url.texto).slice(0, 25), url: String(url.url) });
      const vars = (Array.isArray(args.variables) ? args.variables : []).map((v, i) => {
        const o = isPlainObject(v) ? v : {};
        return { name: String(i + 1), field: String(o.campo || "first_name"), example: String(o.ejemplo || "Ana") };
      });
      const { data, error } = await admin
        .from("templates")
        .insert({
          brand_id: brand.id,
          name,
          language: "es",
          category: args.categoria === "UTILITY" ? "UTILITY" : "MARKETING",
          type: "standard",
          status: "draft",
          quality: "UNKNOWN",
          header: (args.encabezado
            ? { type: "text", text: String(args.encabezado).slice(0, 60) }
            : { type: "none" }) as unknown as Json,
          body,
          footer: args.pie ? String(args.pie).slice(0, 60) : null,
          buttons: groupTemplateButtons(buttons) as unknown as Json,
          variables: vars as unknown as Json,
        })
        .select("id, name, status")
        .single();
      if (error) throw new Error(error.message);
      return { ...data, nota: "Quedó en borrador. Revísala y envíala a Meta desde Plantillas." };
    },
  },
  {
    name: "crear_campana_borrador",
    write: true,
    description:
      "Crea una campaña en BORRADOR (no envía nada). Si hay varias plantillas se crea una serie: una por día al mismo público. El equipo la lanza desde Campañas con el botón Lanzar.",
    parameters: {
      type: "object",
      properties: {
        marca: { type: "string" },
        nombre: { type: "string" },
        plantillas: { type: "array", items: { type: "string" }, description: "Ids o nombres de plantillas, en orden." },
        objetivo: { type: "string", enum: ["appointment", "event_rsvp", "qualify", "info"] },
        campo: { type: "string", description: "Opcional: filtrar público por campo personalizado (p. ej. segmento)." },
        valor: { type: "string", description: "Valor del campo (p. ej. odontologia)." },
        ciudad: { type: "string" },
        solo_nunca_contactados: { type: "boolean" },
        porcentaje_diario: { type: "number", description: "% del público que se envía cada día (1-100). Por defecto 20." },
        hora_inicio: { type: "string", description: "HH:MM, por defecto 08:00." },
        hora_fin: { type: "string", description: "HH:MM, por defecto 16:00." },
        fecha_inicio: {
          type: "string",
          description: "Opcional: fecha y hora de inicio en Colombia, formato AAAA-MM-DDTHH:MM.",
        },
        pausar_por_no_me_interesa: { type: "boolean" },
      },
      required: ["marca", "nombre", "plantillas"],
    },
    describe: async ({ admin }, args) => {
      const brand = await resolveBrand(admin, args.marca);
      const tpls = await resolveTemplates(admin, brand.id, args.plantillas);
      const filtro = [args.campo && `${args.campo} = ${args.valor}`, args.ciudad && `ciudad ${args.ciudad}`, args.solo_nunca_contactados && "nunca contactados"]
        .filter(Boolean)
        .join(", ");
      return `Crear campaña borrador "${args.nombre}" en ${brand.name} con ${tpls.map((t) => t.name).join(" → ")}. Público: ${filtro || "todos los contactos de la marca"}. Ritmo ${Number(args.porcentaje_diario) || 20}% diario, ${args.hora_inicio || "08:00"}–${args.hora_fin || "16:00"}${args.fecha_inicio ? `, desde ${args.fecha_inicio}` : ""}. No se envía nada hasta que la lancen.`;
    },
    run: async ({ admin, actorEmail }, args) => {
      const brand = await resolveBrand(admin, args.marca);
      const tpls = await resolveTemplates(admin, brand.id, args.plantillas);
      const pct = Math.min(100, Math.max(1, Number(args.porcentaje_diario) || 20));
      const startAt = args.fecha_inicio ? new Date(`${String(args.fecha_inicio).slice(0, 16)}:00-05:00`) : null;
      if (startAt && Number.isNaN(startAt.getTime())) throw new Error("fecha_inicio inválida (usa AAAA-MM-DDTHH:MM).");
      const variable_mapping: Record<string, { field: string; fallback: string }> = {};
      for (const v of (tpls[0].variables as Array<{ name: string; field: string }> | null) || []) {
        variable_mapping[v.name] = { field: v.field, fallback: "" };
      }
      const result = await createCampaignsFromBody(admin, actorEmail, {
        name: String(args.nombre),
        brand_id: brand.id,
        objective: (args.objetivo as "appointment" | "event_rsvp" | "qualify" | "info") || "appointment",
        template_id: tpls[0].id,
        template_ids: tpls.map((t) => t.id),
        launch_mode: "draft",
        audience: {
          mode: "filter",
          filters: {
            brandKeys: [brand.key as never],
            customFieldKey: args.campo ? String(args.campo) : undefined,
            customFieldValue: args.valor ? String(args.valor) : undefined,
            city: args.ciudad ? String(args.ciudad) : undefined,
            neverContacted: args.solo_nunca_contactados === true ? true : undefined,
          },
        },
        schedule: {
          start_mode: startAt ? "scheduled" : "now",
          start_at: startAt ? startAt.toISOString() : null,
          mensajes_por_dia: 100,
          porcentaje_diario: pct,
          window_start: String(args.hora_inicio || "08:00"),
          window_end: String(args.hora_fin || "16:00"),
          send_days: [1, 2, 3, 4, 5],
          speed: "soft",
          warmup_enabled: true,
          optout_autopause: args.pausar_por_no_me_interesa === true,
          allow_series: tpls.length > 1,
        },
        button_actions: {},
        variable_mapping,
        agent_mode: "auto",
      });
      if (!result.ok) throw new Error(result.error);
      return {
        campanas: result.campaigns,
        precheck: result.precheck,
        nota: "Quedó en borrador. Para enviarla: Campañas → abrir la campaña → Lanzar.",
      };
    },
  },
  {
    name: "actualizar_memoria",
    write: true,
    description:
      "Cambia la memoria del agente de una marca. Envía solo las partes a cambiar (se mezclan con la memoria actual). Secciones: identity, style, objective (primary: agendar_cita|confirmar_evento|calificar_y_pasar|solo_informar; secondary máx. 200), brand_profile, event, qualification, appointments, allowed_actions, handoff, behavior, limits. Usa ver_memoria antes.",
    parameters: {
      type: "object",
      properties: {
        marca: { type: "string" },
        cambios: { type: "object", description: "Objeto parcial con las secciones a cambiar." },
        resumen: { type: "string", description: "Qué cambia, en una frase para el usuario." },
      },
      required: ["marca", "cambios", "resumen"],
    },
    describe: async ({ admin }, args) => {
      const brand = await resolveBrand(admin, args.marca);
      return `Actualizar la memoria del agente de ${brand.name}: ${args.resumen}\n\n${JSON.stringify(args.cambios, null, 2).slice(0, 1500)}`;
    },
    run: async ({ admin, actorEmail }, args) => {
      const brand = await resolveBrand(admin, args.marca);
      if (!isPlainObject(args.cambios)) throw new Error("cambios debe ser un objeto.");
      const { published, latest } = await effectiveBrandMemory(admin, brand.id);
      const base = (latest?.data as Record<string, unknown>) || {};
      const merged = brandMemorySchema.safeParse(deepMerge(base, args.cambios));
      if (!merged.success) {
        const issue = merged.error.issues[0];
        throw new Error(`Cambio inválido en ${issue?.path.join(".")}: ${issue?.message}`);
      }
      const data = merged.data as unknown as Json;
      if (latest?.status === "draft") {
        const { error } = await admin.from("agent_memories").update({ data, created_by: `${actorEmail} (copiloto)` }).eq("id", latest.id);
        if (error) throw new Error(error.message);
      } else {
        const { error } = await admin.from("agent_memories").insert({
          brand_id: brand.id,
          scope: "brand",
          version: (latest?.version ?? 0) + 1,
          status: "draft",
          data,
          created_by: `${actorEmail} (copiloto)`,
        });
        if (error) throw new Error(error.message);
      }
      return {
        ok: true,
        en_uso: published
          ? "Guardado como borrador: el agente lo usa cuando lo publiquen en Memoria del agente."
          : "Guardado. El agente ya lo usa (esta marca no tiene versión publicada, usa la más reciente).",
      };
    },
  },
  {
    name: "guardar_conocimiento",
    write: true,
    description:
      "Crea o edita un elemento de conocimiento del agente (servicio, faq u objecion). Para editar, pasa el id de listar_conocimiento.",
    parameters: {
      type: "object",
      properties: {
        marca: { type: "string" },
        id: { type: "string", description: "Opcional: id para editar uno existente." },
        tipo: { type: "string", enum: ["servicio", "faq", "objecion"] },
        titulo: { type: "string" },
        contenido: { type: "string" },
        activo: { type: "boolean" },
      },
      required: ["marca", "tipo", "titulo", "contenido"],
    },
    describe: async ({ admin }, args) => {
      const brand = await resolveBrand(admin, args.marca);
      return `${args.id ? "Editar" : "Agregar"} conocimiento (${args.tipo}) de ${brand.name}: "${args.titulo}"\n\n${String(args.contenido).slice(0, 800)}`;
    },
    run: async ({ admin }, args) => {
      const brand = await resolveBrand(admin, args.marca);
      const row = {
        brand_id: brand.id,
        kind: String(args.tipo),
        title: String(args.titulo).slice(0, 200),
        content: String(args.contenido),
        active: args.activo !== false,
        updated_at: new Date().toISOString(),
      };
      if (args.id) {
        const { data, error } = await admin
          .from("knowledge_items")
          .update(row)
          .eq("id", String(args.id))
          .eq("brand_id", brand.id)
          .select("id, title")
          .maybeSingle();
        if (error || !data) throw new Error(error?.message || "No encontré ese elemento en esta marca.");
        return data;
      }
      const { data: last } = await admin
        .from("knowledge_items")
        .select("position")
        .eq("brand_id", brand.id)
        .order("position", { ascending: false })
        .limit(1)
        .maybeSingle();
      const { data, error } = await admin
        .from("knowledge_items")
        .insert({ ...row, position: (last?.position ?? 0) + 1 })
        .select("id, title")
        .single();
      if (error) throw new Error(error.message);
      return data;
    },
  },
];

async function resolveTemplates(admin: Admin, brandId: string, input: unknown) {
  const wanted = (Array.isArray(input) ? input : [input]).map((v) => String(v || "").trim()).filter(Boolean);
  if (!wanted.length) throw new Error("Indica al menos una plantilla.");
  const { data } = await admin.from("templates").select("id, name, status, variables").eq("brand_id", brandId);
  return wanted.map((w) => {
    const t = (data || []).find((x) => x.id === w || x.name === w || x.name === slugifyTemplateName(w));
    if (!t) throw new Error(`No encontré la plantilla "${w}" en esta marca.`);
    return t;
  });
}

export const COPILOT_TOOL_SPECS: ToolSpec[] = COPILOT_TOOLS.map((t) => ({
  type: "function",
  function: { name: t.name, description: t.description, parameters: t.parameters },
}));

export function getCopilotTool(name: string) {
  return COPILOT_TOOLS.find((t) => t.name === name);
}
