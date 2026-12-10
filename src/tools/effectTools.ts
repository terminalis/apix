import { pixelEdit, pixelsOf } from "../commands";
import { context, createCanvas, type Layer } from "../doc";
import type { Editor } from "../editor";
import type { Img } from "../ops/img";
import { PreviewSession, type OpRunner } from "../ops/runner";
import { disperse, falloff } from "../retouch";
import { cropMask } from "../selection";
import { button, checkbox, el, segmented, slider } from "../ui/controls";
import { icons } from "../ui/icons";
import { toScreen } from "../view";
import { brushCursor } from "./cursor";
import type { Tool, ToolEvent } from "./tool";

function stampMask(mask: Uint8Array, w: number, h: number, cx: number, cy: number, r: number) {
  for (let y = Math.max(0, Math.floor(cy - r)); y < Math.min(h, Math.ceil(cy + r)); y++) {
    for (let x = Math.max(0, Math.floor(cx - r)); x < Math.min(w, Math.ceil(cx + r)); x++) {
      const v = Math.round(falloff(Math.hypot(x + 0.5 - cx, y + 0.5 - cy), r, 0.5) * 255);
      if (v > mask[y * w + x]) mask[y * w + x] = v;
    }
  }
}

function strokeMask(mask: Uint8Array, w: number, h: number, from: { x: number; y: number } | null, x: number, y: number, r: number) {
  if (!from) return stampMask(mask, w, h, x, y, r);
  const dist = Math.hypot(x - from.x, y - from.y);
  const n = Math.max(1, Math.ceil(dist / Math.max(1, r / 4)));
  for (let k = 1; k <= n; k++) stampMask(mask, w, h, from.x + ((x - from.x) * k) / n, from.y + ((y - from.y) * k) / n, r);
}

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

interface Session {
  layer: Layer;
  canvas: HTMLCanvasElement;
  position: number;
  before: ImageData;
}

function startSession(editor: Editor, current: Session | null): Session | null {
  const layer = editor.pixelLayer("This tool");
  if (!layer) return null;
  if (current && current.layer === layer && current.canvas === layer.canvas && current.position === editor.history.position) return current;
  const { width: w, height: h } = layer.canvas;
  return { layer, canvas: layer.canvas, position: editor.history.position, before: context(layer.canvas).getImageData(0, 0, w, h) };
}

export function focusTool(editor: Editor, runner: OpRunner): Tool {
  const o = { mode: "radial" as "brush" | "radial" | "linear", blur: 12, bokeh: 30, invert: false, size: 120 };
  let session: Session | null = null;
  let focus: Uint8Array | null = null;
  let preview: PreviewSession | null = null;
  let result: HTMLCanvasElement | null = null;
  let shape: { x0: number; y0: number; x1: number; y1: number } | null = null;
  let last: { x: number; y: number } | null = null;

  function blurWeights(s: Session) {
    const { width: w, height: h } = s.layer.canvas;
    const doc = editor.doc!;
    const sel = doc.selection ? cropMask(doc.selection.mask, doc.width, doc.height, s.layer.x, s.layer.y, w, h) : null;
    const out = new Uint8Array(w * h);
    for (let i = 0; i < out.length; i++) {
      const f = focus![i];
      out[i] = Math.round((o.invert ? f : 255 - f) * (sel ? sel[i] / 255 : 1));
    }
    return out;
  }

  function rerun() {
    if (!session || !preview) return;
    runner.setMask(blurWeights(session));
    preview.update({ radius: o.blur, bokeh: o.bokeh });
  }

  function shapeFocus(s: Session) {
    if (!shape) return;
    const { width: w, height: h } = s.layer.canvas;
    const { x0, y0, x1, y1 } = shape;
    const len = Math.max(1, Math.hypot(x1 - x0, y1 - y0));
    const ux = (x1 - x0) / len, uy = (y1 - y0) / len;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const px = x + 0.5 - x0, py = y + 0.5 - y0;
        const d = o.mode === "radial" ? Math.hypot(px, py) / len : Math.abs(px * ux + py * uy) / len;
        focus![y * w + x] = Math.round((1 - smooth((d - 0.5) / 0.5)) * 255);
      }
    }
  }

  function begin() {
    session = startSession(editor, session);
    if (!session) return;
    const { width: w, height: h } = session.layer.canvas;
    focus = new Uint8Array(w * h);
    shape = { x0: w / 2, y0: h / 2, x1: w / 2 + Math.min(w, h) * 0.3, y1: h / 2 };
    shapeFocus(session);
    result = createCanvas(w, h);
    const shown = result;
    let ready = false;
    preview = new PreviewSession(
      runner,
      "lens-blur",
      (img) => {
        context(shown).putImageData(new ImageData(new Uint8ClampedArray(img.data), w, h), 0, 0);
        ready = true;
        editor.requestRender();
      },
      (err) => editor.notify(`Error: ${err.message}`),
    );
    runner.load({ data: session.before.data.slice(), width: w, height: h }, blurWeights(session));
    editor.preview = { layerId: session.layer.id, space: "layer", draw: (c, l) => c.drawImage(ready ? shown : l.canvas, 0, 0) };
    preview.update({ radius: o.blur, bokeh: o.bokeh });
  }

  function end() {
    session = null;
    focus = null;
    preview = null;
    result = null;
    shape = null;
    editor.preview = null;
    editor.requestRender();
  }

  async function apply() {
    if (!session || !preview) return;
    const s = session;
    const img = await preview.settled();
    if (!img) return;
    const { width: w, height: h } = s.layer.canvas;
    editor.exec(pixelEdit("Focus", pixelsOf(s.layer), { x: 0, y: 0, w, h }, s.before, new ImageData(new Uint8ClampedArray(img.data), w, h)));
    end();
    begin();
  }

  const local = (e: ToolEvent) => ({ x: e.x - session!.layer.x, y: e.y - session!.layer.y });

  return {
    id: "focus",
    label: "Focus / Bokeh",
    key: "j",
    icon: icons.focus,
    cursor: "crosshair",
    activate: begin,
    deactivate: end,
    down(e) {
      const fresh = startSession(editor, session);
      if (fresh !== session) begin();
      if (!session) return;
      const p = local(e);
      if (o.mode === "brush") {
        last = null;
        const { width: w, height: h } = session.layer.canvas;
        strokeMask(focus!, w, h, last, p.x, p.y, o.size / 2);
        last = p;
        rerun();
      } else shape = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
    },
    move(e) {
      if (!session) return;
      const p = local(e);
      if (o.mode === "brush") {
        if (!last) return;
        const { width: w, height: h } = session.layer.canvas;
        strokeMask(focus!, w, h, last, p.x, p.y, o.size / 2);
        last = p;
        rerun();
      } else if (shape) {
        shape.x1 = p.x;
        shape.y1 = p.y;
        editor.requestRender();
      }
    },
    up() {
      if (!session) return;
      if (o.mode !== "brush" && shape && Math.hypot(shape.x1 - shape.x0, shape.y1 - shape.y0) > 2) {
        shapeFocus(session);
        rerun();
      }
      last = null;
    },
    keydown(e) {
      if (e.key !== "Enter") return false;
      apply();
      return true;
    },
    overlay(ctx) {
      if (o.mode === "brush") return brushCursor(ctx, editor, o.size / 2);
      if (!session || !shape) return;
      const { layer } = session;
      const c = toScreen(editor.view, shape.x0 + layer.x, shape.y0 + layer.y);
      const r = Math.hypot(shape.x1 - shape.x0, shape.y1 - shape.y0) * editor.view.zoom;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = "#fff";
      ctx.beginPath();
      if (o.mode === "radial") {
        ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
        ctx.moveTo(c.x + r / 2, c.y);
        ctx.arc(c.x, c.y, r / 2, 0, Math.PI * 2);
      } else {
        const a = Math.atan2(shape.y1 - shape.y0, shape.x1 - shape.x0);
        const nx = -Math.sin(a) * 4000, ny = Math.cos(a) * 4000;
        for (const k of [-1, -0.5, 0.5, 1]) {
          const ox = Math.cos(a) * r * k, oy = Math.sin(a) * r * k;
          ctx.moveTo(c.x + ox - nx, c.y + oy - ny);
          ctx.lineTo(c.x + ox + nx, c.y + oy + ny);
        }
      }
      ctx.stroke();
      ctx.setLineDash([]);
    },
    options() {
      return el(
        "div",
        { class: "options" },
        el("span", { class: "field" }, "Mode", segmented([["radial", "Radial"], ["linear", "Linear"], ["brush", "Brush"]], () => o.mode, (v) => {
          o.mode = v;
          if (session && v === "brush") {
            focus!.fill(0);
            rerun();
          }
        })),
        slider("Size", 4, 1000, () => o.size, (v) => (o.size = v), "px").el,
        slider("Blur", 0, 100, () => o.blur, (v) => {
          o.blur = v;
          rerun();
        }, "px").el,
        slider("Bokeh", 0, 100, () => o.bokeh, (v) => {
          o.bokeh = v;
          rerun();
        }, "%").el,
        checkbox("Invert", () => o.invert, (v) => {
          o.invert = v;
          rerun();
        }),
        button("Reset", () => {
          end();
          begin();
        }),
        button("Apply", () => apply(), "primary"),
      );
    },
  };
}

export function disperseTool(editor: Editor): Tool {
  const o = { mode: "mask" as "mask" | "effect", size: 50, angle: 0, distance: 200, piece: 6, amount: 80 };
  let session: Session | null = null;
  let mask: Uint8Array | null = null;
  let shown: HTMLCanvasElement | null = null;
  let last: { x: number; y: number } | null = null;
  let effect: Img | null = null;

  function begin() {
    session = startSession(editor, session);
    if (!session) return;
    const { width: w, height: h } = session.layer.canvas;
    mask = new Uint8Array(w * h);
    shown = createCanvas(w, h);
    effect = null;
    draw();
    const c = shown;
    editor.preview = { layerId: session.layer.id, space: "layer", draw: (ctx) => ctx.drawImage(c, 0, 0) };
  }

  function draw() {
    if (!session || !mask || !shown) return;
    const { width: w, height: h } = session.layer.canvas;
    const src: Img = { data: session.before.data, width: w, height: h };
    let out: Uint8ClampedArray;
    if (o.mode === "effect") {
      effect = disperse(src, mask, { angle: o.angle, distance: o.distance, size: o.piece, amount: o.amount });
      out = effect.data;
    } else {
      out = new Uint8ClampedArray(src.data);
      for (let i = 0; i < mask.length; i++) {
        const a = (mask[i] / 255) * 0.55;
        if (!a) continue;
        out[i * 4] += (255 - out[i * 4]) * a;
        out[i * 4 + 1] *= 1 - a;
        out[i * 4 + 2] *= 1 - a;
        out[i * 4 + 3] = Math.max(out[i * 4 + 3], a * 255);
      }
    }
    context(shown).putImageData(new ImageData(new Uint8ClampedArray(out), w, h), 0, 0);
    editor.requestRender();
  }

  function end() {
    session = null;
    mask = null;
    shown = null;
    effect = null;
    editor.preview = null;
    editor.requestRender();
  }

  function apply() {
    if (!session || !mask) return;
    if (o.mode !== "effect") {
      o.mode = "effect";
      draw();
    }
    if (!effect) return;
    const s = session;
    const { width: w, height: h } = s.layer.canvas;
    editor.exec(pixelEdit("Disperse", pixelsOf(s.layer), { x: 0, y: 0, w, h }, s.before, new ImageData(new Uint8ClampedArray(effect.data), w, h)));
    end();
    begin();
  }

  return {
    id: "disperse",
    label: "Disperse",
    key: "y",
    icon: icons.disperse,
    cursor: "crosshair",
    activate: begin,
    deactivate: end,
    down(e) {
      const fresh = startSession(editor, session);
      if (fresh !== session) begin();
      if (!session || !mask || o.mode !== "mask") return;
      const { width: w, height: h } = session.layer.canvas;
      last = { x: e.x - session.layer.x, y: e.y - session.layer.y };
      strokeMask(mask, w, h, null, last.x, last.y, o.size / 2);
      draw();
    },
    move(e) {
      if (!session || !mask || !last) return;
      const { width: w, height: h } = session.layer.canvas;
      const p = { x: e.x - session.layer.x, y: e.y - session.layer.y };
      strokeMask(mask, w, h, last, p.x, p.y, o.size / 2);
      last = p;
      draw();
    },
    up() {
      last = null;
    },
    keydown(e) {
      if (e.key !== "Enter") return false;
      apply();
      return true;
    },
    overlay: (ctx) => {
      if (o.mode === "mask") brushCursor(ctx, editor, o.size / 2);
    },
    options() {
      const effectOnly = (control: HTMLElement) => {
        control.addEventListener("input", draw);
        return control;
      };
      return el(
        "div",
        { class: "options" },
        el("span", { class: "field" }, "Mode", segmented([["mask", "Mask"], ["effect", "Effect"]], () => o.mode, (v) => {
          o.mode = v;
          draw();
        })),
        slider("Size", 4, 1000, () => o.size, (v) => (o.size = v), "px").el,
        effectOnly(slider("Direction", -180, 180, () => o.angle, (v) => (o.angle = v), "°").el),
        effectOnly(slider("Distance", 0, 2000, () => o.distance, (v) => (o.distance = v), "px").el),
        effectOnly(slider("Pieces", 1, 60, () => o.piece, (v) => (o.piece = v), "px").el),
        effectOnly(slider("Amount", 0, 100, () => o.amount, (v) => (o.amount = v), "%").el),
        button("Reset", () => {
          end();
          begin();
        }),
        button("Apply", apply, "primary"),
      );
    },
  };
}
