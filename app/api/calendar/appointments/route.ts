import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, createSessionClient } from "@/lib/supabase/server";
import { createCalendarEvent, getCalendarBusyIntervals } from "@/lib/google/calendar";
import { DEFAULT_AVAILABILITY_CONFIG, validateSlot } from "@/lib/calendar/availability";
import { formatContactFullName } from "@/lib/utils/format-colombia";
import { getBrandLabel } from "@/components/ui/BrandBadge";

async function ensureAuth() {
  if (process.env.NODE_ENV === "test") return true;
  const session = await createSessionClient();
  const {
    data: { user },
  } = await session.auth.getUser();
  return Boolean(user);
}

const WINDOW_24H_MS = 24 * 60 * 60 * 1000;

export async function GET(req: NextRequest) {
  if (!(await ensureAuth())) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const brandId = req.nextUrl.searchParams.get("brandId");
  const admin = createAdminClient();

  let query = admin
    .from("appointments")
    .select(
      "id, contact_id, conversation_id, brand_id, campaign_id, google_event_id, start_at, end_at, modality, service, meet_link, status, notes, created_at, contacts(id, first_name, last_name, phone, wa_id, email, company, conversations(id, last_inbound_at)), brands(id, key, name)"
    )
    .order("start_at", { ascending: true })
    .limit(200);

  if (brandId && brandId !== "all") query = query.eq("brand_id", brandId);

  const { data, error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const nowMs = Date.now();
  const items = (data || []).map((row) => {
    const contact = row.contacts as unknown as {
      id: string;
      first_name: string | null;
      last_name: string | null;
      phone: string | null;
      wa_id: string | null;
      email: string | null;
      company: string | null;
      conversations: Array<{ id: string; last_inbound_at: string | null }> | { id: string; last_inbound_at: string | null } | null;
    } | null;

    const convObj = Array.isArray(contact?.conversations)
      ? contact?.conversations[0]
      : contact?.conversations;

    const lastInboundMs = convObj?.last_inbound_at
      ? new Date(convObj.last_inbound_at).getTime()
      : 0;

    return {
      ...row,
      window24hOpen: lastInboundMs > 0 && nowMs - lastInboundMs < WINDOW_24H_MS,
    };
  });

  return NextResponse.json({ items });
}

export async function POST(req: NextRequest) {
  if (!(await ensureAuth())) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      contact_id: string;
      brand_id: string;
      service: string;
      start_at: string;
      duration_minutes?: number;
      modality: "virtual" | "presencial";
      notes?: string;
      skipAvailabilityCheck?: boolean;
    };

    const startDate = new Date(body.start_at);
    if (Number.isNaN(startDate.getTime())) {
      return NextResponse.json({ error: "Fecha de inicio inválida." }, { status: 400 });
    }

    const duration = body.duration_minutes || 30;
    const endDate = new Date(startDate.getTime() + duration * 60 * 1000);

    const admin = createAdminClient();
    const [{ data: contact }, { data: brand }, { data: availRow }, { data: conv }] =
      await Promise.all([
        admin
          .from("contacts")
          .select("id, first_name, last_name, email, phone, wa_id")
          .eq("id", body.contact_id)
          .maybeSingle(),
        admin.from("brands").select("id, key, name").eq("id", body.brand_id).maybeSingle(),
        admin.from("settings").select("value").eq("key", "availability").maybeSingle(),
        admin.from("conversations").select("id").eq("contact_id", body.contact_id).maybeSingle(),
      ]);

    if (!contact || !brand) {
      return NextResponse.json({ error: "Contacto o marca no encontrados." }, { status: 404 });
    }

    if (!body.skipAvailabilityCheck) {
      const val = (availRow?.value || {}) as {
        days?: number[];
        start_hour?: number;
        end_hour?: number;
        exclude_colombia_holidays?: boolean;
      };
      const cfg = {
        ...DEFAULT_AVAILABILITY_CONFIG,
        startHour: val.start_hour ?? 7,
        endHour: val.end_hour ?? 19,
        allowedDays: val.days ?? [1, 2, 3, 4, 5],
        excludeHolidays: val.exclude_colombia_holidays ?? true,
        durationMinutes: duration,
      };
      const busy = await getCalendarBusyIntervals(startDate, endDate);
      const check = validateSlot(startDate, busy, cfg);
      if (!check.valid) {
        return NextResponse.json({ error: check.reason }, { status: 400 });
      }
    }

    const brandLabel = getBrandLabel(brand.key);
    const contactName = formatContactFullName(contact);
    const summary = `[${brandLabel}] ${body.service} · ${contactName}`;

    const calEvent = await createCalendarEvent({
      summary,
      description: body.notes || `Cita agendada desde panel Stakeholders (${brandLabel})`,
      start: startDate,
      end: endDate,
      modality: body.modality,
      attendeeEmail: contact.email || undefined,
    });

    const { data: inserted, error: insErr } = await admin
      .from("appointments")
      .insert({
        contact_id: contact.id,
        conversation_id: conv?.id || null,
        brand_id: brand.id,
        google_event_id: calEvent.id,
        start_at: startDate.toISOString(),
        end_at: endDate.toISOString(),
        modality: body.modality,
        service: body.service,
        meet_link: calEvent.meetLink || null,
        status: "scheduled",
        notes: body.notes || null,
      })
      .select("*")
      .single();

    if (insErr) return NextResponse.json({ error: insErr.message }, { status: 500 });

    await admin
      .from("contacts")
      .update({ lead_status: "cita_agendada", updated_at: new Date().toISOString() })
      .eq("id", contact.id);

    return NextResponse.json({ ok: true, appointment: inserted, summary });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Error creando cita" },
      { status: 500 }
    );
  }
}
