import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: "stakeholders-publicidad",
    timestamp: new Date().toISOString(),
  });
}
