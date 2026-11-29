import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ContactsContainer } from "@/components/dashboard/contactos/ContactsContainer";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

describe("Fase 03 · UI tabla de contactos y selección masiva multipágina (jsdom)", () => {
  it("permite seleccionar todos en página y luego seleccionar todos los del filtro multipágina", async () => {
    const bulkMock = vi.fn().mockResolvedValue({ ok: true, affected: 12 });

    render(
      <ContactsContainer
        brands={[
          { id: "b1", key: "mirentaya", name: "Mirentaya" },
          { id: "b2", key: "11diez", name: "11DIEZ" },
          { id: "b3", key: "lecta", name: "LECTA" },
        ]}
        contactFields={[]}
        initialTotal={12}
        pageSize={2}
        initialItems={[
          {
            id: "c1",
            wa_id: "573001112233",
            phone: "573001112233",
            bsuid: null,
            first_name: "Ana",
            last_name: "Ruiz",
            company: "Colegio Uno",
            role: "Rectora",
            city: "Medellín",
            email: "ana@uno.edu.co",
            consent_status: "opted_in",
            consent_origin: "evento",
            phone_valid: true,
            phone_type: "mobile",
            lead_status: "sin_respuesta",
            last_marketing_at: null,
            custom_fields: {},
            created_at: new Date().toISOString(),
            brands: ["lecta"],
          },
          {
            id: "c2",
            wa_id: "573001112244",
            phone: "573001112244",
            bsuid: null,
            first_name: "Pedro",
            last_name: "Gomez",
            company: "Colegio Dos",
            role: "Coordinador",
            city: "Bogotá",
            email: null,
            consent_status: "opted_in",
            consent_origin: "venta",
            phone_valid: true,
            phone_type: "mobile",
            lead_status: "interesado",
            last_marketing_at: null,
            custom_fields: {},
            created_at: new Date().toISOString(),
            brands: ["mirentaya"],
          },
        ]}
        onBulkOverride={bulkMock}
      />
    );

    // 1. Seleccionar todos en la página actual
    fireEvent.click(screen.getByLabelText("Seleccionar todos en esta página"));
    expect(screen.getByText(/2 seleccionados en esta página/i)).toBeInTheDocument();

    // 2. Activar selección de todos los del filtro (12 en total, más de 1 página)
    fireEvent.click(screen.getByRole("button", { name: /Seleccionar los 12 contactos de este filtro/i }));
    expect(screen.getByText(/Todos los 12 contactos de este filtro están seleccionados/i)).toBeInTheDocument();

    // 3. Ejecutar acción masiva "Pausar bot" y verificar selectionMode = all_filtered
    fireEvent.click(screen.getByRole("button", { name: "Pausar bot" }));
    await waitFor(() => {
      expect(bulkMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "pause_bot",
          selectionMode: "all_filtered",
        })
      );
    });
  });
});
