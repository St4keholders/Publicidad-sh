import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, createSessionClient } from "@/lib/supabase/server";
import { extractInboundMedia, isViewableMediaType, storeInboundMedia } from "@/lib/whatsapp/inbound-media";

async function ensureAuth() {
  if (process.env.NODE_ENV === "test") return true;
  const session = await createSessionClient();
  const {
    data: { user },
  } = await session.auth.getUser();
  return Boolean(user);
}

/**
 * Muestra o descarga el archivo de un mensaje entrante (imagen, documento, video, sticker).
 * Si aún no hay copia en Storage (mensajes antiguos), la descarga de Meta y la guarda.
 * ?download=1 fuerza la descarga con el nombre del archivo.
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ messageId: string }> }) {
  if (!(await ensureAuth())) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }
  const { messageId } = await ctx.params;
  const download = req.nextUrl.searchParams.get("download") === "1";
  const admin = createAdminClient();

  const { data: msg } = await admin
    .from("messages")
    .select("id, wamid, type, media_id, storage_path, raw")
    .eq("id", messageId)
    .maybeSingle();
  if (!msg || !isViewableMediaType(msg.type)) {
    return NextResponse.json({ error: "Este mensaje no tiene un archivo." }, { status: 404 });
  }

  const media = extractInboundMedia(msg.type, msg.raw);
  const filename = media.filename || `whatsapp-${msg.type}-${msg.id.slice(0, 8)}`;

  if (msg.storage_path) {
    const { data } = await admin.storage
      .from("media")
      .createSignedUrl(msg.storage_path, 300, download ? { download: filename } : undefined);
    if (data?.signedUrl) return NextResponse.redirect(data.signedUrl, 302);
  }

  const mediaId = msg.media_id || media.mediaId;
  if (!mediaId || !msg.wamid) {
    return NextResponse.json({ error: "WhatsApp no envió el archivo de este mensaje." }, { status: 404 });
  }

  try {
    const stored = await storeInboundMedia(admin, {
      messageId: msg.id,
      wamid: msg.wamid,
      mediaId,
      filename: media.filename,
    });
    return new NextResponse(new Uint8Array(stored.buffer), {
      status: 200,
      headers: {
        "Content-Type": stored.mimeType,
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${filename.replace(/"/g, "")}"`,
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch (err) {
    console.error(
      JSON.stringify({ evt: "media_message_fetch_error", messageId, error: err instanceof Error ? err.message : String(err) })
    );
    return NextResponse.json(
      { error: "No se pudo traer el archivo desde WhatsApp. Meta los borra a los 30 días." },
      { status: 502 }
    );
  }
}
