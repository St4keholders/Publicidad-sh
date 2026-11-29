import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, createSessionClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/database.types";

async function ensureAuth() {
  if (process.env.NODE_ENV === "test") return true;
  const session = await createSessionClient();
  const {
    data: { user },
  } = await session.auth.getUser();
  return Boolean(user);
}

export interface AvailabilitySettingsPayload {
  days: number[];
  start_hour: number;
  end_hour: number;
  exclude_colombia_holidays: boolean;
}

const DEFAULT_SETTINGS: AvailabilitySettingsPayload = {
  days: [1, 2, 3, 4, 5],
  start_hour: 7,
  end_hour: 19,
  exclude_colombia_holidays: true,
};

export async function GET() {
  if (!(await ensureAuth())) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const admin = createAdminClient();
  const { data } = await admin
    .from("settings")
    .select("value")
    .eq("key", "availability")
    .maybeSingle();

  const val = (data?.value || {}) as Partial<AvailabilitySettingsPayload>;
  return NextResponse.json({
    availability: {
      days: val.days ?? DEFAULT_SETTINGS.days,
      start_hour: val.start_hour ?? DEFAULT_SETTINGS.start_hour,
      end_hour: val.end_hour ?? DEFAULT_SETTINGS.end_hour,
      exclude_colombia_holidays:
        val.exclude_colombia_holidays ?? DEFAULT_SETTINGS.exclude_colombia_holidays,
    },
  });
}

export async function PATCH(req: NextRequest) {
  if (!(await ensureAuth())) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const body = (await req.json()) as Partial<AvailabilitySettingsPayload>;
  const startHour = Math.max(5, Math.min(22, Math.floor(body.start_hour ?? 7)));
  const endHour = Math.max(startHour + 1, Math.min(23, Math.floor(body.end_hour ?? 19)));
  const days =
    Array.isArray(body.days) && body.days.length > 0
      ? body.days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
      : [1, 2, 3, 4, 5];

  const payload: AvailabilitySettingsPayload = {
    days,
    start_hour: startHour,
    end_hour: endHour,
    exclude_colombia_holidays: body.exclude_colombia_holidays !== false,
  };

  const admin = createAdminClient();
  const { error } = await admin.from("settings").upsert({
    key: "availability",
    value: payload as unknown as Json,
    updated_at: new Date().toISOString(),
  });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, availability: payload });
}
