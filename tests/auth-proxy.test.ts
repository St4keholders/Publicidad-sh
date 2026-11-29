import { describe, it, expect } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";

describe("Protección de rutas sin sesión (§9)", () => {
  it("redirige /dashboard/chat a /login cuando no hay sesión autenticada", async () => {
    const req = new NextRequest("http://localhost:3000/dashboard/chat");
    const res = await proxy(req);
    expect(res.status).toBe(307);
    const location = res.headers.get("location") || "";
    expect(location).toContain("/login");
    expect(location).toContain("next=%2Fdashboard%2Fchat");
  });

  it("permite acceso a /login sin sesión", async () => {
    const req = new NextRequest("http://localhost:3000/login");
    const res = await proxy(req);
    expect(res.status).toBe(200);
  });
});
