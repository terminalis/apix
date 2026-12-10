import { pixelEdit, pixelsOf } from "../commands";
import { context, createCanvas, type Layer } from "../doc";
import type { Editor } from "../editor";
import { intersect, type Rect } from "../geometry";
import { falloff } from "../retouch";
import { cropMask, isEmpty } from "../selection";
import { el, slider } from "../ui/controls";
import { brushCursor } from "./cursor";
import type { Tool, ToolEvent } from "./tool";

export interface DabStroke {
  layer: Layer;
  w: number;
  h: number;
  work: Uint8ClampedArray<ArrayBuffer>;
  orig: Uint8ClampedArray<ArrayBuffer>;
  sel: Uint8Array | null;
  radius: number;
  strength: number;
  hardness: number;
  last: { x: number; y: number } | null;
  dirty: Rect | null;
}

export interface DabSpec {
  id: string;
  label: string;
  key: string;
  icon: string;
  size: number;
  strength: number;
  spacing?: number;
  hardness?: () => number;
  options?: () => HTMLElement[];
  start?(s: DabStroke, e: ToolEvent): boolean;
  dab(s: DabStroke, x: number, y: number): Rect | null | void;
  finish?(s: DabStroke): Rect | null | void;
  after?(): void;
  overlay?(ctx: CanvasRenderingContext2D): void;
  click?(e: ToolEvent): boolean;
  history?: string;
}

export function eachInDab(s: DabStroke, cx: number, cy: number, fn: (i: number, wgt: number, x: number, y: number) => void): Rect {
  const r = s.radius;
  const x0 = Math.max(0, Math.floor(cx - r)), y0 = Math.max(0, Math.floor(cy - r));
  const x1 = Math.min(s.w, Math.ceil(cx + r)), y1 = Math.min(s.h, Math.ceil(cy + r));
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * s.w + x;
      let wgt = falloff(Math.hypot(x + 0.5 - cx, y + 0.5 - cy), r, s.hardness) * s.strength;
      if (s.sel) wgt *= s.sel[i] / 255;
      if (wgt > 0) fn(i, wgt, x, y);
    }
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function sliceRect(data: Uint8ClampedArray, w: number, rect: Rect) {
  const out = new ImageData(rect.w, rect.h);
  for (let y = 0; y < rect.h; y++) {
    const start = ((rect.y + y) * w + rect.x) * 4;
    out.data.set(data.subarray(start, start + rect.w * 4), y * rect.w * 4);
  }
  return out;
}

export function regionCopy(s: DabStroke, rect: Rect) {
  const x0 = Math.max(0, rect.x), y0 = Math.max(0, rect.y);
  const x1 = Math.min(s.w, rect.x + rect.w), y1 = Math.min(s.h, rect.y + rect.h);
  const rw = Math.max(0, x1 - x0);
  const data = new Uint8ClampedArray(rw * Math.max(0, y1 - y0) * 4);
  for (let y = y0; y < y1; y++) data.set(s.work.subarray((y * s.w + x0) * 4, (y * s.w + x1) * 4), (y - y0) * rw * 4);
  return {
    at: (x: number, y: number, c: number) => data[((Math.min(y1 - 1, Math.max(y0, y)) - y0) * rw + (Math.min(x1 - 1, Math.max(x0, x)) - x0)) * 4 + c],
    inside: (x: number, y: number) => x >= x0 && y >= y0 && x < x1 && y < y1,
  };
}

const union = (a: Rect | null, b: Rect): Rect => {
  if (!a) return b;
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};

export function dabTool(editor: Editor, spec: DabSpec): Tool & { stroke: () => DabStroke | null } {
  const settings = { size: spec.size, strength: spec.strength };
  let stroke: DabStroke | null = null;
  let preview: HTMLCanvasElement | null = null;
  let sizeControl: ReturnType<typeof slider> | null = null;

  function flush(r: Rect) {
    if (!stroke || !preview) return;
    const c = intersect(r, { x: 0, y: 0, w: stroke.w, h: stroke.h });
    if (!c) return;
    context(preview).putImageData(new ImageData(stroke.work, stroke.w, stroke.h), 0, 0, c.x, c.y, c.w, c.h);
    stroke.dirty = union(stroke.dirty, c);
    editor.requestRender();
  }

  function stamp(x: number, y: number) {
    if (!stroke) return;
    const r = spec.dab(stroke, x, y) ?? { x: Math.floor(x - stroke.radius), y: Math.floor(y - stroke.radius), w: Math.ceil(stroke.radius * 2) + 2, h: Math.ceil(stroke.radius * 2) + 2 };
    flush(r);
    stroke.last = { x, y };
  }

  return {
    id: spec.id,
    label: spec.label,
    key: spec.key,
    icon: spec.icon,
    cursor: "crosshair",
    stroke: () => stroke,

    down(e) {
      if (spec.click?.(e)) return;
      const layer = editor.pixelLayer(spec.label);
      const doc = editor.doc;
      if (!layer || !doc) return;
      if (!layer.visible) {
        editor.notify("The active layer is hidden.");
        return;
      }
      const { width: w, height: h } = layer.canvas;
      const sel = doc.selection ? cropMask(doc.selection.mask, doc.width, doc.height, layer.x, layer.y, w, h) : null;
      if (sel && isEmpty(sel)) {
        editor.notify("The selection does not cover the active layer.");
        return;
      }
      const orig = context(layer.canvas).getImageData(0, 0, w, h).data;
      const s: DabStroke = {
        layer, w, h, sel, orig,
        work: new Uint8ClampedArray(orig),
        radius: settings.size / 2,
        strength: settings.strength / 100,
        hardness: spec.hardness?.() ?? 0,
        last: null,
        dirty: null,
      };
      if (spec.start && !spec.start(s, e)) return;
      stroke = s;
      preview = createCanvas(w, h);
      context(preview).drawImage(layer.canvas, 0, 0);
      const shown = preview;
      editor.preview = { layerId: layer.id, space: "layer", draw: (c) => c.drawImage(shown, 0, 0) };
      stamp(e.x - layer.x, e.y - layer.y);
    },

    move(e) {
      if (!stroke?.last) return;
      const x = e.x - stroke.layer.x;
      const y = e.y - stroke.layer.y;
      const step = Math.max(1, settings.size * (spec.spacing ?? 0.25));
      const dist = Math.hypot(x - stroke.last.x, y - stroke.last.y);
      if (dist < step) return;
      const n = Math.floor(dist / step);
      const { x: lx, y: ly } = stroke.last;
      for (let k = 1; k <= n; k++) stamp(lx + ((x - lx) * k * step) / dist, ly + ((y - ly) * k * step) / dist);
    },

    up() {
      const s = stroke;
      if (!s) return;
      const extra = spec.finish?.(s);
      stroke = null;
      editor.preview = null;
      const rect = intersect(extra ?? s.dirty ?? { x: 0, y: 0, w: 0, h: 0 }, { x: 0, y: 0, w: s.w, h: s.h });
      preview = null;
      if (!rect) {
        editor.requestRender();
        return;
      }
      editor.exec(pixelEdit(spec.history ?? spec.label, pixelsOf(s.layer), rect, sliceRect(s.orig, s.w, rect), sliceRect(s.work, s.w, rect)));
      spec.after?.();
    },

    overlay(ctx) {
      brushCursor(ctx, editor, settings.size / 2);
      spec.overlay?.(ctx);
    },

    keydown(e) {
      if (e.key !== "[" && e.key !== "]") return false;
      const step = settings.size < 10 ? 1 : settings.size < 50 ? 5 : 10;
      settings.size = Math.min(1000, Math.max(1, settings.size + (e.key === "]" ? step : -step)));
      sizeControl?.sync();
      editor.requestRender();
      return true;
    },

    options() {
      sizeControl = slider("Size", 1, 1000, () => settings.size, (v) => {
        settings.size = v;
        editor.requestRender();
      }, "px");
      const strength = slider("Strength", 1, 100, () => settings.strength, (v) => (settings.strength = v), "%");
      return el("div", { class: "options" }, ...(spec.options?.() ?? []), sizeControl.el, strength.el);
    },
  };
}
