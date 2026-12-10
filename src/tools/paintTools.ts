import { maskOf, pixelEdit, pixelsOf } from "../commands";
import { flatten } from "../compose";
import { BLEND_MODES, context, createCanvas, type Blend, type Layer } from "../doc";
import { paintStep, tinted } from "../edit";
import type { Editor } from "../editor";
import { maskValue, paintMask } from "../masks";
import { gaussPlane, hexToRgb } from "../ops/img";
import { cropMask, floodSelect, maskCanvas } from "../selection";
import { maskBounds } from "../transform";
import { checkbox, el, segmented, slider } from "../ui/controls";
import { icons } from "../ui/icons";
import { toScreen } from "../view";
import { choice } from "./select";
import type { Tool } from "./tool";

function selectionIn(editor: Editor, layer: Layer) {
  const doc = editor.doc!;
  if (!doc.selection) return null;
  return cropMask(doc.selection.mask, doc.width, doc.height, layer.x, layer.y, layer.canvas.width, layer.canvas.height);
}

export function bucketTool(editor: Editor): Tool {
  const o = { tolerance: 32, opacity: 100, antialias: true, contiguous: true };
  return {
    id: "fill",
    label: "Fill",
    key: "f",
    icon: icons.fill,
    cursor: "crosshair",
    down(e) {
      const layer = editor.pixelLayer("Fill");
      if (!layer) return;
      const { width: w, height: h } = layer.canvas;
      const x = Math.floor(e.x - layer.x);
      const y = Math.floor(e.y - layer.y);
      if (x < 0 || y < 0 || x >= w || y >= h) return;
      const img = { data: context(layer.canvas).getImageData(0, 0, w, h).data, width: w, height: h };
      let region = floodSelect(img, x, y, o.tolerance, o.contiguous);
      if (o.antialias) region = Uint8Array.from(Uint8ClampedArray.from(gaussPlane(Float32Array.from(region), w, h, 0.6)));
      const sel = selectionIn(editor, layer);
      if (sel) for (let i = 0; i < region.length; i++) region[i] = Math.min(region[i], sel[i]);
      const r = maskBounds(region, w, h);
      if (!r) return;
      if (editor.editingMask) {
        const coverage = maskCanvas(region, w, h);
        editor.exec(paintStep("Fill mask", maskOf(layer), r, (ctx) => paintMask(ctx, coverage, o.opacity / 100, maskValue(editor.primary))));
        return;
      }
      const shape = tinted(region, w, h, editor.primary);
      editor.exec(
        paintStep("Fill", pixelsOf(layer), r, (ctx) => {
          ctx.globalAlpha = o.opacity / 100;
          ctx.drawImage(shape, 0, 0);
        }),
      );
    },
    options() {
      return el(
        "div",
        { class: "options" },
        slider("Tolerance", 0, 255, () => o.tolerance, (v) => (o.tolerance = v)).el,
        slider("Opacity", 1, 100, () => o.opacity, (v) => (o.opacity = v), "%").el,
        checkbox("Anti-alias", () => o.antialias, (v) => (o.antialias = v)),
        checkbox("Contiguous", () => o.contiguous, (v) => (o.contiguous = v)),
      );
    },
  };
}

export function gradientTool(editor: Editor): Tool {
  const o = { type: "linear" as "linear" | "radial", colors: "fg-bg" as "fg-bg" | "fg-clear", opacity: 100, blend: "source-over" as Blend };
  let drag: { layer: Layer; x0: number; y0: number; x1: number; y1: number; onMask: boolean; preview: HTMLCanvasElement } | null = null;

  function paint(w: number, h: number, x0: number, y0: number, x1: number, y1: number, stops: [number, number, number, number][]) {
    const c = createCanvas(w, h);
    const ctx = context(c);
    const g = o.type === "linear" ? ctx.createLinearGradient(x0, y0, x1, y1) : ctx.createRadialGradient(x0, y0, 0, x0, y0, Math.max(1, Math.hypot(x1 - x0, y1 - y0)));
    stops.forEach(([r, gr, b, a], i) => g.addColorStop(i, `rgba(${r},${gr},${b},${a})`));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    return c;
  }

  function render(d: NonNullable<typeof drag>) {
    const { layer } = d;
    const { width: w, height: h } = layer.canvas;
    const lx0 = d.x0 - layer.x, ly0 = d.y0 - layer.y, lx1 = d.x1 - layer.x, ly1 = d.y1 - layer.y;
    const sel = selectionIn(editor, layer);
    const clip = (c: HTMLCanvasElement) => {
      if (!sel) return c;
      const cc = context(c);
      cc.globalCompositeOperation = "destination-in";
      cc.drawImage(maskCanvas(sel, w, h), 0, 0);
      cc.globalCompositeOperation = "source-over";
      return c;
    };
    const out = context(d.preview);
    out.clearRect(0, 0, w, h);
    const a = hexToRgb(editor.primary);
    const b = hexToRgb(editor.secondary);
    if (d.onMask) {
      const va = maskValue(editor.primary);
      const vb = o.colors === "fg-bg" ? maskValue(editor.secondary) : va;
      const ab = o.colors === "fg-bg" ? 1 : 0;
      const coverage = clip(paint(w, h, lx0, ly0, lx1, ly1, [[0, 0, 0, 1], [0, 0, 0, ab]]));
      const values = clip(paint(w, h, lx0, ly0, lx1, ly1, [[0, 0, 0, va], [0, 0, 0, vb * ab]]));
      out.drawImage(layer.mask!, 0, 0);
      out.save();
      out.globalAlpha = o.opacity / 100;
      out.globalCompositeOperation = "destination-out";
      out.drawImage(coverage, 0, 0);
      out.globalCompositeOperation = "lighter";
      out.drawImage(values, 0, 0);
      out.restore();
      return;
    }
    const g = clip(paint(w, h, lx0, ly0, lx1, ly1, [[...a, 1], o.colors === "fg-bg" ? [...b, 1] : [...a, 0]]));
    out.drawImage(layer.canvas, 0, 0);
    out.save();
    out.globalAlpha = o.opacity / 100;
    out.globalCompositeOperation = o.blend;
    out.drawImage(g, 0, 0);
    out.restore();
  }

  return {
    id: "gradient",
    label: "Gradient",
    key: "g",
    icon: icons.gradient,
    cursor: "crosshair",
    down(e) {
      const layer = editor.pixelLayer("Gradient");
      if (!layer) return;
      const { width: w, height: h } = layer.canvas;
      const d = { layer, x0: e.x, y0: e.y, x1: e.x, y1: e.y, onMask: editor.editingMask, preview: createCanvas(w, h) };
      drag = d;
      editor.preview = d.onMask
        ? { layerId: layer.id, space: "layer", draw: (c, l) => c.drawImage(l.canvas, 0, 0), mask: d.preview }
        : { layerId: layer.id, space: "layer", draw: (c) => c.drawImage(d.preview, 0, 0) };
      render(d);
      editor.requestRender();
    },
    move(e) {
      if (!drag) return;
      drag.x1 = e.x;
      drag.y1 = e.y;
      render(drag);
      editor.requestRender();
    },
    up() {
      const d = drag;
      drag = null;
      editor.preview = null;
      if (!d || (d.x0 === d.x1 && d.y0 === d.y1)) {
        editor.requestRender();
        return;
      }
      const surface = d.onMask ? maskOf(d.layer) : pixelsOf(d.layer);
      const target = surface();
      const { width: w, height: h } = target;
      const before = context(target).getImageData(0, 0, w, h);
      const after = context(d.preview).getImageData(0, 0, w, h);
      editor.exec(pixelEdit(d.onMask ? "Gradient on mask" : "Gradient", surface, { x: 0, y: 0, w, h }, before, after));
    },
    overlay(ctx) {
      if (!drag) return;
      const a = toScreen(editor.view, drag.x0, drag.y0);
      const b = toScreen(editor.view, drag.x1, drag.y1);
      for (const [color, width] of [["#000", 3], ["#fff", 1]] as const) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    },
    options() {
      return el(
        "div",
        { class: "options" },
        el("span", { class: "field" }, "Type", segmented([["linear", "Linear"], ["radial", "Radial"]], () => o.type, (v) => (o.type = v))),
        choice("Colors", [["fg-bg", "Primary → secondary"], ["fg-clear", "Primary → transparent"]], () => o.colors, (v) => (o.colors = v)),
        slider("Opacity", 1, 100, () => o.opacity, (v) => (o.opacity = v), "%").el,
        choice("Blend", BLEND_MODES, () => o.blend, (v) => (o.blend = v)),
      );
    },
  };
}

export function pickerTool(editor: Editor): Tool {
  const o = { sample: "image" as "image" | "layer", size: "1" as "1" | "3" | "5" };
  let source: { data: Uint8ClampedArray; w: number; h: number; ox: number; oy: number } | null = null;
  let toSecondary = false;

  function pick(x: number, y: number) {
    if (!source) return;
    const r = (+o.size - 1) / 2;
    let sr = 0, sg = 0, sb = 0, sa = 0;
    for (let yy = Math.floor(y) - r; yy <= Math.floor(y) + r; yy++) {
      for (let xx = Math.floor(x) - r; xx <= Math.floor(x) + r; xx++) {
        const lx = xx - source.ox, ly = yy - source.oy;
        if (lx < 0 || ly < 0 || lx >= source.w || ly >= source.h) continue;
        const i = (ly * source.w + lx) * 4;
        const a = source.data[i + 3];
        sr += source.data[i] * a;
        sg += source.data[i + 1] * a;
        sb += source.data[i + 2] * a;
        sa += a;
      }
    }
    if (!sa) return;
    const hex = "#" + [sr, sg, sb].map((v) => Math.round(v / sa).toString(16).padStart(2, "0")).join("");
    if (toSecondary) editor.secondary = hex;
    else editor.primary = hex;
    editor.changed();
  }

  return {
    id: "picker",
    label: "Color picker",
    key: "i",
    icon: icons.picker,
    cursor: "crosshair",
    down(e) {
      const doc = editor.doc;
      const layer = editor.layer;
      if (!doc) return;
      toSecondary = e.alt;
      if (o.sample === "image" || !layer) {
        source = { data: context(flatten(doc, null)).getImageData(0, 0, doc.width, doc.height).data, w: doc.width, h: doc.height, ox: 0, oy: 0 };
      } else {
        const { width: w, height: h } = layer.canvas;
        source = { data: context(layer.canvas).getImageData(0, 0, w, h).data, w, h, ox: layer.x, oy: layer.y };
      }
      pick(e.x, e.y);
    },
    move: (e) => pick(e.x, e.y),
    up() {
      source = null;
    },
    options() {
      return el(
        "div",
        { class: "options" },
        choice("Sample", [["image", "Whole image"], ["layer", "Active layer"]], () => o.sample, (v) => (o.sample = v)),
        choice("Size", [["1", "1 px"], ["3", "3 × 3 average"], ["5", "5 × 5 average"]], () => o.size, (v) => (o.size = v)),
        el("span", { class: "hint" }, "Alt-click sets the secondary color."),
      );
    },
  };
}
