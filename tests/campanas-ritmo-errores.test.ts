import { describe, it, expect } from "vitest";
import {
  dailyLimitFromPercent,
  resolveCampaignDailyLimit,
  estimateCampaignCompletion,
} from "@/lib/campaigns/schedule";
import { extractMetaErrorCode, ACCOUNT_LEVEL_ERRORS } from "@/lib/campaigns/safety";

describe("Ritmo por porcentaje", () => {
  it("10 % de 100 contactos son 10 por día", () => {
    expect(dailyLimitFromPercent(100, 10)).toBe(10);
  });
  it("redondea hacia arriba y nunca baja de 1", () => {
    expect(dailyLimitFromPercent(106, 10)).toBe(11);
    expect(dailyLimitFromPercent(5, 1)).toBe(1);
  });
  it("el % manda sobre mensajes_por_dia", () => {
    expect(resolveCampaignDailyLimit({ mensajes_por_dia: 100, porcentaje_diario: 20 }, 50)).toBe(10);
    expect(resolveCampaignDailyLimit({ mensajes_por_dia: 80 }, 50)).toBe(80);
  });
  it("si se lanza después del cierre, arranca al día siguiente", () => {
    // Martes 1 dic 2026, 5:00 p. m. Bogotá = 22:00 UTC; cierre 4:00 p. m.
    const late = estimateCampaignCompletion({
      totalSendable: 10,
      dailyLimit: 10,
      sendDays: [1, 2, 3, 4, 5, 6],
      startDate: new Date("2026-12-01T22:00:00Z"),
      windowEnd: "16:00",
    });
    expect(late.estimatedEndDateIso.slice(0, 10)).toBe("2026-12-02");
  });
});

describe("Códigos de error de Meta", () => {
  it("lee el código del cuerpo JSON o del (#código)", () => {
    expect(extractMetaErrorCode(new Error('Error (400): {"error":{"message":"x","code":131042}}'))).toBe("131042");
    expect(extractMetaErrorCode(new Error("(#132012) Parameter format"))).toBe("132012");
    expect(extractMetaErrorCode(new Error("sin código"))).toBeNull();
  });
  it("131042 (pago) es un error de la cuenta", () => {
    expect(ACCOUNT_LEVEL_ERRORS["131042"]).toMatch(/pago/);
  });
});
