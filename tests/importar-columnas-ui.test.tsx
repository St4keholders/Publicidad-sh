import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ImportContactsModal, mappingFromTargets, targetsFromMapping } from "@/components/dashboard/contactos/ImportContactsModal";
import { autoGuessColumnMapping } from "@/lib/contacts/import";

vi.mock("@/app/dashboard/contactos/actions", () => ({
  createContactFieldAction: vi.fn(async ({ label }: { label: string }) => ({
    field: { id: "f-new", key: label.toLowerCase(), label, type: "text" },
  })),
}));

const fields = [
  { id: "1", key: "segmento", label: "Sector", type: "select" },
  { id: "2", key: "cargo", label: "Cargo", type: "text" },
];
const headers = ["Empresa", "Teléfono", "Correo", "segmento", "Dueño / gerente", "motivo"];

describe("Importar contactos: paso de columnas", () => {
  it("adivina columnas, incluido un campo personalizado con el mismo nombre", () => {
    const t = targetsFromMapping(headers, autoGuessColumnMapping(headers), fields);
    expect(t).toMatchObject({
      Empresa: "company",
      "Teléfono": "phone",
      Correo: "email",
      segmento: "custom:segmento",
      "Dueño / gerente": "full_name",
      motivo: "",
    });
    expect(mappingFromTargets(t)).toMatchObject({ phone: "Teléfono", custom: { segmento: "segmento" } });
  });

  it("muestra una fila por columna con ejemplo, y un campo fijo solo puede venir de una columna", async () => {
    global.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          ok: true,
          fileName: "prospectos.csv",
          headers,
          rows: [{ Empresa: "Droguería Belén", "Teléfono": "+57 313 503 0290", Correo: "", segmento: "drogueria", "Dueño / gerente": "", motivo: "x" }],
          suggestedMapping: autoGuessColumnMapping(headers),
        }),
        { status: 200 }
      )
    ) as unknown as typeof fetch;
    const { container } = render(
      <ImportContactsModal brands={[{ id: "b", key: "mirentaya", name: "Mi Renta Ya" }]} contactFields={fields} onClose={() => {}} onSuccess={() => {}} />
    );
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(["x"], "prospectos.csv")] } });
    await screen.findByTestId("import-columns");

    expect(screen.getByText("Droguería Belén")).toBeInTheDocument();
    const phoneSel = screen.getByLabelText("Guardar columna Teléfono como") as HTMLSelectElement;
    expect(phoneSel.value).toBe("phone");
    // "Cargo" personalizado no se repite junto al Cargo fijo
    expect(Array.from(phoneSel.querySelectorAll("option")).filter((o) => o.textContent === "Cargo")).toHaveLength(1);

    // Pasar el celular a otra columna libera la anterior
    fireEvent.change(screen.getByLabelText("Guardar columna motivo como"), { target: { value: "phone" } });
    await waitFor(() => expect(phoneSel.value).toBe(""));

    // Crear campo desde la columna
    fireEvent.change(screen.getByLabelText("Guardar columna motivo como"), { target: { value: "__nuevo__" } });
    await waitFor(() =>
      expect((screen.getByLabelText("Guardar columna motivo como") as HTMLSelectElement).value).toBe("custom:motivo")
    );
    expect(screen.getByText(/Elige cuál columna tiene el celular/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continuar" })).toBeDisabled();
  });
});
