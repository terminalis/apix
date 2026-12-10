import { autoMask } from "../aiFeatures";
import { placementOf, replaceCanvas } from "../commands";
import { applyRamp, gradientRamp, paintCoverage, startMask } from "../cutout";
import { context, createCanvas, type Layer } from "../doc";
import type { Editor } from "../editor";
import { applyMask, extractMask, invertLayerMask, maskToSelection, opaqueCanvas } from "../masks";
import { gaussPlane, type Img } from "../ops/img";
import { falloff } from "../retouch";
import { floodSelect, maskCanvas, maskFromCanvas } from "../selection";
import { button, checkbox, el, popover, segmented, slider } from "../ui/controls";
import { icons } from "../ui/icons";
import { toScreen } from "../view";
import { brushCursor } from "./cursor";
import type { Tool, ToolEvent } from "./tool";

type Kind = "shape" | "wand" | "brush" | "lasso" | "gradient";
type Shape = "rect" | "ellipse" | "line";

const HINT_ALPHA = 0.25;

function feather(coverage: Uint8Array, w: number, h: number, radius: number) {
  if (radius <= 0) return coverage;
  return Uint8Array.from(Uint8ClampedArray.from(gaussPlane(Float32Array.from(coverage), w, h, radius / 2)));
}

function pathCoverage(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const c = createCanvas(w, h);
  const ctx = context(c);
  ctx.fillStyle = "#000";
  ctx.strokeStyle = "#000";
  ctx.lineCap = "round";
  draw(ctx);
  return maskFromCanvas(c);
}

export function cutoutTool(editor: Editor): Tool {
  const o = {
    kind: "brush" as Kind,
    keep: false,
    hint: false,
    shape: "rect" as Shape,
    lineWidth: 20,
    tolerance: 32,
    contiguous: true,
    size: 40,
    opacity: 100,
    feather: 0,
    radial: false,
  };
  let g: {
    layer: Layer;
    w: number;
    h: number;
    base: Uint8Array;
    points: { x: number; y: number }[];
    coverage: Uint8Array;
    work: Uint8Array;
    shown: HTMLCanvasElement;
  } | null = null;
  let hintCache: { canvas: HTMLCanvasElement; mask: HTMLCanvasElement; out: HTMLCanvasElement } | null = null;

  const layerOf = () => editor.pixelLayer("Cutout");

  function commit(layer: Layer, mask: Uint8Array) {
    const { width: w, height: h } = layer.canvas;
    editor.exec(replaceCanvas("Mask", layer, placementOf(layer), { ...placementOf(layer), mask: maskCanvas(mask, w, h) }));
    editor.maskTarget = true;
    editor.changed();
  }

  function begin(e: ToolEvent) {
    const layer = layerOf();
    if (!layer) return null;
    const { width: w, height: h } = layer.canvas;
    const base = startMask(layer.mask ? maskFromCanvas(layer.mask) : null, w * h, o.keep);
    const p = { x: e.x - layer.x, y: e.y - layer.y };
    return { layer, w, h, base, points: [p], coverage: new Uint8Array(w * h), work: base.slice(), shown: maskCanvas(base, w, h) };
  }

  function showPreview() {
    if (!g) return;
    const { layer, shown } = g;
    editor.preview = { layerId: layer.id, space: "layer", draw: (c) => c.drawImage(layer.canvas, 0, 0), mask: shown };
    editor.requestRender();
  }

  function dab(x: number, y: number) {
    const s = g!;
    const r = o.size / 2;
    const x0 = Math.max(0, Math.floor(x - r)), y0 = Math.max(0, Math.floor(y - r));
    const x1 = Math.min(s.w, Math.ceil(x + r)), y1 = Math.min(s.h, Math.ceil(y + r));
    if (x1 <= x0 || y1 <= y0) return;
    const v = o.keep ? 255 : 0;
    const img = new ImageData(x1 - x0, y1 - y0);
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) {
        const i = yy * s.w + xx;
        const c = Math.round(falloff(Math.hypot(xx + 0.5 - x, yy + 0.5 - y), r, 0.8) * 255);
        if (c > s.coverage[i]) {
          s.coverage[i] = c;
          const a = (c / 255) * (o.opacity / 100);
          s.work[i] = Math.round(s.base[i] * (1 - a) + v * a);
        }
        img.data[((yy - y0) * (x1 - x0) + xx - x0) * 4 + 3] = s.work[i];
      }
    }
    context(s.shown).putImageData(img, x0, y0);
  }

  function finishShape(s: NonNullable<typeof g>) {
    const [a, b] = [s.points[0], s.points[s.points.length - 1]];
    if (o.kind === "gradient") {
      if (Math.hypot(b.x - a.x, b.y - a.y) < 1) return null;
      return applyRamp(s.base, gradientRamp(s.w, s.h, a.x, a.y, b.x, b.y, o.radial, o.keep));
    }
    let cov: Uint8Array;
    if (o.kind === "lasso") {
      if (s.points.length < 3) return null;
      cov = pathCoverage(s.w, s.h, (ctx) => {
        ctx.beginPath();
        s.points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath();
        ctx.fill();
      });
    } else {
      if (Math.abs(b.x - a.x) < 1 && Math.abs(b.y - a.y) < 1) return null;
      cov = pathCoverage(s.w, s.h, (ctx) => {
        ctx.beginPath();
        if (o.shape === "rect") ctx.rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        else if (o.shape === "ellipse") ctx.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, Math.PI * 2);
        else {
          ctx.lineWidth = o.lineWidth;
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
          return;
        }
        ctx.fill();
      });
    }
    return paintCoverage(s.base, feather(cov, s.w, s.h, o.feather), 1, o.keep);
  }

  function resetMask() {
    const layer = layerOf();
    if (!layer?.mask) return;
    editor.exec(replaceCanvas("Reset mask", layer, placementOf(layer), { ...placementOf(layer), mask: opaqueCanvas(layer.canvas.width, layer.canvas.height) }));
  }

  function removedPixels(layer: Layer, mask: HTMLCanvasElement) {
    if (hintCache && hintCache.canvas === layer.canvas && hintCache.mask === mask && !g) return hintCache.out;
    const out = createCanvas(layer.canvas.width, layer.canvas.height);
    const ctx = context(out);
    ctx.drawImage(layer.canvas, 0, 0);
    ctx.globalCompositeOperation = "destination-out";
    ctx.drawImage(mask, 0, 0);
    hintCache = { canvas: layer.canvas, mask, out };
    return out;
  }

  return {
    id: "cutout",
    label: "Cutout / Mask",
    key: "k",
    icon: icons.cutout,
    cursor: "crosshair",
    down(e) {
      if (o.kind === "wand") {
        const layer = layerOf();
        if (!layer) return;
        const { width: w, height: h } = layer.canvas;
        const img: Img = { data: context(layer.canvas).getImageData(0, 0, w, h).data, width: w, height: h };
        const cov = floodSelect(img, Math.floor(e.x - layer.x), Math.floor(e.y - layer.y), o.tolerance, o.contiguous);
        const base = startMask(layer.mask ? maskFromCanvas(layer.mask) : null, w * h, o.keep);
        commit(layer, paintCoverage(base, feather(cov, w, h, o.feather), 1, o.keep));
        return;
      }
      g = begin(e);
      if (g && o.kind === "brush") {
        dab(g.points[0].x, g.points[0].y);
        showPreview();
      }
    },
    move(e) {
      if (!g) return;
      const p = { x: e.x - g.layer.x, y: e.y - g.layer.y };
      if (o.kind === "brush") {
        const last = g.points[g.points.length - 1];
        const step = Math.max(1, o.size * 0.2);
        const dist = Math.hypot(p.x - last.x, p.y - last.y);
        if (dist < step) return;
        const n = Math.floor(dist / step);
        for (let k = 1; k <= n; k++) dab(last.x + ((p.x - last.x) * k * step) / dist, last.y + ((p.y - last.y) * k * step) / dist);
        g.points.push({ x: last.x + ((p.x - last.x) * n * step) / dist, y: last.y + ((p.y - last.y) * n * step) / dist });
        showPreview();
        return;
      }
      if (o.kind === "lasso") g.points.push(p);
      else g.points[1] = p;
      editor.requestRender();
    },
    up() {
      const s = g;
      if (!s) return;
      g = null;
      editor.preview = null;
      const mask = o.kind === "brush" ? s.work : finishShape(s);
      if (mask) commit(s.layer, mask);
      else editor.requestRender();
    },
    deactivate() {
      g = null;
      hintCache = null;
    },
    overlay(ctx) {
      const layer = editor.layer;
      const mask = g?.shown ?? layer?.mask;
      if (o.hint && layer && mask && !layer.vector) {
        const p = toScreen(editor.view, layer.x, layer.y);
        ctx.save();
        ctx.globalAlpha = HINT_ALPHA;
        ctx.drawImage(removedPixels(layer, mask), p.x, p.y, layer.canvas.width * editor.view.zoom, layer.canvas.height * editor.view.zoom);
        ctx.restore();
      }
      if (o.kind === "brush" || o.kind === "wand") {
        if (o.kind === "brush") brushCursor(ctx, editor, o.size / 2);
        return;
      }
      if (!g || g.points.length < 2) return;
      const pts = g.points.map((q) => toScreen(editor.view, q.x + g!.layer.x, q.y + g!.layer.y));
      ctx.save();
      ctx.strokeStyle = "#fff";
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      const [a, b] = [pts[0], pts[pts.length - 1]];
      if (o.kind === "lasso") pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
      else if (o.kind === "gradient" && o.radial) ctx.arc(a.x, a.y, Math.hypot(b.x - a.x, b.y - a.y), 0, Math.PI * 2);
      else if (o.kind === "gradient" || o.shape === "line") {
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      } else if (o.shape === "rect") ctx.rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      else ctx.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    },
    options() {
      const sections: Record<Kind, HTMLElement> = {
        shape: el(
          "span",
          { class: "options" },
          el("span", { class: "field" }, "Shape", segmented([["rect", "Rectangle"], ["ellipse", "Ellipse"], ["line", "Line"]], () => o.shape, (v) => (o.shape = v))),
          slider("Line width", 1, 500, () => o.lineWidth, (v) => (o.lineWidth = v), "px").el,
          slider("Feather", 0, 250, () => o.feather, (v) => (o.feather = v), "px").el,
        ),
        wand: el(
          "span",
          { class: "options" },
          slider("Tolerance", 0, 255, () => o.tolerance, (v) => (o.tolerance = v)).el,
          slider("Feather", 0, 250, () => o.feather, (v) => (o.feather = v), "px").el,
          checkbox("Contiguous", () => o.contiguous, (v) => (o.contiguous = v)),
        ),
        brush: el(
          "span",
          { class: "options" },
          slider("Brush", 1, 1000, () => o.size, (v) => {
            o.size = v;
            editor.requestRender();
          }, "px").el,
          slider("Opacity", 1, 100, () => o.opacity, (v) => (o.opacity = v), "%").el,
        ),
        lasso: el("span", { class: "options" }, slider("Feather", 0, 250, () => o.feather, (v) => (o.feather = v), "px").el),
        gradient: el(
          "span",
          { class: "options" },
          el("span", { class: "field" }, "Type", segmented([["linear", "Linear"], ["radial", "Radial"]], () => (o.radial ? "radial" : "linear"), (v) => (o.radial = v === "radial"))),
        ),
      };
      const show = () => (Object.keys(sections) as Kind[]).forEach((k) => (sections[k].hidden = k !== o.kind));
      show();
      const more = popover("…", () => {
        const item = (label: string, run: () => void, enabled: boolean) => {
          const b = button(label, () => {
            document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
            run();
          });
          b.disabled = !enabled;
          return b;
        };
        const has = !!editor.layer?.mask;
        return [
          item("Invert mask", () => invertLayerMask(editor), has),
          item("Extract mask as layer", () => extractMask(editor), has),
          item("Convert mask to selection", () => maskToSelection(editor), has),
          item("Apply mask", () => applyMask(editor), has),
          item("Reset mask", resetMask, has),
        ];
      });
      return el(
        "div",
        { class: "options" },
        button("AI Auto", () => autoMask(editor)),
        el(
          "span",
          { class: "field" },
          "Tool",
          segmented([["shape", "Shape"], ["wand", "Wand"], ["brush", "Brush"], ["lasso", "Lasso"], ["gradient", "Gradient"]], () => o.kind, (v) => {
            o.kind = v;
            show();
            editor.requestRender();
          }),
        ),
        el("span", { class: "field" }, "Mode", segmented([["keep", "Keep"], ["remove", "Remove"]], () => (o.keep ? "keep" : "remove"), (v) => (o.keep = v === "keep"))),
        ...Object.values(sections),
        checkbox("Hint removed", () => o.hint, (v) => {
          o.hint = v;
          editor.requestRender();
        }),
        more,
      );
    },
  };
}
