import { describe, expect, it } from "vitest";
import { blendOf, compositeOp, parseStack, stackXml, type OraImage } from "./ora";
import { imagePdf } from "./pdf";
import { crc32, unzip, zip } from "./zip";

describe("zip", () => {
  it("computes the standard CRC-32", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });

  it("round-trips stored entries with UTF-8 names, mimetype first and uncompressed", async () => {
    const enc = new TextEncoder();
    const bytes = zip([
      { name: "mimetype", data: enc.encode("image/openraster") },
      { name: "data/läyer.png", data: new Uint8Array([1, 2, 3]) },
    ]);
    expect(new TextDecoder().decode(bytes.subarray(30, 38))).toBe("mimetype");
    expect(new TextDecoder().decode(bytes.subarray(38, 54))).toBe("image/openraster");
    const files = await unzip(bytes);
    expect([...files.keys()]).toEqual(["mimetype", "data/läyer.png"]);
    expect([...files.get("data/läyer.png")!]).toEqual([1, 2, 3]);
  });

  it("reads deflated entries", async () => {
    const raw = new TextEncoder().encode("hello hello hello hello");
    const deflated = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
    const bytes = zip([{ name: "a.txt", data: deflated }]);
    const view = new DataView(bytes.buffer);
    const central = view.getUint32(bytes.length - 6, true);
    view.setUint16(8, 8, true);
    view.setUint16(central + 10, 8, true);
    view.setUint32(central + 24, raw.length, true);
    expect(new TextDecoder().decode((await unzip(bytes)).get("a.txt"))).toBe("hello hello hello hello");
  });
});

describe("OpenRaster stack", () => {
  const image: OraImage = {
    width: 640,
    height: 480,
    background: "#ffffff",
    layers: [
      { name: "Background", src: "data/layer1.png", x: 0, y: 0, opacity: 1, visible: true, blend: "source-over", mask: null, vector: null },
      { name: "Cut <out> & \"kept\"", src: "data/layer2.png", x: -12, y: 30, opacity: 0.5, visible: false, blend: "multiply", mask: "data/layer2-mask.png", vector: null },
      { name: "Title", src: "data/layer3.png", x: 5, y: 6, opacity: 1, visible: true, blend: "exclusion", mask: null, vector: "data/layer3.json" },
    ],
  };

  it("writes the top layer first and a mask as an isolated dst-in stack", () => {
    const xml = stackXml(image);
    expect(xml).toContain('<image version="0.0.6" w="640" h="480"');
    expect(xml.indexOf("Title")).toBeLessThan(xml.indexOf("Background"));
    expect(xml).toMatch(/<stack name="Cut &lt;out&gt; &amp; &quot;kept&quot;" opacity="0.5" visibility="hidden" composite-op="svg:multiply" isolation="isolate">\s*<layer name="Mask" src="data\/layer2-mask.png" x="-12" y="30" composite-op="svg:dst-in"\/>/);
  });

  it("round-trips through stack.xml", () => {
    expect(parseStack(stackXml(image))).toEqual(image);
  });

  it("opens other applications' nested stacks as their layers", () => {
    const xml = `<?xml version='1.0' encoding='UTF-8'?>
<image version="0.0.3" w="300" h="177">
  <stack>
    <!-- a group -->
    <stack name="Group" opacity="0.5" visibility="hidden">
      <layer name="A &#x263A;" src="data/a.png" x="15" y="5" opacity="0.5"/>
    </stack>
    <layer name="B" src='data/b.png' composite-op="svg:plus"></layer>
  </stack>
</image>`;
    const parsed = parseStack(xml);
    expect(parsed.width).toBe(300);
    expect(parsed.background).toBeNull();
    expect(parsed.layers.map((l) => [l.name, l.src, l.x, l.y, l.opacity, l.visible, l.blend])).toEqual([
      ["B", "data/b.png", 0, 0, 1, true, "source-over"],
      ["A ☺", "data/a.png", 15, 5, 0.25, false, "source-over"],
    ]);
  });

  it("maps blend modes to composite-op names", () => {
    expect(compositeOp("source-over")).toBe("svg:src-over");
    expect(compositeOp("color-dodge")).toBe("svg:color-dodge");
    expect(blendOf("svg:luminosity")).toBe("luminosity");
    expect(blendOf(undefined)).toBe("source-over");
  });

  it("refuses a stack without an image size", () => {
    expect(() => parseStack("<image><stack/></image>")).toThrow();
  });
});

describe("PDF", () => {
  it("writes a cross-reference table that points at each object", () => {
    const bytes = imagePdf(2, 1, new Uint8Array([9, 9, 9]));
    const text = new TextDecoder("latin1").decode(bytes);
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text).toContain("/MediaBox [0 0 2 1]");
    const startxref = +text.match(/startxref\n(\d+)/)![1];
    expect(text.slice(startxref, startxref + 4)).toBe("xref");
    const offsets = [...text.matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => +m[1]);
    expect(offsets).toHaveLength(5);
    offsets.forEach((o, i) => expect(text.slice(o).startsWith(`${i + 1} 0 obj`)).toBe(true));
  });
});
