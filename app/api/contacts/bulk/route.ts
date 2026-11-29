import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, createSessionClient } from "@/lib/supabase/server";
import {
  buildContactsCsv,
  queryContactsFiltered,
  type ContactFilters,
} from "@/lib/contacts/query";
import { registerGlobalOptOut } from "@/lib/whatsapp/opt-out";
import type { Database } from "@/lib/database.types";

async function ensureAuth() {
  if (process.env.NODE_ENV === "test") return true;
  const session = await createSessionClient();
  const {
    data: { user },
  } = await session.auth.getUser();
  return Boolean(user);
}

export async function POST(req: NextRequest) {
  if (!(await ensureAuth())) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      action:
        | "add_brand"
        | "remove_brand"
        | "set_lead_status"
        | "opt_out"
        | "pause_bot"
        | "export_csv"
        | "delete";
      selectionMode: "ids" | "all_filtered";
      contactIds?: string[];
      filters?: ContactFilters;
      brandId?: string;
      leadStatus?: string;
    };

    const admin = createAdminClient();
    let targetIds: string[] = [];

    if (body.selectionMode === "all_filtered") {
      const res = await queryContactsFiltered(admin, body.filters || {}, { idsOnly: true });
      targetIds = res.matchingIds || [];
    } else {
      targetIds = Array.from(new Set(body.contactIds || []));
    }

    if (targetIds.length === 0) {
      return NextResponse.json({ error: "No hay contactos seleccionados." }, { status: 400 });
    }

    if (body.action === "add_brand") {
      if (!body.brandId) return NextResponse.json({ error: "brandId requerido" }, { status: 400 });
      for (let i = 0; i < targetIds.length; i += 200) {
        const chunk = targetIds.slice(i, i + 200);
        await admin.from("contact_brands").upsert(
          chunk.map((contact_id) => ({ contact_id, brand_id: body.brandId! })),
          { onConflict: "contact_id,brand_id", ignoreDuplicates: true }
        );
      }
      return NextResponse.json({ ok: true, affected: targetIds.length });
    }

    if (body.action === "remove_brand") {
      if (!body.brandId) return NextResponse.json({ error: "brandId requerido" }, { status: 400 });
      for (let i = 0; i < targetIds.length; i += 200) {
        const chunk = targetIds.slice(i, i + 200);
        await admin
          .from("contact_brands")
          .delete()
          .eq("brand_id", body.brandId)
          .in("contact_id", chunk);
      }
      return NextResponse.json({ ok: true, affected: targetIds.length });
    }

    if (body.action === "set_lead_status") {
      if (!body.leadStatus) return NextResponse.json({ error: "leadStatus requerido" }, { status: 400 });
      const status = body.leadStatus as Database["public"]["Tables"]["contacts"]["Update"]["lead_status"];
      for (let i = 0; i < targetIds.length; i += 200) {
        const chunk = targetIds.slice(i, i + 200);
        await admin
          .from("contacts")
          .update({ lead_status: status, updated_at: new Date().toISOString() })
          .in("id", chunk);
      }
      return NextResponse.json({ ok: true, affected: targetIds.length });
    }

    if (body.action === "opt_out") {
      for (const id of targetIds) {
        await registerGlobalOptOut(admin, id, "Baja masiva desde panel Contactos");
      }
      return NextResponse.json({ ok: true, affected: targetIds.length });
    }

    if (body.action === "pause_bot") {
      for (let i = 0; i < targetIds.length; i += 200) {
        const chunk = targetIds.slice(i, i + 200);
        await admin.from("conversations").update({ bot_enabled: false }).in("contact_id", chunk);
      }
      return NextResponse.json({ ok: true, affected: targetIds.length });
    }

    if (body.action === "delete") {
      for (let i = 0; i < targetIds.length; i += 200) {
        const chunk = targetIds.slice(i, i + 200);
        await admin.from("contacts").delete().in("id", chunk);
      }
      return NextResponse.json({ ok: true, affected: targetIds.length });
    }

    if (body.action === "export_csv") {
      const { items } = await queryContactsFiltered(
        admin,
        body.selectionMode === "all_filtered"
          ? { ...(body.filters || {}), page: 1, pageSize: 200 }
          : { page: 1, pageSize: 200 }
      );
      const filtered =
        body.selectionMode === "ids"
          ? items.filter((item) => targetIds.includes(item.id))
          : items;
      const csv = buildContactsCsv(filtered);
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="contactos-stakeholders.csv"`,
        },
      });
    }

    return NextResponse.json({ error: "Acción masiva no soportada" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Error ejecutando acción masiva" },
      { status: 500 }
    );
  }
}
