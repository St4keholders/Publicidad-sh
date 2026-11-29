/**
 * @vitest-environment node
 */
import { describe, it, expect, afterAll } from "vitest";
import { createAdminClient } from "@/lib/supabase/server";

const createdContactIds: string[] = [];

afterAll(async () => {
  if (createdContactIds.length > 0) {
    const admin = createAdminClient();
    await admin.from("contacts").delete().in("id", createdContactIds);
  }
});

describe("Fase 06 · Realtime de mensajes desde Node", () => {
  it("un mensaje insertado desde Node llega por Realtime a la suscripción del cliente", async () => {
    const supabase = createAdminClient();
    const phone = `TEST-F06-RT-${Date.now()}`;
    const { data: contact } = await supabase
      .from("contacts")
      .insert({ wa_id: phone, phone, first_name: "Realtime Test" })
      .select("id")
      .single();
    createdContactIds.push(contact!.id);

    const { data: conv } = await supabase
      .from("conversations")
      .insert({ contact_id: contact!.id })
      .select("id")
      .single();

    const uniqueBody = `Mensaje realtime ${Date.now()}`;

    const receivedPayload = await new Promise<{ body?: string; conversation_id?: string }>(
      (resolve, reject) => {
        let settled = false;
        let retryTimer: ReturnType<typeof setTimeout> | null = null;

        const cleanup = () => {
          clearTimeout(timeout);
          if (retryTimer) clearTimeout(retryTimer);
          void supabase.removeChannel(channel);
        };

        const insertMessage = async () => {
          if (settled) return;
          await supabase.from("messages").insert({
            conversation_id: conv!.id,
            direction: "in",
            sender: "contact",
            type: "text",
            body: uniqueBody,
            status: "delivered",
          });
        };

        const timeout = setTimeout(() => {
          settled = true;
          cleanup();
          reject(new Error("Realtime event timed out after 20s"));
        }, 20000);

        const channel = supabase
          .channel(`test-rt-${Date.now()}`)
          .on(
            "postgres_changes",
            {
              event: "INSERT",
              schema: "public",
              table: "messages",
            },
            (payload) => {
              const row = payload.new as { body?: string; conversation_id?: string };
              if (row.conversation_id !== conv!.id) return;
              settled = true;
              cleanup();
              resolve(row);
            }
          )
          .subscribe(async (status) => {
            if (status === "SUBSCRIBED") {
              await new Promise((r) => setTimeout(r, 800));
              await insertMessage();
              // Reintento único si Realtime aún estaba completando el handshake WAL bajo carga
              retryTimer = setTimeout(() => {
                void insertMessage();
              }, 5000);
            } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
              settled = true;
              cleanup();
              reject(new Error(`Realtime channel status: ${status}`));
            }
          });
      }
    );

    expect(receivedPayload.conversation_id).toBe(conv!.id);
    expect(receivedPayload.body).toBe(uniqueBody);
  }, 25000);
});
