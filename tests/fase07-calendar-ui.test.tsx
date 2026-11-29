// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  CalendarWorkspace,
  type CalendarAppointmentItem,
} from "@/components/dashboard/calendario/CalendarWorkspace";

describe("Fase 07 · CalendarWorkspace UI", () => {
  const brands = [
    { id: "b1", key: "mirentaya" as const, name: "Mirentaya" },
    { id: "b2", key: "11diez" as const, name: "11DIEZ" },
    { id: "b3", key: "lecta" as const, name: "LECTA" },
  ];

  const appointments: CalendarAppointmentItem[] = [
    {
      id: "a1",
      contact_id: "c1",
      conversation_id: "conv1",
      brand_id: "b1",
      google_event_id: "ev1",
      start_at: "2026-10-07T15:00:00-05:00",
      end_at: "2026-10-07T15:30:00-05:00",
      modality: "virtual",
      service: "Asesoría contable",
      meet_link: "https://meet.google.com/abc-defg-hij",
      status: "scheduled",
      notes: "Lead calificado",
      window24hOpen: false,
      contacts: {
        id: "c1",
        first_name: "Laura",
        last_name: "Gómez",
        phone: "573001112233",
        wa_id: "573001112233",
        email: "laura@empresa.co",
        company: "Gómez SAS",
      },
      brands: { id: "b1", key: "mirentaya", name: "Mirentaya" },
    },
  ];

  it("muestra vista semanal y lista, filtra por marca y abre detalle con aviso fuera de 24h", () => {
    render(
      <CalendarWorkspace
        brands={brands}
        initialAppointments={appointments}
        contacts={[
          {
            id: "c1",
            first_name: "Laura",
            last_name: "Gómez",
            phone: "573001112233",
            wa_id: "573001112233",
            email: "laura@empresa.co",
            company: "Gómez SAS",
          },
        ]}
        approvedTemplates={[
          { id: "t1", name: "mirentaya_recordatorio", brand_id: "b1", body: "Recordatorio" },
        ]}
        initialAvailability={{
          days: [1, 2, 3, 4, 5],
          start_hour: 7,
          end_hour: 19,
          exclude_colombia_holidays: true,
        }}
        initialTodayKey="2026-10-07"
      />
    );

    expect(screen.getByText("Laura Gómez")).toBeInTheDocument();
    expect(screen.getByText("Asesoría contable")).toBeInTheDocument();

    // Abrir detalle de cita
    fireEvent.click(screen.getByText("Laura Gómez"));
    expect(screen.getByRole("dialog", { name: "Detalle de cita" })).toBeInTheDocument();
    expect(screen.getByText(/Ventana de 24 h cerrada/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Ir al chat/i })).toHaveAttribute(
      "href",
      "/dashboard/chat?contactId=c1"
    );

    // Cerrar detalle y cambiar a vista Lista
    fireEvent.click(screen.getByRole("button", { name: "Cerrar detalle" }));
    fireEvent.click(screen.getByRole("button", { name: "Lista" }));
    expect(screen.getByText("Virtual (Meet)")).toBeInTheDocument();

    // Filtrar por LECTA -> sin resultados
    fireEvent.click(screen.getByRole("button", { name: "LECTA" }));
    expect(screen.getByText(/No hay citas registradas/i)).toBeInTheDocument();
  });
});
