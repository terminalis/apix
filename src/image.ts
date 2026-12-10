import { changeFrame, changeSelection, compound, placementOf, setBackground } from "./commands";
import { context, createCanvas, croppedFrame, flipCanvas, frameOf, rotateCanvas, type Doc, type Layer } from "./doc";
import type { Editor } from "./editor";
import type { Rect } from "./geometry";
import type { Command } from "./history";
import { cropMask, makeSelection, maskFromCanvas } from "./selection";
import { anchorOffset, flipMask, flipRect, maskBounds, rotateMask, rotateRect, type Axis, type Turn } from "./transform";
import { renderVector, transformVector } from "./vector";

function turnDoc(doc: Doc, turn: Turn) {
  const { width: w, height: h } = doc;
  for (const l of doc.layers) {
    const r = rotateRect({ x: l.x, y: l.y, w: l.canvas.width, h: l.canvas.height }, w, h, turn);
    l.canvas = rotateCanvas(l.canvas, turn);
    if (l.mask) l.mask = rotateCanvas(l.mask, turn);
    if (l.vector) l.vector = transformVector(l.vector, { rotate: turn === "cw" ? 90 : -90 });
    l.x = r.x;
    l.y = r.y;
  }
  if (doc.selection) doc.selection = makeSelection(rotateMask(doc.selection.mask, w, h, turn), h, w);
  doc.width = h;
  doc.height = w;
}

function flipDoc(doc: Doc, axis: Axis) {
  const { width: w, height: h } = doc;
  for (const l of doc.layers) {
    const r = flipRect({ x: l.x, y: l.y, w: l.canvas.width, h: l.canvas.height }, w, h, axis);
    l.canvas = flipCanvas(l.canvas, axis);
    if (l.mask) l.mask = flipCanvas(l.mask, axis);
    if (l.vector) l.vector = transformVector({ ...l.vector, rotation: -l.vector.rotation } as typeof l.vector, { flipX: axis === "h", flipY: axis === "v" });
    l.x = r.x;
    l.y = r.y;
  }
  if (doc.selection) doc.selection = makeSelection(flipMask(doc.selection.mask, w, h, axis), w, h);
}

export function rotateImage(editor: Editor, turn: Turn) {
  const doc = editor.doc;
  if (!doc) return;
  const back: Turn = turn === "cw" ? "ccw" : "cw";
  editor.exec({ label: "Rotate image", redo: () => turnDoc(doc, turn), undo: () => turnDoc(doc, back) });
}

export function flipImage(editor: Editor, axis: Axis) {
  const doc = editor.doc;
  if (!doc) return;
  editor.exec({ label: "Flip image", redo: () => flipDoc(doc, axis), undo: () => flipDoc(doc, axis) });
}

export function resizeImage(editor: Editor, width: number, height: number) {
  const doc = editor.doc;
  if (!doc || (width === doc.width && height === doc.height)) return;
  transformDoc(editor, "Image size", width, height, width / doc.width, height / doc.height, 0, 0);
}

export function transformDoc(
  editor: Editor,
  label: string,
  width: number,
  height: number,
  sx: number,
  sy: number,
  ox: number,
  oy: number,
  pixels: Map<Layer, HTMLCanvasElement> = new Map(),
) {
  const doc = editor.doc;
  if (!doc) return;
  const scale = (c: HTMLCanvasElement) => {
    const out = createCanvas(Math.max(1, Math.round(c.width * sx)), Math.max(1, Math.round(c.height * sy)));
    const ctx = context(out);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(c, 0, 0, out.width, out.height);
    return out;
  };
  const before = doc.layers.map((l) => ({ layer: l, ...placementOf(l), vector: l.vector }));
  const after = before.map(({ layer, canvas, mask, x, y, vector }) => {
    if (!vector) {
      const scaled = pixels.get(layer) ?? scale(canvas);
      return { layer, canvas: scaled, mask: mask && scale(mask), x: Math.round(x * sx + ox), y: Math.round(y * sy + oy), vector };
    }
    const v = transformVector(vector, { sx, sy });
    const out = renderVector(v);
    const cx = (x + canvas.width / 2) * sx + ox;
    const cy = (y + canvas.height / 2) * sy + oy;
    return { layer, canvas: out, mask, x: Math.round(cx - out.width / 2), y: Math.round(cy - out.height / 2), vector: v };
  });
  let selection: Command | null = null;
  if (doc.selection) {
    const moved = createCanvas(width, height);
    const ctx = context(moved);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(doc.selection.canvas, ox, oy, doc.width * sx, doc.height * sy);
    selection = changeSelection(label, doc, doc.selection, makeSelection(maskFromCanvas(moved), width, height), { w: width, h: height });
  }
  const oldSize = { w: doc.width, h: doc.height };
  const layers: Command = {
    label,
    redo: () => {
      for (const { layer, ...p } of after) Object.assign(layer, p);
      doc.width = width;
      doc.height = height;
    },
    undo: () => {
      for (const { layer, ...p } of before) Object.assign(layer, p);
      doc.width = oldSize.w;
      doc.height = oldSize.h;
    },
  };
  editor.exec(selection ? compound(label, [selection, layers]) : layers);
}

export function frameCommand(doc: Doc, label: string, rect: Rect): Command {
  const frame = changeFrame(label, doc, frameOf(doc), croppedFrame(doc, rect));
  if (!doc.selection) return frame;
  const moved = makeSelection(cropMask(doc.selection.mask, doc.width, doc.height, rect.x, rect.y, rect.w, rect.h), rect.w, rect.h);
  return compound(label, [changeSelection(label, doc, doc.selection, moved, { w: rect.w, h: rect.h }), frame]);
}

function reframe(editor: Editor, label: string, rect: Rect) {
  if (editor.doc) editor.exec(frameCommand(editor.doc, label, rect));
}

export function canvasSize(editor: Editor, width: number, height: number, anchor: number) {
  const doc = editor.doc;
  if (!doc || (width === doc.width && height === doc.height)) return;
  const off = anchorOffset(anchor, doc.width, doc.height, width, height);
  reframe(editor, "Canvas size", { x: -off.x, y: -off.y, w: width, h: height });
}

export function cropToSelection(editor: Editor) {
  const doc = editor.doc;
  if (!doc?.selection) return;
  const r = maskBounds(doc.selection.mask, doc.width, doc.height);
  if (!r) return;
  const frame = changeFrame("Crop", doc, frameOf(doc), croppedFrame(doc, r));
  editor.exec(compound("Crop", [changeSelection("Crop", doc, doc.selection, null), frame]));
}

export function trim(editor: Editor) {
  const doc = editor.doc;
  if (!doc) return;
  const alpha = new Uint8Array(doc.width * doc.height);
  for (const l of doc.layers) {
    if (!l.visible) continue;
    const { width: w, height: h } = l.canvas;
    const d = context(l.canvas).getImageData(0, 0, w, h).data;
    const a = new Uint8Array(w * h);
    for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3];
    const placed = cropMask(a, w, h, -l.x, -l.y, doc.width, doc.height);
    for (let i = 0; i < alpha.length; i++) if (placed[i]) alpha[i] = 255;
  }
  const r = maskBounds(alpha, doc.width, doc.height);
  if (!r) editor.notify("The image is fully transparent.");
  else if (r.w === doc.width && r.h === doc.height) editor.notify("There are no transparent edges to trim.");
  else reframe(editor, "Trim", r);
}

export function changeBackground(editor: Editor, color: string | null) {
  const doc = editor.doc;
  if (doc && color !== doc.background) editor.exec(setBackground(doc, doc.background, color));
}
