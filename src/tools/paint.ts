import { maskOf, pixelEdit, pixelsOf } from "../commands";
import { context, createCanvas, type Layer } from "../doc";
import type { Editor } from "../editor";
import { intersect, unionPoint, type Rect } from "../geometry";
import { maskValue, paintMask } from "../masks";
import { el, slider } from "../ui/controls";
import { icons } from "../ui/icons";
import { cropMask, isEmpty, maskCanvas } from "../selection";
import { brushCursor } from "./cursor";
import type { Tool } from "./tool";

export interface Point {
  x: number;
  y: number;
}

export interface StrokeSpec {
  id: string;
  label: string;
  key: string;
  icon: string;
  size: number;
  op: GlobalCompositeOperation;
  maskColor: () => string;
  options?: () => HTMLElement[];
  begin(ctx: CanvasRenderingContext2D, p: Point, size: number): number;
  segment(ctx: CanvasRenderingContext2D, from: Point, to: Point, size: number): number;
}

interface Stroke {
  layer: Layer;
  onMask: boolean;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  scratch: HTMLCanvasElement;
  clip: HTMLCanvasElement | null;
  last: Point;
  bounds: Rect;
}

function clipToSelection(s: Stroke, r: Rect) {
  if (!s.clip) return;
  const { ctx } = s;
  ctx.save();
  ctx.beginPath();
  ctx.rect(r.x, r.y, r.w, r.h);
  ctx.clip();
  ctx.globalCompositeOperation = "destination-in";
  ctx.drawImage(s.clip, 0, 0);
  ctx.restore();
}

export function strokeTool(editor: Editor, spec: StrokeSpec): Tool {
  const settings = { size: spec.size, opacity: 100 };
  let stroke: Stroke | null = null;
  let sizeControl: ReturnType<typeof slider> | null = null;

  const surface = (s: Stroke) => (s.onMask ? (s.layer.mask as HTMLCanvasElement) : s.layer.canvas);

  function composite(ctx: CanvasRenderingContext2D, s: Stroke) {
    const alpha = settings.opacity / 100;
    if (s.onMask) {
      paintMask(ctx, s.canvas, alpha, maskValue(spec.maskColor()));
      return;
    }
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = spec.op;
    ctx.drawImage(s.canvas, 0, 0);
    ctx.restore();
  }

  function refresh(s: Stroke) {
    const sc = context(s.scratch);
    sc.clearRect(0, 0, s.scratch.width, s.scratch.height);
    sc.drawImage(surface(s), 0, 0);
    composite(sc, s);
    editor.requestRender();
  }

  return {
    id: spec.id,
    label: spec.label,
    key: spec.key,
    icon: spec.icon,
    cursor: "crosshair",

    down(e) {
      const layer = editor.pixelLayer(spec.label);
      if (!layer) return;
      if (!layer.visible) {
        editor.notify("The active layer is hidden.");
        return;
      }
      const { width, height } = layer.canvas;
      const doc = editor.doc!;
      const local = doc.selection ? cropMask(doc.selection.mask, doc.width, doc.height, layer.x, layer.y, width, height) : null;
      if (local && isEmpty(local)) {
        editor.notify("The selection does not cover the active layer.");
        return;
      }
      const canvas = createCanvas(width, height);
      const ctx = context(canvas);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = ctx.fillStyle = spec.maskColor();
      const p = { x: e.x - layer.x, y: e.y - layer.y };
      const reach = spec.begin(ctx, p, settings.size);
      const s: Stroke = {
        layer,
        onMask: editor.editingMask,
        canvas,
        ctx,
        scratch: createCanvas(width, height),
        clip: local ? maskCanvas(local, width, height) : null,
        last: p,
        bounds: unionPoint(null, p.x, p.y, reach + 1),
      };
      stroke = s;
      clipToSelection(s, s.bounds);
      editor.preview = s.onMask
        ? { layerId: layer.id, space: "layer", draw: (c, l) => c.drawImage(l.canvas, 0, 0), mask: s.scratch }
        : { layerId: layer.id, space: "layer", draw: (c) => c.drawImage(s.scratch, 0, 0) };
      refresh(s);
    },

    move(e) {
      if (!stroke) return;
      const p = { x: e.x - stroke.layer.x, y: e.y - stroke.layer.y };
      const { ctx, last } = stroke;
      const reach = spec.segment(ctx, last, p, settings.size) + 2;
      clipToSelection(stroke, unionPoint(unionPoint(null, last.x, last.y, reach), p.x, p.y, reach));
      stroke.last = p;
      stroke.bounds = unionPoint(unionPoint(stroke.bounds, last.x, last.y, reach), p.x, p.y, reach);
      refresh(stroke);
    },

    up() {
      if (!stroke) return;
      const s = stroke;
      stroke = null;
      editor.preview = null;
      const target = surface(s);
      const rect = intersect(s.bounds, { x: 0, y: 0, w: target.width, h: target.height });
      if (!rect) {
        editor.requestRender();
        return;
      }
      const tctx = context(target);
      const before = tctx.getImageData(rect.x, rect.y, rect.w, rect.h);
      composite(tctx, s);
      const after = tctx.getImageData(rect.x, rect.y, rect.w, rect.h);
      editor.record(pixelEdit(`${spec.label}${s.onMask ? " on mask" : ""}`, s.onMask ? maskOf(s.layer) : pixelsOf(s.layer), rect, before, after));
    },

    overlay: (ctx) => brushCursor(ctx, editor, settings.size / 2),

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
      const opacity = slider("Opacity", 1, 100, () => settings.opacity, (v) => (settings.opacity = v), "%");
      return el("div", { class: "options" }, ...(spec.options?.() ?? []), sizeControl.el, opacity.el);
    },
  };
}

export const roundStroke = {
  begin(ctx: CanvasRenderingContext2D, p: Point, size: number) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, size / 2, 0, Math.PI * 2);
    ctx.fill();
    return size / 2;
  },
  segment(ctx: CanvasRenderingContext2D, from: Point, to: Point, size: number) {
    ctx.lineWidth = size;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    return size / 2;
  },
};

export function paintTool(editor: Editor, mode: "brush" | "eraser"): Tool {
  return strokeTool(editor, {
    id: mode,
    label: mode === "brush" ? "Brush" : "Eraser",
    key: mode === "brush" ? "b" : "e",
    icon: icons[mode],
    size: mode === "brush" ? 12 : 40,
    op: mode === "brush" ? "source-over" : "destination-out",
    maskColor: () => (mode === "brush" ? editor.primary : editor.secondary),
    ...roundStroke,
  });
}
