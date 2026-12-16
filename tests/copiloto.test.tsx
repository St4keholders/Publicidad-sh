// @vitest-environment node
import { describe, it, expect, vi, beforeAll } from "vitest";
import { decryptSecret, encryptSecret } from "@/lib/copilot/settings";
import { deepMerge, COPILOT_TOOL_SPECS } from "@/lib/copilot/tools";
import { applyDecisions, runCopilotTurn } from "@/lib/copilot/agent";
import type { CopilotToolContext } from "@/lib/copilot/tools";

beforeAll(() => {
  process.env.COPILOT_SECRET = "secreto-de-prueba-copiloto";
});

/** Supabase falso, encadenable, que solo conoce marcas y conocimiento. */
function fakeAdmin() {
  const inserted: Array<Record<string, unknown>> = [];
  const brands = [{ id: "b-mry", key: "mirentaya", name: "Mi Renta Ya" }];
  const chain = (table: string) => {
    const result = () => {
      if (table === "brands") return { data: brands, error: null };
      return { data: null, error: null };
    };
    const builder: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order", "limit", "in", "is"]) builder[m] = () => builder;
    builder.maybeSingle = async () => ({ data: null, error: null });
    builder.single = async () => ({ data: { id: "k-1", title: inserted.at(-1)?.title }, error: null });
    builder.insert = (row: Record<string, unknown>) => {
      inserted.push(row);
      return builder;
    };
    builder.then = (resolve: (v: unknown) => unknown) => resolve(result());
    return builder;
  };
  return { admin: { from: chain } as unknown as CopilotToolContext["admin"], inserted };
}

function fakeModel(responses: Array<{ content?: string | null; tool_calls?: unknown[] }>) {
  const bodies: Array<Record<string, unknown>> = [];
  const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    const next = responses.shift() || { content: "fin" };
    return new Response(JSON.stringify({ choices: [{ message: next }] }), { status: 200 });
  }) as unknown as typeof fetch;
  return { fetchImpl, bodies };
}

const llm = { baseUrl: "https://api.example.com/v1", apiKey: "sk-test", model: "modelo-x" };

const saveKnowledgeCall = {
  id: "call_1",
  type: "function",
  function: {
    name: "guardar_conocimiento",
    arguments: JSON.stringify({ marca: "mirentaya", tipo: "faq", titulo: "Horario", contenido: "Lunes a viernes" }),
  },
};

describe("Copiloto: clave cifrada", () => {
  it("cifra y descifra; el texto cifrado no contiene la clave", () => {
    const enc = encryptSecret("sk-mi-clave-1234");
    expect(enc).not.toContain("sk-mi-clave");
    expect(decryptSecret(enc)).toBe("sk-mi-clave-1234");
  });

  it("si cambia el secreto, la clave guardada deja de leerse (no lanza error)", () => {
    const enc = encryptSecret("sk-otra");
    process.env.COPILOT_SECRET = "otro-secreto";
    expect(decryptSecret(enc)).toBeNull();
    process.env.COPILOT_SECRET = "secreto-de-prueba-copiloto";
  });
});

describe("Copiloto: herramientas", () => {
  it("mezcla cambios de memoria sin borrar lo demás", () => {
    const merged = deepMerge(
      { objective: { primary: "agendar_cita", secondary: "a" }, identity: { assistant_name: "Cosmo" } },
      { objective: { secondary: "b" } }
    );
    expect(merged).toEqual({
      objective: { primary: "agendar_cita", secondary: "b" },
      identity: { assistant_name: "Cosmo" },
    });
  });

  it("expone las herramientas acordadas y ninguna que envíe mensajes", () => {
    const names = COPILOT_TOOL_SPECS.map((t) => t.function.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "importar_contactos",
        "crear_plantilla_borrador",
        "crear_campana_borrador",
        "actualizar_memoria",
        "guardar_conocimiento",
        "resumen_campanas",
      ])
    );
    expect(names.some((n) => /enviar|lanzar|publicar|send/.test(n))).toBe(false);
  });
});

describe("Copiloto: modos de ejecución", () => {
  it("modo con confirmación: propone la acción y NO la ejecuta", async () => {
    const { admin, inserted } = fakeAdmin();
    const { fetchImpl, bodies } = fakeModel([{ content: null, tool_calls: [saveKnowledgeCall] }]);
    const res = await runCopilotTurn({
      llm,
      mode: "confirm",
      ctx: { admin, actorEmail: "a@b.co" },
      history: [{ role: "user", content: "agrega el horario" }],
      fetchImpl,
    });
    expect(res.pending).toHaveLength(1);
    expect(res.pending[0].summary).toContain("Mi Renta Ya");
    expect(inserted).toHaveLength(0);
    expect(bodies[0].model).toBe("modelo-x");
    expect((bodies[0].messages as Array<{ role: string }>)[0].role).toBe("system");
    // Cada tool_call queda respondido para que el siguiente turno sea válido.
    expect(res.messages.at(-1)).toMatchObject({ role: "tool", tool_call_id: "call_1" });
  });

  it("al confirmar, ejecuta y le avisa al modelo el resultado", async () => {
    const { admin, inserted } = fakeAdmin();
    const { note, executed } = await applyDecisions({ admin, actorEmail: "a@b.co" }, [
      {
        call_id: "call_1",
        tool: "guardar_conocimiento",
        args: JSON.parse(saveKnowledgeCall.function.arguments),
        approved: true,
      },
    ]);
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({ brand_id: "b-mry", kind: "faq", title: "Horario" });
    expect(executed[0].ok).toBe(true);
    expect(note).toContain("confirmada y ejecutada");
  });

  it("al cancelar, no ejecuta nada", async () => {
    const { admin, inserted } = fakeAdmin();
    const { note } = await applyDecisions({ admin, actorEmail: "a@b.co" }, [
      { call_id: "c", tool: "guardar_conocimiento", args: {}, approved: false },
    ]);
    expect(inserted).toHaveLength(0);
    expect(note).toContain("CANCELÓ");
  });

  it("modo automático: ejecuta y sigue hasta la respuesta final", async () => {
    const { admin, inserted } = fakeAdmin();
    const { fetchImpl } = fakeModel([
      { content: null, tool_calls: [saveKnowledgeCall] },
      { content: "Listo, agregué el horario." },
    ]);
    const res = await runCopilotTurn({
      llm,
      mode: "auto",
      ctx: { admin, actorEmail: "a@b.co" },
      history: [{ role: "user", content: "agrega el horario" }],
      fetchImpl,
    });
    expect(inserted).toHaveLength(1);
    expect(res.pending).toHaveLength(0);
    expect(res.reply).toBe("Listo, agregué el horario.");
  });

  it("si la URL base es una página web (ej. www.deepseek.com/en), lo dice claro en vez de mostrar HTML", async () => {
    const { admin } = fakeAdmin();
    const fetchImpl = (async () =>
      new Response('<!DOCTYPE HTML PUBLIC "-//W3C//DTD HTML 4.01//EN"><HTML><H1>403 ERROR</H1></HTML>', {
        status: 403,
        headers: { "content-type": "text/html" },
      })) as unknown as typeof fetch;
    const err = await runCopilotTurn({
      llm: { ...llm, baseUrl: "https://www.deepseek.com/en" },
      mode: "confirm",
      ctx: { admin, actorEmail: "a" },
      history: [{ role: "user", content: "hola" }],
      fetchImpl,
    }).catch((e: Error) => e);
    expect(String(err)).toContain("es una página web, no la API");
    expect(String(err)).toContain("https://api.deepseek.com");
    expect(String(err)).not.toContain("DOCTYPE");
  });

  it("muestra el error del proveedor de forma legible", async () => {
    const { admin } = fakeAdmin();
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ error: { message: "invalid x-api-key" } }), { status: 401 })) as unknown as typeof fetch;
    await expect(
      runCopilotTurn({ llm, mode: "confirm", ctx: { admin, actorEmail: "a" }, history: [{ role: "user", content: "hola" }], fetchImpl })
    ).rejects.toThrow("El modelo respondió 401: invalid x-api-key");
  });
});
