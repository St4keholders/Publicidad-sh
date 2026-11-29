import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryWorkspace } from "@/components/dashboard/memoria/MemoryWorkspace";
import { parseBrandMemory, parseGeneralMemory } from "@/lib/agent/memory-types";

describe("Fase 02 · UI Memoria del agente y Probador (jsdom)", () => {
  it("renderiza las opciones estructuradas, actualiza prompt en vista previa y el Probador muestra las herramientas llamadas", async () => {
    const mockSim = vi.fn().mockResolvedValue({
      reply: "Tengo horarios disponibles mañana para tu demo de LECTA.",
      toolCallsExecuted: [
        {
          tool: "check_availability",
          args: { date: "2026-10-07" },
          result: { ok: true, slots: [{ start: "2026-10-07T09:00:00-05:00" }] },
        },
      ],
      latencyMs: 320,
    });

    render(
      <MemoryWorkspace
        brands={[
          { id: "b-mir", key: "mirentaya", name: "Mirentaya" },
          { id: "b-11", key: "11diez", name: "11DIEZ" },
          { id: "b-lec", key: "lecta", name: "LECTA" },
        ]}
        initialMemories={[
          {
            id: "m-gen",
            brand_id: null,
            scope: "general",
            version: 1,
            status: "draft",
            data: parseGeneralMemory({}),
            created_by: "seed",
            created_at: new Date().toISOString(),
            published_at: null,
          },
          {
            id: "m-mir",
            brand_id: "b-mir",
            scope: "brand",
            version: 1,
            status: "draft",
            data: parseBrandMemory({}),
            created_by: "seed",
            created_at: new Date().toISOString(),
            published_at: null,
          },
        ]}
        initialKnowledge={[]}
        contactFields={[{ key: "cargo", label: "Cargo", type: "text" }]}
        campaigns={[]}
        onSimulateOverride={mockSim}
      />
    );

    // Cambiar trato a "Usted" y verificar en modal de prompt
    fireEvent.click(screen.getByRole("button", { name: "Usted" }));
    fireEvent.click(screen.getByRole("button", { name: /Ver prompt generado/i }));
    expect(await screen.findByText(/trata siempre de 'usted'/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }));

    // Probar chat simulado y verificar visualización de herramientas llamadas
    const input = screen.getByLabelText("Mensaje de prueba");
    fireEvent.change(input, { target: { value: "¿Qué horarios tienes mañana?" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar simulación" }));

    await waitFor(() => {
      expect(mockSim).toHaveBeenCalledTimes(1);
    });

    expect(
      await screen.findByText(/Tengo horarios disponibles mañana para tu demo de LECTA/i)
    ).toBeInTheDocument();
    expect(await screen.findByText(/Herramientas llamadas \(1\): check_availability/i)).toBeInTheDocument();
  });
});
