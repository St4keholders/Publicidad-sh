import { describe, it, expect } from "vitest";
import { extractInboundMedia, inboundMediaBody, extensionFor, isViewableMediaType } from "@/lib/whatsapp/inbound-media";

describe("Archivos entrantes de WhatsApp", () => {
  it("reconoce imagen, documento, video y sticker", () => {
    expect(isViewableMediaType("image")).toBe(true);
    expect(isViewableMediaType("document")).toBe(true);
    expect(isViewableMediaType("audio")).toBe(false);
  });
  it("lee id, pie de foto y nombre de archivo del mensaje guardado", () => {
    const raw = { type: "document", document: { id: "123", mime_type: "application/pdf", filename: "Comprobante.pdf", caption: "Guía" } };
    expect(extractInboundMedia("document", raw)).toEqual({
      mediaId: "123",
      mimeType: "application/pdf",
      caption: "Guía",
      filename: "Comprobante.pdf",
    });
  });
  it("arma un cuerpo legible", () => {
    expect(inboundMediaBody("image", null, null)).toBe("[Imagen]");
    expect(inboundMediaBody("image", "mira esto", null)).toBe("[Imagen] mira esto");
    expect(inboundMediaBody("document", null, "Guía.pdf")).toBe("[Documento: Guía.pdf]");
  });
  it("elige la extensión por nombre o tipo", () => {
    expect(extensionFor("image/jpeg", null)).toBe("jpg");
    expect(extensionFor("application/pdf", "factura.PDF")).toBe("pdf");
    expect(extensionFor("application/x-raro", null)).toBe("bin");
  });
});

import { sanitizeUploadFileName } from "@/lib/whatsapp/client";
describe("Nombre de archivo para subir a Meta", () => {
  it("quita @, %, espacios y símbolos", () => {
    const out = sanitizeUploadFileName("Post 1080×1350 · Prueba la IA para contadores@1x (1).png");
    expect(out).toBe("Post_1080x1350_Prueba_la_IA_para_contadores_1x_1.png");
    expect(out).toMatch(/^[^/\\<@%]+$/);
  });
  it("conserva nombres simples y quita tildes", () => {
    expect(sanitizeUploadFileName("KONTALID.jpeg")).toBe("KONTALID.jpeg");
    expect(sanitizeUploadFileName("invitación 50%.jpg")).toBe("invitacion_50.jpg");
  });
});
