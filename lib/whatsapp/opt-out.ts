import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

const OPT_OUT_EXACT_PHRASES = [
  "no me interesa",
  "no mas",
  "stop",
  "baja",
  "no me escriban",
  "eliminar mis datos",
  "dar de baja",
  "cancelar suscripcion",
  "no contactar",
];

function normalizeText(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[¡!¿?.,;:()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Detecta si un mensaje de texto o botón pulsado constituye solicitud de baja (§6.6).
 */
export function isOptOutMessage(text: string | null | undefined): boolean {
  if (!text) return false;
  const normalized = normalizeText(text);
  if (!normalized) return false;

  for (const phrase of OPT_OUT_EXACT_PHRASES) {
    if (normalized === phrase) return true;
    // Coincidencia de frase completa delimitada por bordes de palabra
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`);
    if (regex.test(normalized)) return true;
  }

  return false;
}

export const OPT_OUT_CONFIRMATION_MESSAGE =
  "Entendido. Hemos registrado tu solicitud y no volveremos a enviarte mensajes promocionales desde este número. ¡Que tengas un buen día!";

/**
 * Registra baja global del contacto en las tres marcas (Mirentaya, 11DIEZ y LECTA).
 */
export async function registerGlobalOptOut(
  supabase: SupabaseClient<Database>,
  contactId: string,
  reason: string,
  options?: { campaignId?: string | null; buttonClicked?: string | null }
): Promise<void> {
  const now = new Date().toISOString();

  await supabase
    .from("contacts")
    .update({
      consent_status: "opted_out",
      opted_out_at: now,
      opt_out_reason: reason,
      lead_status: "no_contactar",
      updated_at: now,
    })
    .eq("id", contactId);

  // Cancelar destinatarios pendientes en campañas de cualquiera de las 3 marcas
  await supabase
    .from("campaign_recipients")
    .update({
      status: "excluded",
      exclusion_reason: "opted_out",
      lead_status: "no_contactar",
      updated_at: now,
    })
    .eq("contact_id", contactId)
    .eq("status", "queued");

  // Si responde a una campaña específica, actualizar su registro en esa campaña
  if (options?.campaignId) {
    await supabase
      .from("campaign_recipients")
      .update({
        status: "replied",
        replied_at: now,
        button_clicked: options.buttonClicked ?? undefined,
        lead_status: "no_contactar",
        updated_at: now,
      })
      .eq("campaign_id", options.campaignId)
      .eq("contact_id", contactId);
  } else {
    // Marcar último destinatario activo como no_contactar
    await supabase
      .from("campaign_recipients")
      .update({
        lead_status: "no_contactar",
        updated_at: now,
      })
      .eq("contact_id", contactId)
      .in("status", ["sent", "delivered", "read", "replied"]);
  }
}
