import { NextRequest, NextResponse } from "next/server";
import OpenAI from "openai";
import { createAdminClient, createSessionClient } from "@/lib/supabase/server";
import { getConfig } from "@/lib/config";
import { loadBrandMemoryForAgent } from "@/lib/agent/prompt";
import { getBrandLabel, type BrandKey } from "@/components/ui/BrandBadge";

async function ensureAuth() {
  if (process.env.NODE_ENV === "test") return true;
  const session = await createSessionClient();
  const {
    data: { user },
  } = await session.auth.getUser();
  return Boolean(user);
}

export async function POST(req: NextRequest) {
  if (!(await ensureAuth())) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      brandId: string;
      brandKey: BrandKey;
      category: "MARKETING" | "UTILITY";
      objective: string;
    };

    const brandName = getBrandLabel(body.brandKey);
    const admin = createAdminClient();
    const { brandMemory, knowledgeItems } = await loadBrandMemoryForAgent(admin, body.brandId);

    const fallbackProposal = {
      headerText: `${brandName} · Información`,
      body: `Hola {{nombre}}, te saludamos de ${brandName}. ${brandMemory.brand_profile.tagline || "Queremos compartirte una invitación pensada para ti."} ¿Te gustaría conocer más detalles o agendar un espacio breve?`,
      footer: `${brandName} · Grupo Stakeholders`,
      buttons: [
        { type: "QUICK_REPLY", text: "Quiero agendar" },
        { type: "QUICK_REPLY", text: "Más información" },
        ...(body.category === "MARKETING" ? [{ type: "QUICK_REPLY", text: "No me interesa" }] : []),
      ],
    };

    if (process.env.NODE_ENV === "test" || process.env.MOCK_OPENAI === "true") {
      return NextResponse.json({ ok: true, proposal: fallbackProposal });
    }

    const config = getConfig();
    const openai = new OpenAI({ apiKey: config.OPENAI_API_KEY });

    const servicesSummary = knowledgeItems
      .filter((k) => k.kind === "servicio")
      .map((s) => `${s.title}: ${s.content}`)
      .join(" | ");

    const completion = await openai.chat.completions.create({
      model: config.OPENAI_MODEL,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            "Redacta una plantilla oficial de WhatsApp para Meta en español de Colombia. Responde SOLO JSON con claves: headerText (máx 60 chars, incluye la marca), body (máx 600 chars, menciona la marca en la primera línea, usa {{nombre}} sin poner variables al inicio ni al final ni dos seguidas), footer (máx 60 chars sin variables), buttons (arreglo de 2 a 3 objetos {type:'QUICK_REPLY', text:'<=25 chars'}, si category es MARKETING el último botón debe ser exactamente 'No me interesa').",
        },
        {
          role: "user",
          content: `Marca: ${brandName}. Categoría: ${body.category}. Objetivo: ${body.objective}. Descripción: ${brandMemory.brand_profile.tagline}. Servicios: ${servicesSummary}.`,
        },
      ],
      temperature: 0.4,
    });

    const raw = completion.choices[0]?.message?.content;
    if (!raw) return NextResponse.json({ ok: true, proposal: fallbackProposal });

    const parsed = JSON.parse(raw) as typeof fallbackProposal;
    return NextResponse.json({ ok: true, proposal: parsed });
  } catch {
    return NextResponse.json({
      ok: true,
      proposal: {
        headerText: "Stakeholders · Invitación",
        body: "Hola {{nombre}}, te saludamos desde el equipo de Stakeholders. ¿Te gustaría recibir más información?",
        footer: "Grupo Stakeholders",
        buttons: [
          { type: "QUICK_REPLY", text: "Más información" },
          { type: "QUICK_REPLY", text: "No me interesa" },
        ],
      },
    });
  }
}
