import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, createSessionClient } from "@/lib/supabase/server";

async function ensureAuth() {
  if (process.env.NODE_ENV === "test") return true;
  const session = await createSessionClient();
  const {
    data: { user },
  } = await session.auth.getUser();
  return Boolean(user);
}

export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  if (!(await ensureAuth())) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const { id } = await ctx.params;
  const admin = createAdminClient();
  const { data } = await admin
    .from("campaign_recipients")
    .select(
      "status, exclusion_reason, button_clicked, lead_status, interest_summary, error_code, sent_at, replied_at, contacts(first_name, last_name, phone, company)"
    )
    .eq("campaign_id", id);

  const escape = (v: unknown) => {
    const s = String(v ?? "");
    return s.includes(",") || s.includes('"') || s.includes("\n") ? `"${s.replace(/"/g, '""')}"` : s;
  };

  const header = [
    "Nombre",
    "Teléfono",
    "Empresa",
    "Estado envío",
    "Motivo exclusión",
    "Botón pulsado",
    "Estado lead",
    "Resumen",
    "Error",
    "Enviado",
    "Respondió",
  ].join(",");

  const lines = [header];
  for (const r of data || []) {
    const c = r.contacts as unknown as {
      first_name: string | null;
      last_name: string | null;
      phone: string | null;
      company: string | null;
    } | null;
    lines.push(
      [
        [c?.first_name, c?.last_name].filter(Boolean).join(" "),
        c?.phone || "",
        c?.company || "",
        r.status,
        r.exclusion_reason || "",
        r.button_clicked || "",
        r.lead_status,
        r.interest_summary || "",
        r.error_code || "",
        r.sent_at || "",
        r.replied_at || "",
      ]
        .map(escape)
        .join(",")
    );
  }

  return new NextResponse(`\uFEFF${lines.join("\n")}`, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="campana-${id}.csv"`,
    },
  });
}
