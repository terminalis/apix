import { addLayer } from "./commands";
import { compositeLayers, flatten } from "./compose";
import { cloneCanvas, context, newLayer, type Doc, type Layer } from "./doc";
import type { Editor } from "./editor";
import type { Command } from "./history";

function swapLayers(label: string, doc: Doc, after: Layer[], activeId: number, background = doc.background): Command {
  const before = [...doc.layers];
  const beforeActive = doc.activeId;
  const beforeBackground = doc.background;
  return {
    label,
    redo: () => {
      doc.layers = [...after];
      doc.activeId = activeId;
      doc.background = background;
    },
    undo: () => {
      doc.layers = [...before];
      doc.activeId = beforeActive;
      doc.background = beforeBackground;
    },
  };
}

export function duplicate(editor: Editor) {
  const doc = editor.doc;
  const layer = editor.layer;
  if (!doc || !layer) return;
  const copy = newLayer(`${layer.name} copy`, cloneCanvas(layer.canvas), layer.x, layer.y);
  Object.assign(copy, { mask: layer.mask && cloneCanvas(layer.mask), opacity: layer.opacity, blend: layer.blend, visible: layer.visible });
  editor.exec(addLayer("Duplicate layer", doc, copy, doc.layers.indexOf(layer) + 1));
}

function baked(layer: Layer): Layer {
  let canvas = layer.canvas;
  if (layer.mask) {
    canvas = cloneCanvas(layer.canvas);
    const ctx = context(canvas);
    ctx.globalCompositeOperation = "destination-in";
    ctx.drawImage(layer.mask, 0, 0);
  }
  return { ...layer, canvas, mask: null, opacity: 1, blend: "source-over" };
}

export function canMergeDown(editor: Editor) {
  const doc = editor.doc;
  const layer = editor.layer;
  return !!doc && !!layer && doc.layers.indexOf(layer) > 0;
}

export function mergeDown(editor: Editor) {
  const doc = editor.doc;
  const upper = editor.layer;
  if (!doc || !upper || !canMergeDown(editor)) return;
  const i = doc.layers.indexOf(upper);
  const lower = doc.layers[i - 1];
  if (!upper.visible || !lower.visible) {
    editor.notify("Both layers must be visible to merge.");
    return;
  }
  const comp = compositeLayers([baked(lower), upper])!;
  const merged = newLayer(lower.name, comp.canvas, comp.x, comp.y);
  Object.assign(merged, { opacity: lower.opacity, blend: lower.blend });
  const after = doc.layers.filter((l) => l !== upper).map((l) => (l === lower ? merged : l));
  editor.maskTarget = false;
  editor.exec(swapLayers("Merge down", doc, after, merged.id));
}

export function mergeVisible(editor: Editor) {
  const doc = editor.doc;
  if (!doc) return;
  const visible = doc.layers.filter((l) => l.visible);
  if (visible.length < 2) {
    editor.notify("Merge visible needs at least two visible layers.");
    return;
  }
  const comp = compositeLayers(visible)!;
  const merged = newLayer(visible[0].name, comp.canvas, comp.x, comp.y);
  const after = doc.layers.filter((l) => !l.visible || l === visible[0]).map((l) => (l === visible[0] ? merged : l));
  editor.maskTarget = false;
  editor.exec(swapLayers("Merge visible", doc, after, merged.id));
}

export function flattenImage(editor: Editor) {
  const doc = editor.doc;
  if (!doc) return;
  const layer = newLayer("Background", flatten(doc, null));
  editor.maskTarget = false;
  editor.exec(swapLayers("Flatten image", doc, [layer], layer.id, null));
}
