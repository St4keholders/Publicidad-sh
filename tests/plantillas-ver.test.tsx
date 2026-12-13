import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { TemplatesTab } from "@/components/dashboard/plantillas/TemplatesTab";
import type { TemplateRecord } from "@/components/dashboard/plantillas/TemplateBuilderModal";

const tpl: TemplateRecord = {
  id: "t1",
  brand_id: "b1",
  name: "oncediez_beneficio_alegra",
  language: "es",
  category: "UTILITY",
  type: "standard",
  status: "APPROVED",
  quality: "UNKNOWN",
  header: { type: "image", storage_path: "templates/alegra.png", file_name: "alegra.png" },
  body: "Hola {{1}}, Alegra te da un 30% de descuento solo por hoy.",
  footer: "11DIEZ",
  buttons: [{ type: "URL", text: "Ver beneficio", url: "https://alegra.com" }],
  variables: [{ name: "1", field: "first_name", example: "Ana" }],
  meta_template_id: "123",
  rejected_reason: null,
  submitted_at: "2026-12-10T15:00:00Z",
  synced_at: "2026-12-11T15:00:00Z",
  created_at: "2026-12-10T14:00:00Z",
};

describe("Plantillas: ver una plantilla aprobada", () => {
  it("abre la vista con el mensaje completo, la imagen real y los botones", () => {
    render(
      <TemplatesTab
        brands={[{ id: "b1", key: "11diez", name: "11DIEZ" }]}
        contactFields={[]}
        initialTemplates={[tpl]}
      />
    );
    // Aprobada: no se edita, pero sí se puede ver
    expect(screen.queryByRole("button", { name: /Editar/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Ver plantilla oncediez_beneficio_alegra" }));

    const dialog = screen.getByRole("dialog", { name: "Plantilla oncediez_beneficio_alegra" });
    expect(dialog).toHaveTextContent("Alegra te da un 30% de descuento");
    expect(dialog).toHaveTextContent("Hola Ana");
    expect(dialog.querySelector("img")?.getAttribute("src")).toBe("/api/templates/t1/media");
    expect(dialog).toHaveTextContent("https://alegra.com");
    expect(dialog).toHaveTextContent("Nombre · ej. “Ana”");

    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
