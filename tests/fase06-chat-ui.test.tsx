import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { ChatGeneralWorkspace } from "@/components/dashboard/chat/ChatGeneralWorkspace";

describe("Fase 06 · UI Chat general (ventana 24 h bloqueada y modo sugerido)", () => {
  it("bloquea el campo de texto fuera de 24 h y muestra controles Enviar/Editar/Descartar para sugerencias", () => {
    const fixedNow = new Date("2026-10-10T12:00:00Z").getTime();
    const expiredInbound = new Date("2026-10-08T10:00:00Z").toISOString(); // > 24h

    render(
      <ChatGeneralWorkspace
        brands={[{ id: "b1", key: "mirentaya", name: "Mirentaya" }]}
        campaigns={[]}
        approvedTemplates={[
          { id: "tpl-1", name: "mirentaya_aprobada", brand_id: "b1", body: "Hola" },
        ]}
        initialSelectedConversationId="conv-1"
        disableRealtime={true}
        nowMsOverride={fixedNow}
        initialConversations={[
          {
            id: "conv-1",
            contact_id: "c1",
            active_brand_id: "b1",
            active_campaign_id: null,
            bot_enabled: true,
            bot_mode_override: "suggest",
            bot_paused_until: null,
            last_inbound_at: expiredInbound,
            last_message_at: expiredInbound,
            unread_count: 0,
            needs_human: false,
            has_pending_suggestion: true,
            contacts: {
              id: "c1",
              first_name: "Marta",
              last_name: "López",
              phone: "573001112233",
              wa_id: "573001112233",
              bsuid: null,
              company: "Inversiones ML",
              role: "Gerente",
              city: "Medellín",
              email: "marta@ml.co",
              lead_status: "interesado",
              consent_status: "opted_in",
              custom_fields: {},
            },
            brands: { id: "b1", key: "mirentaya", name: "Mirentaya" },
          },
        ]}
        initialMessages={[
          {
            id: "m1",
            conversation_id: "conv-1",
            direction: "in",
            sender: "contact",
            type: "text",
            body: "Hola, me interesa Mirentaya",
            transcript: null,
            template_name: null,
            interactive: null,
            status: "delivered",
            error_code: null,
            suggested: false,
            created_at: expiredInbound,
          },
          {
            id: "m2",
            conversation_id: "conv-1",
            direction: "out",
            sender: "bot",
            type: "text",
            body: "Borrador sugerido para Marta sobre asesoría contable.",
            transcript: null,
            template_name: null,
            interactive: null,
            status: "draft",
            error_code: null,
            suggested: true,
            created_at: expiredInbound,
          },
        ]}
      />
    );

    // 1. Campo de texto bloqueado y selector de plantilla visible fuera de 24 h
    expect(screen.getByText(/Fuera de la ventana de 24 horas/i)).toBeInTheDocument();
    expect(screen.getByLabelText("Responder al contacto")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Enviar plantilla" })).toBeInTheDocument();

    // 2. Borrador sugerido visible con botones Enviar · Editar · Descartar
    expect(screen.getByText(/Borrador sugerido para Marta/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Enviar" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Editar" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Descartar" })).toBeInTheDocument();
  });
});
