import { context, restoreFrame, type Doc, type Frame, type Layer } from "./doc";
import type { Rect } from "./geometry";
import type { Command } from "./history";
import { decode, encode, makeSelection, type Selection } from "./selection";

export type Surface = () => HTMLCanvasElement;

export const pixelsOf = (layer: Layer): Surface => () => layer.canvas;
export const maskOf = (layer: Layer): Surface => () => layer.mask as HTMLCanvasElement;

export function pixelEdit(label: string, surface: Surface, rect: Rect, before: ImageData, after: ImageData): Command {
  return {
    label,
    undo: () => context(surface()).putImageData(before, rect.x, rect.y),
    redo: () => context(surface()).putImageData(after, rect.x, rect.y),
  };
}

export function addLayer(label: string, doc: Doc, layer: Layer, index: number): Command {
  const prevActive = doc.activeId;
  return {
    label,
    redo: () => {
      doc.layers.splice(index, 0, layer);
      doc.activeId = layer.id;
    },
    undo: () => {
      doc.layers.splice(doc.layers.indexOf(layer), 1);
      doc.activeId = prevActive;
    },
  };
}

export function deleteLayer(doc: Doc, layer: Layer): Command {
  const index = doc.layers.indexOf(layer);
  return {
    label: "Delete layer",
    redo: () => {
      doc.layers.splice(index, 1);
      doc.activeId = doc.layers[Math.min(index, doc.layers.length - 1)].id;
    },
    undo: () => {
      doc.layers.splice(index, 0, layer);
      doc.activeId = layer.id;
    },
  };
}

export function reorderLayer(doc: Doc, layer: Layer, to: number): Command {
  const from = doc.layers.indexOf(layer);
  const place = (i: number) => {
    doc.layers.splice(doc.layers.indexOf(layer), 1);
    doc.layers.splice(i, 0, layer);
  };
  return { label: to > from ? "Move layer up" : "Move layer down", redo: () => place(to), undo: () => place(from) };
}

export function setLayerProp<K extends "opacity" | "visible" | "name" | "blend">(
  label: string,
  layer: Layer,
  key: K,
  from: Layer[K],
  to: Layer[K],
): Command {
  return { label, redo: () => (layer[key] = to), undo: () => (layer[key] = from) };
}

export function moveLayer(layer: Layer, from: { x: number; y: number }, to: { x: number; y: number }): Command {
  return {
    label: "Move",
    redo: () => Object.assign(layer, to),
    undo: () => Object.assign(layer, from),
  };
}

export function changeFrame(label: string, doc: Doc, before: Frame, after: Frame): Command {
  return { label, redo: () => restoreFrame(doc, after), undo: () => restoreFrame(doc, before) };
}

export function changeSelection(
  label: string,
  doc: Doc,
  before: Selection | null,
  after: Selection | null,
  afterSize = { w: doc.width, h: doc.height },
): Command {
  const beforeSize = { w: doc.width, h: doc.height };
  const b = before ? encode(before.mask) : null;
  const a = after ? encode(after.mask) : null;
  let fresh = after;
  const restore = (runs: Uint32Array | null, s: { w: number; h: number }) =>
    (doc.selection = runs ? makeSelection(decode(runs, s.w * s.h), s.w, s.h) : null);
  return {
    label,
    redo: () => {
      if (fresh) doc.selection = fresh;
      else restore(a, afterSize);
      fresh = null;
    },
    undo: () => restore(b, beforeSize),
  };
}

export function compound(label: string, cmds: Command[]): Command {
  return {
    label,
    redo: () => cmds.forEach((c) => c.redo()),
    undo: () => [...cmds].reverse().forEach((c) => c.undo()),
  };
}

export interface Placement {
  canvas: HTMLCanvasElement;
  mask: HTMLCanvasElement | null;
  x: number;
  y: number;
}

export const placementOf = (l: Layer): Placement => ({ canvas: l.canvas, mask: l.mask, x: l.x, y: l.y });

export function replaceCanvas(label: string, layer: Layer, before: Placement, after: Placement): Command {
  return { label, redo: () => Object.assign(layer, after), undo: () => Object.assign(layer, before) };
}

export function setBackground(doc: Doc, before: string | null, after: string | null): Command {
  return { label: "Canvas background", redo: () => (doc.background = after), undo: () => (doc.background = before) };
}
