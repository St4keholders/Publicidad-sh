import { describe, it, expect, afterAll } from "vitest";
import { compileSystemPrompt } from "@/lib/agent/prompt";
import { parseBrandMemory, parseGeneralMemory } from "@/lib/agent/memory-types";
import { getAgentToolsForMemory } from "@/lib/agent/tools";
import { extractTextFromFile } from "@/lib/knowledge/extract";
import { createAdminClient } from "@/lib/supabase/server";

const createdKnowledgeIds: string[] = [];

/**
 * Construye un PDF 1.4 mínimo y válido con texto legible para probar pdf-parse real sin dependencias externas.
 */
function buildMinimalPdfBuffer(text: string): Buffer {
  const escaped = text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const stream = `BT\n/F1 12 Tf\n72 720 Td\n(${escaped}) Tj\nET\n`;
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
    `4 0 obj\n<< /Length ${Buffer.byteLength(stream, "utf8")} >>\nstream\n${stream}endstream\nendobj\n`,
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
  ];

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, "utf8"));
    pdf += obj;
  }
  const xrefOffset = Buffer.byteLength(pdf, "utf8");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, "utf8");
}

afterAll(async () => {
  if (createdKnowledgeIds.length > 0) {
    const supabase = createAdminClient();
    await supabase.from("knowledge_items").delete().in("id", createdKnowledgeIds);
  }
});

describe("Fase 02 · Compilación de prompt, herramientas dinámicas y extracción PDF + FTS", () => {
  const fixedNow = new Date("2026-10-06T15:30:00-05:00");
  const general = parseGeneralMemory({});

  it("cambiar opciones de la Memoria modifica determinísticamente el prompt compilado (snapshots por opción)", () => {
    const base = parseBrandMemory({});
    const promptTu = compileSystemPrompt({
      brandKey: "mirentaya",
      brandName: "Mirentaya",
      brandMemory: base,
      generalMemory: general,
      now: fixedNow,
    });

    // 1. Trato Tú -> Usted
    const ustedMemory = parseBrandMemory({ ...base, style: { ...base.style, addressing: "usted" } });
    const promptUsted = compileSystemPrompt({
      brandKey: "mirentaya",
      brandName: "Mirentaya",
      brandMemory: ustedMemory,
      generalMemory: general,
      now: fixedNow,
    });
    expect(promptTu).toContain("tutea siempre");
    expect(promptUsted).toContain("trata siempre de 'usted'");
    expect(promptUsted).not.toBe(promptTu);

    // 2. Tono Cercano -> Formal
    const formalMemory = parseBrandMemory({ ...base, style: { ...base.style, tone: "formal" } });
    const promptFormal = compileSystemPrompt({
      brandKey: "mirentaya",
      brandName: "Mirentaya",
      brandMemory: formalMemory,
      generalMemory: general,
      now: fixedNow,
    });
    expect(promptFormal).toContain("Tono: formal, respetuoso y sobrio");

    // 3. Emojis Pocos -> Nunca
    const noEmojiMemory = parseBrandMemory({ ...base, style: { ...base.style, emojis: "nunca" } });
    const promptNoEmoji = compileSystemPrompt({
      brandKey: "mirentaya",
      brandName: "Mirentaya",
      brandMemory: noEmojiMemory,
      generalMemory: general,
      now: fixedNow,
    });
    expect(promptNoEmoji).toContain("NUNCA uses emojis");

    // 4. Objetivo Agendar cita -> Confirmar evento
    const eventMemory = parseBrandMemory({
      ...base,
      objective: { ...base.objective, primary: "confirmar_evento", commercial_intensity: "directa" },
      event: {
        name: "Encuentro 11DIEZ",
        date: "2026-12-05",
        time: "09:00",
        modality: "presencial",
        location_or_link: "Medellín",
        capacity: 30,
        allow_guests: true,
        max_guests: 2,
        cost: "Gratis",
      },
    });
    const promptEvent = compileSystemPrompt({
      brandKey: "11diez",
      brandName: "11DIEZ",
      brandMemory: eventMemory,
      generalMemory: general,
      now: fixedNow,
    });
    expect(promptEvent).toContain("confirmar si el contacto asistirá al evento");
    expect(promptEvent).toContain("Encuentro 11DIEZ");
    expect(promptEvent).toContain("Intensidad comercial directa");
  });

  it('con "Agendar" desactivado, el agente no recibe las herramientas de citas', () => {
    const noBookingActions = {
      book: false,
      reschedule: false,
      cancel: false,
      confirm_event: false,
      update_lead: true,
      save_contact_field: true,
      send_interactive: true,
      register_opt_out: true,
      request_human: true,
    };

    const tools = getAgentToolsForMemory(noBookingActions);
    const toolNames = tools
      .filter((t): t is Extract<typeof t, { type: "function" }> => t.type === "function")
      .map((t) => t.function.name);

    expect(toolNames).not.toContain("book_appointment");
    expect(toolNames).not.toContain("check_availability");
    expect(toolNames).not.toContain("reschedule_appointment");
    expect(toolNames).not.toContain("cancel_appointment");
    expect(toolNames).not.toContain("list_my_appointments");
    expect(toolNames).toContain("search_knowledge");
    expect(toolNames).toContain("update_lead");
  });

  it("un documento PDF de prueba se extrae y search_knowledge lo encuentra en Supabase", async () => {
    const uniqueToken = `PROTOCOLOSIE${Date.now()}`;
    const pdfBuf = buildMinimalPdfBuffer(
      `Manual oficial LECTA sobre evaluacion adaptativa y codigo ${uniqueToken} para colegios colombianos.`
    );

    const extracted = await extractTextFromFile(pdfBuf, "manual-prueba.pdf", "application/pdf");
    expect(extracted.text).toContain(uniqueToken);

    const supabase = createAdminClient();
    const { data: lecta } = await supabase.from("brands").select("id").eq("key", "lecta").single();
    expect(lecta).toBeTruthy();

    const { data: inserted, error: insErr } = await supabase
      .from("knowledge_items")
      .insert({
        brand_id: lecta!.id,
        kind: "documento",
        title: "TEST-Manual-PDF.pdf",
        content: extracted.text,
        metadata: { test: true },
        active: true,
        position: 99,
      })
      .select("id")
      .single();

    expect(insErr).toBeNull();
    createdKnowledgeIds.push(inserted!.id);

    const { data: found, error: searchErr } = await supabase.rpc("search_knowledge", {
      p_brand_id: lecta!.id,
      p_query: uniqueToken,
      p_limit: 5,
    });

    expect(searchErr).toBeNull();
    expect(found && found.length > 0).toBe(true);
    expect(found![0].id).toBe(inserted!.id);
    expect(found![0].content).toContain(uniqueToken);
  });
});
