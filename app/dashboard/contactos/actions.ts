"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/database.types";

export async function createContactFieldAction(params: {
  label: string;
  type: "text" | "number" | "select" | "date";
  options?: string[];
}) {
  const cleanLabel = params.label.trim();
  if (!cleanLabel) throw new Error("El nombre del campo es obligatorio.");

  const key = cleanLabel
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");

  if (!key) throw new Error("No se pudo generar una clave válida para el campo.");

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("contact_fields")
    .upsert(
      {
        key,
        label: cleanLabel,
        type: params.type,
        options: (params.options || []) as Json,
      },
      { onConflict: "key" }
    )
    .select("id, key, label, type, options")
    .single();

  if (error) throw new Error(error.message);
  revalidatePath("/dashboard/contactos");
  revalidatePath("/dashboard/memoria");
  return { ok: true, field: data };
}

export async function mergeContactsAction(primaryId: string, secondaryId: string) {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("merge_contacts", {
    p_primary_contact_id: primaryId,
    p_secondary_contact_id: secondaryId,
  });
  if (error) throw new Error(error.message);
  revalidatePath("/dashboard/contactos");
  return { ok: true, contactId: data };
}
