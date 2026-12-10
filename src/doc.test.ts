import { describe, expect, it } from "vitest";
import { croppedFrame, frameOf, restoreFrame, type Doc, type Layer } from "./doc";

function layer(id: number, x: number, y: number): Layer {
  return { id, name: `L${id}`, canvas: {} as HTMLCanvasElement, mask: null, x, y, opacity: 1, visible: true, blend: "source-over", vector: null };
}

describe("crop frames", () => {
  it("resizes the document and shifts every layer, and restores", () => {
    const doc: Doc = { name: "t", width: 100, height: 80, layers: [layer(1, 0, 0), layer(2, 30, 5)], activeId: 1, selection: null, savedSelection: null, background: null };
    const before = frameOf(doc);
    restoreFrame(doc, croppedFrame(doc, { x: 20, y: 10, w: 40, h: 30 }));
    expect([doc.width, doc.height]).toEqual([40, 30]);
    expect(doc.layers.map((l) => [l.x, l.y])).toEqual([[-20, -10], [10, -5]]);
    restoreFrame(doc, before);
    expect([doc.width, doc.height]).toEqual([100, 80]);
    expect(doc.layers.map((l) => [l.x, l.y])).toEqual([[0, 0], [30, 5]]);
  });

  it("grows the canvas when the crop extends past the document", () => {
    const doc: Doc = { name: "t", width: 10, height: 10, layers: [layer(1, 0, 0)], activeId: 1, selection: null, savedSelection: null, background: null };
    restoreFrame(doc, croppedFrame(doc, { x: -5, y: -5, w: 20, h: 20 }));
    expect([doc.width, doc.height, doc.layers[0].x, doc.layers[0].y]).toEqual([20, 20, 5, 5]);
  });
});
