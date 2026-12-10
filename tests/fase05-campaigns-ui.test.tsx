import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { CampaignWizardModal } from "@/components/dashboard/campanas/CampaignWizardModal";
import { CampaignDetailView } from "@/components/dashboard/campanas/CampaignDetailView";

describe("Fase 05 · UI asistente de campaña y detalle de campaña (jsdom)", () => {
  it("el asistente de campaña navega los 4 pasos y calcula el ritmo por porcentaje", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ok: true,
        precheck: {
          totalCandidates: 1000,
          sendableIds: Array.from({ length: 1000 }, (_, i) => `c-${i}`),
          excluded: [],
          countsByReason: {},
        },
        sampleContact: { first_name: "Ana", company: "Colegio Uno" },
      }),
    }) as unknown as typeof fetch;

    render(
      <CampaignWizardModal
        brands={[
          { id: "b1", key: "mirentaya", name: "Mirentaya" },
          { id: "b2", key: "11diez", name: "11DIEZ" },
          { id: "b3", key: "lecta", name: "LECTA" },
        ]}
        templates={[
          {
            id: "tpl-1",
            brand_id: "b1",
            name: "mirentaya_aprobada",
            language: "es",
            category: "MARKETING",
            type: "standard",
            status: "APPROVED",
            quality: "GREEN",
            header: { type: "none" },
            body: "Hola {{nombre}}, desde Mirentaya te invitamos.",
            footer: null,
            buttons: [
              { type: "QUICK_REPLY", text: "Quiero agendar" },
              { type: "QUICK_REPLY", text: "No me interesa" },
            ],
            variables: [{ name: "nombre", field: "first_name", example: "Ana" }],
            meta_template_id: "123",
            rejected_reason: null,
            submitted_at: null,
            synced_at: null,
            created_at: new Date().toISOString(),
          },
        ]}
        contactFields={[]}
        portfolioLimit={250}
        priceUsd={null}
        usdCopRate={null}
        onClose={vi.fn()}
        onCreated={vi.fn()}
      />
    );

    fireEvent.change(screen.getByLabelText(/Nombre de la campaña/i), {
      target: { value: "Campaña Mirentaya Q4" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Siguiente" })); // paso 2
    expect(await screen.findByText(/1000 contactos recibirán el mensaje/i)).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Es parte de una serie" })).not.toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Siguiente" })); // paso 3
    fireEvent.click(screen.getByText("mirentaya_aprobada"));
    fireEvent.click(screen.getByRole("button", { name: "Siguiente" })); // paso 4

    // 10 % de 1000 = 100 por día (por defecto)
    const summary = await screen.findByTestId("campaign-summary");
    await waitFor(() => expect(summary.textContent).toMatch(/100 por día/));
    expect(screen.getByRole("button", { name: /Lanzar campaña/i })).toBeInTheDocument();

    // 20 % → 200 por día, pero Meta permite máximo 200 (80 % de 250)
    fireEvent.click(screen.getByRole("button", { name: "20 %" }));
    await waitFor(() => expect(summary.textContent).toMatch(/200 por día/));

    // Un solo control de inicio: programar cambia el botón final
    fireEvent.click(screen.getByText("Programar un día"));
    expect(screen.getByRole("button", { name: /Programar campaña/i })).toBeInTheDocument();
  });

  it("el detalle de campaña muestra embudo, clics por botón y tabla de destinatarios", () => {
    render(
      <CampaignDetailView
        campaign={{
          id: "camp-1",
          name: "Invitación 11DIEZ",
          objective: "event_rsvp",
          status: "running",
          pause_reason: null,
          schedule: { mensajes_por_dia: 100 },
          timeline: [{ at: new Date().toISOString(), event: "running", detail: "Campaña lanzada." }],
          brands: { id: "b2", key: "11diez", name: "11DIEZ" },
          templates: { id: "t1", name: "11diez_invitacion", body: "Hola" },
        }}
        stats={{
          total: 10,
          by_status: { queued: 2, sent: 2, delivered: 3, read: 2, replied: 1 },
          by_button: { "Confirmo asistencia": 1 },
          by_lead_status: { confirmo_evento: 1, sin_respuesta: 9 },
        }}
        recipients={[
          {
            id: "r1",
            contact_id: "c1",
            status: "replied",
            exclusion_reason: null,
            error_code: null,
            error_title: null,
            button_clicked: "Confirmo asistencia",
            lead_status: "confirmo_evento",
            interest_summary: "Confirmó para el sábado",
            sent_at: new Date().toISOString(),
            replied_at: new Date().toISOString(),
            contacts: {
              id: "c1",
              first_name: "Sofía",
              last_name: "Pérez",
              phone: "573001112233",
              wa_id: "573001112233",
              company: "Firma Contable",
              city: "Medellín",
            },
          },
        ]}
      />
    );

    expect(screen.getByText("Embudo de campaña")).toBeInTheDocument();
    expect(screen.getByText("Clics por botón")).toBeInTheDocument();
    expect(screen.getByText("Sofía Pérez")).toBeInTheDocument();
    expect(screen.getByText("Campaña lanzada.")).toBeInTheDocument();
  });
});
