/**
 * Cálculo exacto de festivos en Colombia según la Ley 51 de 1983 (Ley Emiliani)
 * y cálculo eclesiástico del Domingo de Pascua (algoritmo anónimo de Butcher / Meeus).
 */

function getEasterSunday(year: number): { month: number; day: number } {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { month, day };
}

function moveToNextMonday(date: Date): Date {
  const dayOfWeek = date.getUTCDay();
  if (dayOfWeek === 1) return date;
  const daysToAdd = dayOfWeek === 0 ? 1 : 8 - dayOfWeek;
  const result = new Date(date.getTime());
  result.setUTCDate(result.getUTCDate() + daysToAdd);
  return result;
}

function formatDateKey(year: number, month: number, day: number): string {
  const m = String(month).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${year}-${m}-${d}`;
}

export function getColombiaHolidays(year: number): Set<string> {
  const holidays = new Set<string>();

  // 1. Festivos Fijos
  holidays.add(formatDateKey(year, 1, 1));
  holidays.add(formatDateKey(year, 5, 1));
  holidays.add(formatDateKey(year, 7, 20));
  holidays.add(formatDateKey(year, 8, 7));
  holidays.add(formatDateKey(year, 12, 8));
  holidays.add(formatDateKey(year, 12, 25));

  // 2. Festivos Ley Emiliani (se trasladan al lunes siguiente)
  const emilianiFixed = [
    { month: 1, day: 6 },
    { month: 3, day: 19 },
    { month: 6, day: 29 },
    { month: 8, day: 15 },
    { month: 10, day: 12 },
    { month: 11, day: 1 },
    { month: 11, day: 11 },
  ];

  for (const item of emilianiFixed) {
    const rawDate = new Date(Date.UTC(year, item.month - 1, item.day));
    const moved = moveToNextMonday(rawDate);
    holidays.add(formatDateKey(year, moved.getUTCMonth() + 1, moved.getUTCDate()));
  }

  // 3. Festivos dependientes de Pascua
  const easter = getEasterSunday(year);
  const easterDate = new Date(Date.UTC(year, easter.month - 1, easter.day));

  const addOffset = (days: number, moveMonday: boolean) => {
    const d = new Date(easterDate.getTime());
    d.setUTCDate(d.getUTCDate() + days);
    const finalDate = moveMonday ? moveToNextMonday(d) : d;
    holidays.add(formatDateKey(year, finalDate.getUTCMonth() + 1, finalDate.getUTCDate()));
  };

  addOffset(-3, false); // Jueves Santo
  addOffset(-2, false); // Viernes Santo
  addOffset(43, true); // Ascensión del Señor
  addOffset(64, true); // Corpus Christi
  addOffset(71, true); // Sagrado Corazón

  return holidays;
}

export function isColombiaHoliday(dateString: string): boolean {
  const parts = dateString.split("-").map(Number);
  if (parts.length < 3 || Number.isNaN(parts[0])) return false;
  const holidays = getColombiaHolidays(parts[0]);
  return holidays.has(dateString);
}
