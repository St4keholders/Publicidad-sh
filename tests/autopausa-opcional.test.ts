import { describe, it, expect } from "vitest";
import { NEUTRAL_FAILURE_CODES, OPTOUT_MIN_DELIVERED } from "@/lib/campaigns/safety";

describe("Autopausa de campañas", () => {
  it("131026 y 131049 no cuentan como fallidos", () => {
    expect(NEUTRAL_FAILURE_CODES.has("131026")).toBe(true);
    expect(NEUTRAL_FAILURE_CODES.has("131049")).toBe(true);
    expect(NEUTRAL_FAILURE_CODES.has("131048")).toBe(false);
  });
  it("la pausa por No me interesa se mide desde 50 entregados", () => {
    expect(OPTOUT_MIN_DELIVERED).toBe(50);
  });
});
