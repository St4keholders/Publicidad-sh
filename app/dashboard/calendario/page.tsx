import { Suspense } from "react";
import { connection } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import {
  CalendarWorkspace,
  type CalendarAppointmentItem,
  type CalendarBrand,
  type CalendarContactOption,
  type CalendarTemplateOption,
} from "@/components/dashboard/calendario/CalendarWorkspace";
import type { BrandKey } from "@/components/ui/BrandBadge";
import type { AvailabilitySettingsPayload } from "@/app/api/calendar/availability/route";

const WINDOW_24H_MS = 24 * 60 * 60 * 1000;

function getBogotaTodayKey(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === "year")?.value || "2026";
  const m = parts.find((p) => p.type === "month")?.value || "01";
  const d = parts.find((p) => p.type === "day")?.value || "01";
  return `${y}-${m}-${d}`;
}

async function loadCalendarData() {
  await connection();
  const admin = createAdminClient();
  const nowMs = Date.now();
  const todayKey = getBogotaTodayKey();

  const [brandsRes, apptsRes, contactsRes, templatesRes, availRes] = await Promise.all([
    admin.from("brands").select("id, key, name"),
    admin
      .from("appointments")
      .select(
        "id, contact_id, conversation_id, brand_id, google_event_id, start_at, end_at, modality, service, meet_link, status, notes, contacts(id, first_name, last_name, phone, wa_id, email, company, conversations(id, last_inbound_at)), brands(id, key, name)"
      )
      .order("start_at", { ascending: true })
      .limit(200),
    admin
      .from("contacts")
      .select("id, first_name, last_name, phone, wa_id, email, company")
      .order("updated_at", { ascending: false })
      .limit(100),
    admin.from("templates").select("id, name, brand_id, body").eq("status", "APPROVED"),
    admin.from("settings").select("value").eq("key", "availability").maybeSingle(),
  ]);

  const order: BrandKey[] = ["mirentaya", "11diez", "lecta"];
  const brands = ((brandsRes.data || []) as CalendarBrand[]).sort(
    (a, b) => order.indexOf(a.key) - order.indexOf(b.key)
  );

  const appointments: CalendarAppointmentItem[] = (apptsRes.data || []).map((row) => {
    const contact = row.contacts as unknown as {
      id: string;
      first_name: string | null;
      last_name: string | null;
      phone: string | null;
      wa_id: string | null;
      email: string | null;
      company: string | null;
      conversations:
        | Array<{ id: string; last_inbound_at: string | null }>
        | { id: string; last_inbound_at: string | null }
        | null;
    } | null;

    const convObj = Array.isArray(contact?.conversations)
      ? contact?.conversations[0]
      : contact?.conversations;

    const lastInboundMs = convObj?.last_inbound_at
      ? new Date(convObj.last_inbound_at).getTime()
      : 0;

    return {
      id: row.id,
      contact_id: row.contact_id,
      conversation_id: row.conversation_id,
      brand_id: row.brand_id,
      google_event_id: row.google_event_id,
      start_at: row.start_at,
      end_at: row.end_at,
      modality: row.modality as "virtual" | "presencial",
      service: row.service,
      meet_link: row.meet_link,
      status: row.status as CalendarAppointmentItem["status"],
      notes: row.notes,
      window24hOpen: lastInboundMs > 0 && nowMs - lastInboundMs < WINDOW_24H_MS,
      contacts: contact
        ? {
            id: contact.id,
            first_name: contact.first_name,
            last_name: contact.last_name,
            phone: contact.phone,
            wa_id: contact.wa_id,
            email: contact.email,
            company: contact.company,
          }
        : null,
      brands: row.brands as unknown as CalendarAppointmentItem["brands"],
    };
  });

  const availVal = (availRes.data?.value || {}) as Partial<AvailabilitySettingsPayload>;
  const availability: AvailabilitySettingsPayload = {
    days: availVal.days ?? [1, 2, 3, 4, 5],
    start_hour: availVal.start_hour ?? 7,
    end_hour: availVal.end_hour ?? 19,
    exclude_colombia_holidays: availVal.exclude_colombia_holidays ?? true,
  };

  return {
    brands,
    appointments,
    contacts: (contactsRes.data || []) as CalendarContactOption[],
    approvedTemplates: (templatesRes.data || []) as CalendarTemplateOption[],
    availability,
    todayKey,
  };
}

async function CalendarioLoader() {
  const data = await loadCalendarData();

  return (
    <CalendarWorkspace
      brands={data.brands}
      initialAppointments={data.appointments}
      contacts={data.contacts}
      approvedTemplates={data.approvedTemplates}
      initialAvailability={data.availability}
      initialTodayKey={data.todayKey}
    />
  );
}

export default function CalendarioPage() {
  return (
    <Suspense
      fallback={<div className="p-6 text-[13px] text-[#525252]">Cargando calendario...</div>}
    >
      <CalendarioLoader />
    </Suspense>
  );
}
