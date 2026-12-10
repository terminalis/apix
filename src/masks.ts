import { addLayer, placementOf, replaceCanvas } from "./commands";
import { cloneCanvas, context, createCanvas, newLayer, type Layer } from "./doc";
import type { Editor } from "./editor";
import { hexToRgb, luma } from "./ops/img";
import { cropMask, maskCanvas, maskFromCanvas } from "./selection";

export function paintMask(ctx: CanvasRenderingContext2D, coverage: CanvasImageSource, alpha: number, value: number) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.globalCompositeOperation = "destination-out";
  ctx.drawImage(coverage, 0, 0);
  ctx.globalAlpha = alpha * value;
  ctx.globalCompositeOperation = "lighter";
  ctx.drawImage(coverage, 0, 0);
  ctx.restore();
}

export const maskValue = (color: string) => {
  const [r, g, b] = hexToRgb(color);
  return luma(r, g, b) / 255;
};

export function opaqueCanvas(w: number, h: number) {
  const c = createCanvas(w, h);
  const ctx = context(c);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);
  return c;
}

function selectionAsMask(editor: Editor, layer: Layer) {
  const doc = editor.doc!;
  if (!doc.selection) return null;
  const { width: w, height: h } = layer.canvas;
  return maskCanvas(cropMask(doc.selection.mask, doc.width, doc.height, layer.x, layer.y, w, h), w, h);
}

function setMask(editor: Editor, label: string, layer: Layer, mask: HTMLCanvasElement | null, canvas = layer.canvas) {
  editor.exec(replaceCanvas(label, layer, placementOf(layer), { ...placementOf(layer), canvas, mask }));
}

export function addMask(editor: Editor) {
  const layer = editor.pixelLayer("A mask");
  if (!layer || layer.mask) return;
  setMask(editor, "Add mask", layer, selectionAsMask(editor, layer) ?? opaqueCanvas(layer.canvas.width, layer.canvas.height));
  editor.maskTarget = true;
  editor.changed();
}

export function selectionToMask(editor: Editor) {
  const layer = editor.pixelLayer("A mask");
  const mask = layer && selectionAsMask(editor, layer);
  if (!layer || !mask) return;
  setMask(editor, "Convert to mask", layer, mask);
  editor.maskTarget = true;
  editor.changed();
}

export function applyMask(editor: Editor) {
  const layer = editor.layer;
  if (!layer?.mask) return;
  const baked = cloneCanvas(layer.canvas);
  const ctx = context(baked);
  ctx.globalCompositeOperation = "destination-in";
  ctx.drawImage(layer.mask, 0, 0);
  ctx.globalCompositeOperation = "source-over";
  editor.maskTarget = false;
  setMask(editor, "Apply mask", layer, null, baked);
}

export function removeMask(editor: Editor) {
  const layer = editor.layer;
  if (!layer?.mask) return;
  editor.maskTarget = false;
  setMask(editor, "Remove mask", layer, null);
}

export function invertLayerMask(editor: Editor) {
  const layer = editor.layer;
  if (!layer?.mask) return;
  const inverted = opaqueCanvas(layer.mask.width, layer.mask.height);
  const ctx = context(inverted);
  ctx.globalCompositeOperation = "destination-out";
  ctx.drawImage(layer.mask, 0, 0);
  ctx.globalCompositeOperation = "source-over";
  setMask(editor, "Invert mask", layer, inverted);
}

export function extractMask(editor: Editor) {
  const doc = editor.doc;
  const layer = editor.layer;
  if (!doc || !layer?.mask) return;
  const { width: w, height: h } = layer.mask;
  const white = cloneCanvas(layer.mask);
  const wc = context(white);
  wc.globalCompositeOperation = "source-in";
  wc.fillStyle = "#fff";
  wc.fillRect(0, 0, w, h);
  const out = opaqueCanvas(w, h);
  context(out).drawImage(white, 0, 0);
  const extracted = newLayer(`${layer.name} mask`, out, layer.x, layer.y);
  editor.exec(addLayer("Extract mask", doc, extracted, doc.layers.indexOf(layer) + 1));
}

export function maskToSelection(editor: Editor) {
  const doc = editor.doc;
  const layer = editor.layer;
  if (!doc || !layer?.mask) return;
  const { width: w, height: h } = layer.mask;
  editor.setSelection("Mask to selection", cropMask(maskFromCanvas(layer.mask), w, h, -layer.x, -layer.y, doc.width, doc.height));
}
