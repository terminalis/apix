import { changeSelection, compound, moveLayer, pixelEdit, pixelsOf } from "../commands";
import { context, createCanvas, type Layer } from "../doc";
import type { Editor } from "../editor";
import { cropMask, isEmpty, makeSelection, maskCanvas } from "../selection";
import { icons } from "../ui/icons";
import type { Tool, ToolEvent } from "./tool";

interface Lift {
  layer: Layer;
  hole: HTMLCanvasElement;
  piece: HTMLCanvasElement;
  before: ImageData;
}

export function moveTool(editor: Editor): Tool {
  let drag: { layer: Layer; from: { x: number; y: number }; origin: ToolEvent; lift: Lift | null } | null = null;

  function lift(layer: Layer): Lift | null {
    const doc = editor.doc!;
    const { width: w, height: h } = layer.canvas;
    const local = cropMask(doc.selection!.mask, doc.width, doc.height, layer.x, layer.y, w, h);
    if (isEmpty(local)) {
      editor.notify("The selection does not cover the active layer.");
      return null;
    }
    const mask = maskCanvas(local, w, h);
    const piece = createCanvas(w, h);
    const pc = context(piece);
    pc.drawImage(layer.canvas, 0, 0);
    pc.globalCompositeOperation = "destination-in";
    pc.drawImage(mask, 0, 0);
    const hole = createCanvas(w, h);
    const hc = context(hole);
    hc.drawImage(layer.canvas, 0, 0);
    hc.globalCompositeOperation = "destination-out";
    hc.drawImage(mask, 0, 0);
    return { layer, hole, piece, before: context(layer.canvas).getImageData(0, 0, w, h) };
  }

  const offset = (e: ToolEvent) => (drag ? { dx: Math.round(e.x - drag.origin.x), dy: Math.round(e.y - drag.origin.y) } : { dx: 0, dy: 0 });

  return {
    id: "move",
    label: "Move",
    key: "v",
    icon: icons.move,
    cursor: "move",

    down(e) {
      const layer = editor.doc?.selection ? editor.pixelLayer("Moving selected pixels") : editor.layer;
      if (!layer) return;
      const l = editor.doc?.selection ? lift(layer) : null;
      if (editor.doc?.selection && !l) return;
      drag = { layer, from: { x: layer.x, y: layer.y }, origin: e, lift: l };
      if (l) {
        editor.preview = {
          layerId: layer.id,
          space: "layer",
          draw(ctx) {
            const { dx, dy } = editor.selectionOffset;
            ctx.drawImage(l.hole, 0, 0);
            ctx.drawImage(l.piece, dx, dy);
          },
        };
      }
    },

    move(e) {
      if (!drag) return;
      const { dx, dy } = offset(e);
      if (drag.lift) editor.selectionOffset = { dx, dy };
      else {
        drag.layer.x = drag.from.x + dx;
        drag.layer.y = drag.from.y + dy;
      }
      editor.requestRender();
    },

    up(e) {
      if (!drag) return;
      const { layer, from, lift: l } = drag;
      const { dx, dy } = offset(e);
      drag = null;
      editor.preview = null;
      editor.selectionOffset = { dx: 0, dy: 0 };
      if (!l) {
        if (layer.x !== from.x || layer.y !== from.y) editor.record(moveLayer(layer, from, { x: layer.x, y: layer.y }));
        return;
      }
      if (dx === 0 && dy === 0) {
        editor.requestRender();
        return;
      }
      const doc = editor.doc!;
      const { width: w, height: h } = layer.canvas;
      const out = createCanvas(w, h);
      const oc = context(out);
      oc.drawImage(l.hole, 0, 0);
      oc.drawImage(l.piece, dx, dy);
      const after = oc.getImageData(0, 0, w, h);
      const sel = doc.selection!;
      const moved = makeSelection(cropMask(sel.mask, doc.width, doc.height, -dx, -dy, doc.width, doc.height), doc.width, doc.height);
      editor.exec(compound("Move selection", [pixelEdit("Move selection", pixelsOf(layer), { x: 0, y: 0, w, h }, l.before, after), changeSelection("Move selection", doc, sel, moved)]));
    },
  };
}
