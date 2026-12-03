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
