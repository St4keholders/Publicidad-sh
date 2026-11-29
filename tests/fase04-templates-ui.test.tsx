import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { TemplateBuilderModal } from "@/components/dashboard/plantillas/TemplateBuilderModal";

describe("Fase 04 · UI creador de plantillas con vista previa en vivo (jsdom)", () => {
  it("actualiza la vista previa en vivo al editar cuerpo/variables y valida checklist en paso 3", () => {
    render(
      <TemplateBuilderModal
        brands={[
          { id: "b1", key: "mirentaya", name: "Mirentaya" },
          { id: "b2", key: "11diez", name: "11DIEZ" },
          { id: "b3", key: "lecta", name: "LECTA" },
        ]}
        contactFields={[{ key: "cargo", label: "Cargo" }]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />
    );

    // Paso 1 -> Paso 2
    fireEvent.click(screen.getByRole("button", { name: "Siguiente" }));

    // Llenar nombre y cuerpo
    fireEvent.change(screen.getByLabelText(/Nombre único/i), {
      target: { value: "mirentaya_demo_live" },
    });
    fireEvent.change(screen.getByLabelText(/Cuerpo del mensaje/i), {
      target: { value: "Hola {{nombre}}, desde Mirentaya te invitamos a una asesoría contable." },
    });

    // Completar ejemplo de variable y verificar interpolación en vista previa
    const exInput = screen.getByPlaceholderText("Ejemplo de nombre");
    fireEvent.change(exInput, { target: { value: "Camila" } });

    expect(
      screen.getByText(/Hola Camila, desde Mirentaya te invitamos a una asesoría contable\./i)
    ).toBeInTheDocument();

    // Paso 2 -> Paso 3: todas las reglas en verde -> botón Enviar a Meta habilitado
    fireEvent.click(screen.getByRole("button", { name: "Siguiente" }));
    expect(screen.getByText(/Lista de chequeo bloqueante para Meta/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Enviar a Meta/i })).not.toBeDisabled();
  });
});
