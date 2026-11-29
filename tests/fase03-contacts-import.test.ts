import { describe, it, expect, afterAll } from "vitest";
import { NextRequest } from "next/server";
import {
  analyzeImportRows,
  autoGuessColumnMapping,
  executeContactsImport,
  parseContactsSpreadsheet,
} from "@/lib/contacts/import";
import { queryContactsFiltered } from "@/lib/contacts/query";
import { POST as bulkPost } from "@/app/api/contacts/bulk/route";
import { createAdminClient } from "@/lib/supabase/server";

const createdImportIds: string[] = [];
const createdPhones: string[] = [];

afterAll(async () => {
  const supabase = createAdminClient();
  if (createdPhones.length > 0) {
    await supabase.from("contacts").delete().in("wa_id", createdPhones);
  }
  await supabase.from("contacts").delete().like("company", "TEST-F03-%");
  if (createdImportIds.length > 0) {
    await supabase.from("imports").delete().in("id", createdImportIds);
  }
});

describe("Fase 03 · Importación CSV, consentimiento obligatorio y selección masiva multipágina", () => {
  it("rechaza confirmar una importación sin origen de consentimiento ni confirmación", async () => {
    const supabase = createAdminClient();
    const { data: brand } = await supabase.from("brands").select("id").eq("key", "mirentaya").single();

    await expect(
      executeContactsImport({
        supabase,
        brandId: brand!.id,
        fileName: "sin-consentimiento.csv",
        rows: [{ telefono: "3001112233", nombre: "Ana" }],
        mapping: { phone: "telefono", first_name: "nombre" },
        consent: {
          consent_source: "",
          consent_obtained_by: "",
          consent_period: "",
          consent_confirmed: false,
        },
        confirmedBy: "tester",
      })
    ).rejects.toThrow();
  });

  it("un CSV con 1 duplicado, 1 fijo y 1 inválido deja los conteos exactos y fusiona etiquetas sin duplicar", async () => {
    const supabase = createAdminClient();
    const { data: mirentaya } = await supabase.from("brands").select("id").eq("key", "mirentaya").single();
    const { data: lecta } = await supabase.from("brands").select("id").eq("key", "lecta").single();

    const suffix = String(Date.now()).slice(-7);
    const mobile1 = `310${suffix}`;
    const mobile2 = `311${suffix}`;
    createdPhones.push(`57${mobile1}`, `57${mobile2}`);

    const csv = [
      "Telefono,Nombre,Empresa,Ciudad",
      `${mobile1},Carlos Perez,TEST-F03-Alpha,Medellin`,
      `+57 ${mobile1},Carlos Duplicado,TEST-F03-Alpha,Medellin`, // 1 duplicado en archivo
      `${mobile2},Laura Gomez,TEST-F03-Beta,Bogota`,
      `6044445566,Oficina Fija,TEST-F03-Fijo,Medellin`, // 1 fijo (60X)
      `12345,Numero Malo,TEST-F03-Invalido,Cali`, // 1 inválido
    ].join("\n");

    const parsed = parseContactsSpreadsheet(Buffer.from(csv, "utf8"), "prueba.csv");
    const mapping = autoGuessColumnMapping(parsed.headers);
    const preview = analyzeImportRows(parsed.rows, mapping);

    expect(preview.totalRows).toBe(5);
    expect(preview.valid).toBe(2);
    expect(preview.duplicatesInFile).toBe(1);
    expect(preview.landlines).toBe(1);
    expect(preview.invalid).toBe(1);

    const result1 = await executeContactsImport({
      supabase,
      brandId: mirentaya!.id,
      fileName: "prueba.csv",
      rows: parsed.rows,
      mapping,
      consent: {
        consent_source: "evento",
        consent_obtained_by: "Equipo comercial",
        consent_period: "Octubre 2026",
        consent_confirmed: true,
      },
      confirmedBy: "tester@stakeholders.com",
    });
    createdImportIds.push(result1.importId);

    expect(result1.created).toBe(2);
    expect(result1.updated).toBe(0);
    expect(result1.duplicates).toBe(1);
    expect(result1.landlines).toBe(1);
    expect(result1.invalid).toBe(1);

    // Segunda importación del mismo número en otra marca (LECTA): debe fusionar y sumar etiqueta sin duplicar
    const result2 = await executeContactsImport({
      supabase,
      brandId: lecta!.id,
      fileName: "prueba-lecta.csv",
      rows: [{ Telefono: mobile1, Nombre: "Carlos Perez", Empresa: "TEST-F03-Alpha", Ciudad: "Medellin" }],
      mapping,
      consent: {
        consent_source: "contacto_de_colega",
        consent_obtained_by: "Socio LECTA",
        consent_period: "Noviembre 2026",
        consent_confirmed: true,
      },
      confirmedBy: "tester@stakeholders.com",
    });
    createdImportIds.push(result2.importId);

    expect(result2.created).toBe(0);
    expect(result2.updated).toBe(1);

    const { data: mergedContact } = await supabase
      .from("contacts")
      .select("id, contact_brands(brand_id)")
      .eq("phone", `57${mobile1}`)
      .single();
    expect(mergedContact?.contact_brands.length).toBe(2);
  });

  it("seleccionar todos los del filtro aplica acciones masivas sobre múltiples páginas", async () => {
    const supabase = createAdminClient();
    const { data: brand11 } = await supabase.from("brands").select("id").eq("key", "11diez").single();
    const companyTag = `TEST-F03-MULTI-${Date.now()}`;

    // Insertar 5 contactos y consultar con pageSize=2 (3 páginas)
    const baseNum = Math.floor(1000000 + Math.random() * 8000000);
    const rows = Array.from({ length: 5 }, (_, idx) => {
      const p = `57320${baseNum + idx}`;
      createdPhones.push(p);
      return {
        wa_id: p,
        phone: p,
        first_name: `Multi ${idx + 1}`,
        company: companyTag,
        consent_status: "opted_in" as const,
      };
    });
    await supabase.from("contacts").insert(rows);

    const page1 = await queryContactsFiltered(supabase, { company: companyTag, page: 1, pageSize: 2 });
    const page2 = await queryContactsFiltered(supabase, { company: companyTag, page: 2, pageSize: 2 });
    expect(page1.items.length).toBe(2);
    expect(page2.items.length).toBe(2);
    expect(page1.total).toBe(5);

    // Aplicar acción masiva "all_filtered" (add_brand 11DIEZ) sobre los 5 contactos de las 3 páginas
    const req = new NextRequest("http://localhost:3000/api/contacts/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "add_brand",
        selectionMode: "all_filtered",
        filters: { company: companyTag },
        brandId: brand11!.id,
      }),
    });
    const res = await bulkPost(req);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; affected: number };
    expect(json.ok).toBe(true);
    expect(json.affected).toBe(5);

    const verify = await queryContactsFiltered(supabase, {
      company: companyTag,
      brandKeys: ["11diez"],
      page: 1,
      pageSize: 10,
    });
    expect(verify.total).toBe(5);
  });
});
