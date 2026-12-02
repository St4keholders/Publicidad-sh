import { describe, it, expect, afterAll } from "vitest";
import { NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import {
  GET as getAppointments,
  POST as createAppointment,
} from "@/app/api/calendar/appointments/route";
import { PATCH as patchAppointment } from "@/app/api/calendar/appointments/[id]/route";
import {
  GET as getAvailability,
  PATCH as patchAvailability,
} from "@/app/api/calendar/availability/route";
import {
  cancelCalendarEvent,
  createCalendarEvent,
  getCalendarClient,
  rescheduleCalendarEvent,
} from "@/lib/google/calendar";
import { getConfig } from "@/lib/config";

// Escribe en settings y en Google Calendar reales: solo con ALLOW_DB_WRITE_TESTS=1.
describe.skipIf(process.env.ALLOW_DB_WRITE_TESTS !== "1")("Fase 07 · Calendario (simulado + ciclo real [TEST])", () => {
  const createdContactIds: string[] = [];

  afterAll(async () => {
    if (createdContactIds.length > 0) {
      const admin = createAdminClient();
      await admin.from("contacts").delete().in("id", createdContactIds);
    }
  });

  it("agendar, mover y cancelar cita en modo simulado respetando título y regla de 24h", async () => {
    const admin = createAdminClient();
    const { data: brand } = await admin
      .from("brands")
      .select("id, key, name")
      .eq("key", "mirentaya")
      .single();
    expect(brand).toBeTruthy();

    const waId = `TEST-CAL-${Date.now()}`;
    const { data: contact, error: cErr } = await admin
      .from("contacts")
      .insert({
        wa_id: waId,
        phone: waId,
        first_name: "Carlos",
        last_name: "Prueba",
        company: "Prueba SAS",
      })
      .select("id")
      .single();
    expect(cErr).toBeNull();
    expect(contact).toBeTruthy();
    createdContactIds.push(contact!.id);

    // Conversación con ventana de 24h abierta
    const { data: conv } = await admin
      .from("conversations")
      .insert({
        contact_id: contact!.id,
        active_brand_id: brand!.id,
        last_inbound_at: new Date().toISOString(),
        last_message_at: new Date().toISOString(),
      })
      .select("id")
      .single();
    expect(conv).toBeTruthy();

    // 1. Agendar (skipAvailabilityCheck para determinismo)
    const startAt = new Date(Date.now() + 48 * 3600 * 1000).toISOString();
    const createReq = new NextRequest("http://localhost:3000/api/calendar/appointments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contact_id: contact!.id,
        brand_id: brand!.id,
        service: "Asesoría contable",
        start_at: startAt,
        duration_minutes: 30,
        modality: "virtual",
        skipAvailabilityCheck: true,
      }),
    });

    const createRes = await createAppointment(createReq);
    expect(createRes.status).toBe(200);
    const createJson = (await createRes.json()) as {
      ok: boolean;
      summary: string;
      appointment: { id: string; google_event_id: string; meet_link: string; status: string };
    };
    expect(createJson.ok).toBe(true);
    expect(createJson.summary).toBe("[Mirentaya] Asesoría contable · Carlos Prueba");
    expect(createJson.appointment.google_event_id).toContain("mock-event-");
    expect(createJson.appointment.meet_link).toContain("meet.google.com");

    // 2. Listar y verificar window24hOpen=true
    const listRes = await getAppointments(
      new NextRequest(`http://localhost:3000/api/calendar/appointments?brandId=${brand!.id}`)
    );
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      items: Array<{ id: string; window24hOpen: boolean }>;
    };
    const found = listJson.items.find((i) => i.id === createJson.appointment.id);
    expect(found).toBeTruthy();
    expect(found?.window24hOpen).toBe(true);

    // 3. Mover cita dentro de 24h -> notifica por whatsapp_text
    const newStart = new Date(Date.now() + 72 * 3600 * 1000).toISOString();
    const moveRes = await patchAppointment(
      new NextRequest(`http://localhost:3000/api/calendar/appointments/${createJson.appointment.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reschedule",
          new_start_at: newStart,
          duration_minutes: 45,
          notify_whatsapp: true,
        }),
      }),
      { params: Promise.resolve({ id: createJson.appointment.id }) }
    );
    expect(moveRes.status).toBe(200);
    const moveJson = (await moveRes.json()) as {
      ok: boolean;
      notifiedBy: string;
      appointment: { status: string };
    };
    expect(moveJson.appointment.status).toBe("rescheduled");
    expect(moveJson.notifiedBy).toBe("whatsapp_text");

    // 4. Cerrar ventana de 24h (>26h atrás) y cancelar sin plantilla -> no envía texto libre
    await admin
      .from("conversations")
      .update({ last_inbound_at: new Date(Date.now() - 26 * 3600 * 1000).toISOString() })
      .eq("id", conv!.id);

    const cancelRes = await patchAppointment(
      new NextRequest(`http://localhost:3000/api/calendar/appointments/${createJson.appointment.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "cancel",
          reason: "Reprogramación solicitada",
          notify_whatsapp: true,
          template_id: null,
        }),
      }),
      { params: Promise.resolve({ id: createJson.appointment.id }) }
    );
    expect(cancelRes.status).toBe(200);
    const cancelJson = (await cancelRes.json()) as {
      ok: boolean;
      window24hOpen: boolean;
      notifiedBy: string;
      appointment: { status: string };
    };
    expect(cancelJson.window24hOpen).toBe(false);
    expect(cancelJson.notifiedBy).toBe("none");
    expect(cancelJson.appointment.status).toBe("cancelled");
  });

  it("actualiza y restaura settings.availability mediante /api/calendar/availability", async () => {
    const initialRes = await getAvailability();
    expect(initialRes.status).toBe(200);
    const initialJson = (await initialRes.json()) as {
      availability: {
        days: number[];
        start_hour: number;
        end_hour: number;
        exclude_colombia_holidays: boolean;
      };
    };

    try {
      const patchRes = await patchAvailability(
        new NextRequest("http://localhost:3000/api/calendar/availability", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            days: [1, 2, 3, 4, 5, 6],
            start_hour: 8,
            end_hour: 18,
            exclude_colombia_holidays: true,
          }),
        })
      );
      expect(patchRes.status).toBe(200);
      const patched = (await patchRes.json()) as {
        availability: { days: number[]; start_hour: number; end_hour: number };
      };
      expect(patched.availability.days).toContain(6);
      expect(patched.availability.start_hour).toBe(8);
    } finally {
      await patchAvailability(
        new NextRequest("http://localhost:3000/api/calendar/availability", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(initialJson.availability),
        })
      );
    }
  });

  it("ciclo real controlado en Google Calendar con evento [TEST] y borrado garantizado en finally", async () => {
    const config = getConfig();
    if (!config.GOOGLE_REFRESH_TOKEN || !config.GOOGLE_CLIENT_ID) {
      return;
    }

    const start = new Date(Date.now() + 7 * 24 * 3600 * 1000);
    start.setUTCMinutes(0, 0, 0);
    const end = new Date(start.getTime() + 30 * 60 * 1000);

    let realEventId: string | null = null;
    try {
      const created = await createCalendarEvent({
        summary: "[TEST] Stakeholders Publicidad",
        description: "Evento temporal de verificación automática Fase 07 (se elimina inmediatamente).",
        start,
        end,
        modality: "virtual",
        forceReal: true,
      });

      realEventId = created.id;
      expect(realEventId).toBeTruthy();
      expect(realEventId.startsWith("mock-")).toBe(false);

      const cal = getCalendarClient();
      const fetched = await cal.events.get({
        calendarId: config.GOOGLE_CALENDAR_ID,
        eventId: realEventId,
      });
      expect(fetched.data.summary).toBe("[TEST] Stakeholders Publicidad");

      // Mover +30 min
      const movedStart = new Date(start.getTime() + 30 * 60 * 1000);
      const movedEnd = new Date(movedStart.getTime() + 30 * 60 * 1000);
      await rescheduleCalendarEvent(realEventId, movedStart, movedEnd, true);

      const afterMove = await cal.events.get({
        calendarId: config.GOOGLE_CALENDAR_ID,
        eventId: realEventId,
      });
      expect(new Date(afterMove.data.start?.dateTime || "").getTime()).toBe(movedStart.getTime());
    } finally {
      if (realEventId) {
        await cancelCalendarEvent(realEventId, true);
        const cal = getCalendarClient();
        try {
          const check = await cal.events.get({
            calendarId: config.GOOGLE_CALENDAR_ID,
            eventId: realEventId,
          });
          expect(check.data.status).toBe("cancelled");
        } catch (err: unknown) {
          const status = (err as { code?: number; status?: number })?.code ?? (err as { status?: number })?.status;
          expect([404, 410]).toContain(status);
        }
      }
    }
  }, 25000);
});
