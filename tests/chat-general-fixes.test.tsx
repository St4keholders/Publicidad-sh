import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { InteractivePreview } from "@/components/dashboard/chat/InteractivePreview";
import {
  ChatGeneralWorkspace,
  sortChatMessages,
  type ChatConversationItem,
  type ChatMessageRecord,
} from "@/components/dashboard/chat/ChatGeneralWorkspace";

type PostgresHandler = (payload: {
  new?: Record<string, unknown>;
  old?: Record<string, unknown>;
}) => void;
type SubscribeCallback = (status: string) => void;

interface MockChannel {
  name: string;
  handlers: Record<string, PostgresHandler>;
  subscribeCb: SubscribeCallback | null;
  on: ReturnType<typeof vi.fn>;
  subscribe: ReturnType<typeof vi.fn>;
}

const mockChannels: MockChannel[] = [];
const mockRemoveChannel = vi.fn().mockResolvedValue("ok");
const mockChannelFactory = vi.fn((name: string) => {
  const ch: MockChannel = {
    name,
    handlers: {},
    subscribeCb: null,
    on: vi.fn(),
    subscribe: vi.fn(),
  };
  ch.on.mockImplementation(
    (_eventType: string, filter: { table: string }, cb: PostgresHandler) => {
      ch.handlers[filter.table] = cb;
      return ch;
    }
  );
  ch.subscribe.mockImplementation((cb?: SubscribeCallback) => {
    ch.subscribeCb = cb || null;
    if (cb) cb("SUBSCRIBED");
    return ch;
  });
  mockChannels.push(ch);
  return ch;
});

vi.mock("@/lib/supabase/client", () => ({
  createBrowserClient: () => ({
    channel: mockChannelFactory,
    removeChannel: mockRemoveChannel,
  }),
  createClient: () => ({
    channel: mockChannelFactory,
    removeChannel: mockRemoveChannel,
  }),
}));

function makeConversation(overrides: Partial<ChatConversationItem> = {}): ChatConversationItem {
  const nowIso = "2026-10-10T11:30:00.000Z";
  return {
    id: "conv-1",
    contact_id: "c1",
    active_brand_id: "b1",
    active_campaign_id: null,
    bot_enabled: true,
    bot_mode_override: "auto",
    bot_paused_until: null,
    last_inbound_at: nowIso,
    last_message_at: nowIso,
    unread_count: 0,
    needs_human: false,
    has_pending_suggestion: false,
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
    ...overrides,
  };
}

function makeMessage(overrides: Partial<ChatMessageRecord> = {}): ChatMessageRecord {
  return {
    id: "m1",
    conversation_id: "conv-1",
    direction: "in",
    sender: "contact",
    type: "text",
    body: "Hola",
    transcript: null,
    template_name: null,
    interactive: null,
    status: "delivered",
    error: null,
    error_code: null,
    suggested: false,
    created_at: "2026-10-10T10:00:00.000Z",
    ...overrides,
  };
}

describe("Chat general · InteractivePreview, mensajes fallidos y Realtime estable", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    mockChannels.length = 0;
    mockChannelFactory.mockClear();
    mockRemoveChannel.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
    global.fetch = originalFetch;
  });

  it("renderiza botones salientes sin repetir el cuerpo y respeta bordes de burbuja negra y blanca", () => {
    const bodyText =
      "Hola, gracias por escribirnos a Stakeholders. ¿Sobre cuál de nuestras marcas te gustaría conversar?";
    const interactive = {
      type: "interactive_buttons",
      text: bodyText,
      buttons: [
        { id: "select_brand:mirentaya", title: "Mirentaya" },
        { id: "select_brand:11diez", title: "11DIEZ" },
        { id: "select_brand:lecta", title: "LECTA" },
      ],
    };

    const { container: outContainer } = render(
      <InteractivePreview body={bodyText} interactive={interactive} isOut={true} />
    );

    // El cuerpo aparece exactamente una vez (no repetido) y sin JSON crudo
    expect(screen.getAllByText(bodyText)).toHaveLength(1);
    expect(screen.getByText("Mirentaya")).toHaveClass("text-[13px]", "text-center", "text-white");
    expect(screen.getByText("11DIEZ")).toBeInTheDocument();
    expect(screen.getByText("LECTA")).toBeInTheDocument();
    expect(outContainer.textContent).not.toContain("Interactivo:");
    expect(outContainer.textContent).not.toContain("select_brand:");
    expect(outContainer.innerHTML).toContain("border-[rgba(255,255,255,0.2)]");

    // En burbuja blanca usa borde #E5E5E5 y texto #0A0A0A
    const { container: inContainer } = render(
      <InteractivePreview
        body="Selecciona una opción"
        interactive={{
          type: "button",
          body: { text: "Selecciona una opción" },
          action: {
            buttons: [{ type: "reply", reply: { id: "ok", title: "Confirmar" } }],
          },
        }}
        isOut={false}
      />
    );
    expect(screen.getByText("Confirmar")).toHaveClass("text-[13px]", "text-center", "text-[#0A0A0A]");
    expect(inContainer.innerHTML).toContain("border-[#E5E5E5]");
  });

  it("renderiza lista saliente con ícono List, etiqueta del botón y opciones en 12 px", () => {
    const { container } = render(
      <InteractivePreview
        body="Estos son los horarios disponibles:"
        interactive={{
          type: "interactive_list",
          text: "Estos son los horarios disponibles:",
          listButtonLabel: "Ver horarios",
          listRows: [
            { id: "slot:1", title: "lun 12 oct", description: "9:00 a. m. (hora Colombia)" },
            { id: "slot:2", title: "mar 13 oct", description: "2:00 p. m. (hora Colombia)" },
          ],
        }}
        isOut={true}
      />
    );

    expect(screen.getAllByText("Estos son los horarios disponibles:")).toHaveLength(1);
    expect(screen.getByText("Ver horarios")).toBeInTheDocument();
    expect(container.querySelector("svg")).toBeInTheDocument();

    const opt1 = screen.getByText("lun 12 oct");
    expect(opt1.parentElement).toHaveClass("text-[12px]");
    expect(screen.getByText("9:00 a. m. (hora Colombia)")).toBeInTheDocument();
    expect(screen.getByText("mar 13 oct")).toBeInTheDocument();
  });

  it("renderiza respuestas entrantes button_reply y list_reply con etiqueta 'Tocó: <título>' y omite JSON en formas desconocidas", () => {
    const { rerender, container } = render(
      <InteractivePreview
        body="Mirentaya"
        interactive={{
          type: "button_reply",
          button_reply: { id: "select_brand:mirentaya", title: "Mirentaya" },
        }}
        isOut={false}
      />
    );

    expect(screen.getByText("Tocó: Mirentaya")).toBeInTheDocument();
    expect(screen.getByText("Mirentaya")).toBeInTheDocument();

    rerender(
      <InteractivePreview
        body="lun 12 oct"
        interactive={{
          type: "list_reply",
          list_reply: {
            id: "slot:1",
            title: "lun 12 oct",
            description: "9:00 a. m.",
          },
        }}
        isOut={false}
      />
    );

    expect(screen.getByText("Tocó: lun 12 oct")).toBeInTheDocument();
    expect(screen.getByText("9:00 a. m.")).toBeInTheDocument();

    // Forma desconocida: muestra solo el cuerpo, nunca JSON crudo
    rerender(
      <InteractivePreview
        body="Texto de respaldo seguro"
        interactive={{ custom_unknown_key: "valor_secreto_json", nested: { a: 1 } }}
        isOut={false}
      />
    );

    expect(screen.getByText("Texto de respaldo seguro")).toBeInTheDocument();
    expect(container.textContent).not.toContain("custom_unknown_key");
    expect(container.textContent).not.toContain("valor_secreto_json");
    expect(container.textContent).not.toContain("Interactivo:");
  });

  it("muestra tooltip con messages.error y botón Reintentar solo con ventana de 24 h abierta", async () => {
    const fixedNow = new Date("2026-10-10T12:00:00.000Z").getTime();
    const failedMsg = makeMessage({
      id: "m-fail",
      direction: "out",
      sender: "bot",
      type: "interactive",
      body: "¿Sobre cuál marca te gustaría hablar?",
      interactive: {
        type: "interactive_buttons",
        text: "¿Sobre cuál marca te gustaría hablar?",
        buttons: [{ id: "select_brand:lecta", title: "LECTA" }],
      },
      status: "failed",
      error: JSON.stringify([
        { code: 131047, title: "Re-engagement message", message: "More than 24 hours passed" },
      ]),
      error_code: "131047",
      created_at: "2026-10-10T11:40:00.000Z",
    });

    const retriedMsg = makeMessage({
      id: "m-retry-ok",
      direction: "out",
      sender: "human",
      type: "interactive",
      body: "¿Sobre cuál marca te gustaría hablar?",
      interactive: failedMsg.interactive,
      status: "sent",
      created_at: "2026-10-10T11:55:00.000Z",
    });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, message: retriedMsg }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const { unmount } = render(
      <ChatGeneralWorkspace
        brands={[{ id: "b1", key: "mirentaya", name: "Mirentaya" }]}
        campaigns={[]}
        approvedTemplates={[]}
        initialConversations={[makeConversation({ last_inbound_at: "2026-10-10T11:00:00.000Z" })]}
        initialSelectedConversationId="conv-1"
        initialMessages={[failedMsg]}
        disableRealtime={true}
        nowMsOverride={fixedNow}
      />
    );

    const tooltip = screen.getByRole("tooltip");
    expect(tooltip).toHaveTextContent(/Código 131047/);
    expect(tooltip).toHaveTextContent(/Re-engagement message/);

    const retryBtn = screen.getByRole("button", { name: "Reintentar" });
    expect(retryBtn).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(retryBtn);
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/chat/conv-1/messages",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ type: "retry", messageId: "m-fail" }),
      })
    );
    expect(screen.getAllByTestId("chat-message-item")).toHaveLength(2);
    unmount();

    // Con ventana de 24 h cerrada: sigue mostrando el tooltip de error pero NO el botón Reintentar
    render(
      <ChatGeneralWorkspace
        brands={[{ id: "b1", key: "mirentaya", name: "Mirentaya" }]}
        campaigns={[]}
        approvedTemplates={[]}
        initialConversations={[makeConversation({ last_inbound_at: "2026-10-08T10:00:00.000Z" })]}
        initialSelectedConversationId="conv-1"
        initialMessages={[failedMsg]}
        disableRealtime={true}
        nowMsOverride={fixedNow}
      />
    );

    expect(screen.getByRole("tooltip")).toHaveTextContent(/Código 131047/);
    expect(screen.queryByRole("button", { name: "Reintentar" })).not.toBeInTheDocument();
  });

  it("con dos eventos que llegan desordenados y un cambio del buscador en medio, no recrea el canal y el hilo termina completo y ordenado", async () => {
    vi.useFakeTimers();
    const fixedNow = new Date("2026-10-10T12:00:00.000Z").getTime();

    const m1 = makeMessage({
      id: "m1",
      body: "Primero",
      created_at: "2026-10-10T10:00:00.000Z",
    });
    const m2 = makeMessage({
      id: "m2",
      body: "Segundo",
      created_at: "2026-10-10T10:01:00.000Z",
    });
    const m3 = makeMessage({
      id: "m3",
      body: "Tercero",
      created_at: "2026-10-10T10:02:00.000Z",
    });
    // Empate exacto de created_at -> debe desempatar por id ascendente (m4a antes de m4b)
    const m4b = makeMessage({
      id: "m4b",
      body: "Empate B",
      created_at: "2026-10-10T10:03:00.000Z",
    });
    const m4a = makeMessage({
      id: "m4a",
      body: "Empate A",
      created_at: "2026-10-10T10:03:00.000Z",
    });

    const conv = makeConversation();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("/api/chat/conv-1")) {
        return {
          ok: true,
          json: async () => ({
            conversation: conv,
            // Servidor devuelve intencionalmente desordenado para verificar ordenamiento en cliente
            messages: [m3, m4b, m1, m4a, m2],
            appointments: [],
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({ items: [conv] }),
      };
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    render(
      <ChatGeneralWorkspace
        brands={[{ id: "b1", key: "mirentaya", name: "Mirentaya" }]}
        campaigns={[]}
        approvedTemplates={[]}
        initialConversations={[conv]}
        initialSelectedConversationId="conv-1"
        initialMessages={[m1]}
        disableRealtime={false}
        nowMsOverride={fixedNow}
      />
    );

    // Canal creado exactamente una vez al montar
    expect(mockChannelFactory).toHaveBeenCalledTimes(1);
    expect(mockChannelFactory).toHaveBeenCalledWith("chat-general-realtime");
    expect(mockRemoveChannel).toHaveBeenCalledTimes(0);

    const activeChannel = mockChannels[0];
    const onMessages = activeChannel.handlers["messages"];
    expect(onMessages).toBeTypeOf("function");

    // 1. Llega primero el evento más reciente (m3, desordenado)
    act(() => {
      onMessages({ new: m3 as unknown as Record<string, unknown> });
    });

    // 2. El usuario escribe en el buscador en medio de los eventos
    const searchInput = screen.getByPlaceholderText("Buscar conversación...");
    act(() => {
      fireEvent.change(searchInput, { target: { value: "Marta" } });
    });

    // El canal NO se destruyó ni se volvió a crear al cambiar el buscador
    expect(mockChannelFactory).toHaveBeenCalledTimes(1);
    expect(mockRemoveChannel).toHaveBeenCalledTimes(0);

    // 3. Llega después el evento más antiguo (m2, dentro de la ventana de debounce de 300 ms)
    await act(async () => {
      vi.advanceTimersByTime(120);
      onMessages({ new: m2 as unknown as Record<string, unknown> });
    });

    // Aún no disparó loadThread porque el debounce de 300 ms agrupa ambos eventos
    expect(
      fetchMock.mock.calls.filter(([u]) => String(u).startsWith("/api/chat/conv-1"))
    ).toHaveLength(0);

    // 4. Cumplidos los 300 ms del último evento, recarga el hilo completo desde el servidor y la bandeja con el filtro actual
    await act(async () => {
      vi.advanceTimersByTime(300);
      await Promise.resolve();
    });

    const threadCalls = fetchMock.mock.calls.filter(([u]) =>
      String(u).startsWith("/api/chat/conv-1")
    );
    const inboxCalls = fetchMock.mock.calls.filter(([u]) => String(u).startsWith("/api/chat?"));
    expect(threadCalls).toHaveLength(1);
    expect(inboxCalls.some(([u]) => String(u).includes("search=Marta"))).toBe(true);

    // El hilo está completo y estrictamente ordenado por created_at y luego por id
    const renderedIds = screen
      .getAllByTestId("chat-message-item")
      .map((el) => el.getAttribute("data-message-id"));
    expect(renderedIds).toEqual(["m1", "m2", "m3", "m4a", "m4b"]);
  });

  it("reconecta el canal con backoff ante CHANNEL_ERROR/TIMED_OUT y ejecuta recarga de respaldo cada 15 s si la pestaña está visible", async () => {
    vi.useFakeTimers();
    const fixedNow = new Date("2026-10-10T12:00:00.000Z").getTime();
    const conv = makeConversation();

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("/api/chat/conv-1")) {
        return {
          ok: true,
          json: async () => ({ conversation: conv, messages: [makeMessage()], appointments: [] }),
        };
      }
      return { ok: true, json: async () => ({ items: [conv] }) };
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    render(
      <ChatGeneralWorkspace
        brands={[{ id: "b1", key: "mirentaya", name: "Mirentaya" }]}
        campaigns={[]}
        approvedTemplates={[]}
        initialConversations={[conv]}
        initialSelectedConversationId="conv-1"
        initialMessages={[makeMessage()]}
        disableRealtime={false}
        nowMsOverride={fixedNow}
      />
    );

    expect(mockChannelFactory).toHaveBeenCalledTimes(1);

    // Error de canal -> reconecta tras 1000 ms
    act(() => {
      mockChannels[0].subscribeCb?.("CHANNEL_ERROR");
    });

    await act(async () => {
      vi.advanceTimersByTime(999);
    });
    expect(mockChannelFactory).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(1);
      await Promise.resolve();
    });
    expect(mockChannelFactory).toHaveBeenCalledTimes(2);
    expect(mockRemoveChannel).toHaveBeenCalledTimes(1);

    // Respaldo de 15 s con pestaña visible recarga bandeja e hilo
    fetchMock.mockClear();
    await act(async () => {
      vi.advanceTimersByTime(15_000);
      await Promise.resolve();
    });

    expect(fetchMock.mock.calls.some(([u]) => String(u).startsWith("/api/chat/conv-1"))).toBe(true);
    expect(fetchMock.mock.calls.some(([u]) => String(u).startsWith("/api/chat?"))).toBe(true);
  });

  it("sortChatMessages ordena por created_at y desempata por id sin duplicados", () => {
    const sorted = sortChatMessages([
      makeMessage({ id: "b", created_at: "2026-10-10T10:00:00.000Z" }),
      makeMessage({ id: "c", created_at: "2026-10-10T09:59:59.000Z" }),
      makeMessage({ id: "a", created_at: "2026-10-10T10:00:00.000Z" }),
      makeMessage({ id: "b", body: "actualizado", created_at: "2026-10-10T10:00:00.000Z" }),
    ]);

    expect(sorted.map((m) => m.id)).toEqual(["c", "a", "b"]);
    expect(sorted[2].body).toBe("actualizado");
  });
});
