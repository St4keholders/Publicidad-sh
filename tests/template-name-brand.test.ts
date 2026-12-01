import { describe, it, expect } from "vitest";
import {
  slugifyTemplateName,
  slugifyTemplateNameWhileTyping,
  validateTemplateForMeta,
  type TemplateDraftInput,
} from "@/lib/templates/meta-builder";

function draft(body: string): TemplateDraftInput {
  return {
    brandKey: "mirentaya",
    name: "mirentaya_diagnostico_2027",
    language: "es",
    category: "MARKETING",
    type: "standard",
    header: { type: "image", storage_path: "templates/banner.png", header_handle: "4::mock" },
    body,
    footer: "Mi Renta Ya · una empresa Stakeholders",
    buttons: [
      { type: "QUICK_REPLY", text: "Quiero mi diagnóstico" },
      { type: "QUICK_REPLY", text: "No me interesa" },
    ],
    variables: [],
  } as TemplateDraftInput;
}

const brandRule = (body: string) =>
  validateTemplateForMeta(draft(body)).checks.find((c) => c.id === "brand_named_at_start")?.passed;

describe("Nombre de plantilla y marca al inicio", () => {
  it("permite escribir el nombre letra por letra con guiones bajos", () => {
    const target = "mirentaya_diagnostico_2027";
    let value = "";
    for (const ch of target) value = slugifyTemplateNameWhileTyping(value + ch);
    expect(value).toBe(target);
    expect(slugifyTemplateName(value)).toBe(target);
  });

  it("al salir del campo limpia los guiones bajos sobrantes", () => {
    expect(slugifyTemplateName(slugifyTemplateNameWhileTyping("Mi Renta Ya "))).toBe("mi_renta_ya");
  });

  it("acepta la marca con espacios, tildes o mayúsculas en la primera línea", () => {
    expect(brandRule("Hola, te escribe Juan Andrés, asesor de Mi Renta Ya 👋\n\nTexto")).toBe(true);
    expect(brandRule("Hola, te escribe MiRentaYa\n\nTexto")).toBe(true);
    expect(brandRule("Hola desde MIRENTAYA\n\nTexto")).toBe(true);
  });

  it("sigue fallando si la marca no aparece al inicio", () => {
    expect(brandRule("Hola, te escribe Juan Andrés 👋\n\nMi Renta Ya aparece después")).toBe(false);
  });
});
