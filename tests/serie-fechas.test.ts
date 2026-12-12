import { describe, it, expect } from "vitest";
import { computeSequenceStarts } from "@/lib/campaigns/schedule";
import { isColombiaHoliday } from "@/lib/calendar/colombia-holidays";

describe("Fechas de una serie", () => {
  it("sábado 12 dic → lunes 14, martes 15, miércoles 16 (salta el domingo)", () => {
    const first = new Date("2026-12-12T17:00:00Z"); // sáb 12 dic, 12:00 m. Bogotá
    const out = computeSequenceStarts({
      count: 4,
      firstStart: first,
      windowStart: "12:00",
      sendDays: [1, 2, 3, 4, 5, 6],
      isHoliday: isColombiaHoliday,
    });
    expect(out.map((d) => d?.toISOString())).toEqual([
      "2026-12-12T17:00:00.000Z",
      "2026-12-14T17:00:00.000Z",
      "2026-12-15T17:00:00.000Z",
      "2026-12-16T17:00:00.000Z",
    ]);
  });
  it("salta festivos (8 de diciembre)", () => {
    const out = computeSequenceStarts({
      count: 2,
      firstStart: new Date("2026-12-07T13:00:00Z"),
      windowStart: "08:00",
      sendDays: [1, 2, 3, 4, 5, 6],
      isHoliday: isColombiaHoliday,
    });
    expect(out[1]?.toISOString()).toBe("2026-12-09T13:00:00.000Z");
  });
});

describe("Serie lanzada ya, después del cierre", () => {
  it("viernes 11 dic 9 p. m. con cierre a las 4 p. m.: día 2 es el lunes 14 (el día 1 sale el sábado)", () => {
    const out = computeSequenceStarts({
      count: 2,
      firstStart: null,
      windowStart: "08:00",
      windowEnd: "16:00",
      sendDays: [1, 2, 3, 4, 5, 6],
      isHoliday: isColombiaHoliday,
      now: new Date("2026-12-12T02:00:00Z"),
    });
    expect(out[0]).toBeNull();
    expect(out[1]?.toISOString()).toBe("2026-12-14T13:00:00.000Z");
  });
});
