"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient, createSessionClient } from "@/lib/supabase/server";
import {
  brandMemorySchema,
  generalMemorySchema,
  type BrandKey,
  type BrandMemoryData,
  type GeneralMemoryData,
} from "@/lib/agent/memory-types";
import { runAgentSimulation, type SimulationMessage } from "@/lib/agent/runner";
import { extractTextFromUrl } from "@/lib/knowledge/extract";
import type { Json } from "@/lib/database.types";

async function getCurrentUserEmail(): Promise<string> {
  try {
    const session = await createSessionClient();
    const {
      data: { user },
    } = await session.auth.getUser();
    return user?.email || "sistema";
  } catch {
    return "sistema";
  }
}

export async function saveMemoryDraftAction(params: {
  scope: "general" | "brand";
  brandId: string | null;
  data: BrandMemoryData | GeneralMemoryData;
}) {
  const admin = createAdminClient();
  const actor = await getCurrentUserEmail();

  const validated =
    params.scope === "general"
      ? generalMemorySchema.parse(params.data)
      : brandMemorySchema.parse(params.data);

  // Buscar borrador existente
  let draftQuery = admin
    .from("agent_memories")
    .select("id, version")
    .eq("scope", params.scope)
    .eq("status", "draft");

  if (params.scope === "brand" && params.brandId) {
    draftQuery = draftQuery.eq("brand_id", params.brandId);
  } else {
    draftQuery = draftQuery.is("brand_id", null);
  }

  const { data: existingDraft } = await draftQuery.order("version", { ascending: false }).limit(1).maybeSingle();

  if (existingDraft) {
    const { data, error } = await admin
      .from("agent_memories")
      .update({
        data: validated as unknown as Json,
        created_by: actor,
      })
      .eq("id", existingDraft.id)
      .select("id, version, status, created_at, published_at, created_by")
      .single();

    if (error) throw new Error(error.message);
    revalidatePath("/dashboard/memoria");
    return { ok: true, memory: data };
  }

  // Obtener siguiente número de versión
  let maxQuery = admin
    .from("agent_memories")
    .select("version")
    .eq("scope", params.scope);
  if (params.scope === "brand" && params.brandId) {
    maxQuery = maxQuery.eq("brand_id", params.brandId);
  } else {
    maxQuery = maxQuery.is("brand_id", null);
  }
  const { data: latest } = await maxQuery.order("version", { ascending: false }).limit(1).maybeSingle();
  const nextVersion = (latest?.version ?? 0) + 1;

  const { data, error } = await admin
    .from("agent_memories")
    .insert({
      brand_id: params.scope === "brand" ? params.brandId : null,
      scope: params.scope,
      version: nextVersion,
      status: "draft",
      data: validated as unknown as Json,
      created_by: actor,
    })
    .select("id, version, status, created_at, published_at, created_by")
    .single();

  if (error) throw new Error(error.message);
  revalidatePath("/dashboard/memoria");
  return { ok: true, memory: data };
}

export async function publishMemoryAction(params: {
  scope: "general" | "brand";
  brandId: string | null;
  data: BrandMemoryData | GeneralMemoryData;
}) {
  const admin = createAdminClient();
  const actor = await getCurrentUserEmail();

  const validated =
    params.scope === "general"
      ? generalMemorySchema.parse(params.data)
      : brandMemorySchema.parse(params.data);

  // 1. Archivar versión publicada previa
  let archiveQuery = admin
    .from("agent_memories")
    .update({ status: "archived" })
    .eq("scope", params.scope)
    .eq("status", "published");

  if (params.scope === "brand" && params.brandId) {
    archiveQuery = archiveQuery.eq("brand_id", params.brandId);
  } else {
    archiveQuery = archiveQuery.is("brand_id", null);
  }
  await archiveQuery;

  // 2. Archivar borradores anteriores
  let archiveDrafts = admin
    .from("agent_memories")
    .update({ status: "archived" })
    .eq("scope", params.scope)
    .eq("status", "draft");
  if (params.scope === "brand" && params.brandId) {
    archiveDrafts = archiveDrafts.eq("brand_id", params.brandId);
  } else {
    archiveDrafts = archiveDrafts.is("brand_id", null);
  }
  await archiveDrafts;

  // 3. Calcular siguiente versión e insertar publicada
  let maxQuery = admin.from("agent_memories").select("version").eq("scope", params.scope);
  if (params.scope === "brand" && params.brandId) {
    maxQuery = maxQuery.eq("brand_id", params.brandId);
  } else {
    maxQuery = maxQuery.is("brand_id", null);
  }
  const { data: latest } = await maxQuery.order("version", { ascending: false }).limit(1).maybeSingle();
  const nextVersion = (latest?.version ?? 0) + 1;

  const { data: published, error } = await admin
    .from("agent_memories")
    .insert({
      brand_id: params.scope === "brand" ? params.brandId : null,
      scope: params.scope,
      version: nextVersion,
      status: "published",
      data: validated as unknown as Json,
      created_by: actor,
      published_at: new Date().toISOString(),
    })
    .select("id, version, status, created_at, published_at, created_by")
    .single();

  if (error) throw new Error(error.message);
  revalidatePath("/dashboard/memoria");
  return { ok: true, memory: published };
}

export async function restoreMemoryVersionAction(versionId: string) {
  const admin = createAdminClient();
  const { data: source, error } = await admin
    .from("agent_memories")
    .select("brand_id, scope, data")
    .eq("id", versionId)
    .single();

  if (error || !source) {
    throw new Error("Versión no encontrada");
  }

  return saveMemoryDraftAction({
    scope: source.scope as "general" | "brand",
    brandId: source.brand_id,
    data: source.data as unknown as BrandMemoryData | GeneralMemoryData,
  });
}

export async function upsertKnowledgeItemAction(params: {
  id?: string;
  brandId: string;
  kind: "servicio" | "faq" | "objecion" | "documento" | "enlace";
  title: string;
  content: string;
  metadata?: Record<string, unknown>;
  active?: boolean;
}) {
  const admin = createAdminClient();
  const now = new Date().toISOString();

  if (params.id) {
    const { data, error } = await admin
      .from("knowledge_items")
      .update({
        title: params.title.trim(),
        content: params.content.trim(),
        metadata: (params.metadata || {}) as Json,
        active: params.active ?? true,
        updated_at: now,
      })
      .eq("id", params.id)
      .select("id, brand_id, kind, title, content, metadata, active, position, updated_at")
      .single();
    if (error) throw new Error(error.message);
    revalidatePath("/dashboard/memoria");
    return { ok: true, item: data };
  }

  const { data: lastItem } = await admin
    .from("knowledge_items")
    .select("position")
    .eq("brand_id", params.brandId)
    .eq("kind", params.kind)
    .order("position", { ascending: false })
    .limit(1);

  const nextPos = (lastItem?.[0]?.position ?? -1) + 1;

  const { data, error } = await admin
    .from("knowledge_items")
    .insert({
      brand_id: params.brandId,
      kind: params.kind,
      title: params.title.trim(),
      content: params.content.trim(),
      metadata: (params.metadata || {}) as Json,
      active: params.active ?? true,
      position: nextPos,
      updated_at: now,
    })
    .select("id, brand_id, kind, title, content, metadata, active, position, updated_at")
    .single();

  if (error) throw new Error(error.message);
  revalidatePath("/dashboard/memoria");
  return { ok: true, item: data };
}

export async function deleteKnowledgeItemAction(id: string) {
  const admin = createAdminClient();
  const { error } = await admin.from("knowledge_items").delete().eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/dashboard/memoria");
  return { ok: true };
}

export async function toggleKnowledgeItemAction(id: string, active: boolean) {
  const admin = createAdminClient();
  const { error } = await admin
    .from("knowledge_items")
    .update({ active, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/dashboard/memoria");
  return { ok: true };
}

export async function reorderKnowledgeItemsAction(orderedIds: string[]) {
  const admin = createAdminClient();
  await Promise.all(
    orderedIds.map((id, index) =>
      admin.from("knowledge_items").update({ position: index }).eq("id", id)
    )
  );
  revalidatePath("/dashboard/memoria");
  return { ok: true };
}

export async function importKnowledgeUrlAction(params: {
  brandId: string;
  url: string;
  existingId?: string;
}) {
  const extracted = await extractTextFromUrl(params.url);
  return upsertKnowledgeItemAction({
    id: params.existingId,
    brandId: params.brandId,
    kind: "enlace",
    title: extracted.title || params.url,
    content: extracted.text,
    metadata: {
      url: params.url.trim(),
      fetched_at: new Date().toISOString(),
      chars: extracted.text.length,
    },
    active: true,
  });
}

export async function simulateMemoryTurnAction(params: {
  brandId: string;
  brandKey: BrandKey;
  brandName: string;
  brandMemory: BrandMemoryData;
  generalMemory: GeneralMemoryData;
  simMessages: SimulationMessage[];
  campaignName?: string | null;
  buttonClicked?: string | null;
  contactName?: string | null;
}) {
  const admin = createAdminClient();
  const { data: knowledgeRows } = await admin
    .from("knowledge_items")
    .select("kind, title, content, metadata, active")
    .eq("brand_id", params.brandId)
    .eq("active", true)
    .order("position", { ascending: true });

  return runAgentSimulation({
    brandId: params.brandId,
    brandKey: params.brandKey,
    brandName: params.brandName,
    brandMemory: params.brandMemory,
    generalMemory: params.generalMemory,
    knowledgeItems: (knowledgeRows || []).map((k) => ({
      kind: k.kind,
      title: k.title,
      content: k.content,
      metadata: (k.metadata as Record<string, unknown> | null) || null,
      active: k.active,
    })),
    simMessages: params.simMessages,
    campaignName: params.campaignName,
    buttonClicked: params.buttonClicked,
    contactName: params.contactName,
  });
}
