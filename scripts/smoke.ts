// scripts/smoke.ts
// Solo lecturas reales a Meta, OpenAI, Google Calendar y Supabase. Nunca imprime secretos.

import dotenv from "dotenv";
import path from "path";
import { createClient } from "@supabase/supabase-js";
import OpenAI from "openai";
import { google } from "googleapis";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local"), quiet: true });

async function runSmoke() {
  let hasFailures = false;

  console.log("=== SMOKE TEST (solo lecturas) ===");

  // 1. Supabase
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!supabaseUrl || !serviceKey) throw new Error("Faltan variables de Supabase");
    const supabase = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await supabase.from("brands").select("key, name").order("key");
    if (error) throw error;
    console.log(`Supabase: OK (${data?.length ?? 0} marcas: ${(data || []).map((b) => b.name).join(", ")})`);
  } catch (err) {
    hasFailures = true;
    console.error("Supabase: ERROR -", err instanceof Error ? err.message : String(err));
  }

  // 2. OpenAI (solo listar modelos)
  try {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) throw new Error("Falta OPENAI_API_KEY");
    const openai = new OpenAI({ apiKey });
    const models = await openai.models.list();
    const count = models.data.length;
    console.log(`OpenAI: OK (${count} modelos disponibles)`);
  } catch (err) {
    hasFailures = true;
    console.error("OpenAI: ERROR -", err instanceof Error ? err.message : String(err));
  }

  // 3. Google Calendar (solo leer eventos de hoy)
  try {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    const refreshToken = process.env.GOOGLE_REFRESH_TOKEN;
    const calendarId = process.env.GOOGLE_CALENDAR_ID || "primary";
    if (!clientId || !clientSecret || !refreshToken) {
      throw new Error("Faltan credenciales OAuth de Google");
    }
    const auth = new google.auth.OAuth2(clientId, clientSecret);
    auth.setCredentials({ refresh_token: refreshToken });
    const calendar = google.calendar({ version: "v3", auth });
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
    const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
    const res = await calendar.events.list({
      calendarId,
      timeMin: startOfDay.toISOString(),
      timeMax: endOfDay.toISOString(),
      singleEvents: true,
      maxResults: 10,
    });
    console.log(`Google Calendar: OK (${res.data.items?.length ?? 0} eventos hoy)`);
  } catch (err) {
    hasFailures = true;
    console.error("Google Calendar: ERROR -", err instanceof Error ? err.message : String(err));
  }

  // 4. Meta Cloud API (solo lecturas: número, límite del portafolio, plantillas)
  const waToken = process.env.WHATSAPP_TOKEN?.trim();
  if (!waToken) {
    console.log("Meta Cloud API: PENDIENTE (credencial: WHATSAPP_TOKEN)");
  } else {
    try {
      const version = process.env.GRAPH_API_VERSION || "v25.0";
      const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
      const wabaId = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID;

      const [phoneRes, limitRes, tplRes] = await Promise.all([
        fetch(
          `https://graph.facebook.com/${version}/${phoneId}?fields=display_phone_number,verified_name,quality_rating`,
          { headers: { Authorization: `Bearer ${waToken}` } }
        ),
        fetch(
          `https://graph.facebook.com/${version}/${wabaId}?fields=whatsapp_business_manager_messaging_limit`,
          { headers: { Authorization: `Bearer ${waToken}` } }
        ),
        fetch(
          `https://graph.facebook.com/${version}/${wabaId}/message_templates?limit=5`,
          { headers: { Authorization: `Bearer ${waToken}` } }
        ),
      ]);

      if (!phoneRes.ok) throw new Error(`Phone API HTTP ${phoneRes.status}`);
      if (!limitRes.ok) throw new Error(`Limit API HTTP ${limitRes.status}`);
      if (!tplRes.ok) throw new Error(`Templates API HTTP ${tplRes.status}`);

      const phoneData = (await phoneRes.json()) as { display_phone_number?: string; quality_rating?: string };
      const limitData = (await limitRes.json()) as { whatsapp_business_manager_messaging_limit?: string };
      const tplData = (await tplRes.json()) as { data?: unknown[] };
      console.log(
        `Meta Cloud API: OK (número=${phoneData.display_phone_number || "n/d"}, calidad=${phoneData.quality_rating || "n/d"}, límite=${limitData.whatsapp_business_manager_messaging_limit || "n/d"}, plantillas=${tplData.data?.length ?? 0})`
      );
    } catch (err) {
      hasFailures = true;
      console.error("Meta Cloud API: ERROR -", err instanceof Error ? err.message : String(err));
    }
  }

  if (hasFailures) {
    process.exit(1);
  }
}

runSmoke();
