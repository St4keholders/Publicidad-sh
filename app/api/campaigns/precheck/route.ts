import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, createSessionClient } from "@/lib/supabase/server";
import { queryContactsFiltered, type ContactFilters } from "@/lib/contacts/query";
import { precheckCampaignRecipients } from "@/lib/campaigns/engine";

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
      mode: "ids" | "filter";
      contactIds?: string[];
      filters?: ContactFilters;
    };

    const admin = createAdminClient();
    let ids: string[] = [];
    if (body.mode === "ids") {
      ids = body.contactIds || [];
    } else {
      const res = await queryContactsFiltered(admin, body.filters || {}, { idsOnly: true });
      ids = res.matchingIds || [];
    }

    const precheck = await precheckCampaignRecipients(admin, ids);

    // También devolver un contacto de muestra real para la vista previa del Paso 3
    let sampleContact = null;
    if (precheck.sendableIds.length > 0) {
      const { data } = await admin
        .from("contacts")
        .select("id, first_name, last_name, company, role, city, email, custom_fields")
        .eq("id", precheck.sendableIds[0])
        .maybeSingle();
      sampleContact = data;
    }

    return NextResponse.json({ ok: true, precheck, sampleContact });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Error en pre-chequeo" },
      { status: 500 }
    );
  }
}
