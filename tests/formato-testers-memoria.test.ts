import { describe, it, expect } from "vitest";
import { toWhatsAppText } from "@/lib/whatsapp/format";
import { normalizePhoneDigits, readTesterNumbers, startOfTodayBogota } from "@/lib/agent/testers";
import { parseBrandMemory } from "@/lib/agent/memory-types";

describe("Formato de WhatsApp", () => {
  it("convierte enlaces y negritas de Markdown", () => {
    const input =
      "Tu cita quedó el **martes 1 de diciembre a las 7:00 a. m.**. Enlace: [Cita con el asesor](https://meet.google.com/abc-defg-hij).";
    expect(toWhatsAppText(input)).toBe(
      "Tu cita quedó el *martes 1 de diciembre a las 7:00 a. m.*. Enlace: Cita con el asesor: https://meet.google.com/abc-defg-hij."
    );
  });
  it("deja solo la URL si el texto del enlace ya es la URL", () => {
    expect(toWhatsAppText("[https://lectaia.com](https://lectaia.com)")).toBe("https://lectaia.com");
  });
  it("quita encabezados y saltos repetidos", () => {
    expect(toWhatsAppText("## Horarios\n\n\n\n- 9:00")).toBe("Horarios\n\n- 9:00");
  });
});

describe("Equipo de pruebas", () => {
  it("normaliza números con y sin +57", () => {
    expect(normalizePhoneDigits("+57 310 7243720")).toBe("573107243720");
    expect(normalizePhoneDigits("3107243720")).toBe("573107243720");
  });
  it("lee la lista desde settings", () => {
    expect(readTesterNumbers({ numbers: ["+57 311 4043008", "3182000036"] })).toEqual([
      "573114043008",
      "573182000036",
    ]);
  });
  it("calcula la medianoche de Bogotá", () => {
    // 30 nov 23:30 Bogotá = 1 dic 04:30 UTC -> el día empezó el 30 nov 05:00 UTC
    expect(startOfTodayBogota(new Date("2026-12-01T04:30:00Z")).toISOString()).toBe("2026-11-30T05:00:00.000Z");
    // 1 dic 00:10 Bogotá = 1 dic 05:10 UTC -> el día empezó el 1 dic 05:00 UTC
    expect(startOfTodayBogota(new Date("2026-12-01T05:10:00Z")).toISOString()).toBe("2026-12-01T05:00:00.000Z");
  });
});

describe("Memoria con una sección inválida", () => {
  it("conserva el resto de la memoria", () => {
    const parsed = parseBrandMemory({
      identity: { assistant_name: "Cosmo", role: "asesor_comercial", introduce_as_virtual: true },
      objective: { primary: "agendar_cita", secondary: "x".repeat(500), commercial_intensity: "directa" },
      appointments: { title: "Demo", duration_minutes: 30, modality: "meet", offer_slots_as_list: true, require_email_before_booking: true, min_notice_hours: 14, max_days_ahead: 10 },
    });
    expect(parsed.identity.assistant_name).toBe("Cosmo");
    expect(parsed.appointments.min_notice_hours).toBe(14);
    expect(parsed.objective.secondary).toBe("");
  });
});

import { compileSystemPrompt as compilePrompt } from "@/lib/agent/prompt";
import { brandMemorySchema as memSchema } from "@/lib/agent/memory-types";
describe("Contexto del mensaje de campaña", () => {
  it("el prompt incluye el texto de la plantilla que recibió el contacto", () => {
    const p = compilePrompt({
      brandKey: "11diez",
      brandName: "11DIEZ",
      brandMemory: memSchema.parse({}),
      context: { campaignName: "Serie 1/4", campaignMessage: "Beneficio de Kontalid: código 11Diez20", buttonClicked: "Quiero más info" },
    });
    expect(p).toMatch(/Mensaje de campaña que recibió el contacto/);
    expect(p).toMatch(/Beneficio de Kontalid: código 11Diez20/);
  });
});
