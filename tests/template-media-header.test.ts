import { describe, it, expect } from "vitest";
import { buildMediaHeaderComponent } from "@/lib/templates/media-header";

describe("Encabezado multimedia al enviar plantillas", () => {
  it("imagen", () => {
    expect(buildMediaHeaderComponent({ type: "image", storage_path: "x.jpg" }, "https://a/x.jpg")).toEqual({
      type: "header",
      parameters: [{ type: "image", image: { link: "https://a/x.jpg" } }],
    });
  });
  it("documento con nombre de archivo", () => {
    expect(
      buildMediaHeaderComponent({ type: "document", storage_path: "x.pdf", file_name: "Brochure.pdf" }, "https://a/x.pdf")
    ).toEqual({
      type: "header",
      parameters: [{ type: "document", document: { link: "https://a/x.pdf", filename: "Brochure.pdf" } }],
    });
  });
});
