import type { Rect } from "./geometry";
import type { Selection } from "./selection";
import type { Vector } from "./vector";

export type Blend = GlobalCompositeOperation;

export const BLEND_MODES: [Blend, string][] = [
  ["source-over", "Normal"],
  ["multiply", "Multiply"],
  ["screen", "Screen"],
  ["overlay", "Overlay"],
  ["darken", "Darken"],
  ["lighten", "Lighten"],
  ["color-dodge", "Color dodge"],
  ["color-burn", "Color burn"],
  ["hard-light", "Hard light"],
  ["soft-light", "Soft light"],
  ["difference", "Difference"],
  ["exclusion", "Exclusion"],
  ["hue", "Hue"],
  ["saturation", "Saturation"],
  ["color", "Color"],
  ["luminosity", "Luminosity"],
];

export interface Layer {
  id: number;
  name: string;
  canvas: HTMLCanvasElement;
  mask: HTMLCanvasElement | null;
  x: number;
  y: number;
  opacity: number;
  visible: boolean;
  blend: Blend;
  vector: Vector | null;
}

export interface Doc {
  name: string;
  width: number;
  height: number;
  layers: Layer[];
  activeId: number;
  selection: Selection | null;
  savedSelection: SavedSelection | null;
  background: string | null;
}

export interface SavedSelection {
  runs: Uint32Array;
  width: number;
  height: number;
}

export interface Frame {
  width: number;
  height: number;
  offsets: { id: number; x: number; y: number }[];
}

let nextLayerId = 1;

export function createCanvas(width: number, height: number) {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  return c;
}

export function context(canvas: HTMLCanvasElement) {
  return canvas.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D;
}

export function newLayer(name: string, canvas: HTMLCanvasElement, x = 0, y = 0): Layer {
  return { id: nextLayerId++, name, canvas, mask: null, x, y, opacity: 1, visible: true, blend: "source-over", vector: null };
}

export function cloneCanvas(source: HTMLCanvasElement) {
  const out = createCanvas(source.width, source.height);
  context(out).drawImage(source, 0, 0);
  return out;
}

export function createDoc(name: string, width: number, height: number, layer: Layer): Doc {
  return { name, width, height, layers: [layer], activeId: layer.id, selection: null, savedSelection: null, background: null };
}

export function activeLayer(doc: Doc) {
  return doc.layers.find((l) => l.id === doc.activeId) ?? null;
}

export function frameOf(doc: Doc): Frame {
  return { width: doc.width, height: doc.height, offsets: doc.layers.map((l) => ({ id: l.id, x: l.x, y: l.y })) };
}

export function croppedFrame(doc: Doc, r: Rect): Frame {
  return { width: r.w, height: r.h, offsets: doc.layers.map((l) => ({ id: l.id, x: l.x - r.x, y: l.y - r.y })) };
}

export function restoreFrame(doc: Doc, f: Frame) {
  doc.width = f.width;
  doc.height = f.height;
  for (const o of f.offsets) {
    const l = doc.layers.find((l) => l.id === o.id);
    if (l) {
      l.x = o.x;
      l.y = o.y;
    }
  }
}

export function rotateCanvas(source: HTMLCanvasElement, turn: "cw" | "ccw") {
  const out = createCanvas(source.height, source.width);
  const ctx = context(out);
  ctx.save();
  if (turn === "cw") ctx.setTransform(0, 1, -1, 0, source.height, 0);
  else ctx.setTransform(0, -1, 1, 0, 0, source.width);
  ctx.drawImage(source, 0, 0);
  ctx.restore();
  return out;
}

export function flipCanvas(source: HTMLCanvasElement, axis: "h" | "v") {
  const out = createCanvas(source.width, source.height);
  const ctx = context(out);
  ctx.save();
  if (axis === "h") ctx.setTransform(-1, 0, 0, 1, source.width, 0);
  else ctx.setTransform(1, 0, 0, -1, 0, source.height);
  ctx.drawImage(source, 0, 0);
  ctx.restore();
  return out;
}
