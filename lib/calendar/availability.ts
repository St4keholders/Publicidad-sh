import { isColombiaHoliday } from "./colombia-holidays";

export interface TimeSlot {
  start: string;
  end: string;
  timeFormatted: string;
  dateFormatted: string;
}

export interface BusyInterval {
  start: Date;
  end: Date;
}

export interface AvailabilityConfig {
  startHour: number;
  endHour: number;
  durationMinutes: number;
  minNoticeHours: number;
  maxDaysAhead: number;
  timeZone: string;
  allowedDays?: number[]; // 1=Lun .. 5=Vie por defecto
  excludeHolidays?: boolean;
}

export const DEFAULT_AVAILABILITY_CONFIG: AvailabilityConfig = {
  startHour: 7,
  endHour: 19,
  durationMinutes: 30,
  minNoticeHours: 2,
  maxDaysAhead: 30,
  timeZone: "America/Bogota",
  allowedDays: [1, 2, 3, 4, 5],
  excludeHolidays: true,
};

export function getBogotaDateParts(date: Date) {
  const bogotaOffsetMs = -5 * 60 * 60 * 1000;
  const bogotaTime = new Date(date.getTime() + bogotaOffsetMs);
  return {
    year: bogotaTime.getUTCFullYear(),
    month: bogotaTime.getUTCMonth() + 1,
    day: bogotaTime.getUTCDate(),
    dayOfWeek: bogotaTime.getUTCDay(),
    hour: bogotaTime.getUTCHours(),
    minute: bogotaTime.getUTCMinutes(),
    second: bogotaTime.getUTCSeconds(),
    dateString: `${bogotaTime.getUTCFullYear()}-${String(bogotaTime.getUTCMonth() + 1).padStart(2, "0")}-${String(bogotaTime.getUTCDate()).padStart(2, "0")}`,
  };
}

export function createDateFromBogota(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number
): Date {
  return new Date(Date.UTC(year, month - 1, day, hour + 5, minute, 0, 0));
}

export function toBogotaIsoString(date: Date): string {
  const parts = getBogotaDateParts(date);
  const m = String(parts.month).padStart(2, "0");
  const d = String(parts.day).padStart(2, "0");
  const h = String(parts.hour).padStart(2, "0");
  const min = String(parts.minute).padStart(2, "0");
  const sec = String(parts.second).padStart(2, "0");
  return `${parts.year}-${m}-${d}T${h}:${min}:${sec}-05:00`;
}

export function formatTimeBogota(date: Date): string {
  const parts = getBogotaDateParts(date);
  const period = parts.hour >= 12 ? "p. m." : "a. m.";
  const displayHour = parts.hour % 12 === 0 ? 12 : parts.hour % 12;
  const displayMin = String(parts.minute).padStart(2, "0");
  return `${displayHour}:${displayMin} ${period}`;
}

export function formatDateBogota(date: Date): string {
  const days = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
  const months = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  const parts = getBogotaDateParts(date);
  return `${days[parts.dayOfWeek]} ${parts.day} ${months[parts.month - 1]}`;
}

export function validateSlot(
  slotStart: Date,
  busyIntervals: BusyInterval[] = [],
  config: AvailabilityConfig = DEFAULT_AVAILABILITY_CONFIG,
  now: Date = new Date()
): { valid: boolean; reason?: string } {
  const slotEnd = new Date(slotStart.getTime() + config.durationMinutes * 60 * 1000);
  const bogotaStart = getBogotaDateParts(slotStart);
  const bogotaEnd = getBogotaDateParts(slotEnd);
  const allowedDays = config.allowedDays ?? [1, 2, 3, 4, 5];
  const excludeHolidays = config.excludeHolidays ?? true;

  const minAllowedTime = new Date(now.getTime() + config.minNoticeHours * 60 * 60 * 1000);
  if (slotStart.getTime() < minAllowedTime.getTime()) {
    return {
      valid: false,
      reason: `La cita requiere un mínimo de ${config.minNoticeHours} horas de anticipación y no puede ser en el pasado.`,
    };
  }

  const maxAllowedTime = new Date(now.getTime() + config.maxDaysAhead * 24 * 60 * 60 * 1000);
  if (slotStart.getTime() > maxAllowedTime.getTime()) {
    return {
      valid: false,
      reason: `No se pueden agendar citas con más de ${config.maxDaysAhead} días de anticipación.`,
    };
  }

  if (!allowedDays.includes(bogotaStart.dayOfWeek)) {
    return {
      valid: false,
      reason:
        allowedDays.join(",") === "1,2,3,4,5"
          ? "Las citas solo están disponibles de lunes a viernes."
          : "Las citas solo están disponibles en los días laborales configurados.",
    };
  }

  if (excludeHolidays && isColombiaHoliday(bogotaStart.dateString)) {
    return {
      valid: false,
      reason: `La fecha ${bogotaStart.dateString} es un día festivo en Colombia.`,
    };
  }

  const startDecimal = bogotaStart.hour + bogotaStart.minute / 60;
  const endDecimal = bogotaEnd.hour + bogotaEnd.minute / 60;

  if (startDecimal < config.startHour || endDecimal > config.endHour || bogotaEnd.dateString !== bogotaStart.dateString) {
    return {
      valid: false,
      reason: `El horario de atención es de ${config.startHour}:00 a ${config.endHour}:00.`,
    };
  }

  for (const busy of busyIntervals) {
    const bStart = busy.start.getTime();
    const bEnd = busy.end.getTime();
    const sStart = slotStart.getTime();
    const sEnd = slotEnd.getTime();

    if (sStart < bEnd && sEnd > bStart) {
      return {
        valid: false,
        reason: "El horario seleccionado ya se encuentra ocupado.",
      };
    }
  }

  return { valid: true };
}

export function getAvailableSlotsForDay(
  dateString: string,
  busyIntervals: BusyInterval[] = [],
  maxOptions = 4,
  config: AvailabilityConfig = DEFAULT_AVAILABILITY_CONFIG,
  now: Date = new Date()
): TimeSlot[] {
  const parts = dateString.split("-").map(Number);
  if (parts.length < 3) return [];
  const [year, month, day] = parts;
  const allowedDays = config.allowedDays ?? [1, 2, 3, 4, 5];
  const excludeHolidays = config.excludeHolidays ?? true;

  if (excludeHolidays && isColombiaHoliday(dateString)) return [];

  const tempDate = createDateFromBogota(year, month, day, 12, 0);
  const dayOfWeek = getBogotaDateParts(tempDate).dayOfWeek;
  if (!allowedDays.includes(dayOfWeek)) return [];

  const slots: TimeSlot[] = [];
  let currentHour = config.startHour;
  let currentMinute = 0;

  while (true) {
    const slotStart = createDateFromBogota(year, month, day, currentHour, currentMinute);
    const slotEnd = new Date(slotStart.getTime() + config.durationMinutes * 60 * 1000);
    const endBogota = getBogotaDateParts(slotEnd);
    const endDecimal = endBogota.hour + endBogota.minute / 60;

    if (endBogota.dateString !== dateString || endDecimal > config.endHour) break;

    const validation = validateSlot(slotStart, busyIntervals, config, now);
    if (validation.valid) {
      slots.push({
        start: toBogotaIsoString(slotStart),
        end: toBogotaIsoString(slotEnd),
        timeFormatted: formatTimeBogota(slotStart),
        dateFormatted: formatDateBogota(slotStart),
      });
    }

    currentMinute += config.durationMinutes;
    if (currentMinute >= 60) {
      currentHour += Math.floor(currentMinute / 60);
      currentMinute = currentMinute % 60;
    }
  }

  if (slots.length <= maxOptions) {
    return slots;
  }

  if (maxOptions <= 1) {
    return slots.slice(0, maxOptions);
  }

  const step = (slots.length - 1) / (maxOptions - 1);
  const selected: TimeSlot[] = [];
  for (let i = 0; i < maxOptions; i++) {
    const idx = Math.round(i * step);
    selected.push(slots[idx]);
  }
  return selected;
}
