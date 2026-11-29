import { Suspense } from "react";
import { connection } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import {
  MemoryWorkspace,
  type BrandRecord,
  type ContactFieldOption,
  type MemoryRecord,
} from "@/components/dashboard/memoria/MemoryWorkspace";
import type { KnowledgeItemRecord } from "@/components/dashboard/memoria/KnowledgeSection";
import type { SimulatorCampaignOption } from "@/components/dashboard/memoria/MemorySimulator";
import type { BrandKey } from "@/components/ui/BrandBadge";

async function MemoriaDataLoader() {
  await connection();
  const supabase = createAdminClient();

  const [brandsRes, memoriesRes, knowledgeRes, fieldsRes, campaignsRes] = await Promise.all([
    supabase.from("brands").select("id, key, name").order("name"),
    supabase
      .from("agent_memories")
      .select("id, brand_id, scope, version, status, data, created_by, created_at, published_at")
      .order("version", { ascending: false }),
    supabase
      .from("knowledge_items")
      .select("id, brand_id, kind, title, content, metadata, active, position, updated_at")
      .order("position", { ascending: true }),
    supabase.from("contact_fields").select("key, label, type").order("label"),
    supabase
      .from("campaigns")
      .select("id, name, brand_id, button_actions")
      .order("created_at", { ascending: false })
      .limit(30),
  ]);

  // Orden fijo §1: Mirentaya · 11DIEZ · LECTA
  const order: BrandKey[] = ["mirentaya", "11diez", "lecta"];
  const brands: BrandRecord[] = ((brandsRes.data || []) as BrandRecord[]).sort(
    (a, b) => order.indexOf(a.key) - order.indexOf(b.key)
  );

  const memories: MemoryRecord[] = (memoriesRes.data || []).map((m) => ({
    id: m.id,
    brand_id: m.brand_id,
    scope: m.scope as "general" | "brand",
    version: m.version,
    status: m.status,
    data: m.data,
    created_by: m.created_by,
    created_at: m.created_at,
    published_at: m.published_at,
  }));

  const knowledge: KnowledgeItemRecord[] = (knowledgeRes.data || []).map((k) => ({
    id: k.id,
    brand_id: k.brand_id,
    kind: k.kind as KnowledgeItemRecord["kind"],
    title: k.title,
    content: k.content,
    metadata: (k.metadata as Record<string, unknown> | null) || null,
    active: k.active,
    position: k.position,
    updated_at: k.updated_at,
  }));

  const contactFields: ContactFieldOption[] = (fieldsRes.data || []).map((f) => ({
    key: f.key,
    label: f.label,
    type: f.type,
  }));

  const campaigns: SimulatorCampaignOption[] = (campaignsRes.data || []).map((c) => ({
    id: c.id,
    name: c.name,
    brand_id: c.brand_id,
    buttons: Object.keys((c.button_actions as Record<string, string> | null) || {}),
  }));

  return (
    <MemoryWorkspace
      brands={brands}
      initialMemories={memories}
      initialKnowledge={knowledge}
      contactFields={contactFields}
      campaigns={campaigns}
    />
  );
}

export default function MemoriaPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 text-[13px] text-[#525252]">Cargando Memoria del agente...</div>
      }
    >
      <MemoriaDataLoader />
    </Suspense>
  );
}
