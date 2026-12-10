import { flatten } from "../compose";
import { context, createCanvas } from "../doc";
import type { Editor } from "../editor";
import { gaussPlane, type Img } from "../ops/img";
import { cropMask, floodSelect, maskFromCanvas, type SelectMode } from "../selection";
import { checkbox, el, segmented, slider } from "../ui/controls";
import { icons } from "../ui/icons";
import { toScreen } from "../view";
import type { Tool, ToolEvent } from "./tool";

const MODES: [SelectMode, string][] = [["new", "New"], ["add", "Add"], ["subtract", "Subtract"], ["intersect", "Intersect"]];
const CLOSE_RADIUS = 7;
const DOUBLE_CLICK_MS = 350;

function modeAt(e: ToolEvent, base: SelectMode): SelectMode {
  if (e.shift && e.alt) return "intersect";
  if (e.shift) return "add";
  if (e.alt) return "subtract";
  return base;
}

function modeControl(state: { mode: SelectMode }) {
  return segmented(MODES, () => state.mode, (m) => (state.mode = m));
}

export function choice<T extends string>(label: string, options: [T, string][], get: () => T, set: (v: T) => void) {
  const sel = el("select");
  for (const [value, text] of options) sel.append(el("option", { value }, text));
  sel.value = get();
  sel.addEventListener("change", () => {
    sel.blur();
    set(sel.value as T);
  });
  return el("label", { class: "field" }, label, sel);
}

function feathered(mask: Uint8Array, w: number, h: number, radius: number) {
  if (radius <= 0) return mask;
  return Uint8Array.from(Uint8ClampedArray.from(gaussPlane(Float32Array.from(mask), w, h, radius / 2)));
}

function shapeMask(editor: Editor, draw: (ctx: CanvasRenderingContext2D) => void, feather: number) {
  const doc = editor.doc!;
  const c = createCanvas(doc.width, doc.height);
  const ctx = c.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D;
  ctx.fillStyle = "#000";
  ctx.beginPath();
  draw(ctx);
  ctx.fill();
  return feathered(maskFromCanvas(c), doc.width, doc.height, feather);
}

function dashedPath(ctx: CanvasRenderingContext2D) {
  ctx.lineWidth = 1;
  ctx.setLineDash([]);
  ctx.strokeStyle = "#fff";
  ctx.stroke();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = "#000";
  ctx.stroke();
  ctx.setLineDash([]);
}

export function marqueeTool(editor: Editor): Tool {
  const state = { mode: "new" as SelectMode, shape: "rect" as "rect" | "ellipse", feather: 0 };
  let drag: { x0: number; y0: number; x1: number; y1: number; mode: SelectMode } | null = null;

  const path = (ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number) => {
    if (state.shape === "rect") ctx.rect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
    else ctx.ellipse((x0 + x1) / 2, (y0 + y1) / 2, Math.abs(x1 - x0) / 2, Math.abs(y1 - y0) / 2, 0, 0, Math.PI * 2);
  };

  return {
    id: "marquee",
    label: "Marquee",
    key: "m",
    icon: icons.marquee,
    cursor: "crosshair",
    down(e) {
      drag = { x0: Math.round(e.x), y0: Math.round(e.y), x1: Math.round(e.x), y1: Math.round(e.y), mode: modeAt(e, state.mode) };
    },
    move(e) {
      if (!drag) return;
      drag.x1 = Math.round(e.x);
      drag.y1 = Math.round(e.y);
      editor.requestRender();
    },
    up() {
      if (!drag) return;
      const { x0, y0, x1, y1, mode } = drag;
      drag = null;
      if (Math.abs(x1 - x0) < 1 || Math.abs(y1 - y0) < 1) {
        if (mode === "new") editor.setSelection("Deselect", null);
        editor.requestRender();
        return;
      }
      const label = state.shape === "rect" ? "Rectangle select" : "Ellipse select";
      editor.select(label, shapeMask(editor, (ctx) => path(ctx, x0, y0, x1, y1), state.feather), mode);
    },
    overlay(ctx) {
      if (!drag) return;
      const a = toScreen(editor.view, drag.x0, drag.y0);
      const b = toScreen(editor.view, drag.x1, drag.y1);
      ctx.beginPath();
      path(ctx, Math.round(a.x) + 0.5, Math.round(a.y) + 0.5, Math.round(b.x) + 0.5, Math.round(b.y) + 0.5);
      dashedPath(ctx);
    },
    options() {
      const feather = slider("Feather", 0, 250, () => state.feather, (v) => (state.feather = v), "px");
      return el(
        "div",
        { class: "options" },
        modeControl(state),
        choice("Shape", [["rect", "Rectangle"], ["ellipse", "Ellipse"]], () => state.shape, (v) => (state.shape = v)),
        feather.el,
      );
    },
  };
}

export function lassoTool(editor: Editor): Tool {
  const state = { mode: "new" as SelectMode, kind: "free" as "free" | "polygon", feather: 0 };
  let points: { x: number; y: number }[] = [];
  let mode: SelectMode = "new";
  let hover: { x: number; y: number } | null = null;
  let freeDrag = false;
  let lastDown = { t: 0, sx: 0, sy: 0 };

  function reset() {
    points = [];
    hover = null;
    freeDrag = false;
    editor.requestRender();
  }

  function close() {
    const pts = points;
    reset();
    if (pts.length < 3) return;
    editor.select(
      "Lasso select",
      shapeMask(
        editor,
        (ctx) => {
          ctx.moveTo(pts[0].x, pts[0].y);
          for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y);
          ctx.closePath();
        },
        state.feather,
      ),
      mode,
    );
  }

  const nearFirst = (e: ToolEvent) => {
    if (points.length < 3) return false;
    const f = toScreen(editor.view, points[0].x, points[0].y);
    return Math.hypot(f.x - e.sx, f.y - e.sy) <= CLOSE_RADIUS;
  };

  return {
    id: "lasso",
    label: "Lasso",
    key: "l",
    icon: icons.lasso,
    cursor: "crosshair",
    cursorAt: (e) => (nearFirst(e) ? "pointer" : "crosshair"),
    deactivate: reset,
    down(e) {
      const p = { x: e.x, y: e.y };
      if (state.kind === "free") {
        mode = modeAt(e, state.mode);
        points = [p];
        freeDrag = true;
        return;
      }
      const now = performance.now();
      const isDouble = now - lastDown.t < DOUBLE_CLICK_MS && Math.hypot(e.sx - lastDown.sx, e.sy - lastDown.sy) < 4;
      lastDown = { t: now, sx: e.sx, sy: e.sy };
      if (points.length === 0) {
        mode = modeAt(e, state.mode);
        points = [p];
      } else if (nearFirst(e) || isDouble) {
        close();
      } else points.push(p);
      editor.requestRender();
    },
    move(e) {
      if (!freeDrag) return;
      const last = points[points.length - 1];
      const s = toScreen(editor.view, last.x, last.y);
      if (Math.hypot(s.x - e.sx, s.y - e.sy) >= 2) points.push({ x: e.x, y: e.y });
      editor.requestRender();
    },
    up() {
      if (freeDrag) close();
    },
    overlay(ctx) {
      if (state.kind === "polygon" && points.length && editor.pointer) hover = editor.pointer;
      if (!points.length) return;
      ctx.beginPath();
      points.forEach((p, i) => {
        const s = toScreen(editor.view, p.x, p.y);
        if (i === 0) ctx.moveTo(s.x, s.y);
        else ctx.lineTo(s.x, s.y);
      });
      if (state.kind === "polygon" && hover) {
        const s = toScreen(editor.view, hover.x, hover.y);
        ctx.lineTo(s.x, s.y);
      }
      dashedPath(ctx);
      if (state.kind === "polygon") {
        const f = toScreen(editor.view, points[0].x, points[0].y);
        ctx.strokeStyle = "#fff";
        ctx.strokeRect(f.x - 3.5, f.y - 3.5, 7, 7);
      }
    },
    keydown(e) {
      if (!points.length || state.kind !== "polygon") return false;
      if (e.key === "Enter") close();
      else if (e.key === "Escape") reset();
      else if (e.key === "Backspace") {
        points.pop();
        editor.requestRender();
      } else return false;
      return true;
    },
    options() {
      const feather = slider("Feather", 0, 250, () => state.feather, (v) => (state.feather = v), "px");
      return el(
        "div",
        { class: "options" },
        modeControl(state),
        choice("Type", [["free", "Freehand"], ["polygon", "Polygon"]], () => state.kind, (v) => {
          state.kind = v;
          reset();
        }),
        feather.el,
      );
    },
  };
}

export function wandTool(editor: Editor): Tool {
  const state = { mode: "new" as SelectMode, tolerance: 32, contiguous: true, sample: "layer" as "layer" | "image" };

  return {
    id: "wand",
    label: "Magic wand",
    key: "w",
    icon: icons.wand,
    cursor: "crosshair",
    down(e) {
      const doc = editor.doc;
      const layer = editor.layer;
      if (!doc || !layer) return;
      const mode = modeAt(e, state.mode);
      let shape: Uint8Array;
      if (state.sample === "image") {
        const flat = flatten(doc, null);
        const img: Img = { data: context(flat).getImageData(0, 0, doc.width, doc.height).data, width: doc.width, height: doc.height };
        shape = floodSelect(img, Math.floor(e.x), Math.floor(e.y), state.tolerance, state.contiguous);
      } else {
        const { width: lw, height: lh } = layer.canvas;
        const img: Img = { data: context(layer.canvas).getImageData(0, 0, lw, lh).data, width: lw, height: lh };
        const local = floodSelect(img, Math.floor(e.x - layer.x), Math.floor(e.y - layer.y), state.tolerance, state.contiguous);
        shape = cropMask(local, lw, lh, -layer.x, -layer.y, doc.width, doc.height);
      }
      editor.select("Magic wand", shape, mode);
    },
    options() {
      const tol = slider("Tolerance", 0, 255, () => state.tolerance, (v) => (state.tolerance = v));
      return el(
        "div",
        { class: "options" },
        modeControl(state),
        tol.el,
        checkbox("Contiguous", () => state.contiguous, (v) => (state.contiguous = v)),
        choice("Sample", [["layer", "Active layer"], ["image", "Whole image"]], () => state.sample, (v) => (state.sample = v)),
      );
    },
  };
}
