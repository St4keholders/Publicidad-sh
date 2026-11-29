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
        const timeout = setTimeout(() => {
          void supabase.removeChannel(channel);
          reject(new Error("Realtime event timed out after 15s"));
        }, 15000);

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
              clearTimeout(timeout);
              void supabase.removeChannel(channel);
              resolve(row);
            }
          )
          .subscribe(async (status) => {
            if (status === "SUBSCRIBED") {
              await new Promise((r) => setTimeout(r, 200));
              await supabase.from("messages").insert({
                conversation_id: conv!.id,
                direction: "in",
                sender: "contact",
                type: "text",
                body: uniqueBody,
                status: "delivered",
              });
            } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
              clearTimeout(timeout);
              void supabase.removeChannel(channel);
              reject(new Error(`Realtime channel status: ${status}`));
            }
          });
      }
    );

    expect(receivedPayload.conversation_id).toBe(conv!.id);
    expect(receivedPayload.body).toBe(uniqueBody);
  });
});
