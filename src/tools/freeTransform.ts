import { placementOf, replaceCanvas } from "../commands";
import { changeVector, renderVector, stateOf, transformVector } from "../vector";
import { cloneCanvas, context, createCanvas, type Layer } from "../doc";
import type { Editor } from "../editor";
import { applyHomography, quadBounds, solveHomography, warpToQuad, type Quad } from "../transform";
import { button, el, twoTone } from "../ui/controls";
import { icons } from "../ui/icons";
import { toScreen } from "../view";
import type { Tool, ToolEvent } from "./tool";

type Mode = "free" | "distort";
type Grab = "move" | "rotate" | { corner: number } | { edge: number };

interface Affine {
  cx: number;
  cy: number;
  sx: number;
  sy: number;
  rot: number;
}

const HANDLE = 6;
const GRID = 10;
const SIGNS: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

const rotate = (x: number, y: number, a: number): [number, number] => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];

export function transformTool(editor: Editor, mode: Mode, onDone: () => void): Tool {
  let layer: Layer | null = null;
  let src: HTMLCanvasElement | null = null;
  let shown: HTMLCanvasElement | null = null;
  let affine: Affine = { cx: 0, cy: 0, sx: 1, sy: 1, rot: 0 };
  let quad: Quad = [[0, 0], [0, 0], [0, 0], [0, 0]];
  let drag: { grab: Grab; origin: ToolEvent; affine: Affine; quad: Quad } | null = null;
  let readout: HTMLElement | null = null;

  const w = () => src!.width;
  const h = () => src!.height;

  function corners(): Quad {
    if (mode === "distort") return quad;
    return SIGNS.map(([su, sv]) => {
      const [dx, dy] = rotate((su * w() * affine.sx) / 2, (sv * h() * affine.sy) / 2, affine.rot);
      return [affine.cx + dx, affine.cy + dy];
    }) as Quad;
  }

  function start() {
    layer = mode === "distort" ? editor.pixelLayer("Free distort") : editor.layer;
    if (!layer) return;
    src = layer.canvas;
    shown = src;
    if (layer.mask) {
      shown = cloneCanvas(src);
      const sc = context(shown);
      sc.globalCompositeOperation = "destination-in";
      sc.drawImage(layer.mask, 0, 0);
      sc.globalCompositeOperation = "source-over";
    }
    affine = { cx: layer.x + w() / 2, cy: layer.y + h() / 2, sx: 1, sy: 1, rot: 0 };
    quad = [[layer.x, layer.y], [layer.x + w(), layer.y], [layer.x + w(), layer.y + h()], [layer.x, layer.y + h()]];
    editor.preview = { layerId: layer.id, space: "doc", draw };
    editor.requestRender();
  }

  function draw(ctx: CanvasRenderingContext2D) {
    if (!shown) return;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    if (mode === "free") {
      ctx.translate(affine.cx, affine.cy);
      ctx.rotate(affine.rot);
      ctx.scale(affine.sx, affine.sy);
      ctx.drawImage(shown, -w() / 2, -h() / 2);
    } else drawWarped(ctx, shown);
    ctx.restore();
  }

  function drawWarped(ctx: CanvasRenderingContext2D, image: HTMLCanvasElement) {
    const H = solveHomography([[0, 0], [w(), 0], [w(), h()], [0, h()]], quad);
    const pt = (i: number, j: number) => {
      const u = (i / GRID) * w();
      const v = (j / GRID) * h();
      return { u, v, p: applyHomography(H, u, v) };
    };
    for (let j = 0; j < GRID; j++) {
      for (let i = 0; i < GRID; i++) {
        const a = pt(i, j), b = pt(i + 1, j), c = pt(i + 1, j + 1), d = pt(i, j + 1);
        triangle(ctx, image, a, b, c);
        triangle(ctx, image, a, c, d);
      }
    }
  }

  function triangle(ctx: CanvasRenderingContext2D, image: HTMLCanvasElement, ...t: { u: number; v: number; p: [number, number] }[]) {
    const [a, b, c] = t;
    const den = (b.u - a.u) * (c.v - a.v) - (c.u - a.u) * (b.v - a.v);
    if (Math.abs(den) < 1e-9) return;
    const m11 = ((b.p[0] - a.p[0]) * (c.v - a.v) - (c.p[0] - a.p[0]) * (b.v - a.v)) / den;
    const m12 = ((c.p[0] - a.p[0]) * (b.u - a.u) - (b.p[0] - a.p[0]) * (c.u - a.u)) / den;
    const m21 = ((b.p[1] - a.p[1]) * (c.v - a.v) - (c.p[1] - a.p[1]) * (b.v - a.v)) / den;
    const m22 = ((c.p[1] - a.p[1]) * (b.u - a.u) - (b.p[1] - a.p[1]) * (c.u - a.u)) / den;
    ctx.save();
    ctx.beginPath();
    const cx = (a.p[0] + b.p[0] + c.p[0]) / 3;
    const cy = (a.p[1] + b.p[1] + c.p[1]) / 3;
    for (const q of [a, b, c]) {
      const dx = q.p[0] - cx;
      const dy = q.p[1] - cy;
      const len = Math.hypot(dx, dy) || 1;
      ctx.lineTo(q.p[0] + (dx / len) * 0.6, q.p[1] + (dy / len) * 0.6);
    }
    ctx.closePath();
    ctx.clip();
    ctx.transform(m11, m21, m12, m22, a.p[0] - m11 * a.u - m12 * a.v, a.p[1] - m21 * a.u - m22 * a.v);
    ctx.drawImage(image, 0, 0);
    ctx.restore();
  }

  function finish(leave = true) {
    editor.preview = null;
    layer = null;
    src = null;
    shown = null;
    drag = null;
    editor.requestRender();
    if (leave) onDone();
  }

  function apply(leave = true) {
    if (!layer || !src) return finish(leave);
    if (layer.canvas !== src) {
      editor.notify("The layer changed during the transform; it was cancelled.");
      return finish(leave);
    }
    const q = corners();
    const b = quadBounds(q);
    if (b.w < 1 || b.h < 1 || b.w > 16384 || b.h > 16384) {
      editor.notify("The transformed layer would be too small or too large.");
      return finish(leave);
    }
    const render = (source: HTMLCanvasElement) => {
      const out = createCanvas(b.w, b.h);
      const ctx = context(out);
      if (mode === "free") {
        ctx.save();
        ctx.imageSmoothingQuality = "high";
        ctx.translate(affine.cx - b.x, affine.cy - b.y);
        ctx.rotate(affine.rot);
        ctx.scale(affine.sx, affine.sy);
        ctx.drawImage(source, -w() / 2, -h() / 2);
        ctx.restore();
      } else {
        const img = warpToQuad({ data: context(source).getImageData(0, 0, w(), h()).data, width: w(), height: h() }, q, b);
        ctx.putImageData(new ImageData(new Uint8ClampedArray(img.data), b.w, b.h), 0, 0);
      }
      return out;
    };
    const l = layer;
    if (l.vector && mode === "free") {
      const v = transformVector(l.vector, { sx: affine.sx, sy: affine.sy, rotate: (affine.rot * 180) / Math.PI });
      const out = renderVector(v);
      const next = { vector: v, canvas: out, x: Math.round(affine.cx - out.width / 2), y: Math.round(affine.cy - out.height / 2) };
      editor.exec(changeVector("Free transform", l, stateOf(l), next));
      finish(leave);
      return;
    }
    const after = { canvas: render(src), mask: l.mask && render(l.mask), x: b.x, y: b.y };
    editor.exec(replaceCanvas(mode === "free" ? "Free transform" : "Free distort", l, placementOf(l), after));
    finish(leave);
  }

  function hit(e: ToolEvent): Grab {
    const q = corners().map(([x, y]) => toScreen(editor.view, x, y));
    for (let i = 0; i < 4; i++) if (Math.hypot(q[i].x - e.sx, q[i].y - e.sy) <= HANDLE + 2) return { corner: i };
    if (mode === "free") {
      for (let i = 0; i < 4; i++) {
        const a = q[i];
        const b = q[(i + 1) % 4];
        if (Math.hypot((a.x + b.x) / 2 - e.sx, (a.y + b.y) / 2 - e.sy) <= HANDLE + 2) return { edge: i };
      }
    }
    return mode === "free" && !inside(q, e.sx, e.sy) ? "rotate" : "move";
  }

  function inside(q: { x: number; y: number }[], x: number, y: number) {
    let c = false;
    for (let i = 0, j = 3; i < 4; j = i++) {
      if (q[i].y > y !== q[j].y > y && x < ((q[j].x - q[i].x) * (y - q[i].y)) / (q[j].y - q[i].y) + q[i].x) c = !c;
    }
    return c;
  }

  function scaleTo(e: ToolEvent, a0: Affine, su: number, sv: number) {
    const ox = a0.cx + rotate((-su * w() * a0.sx) / 2, (-sv * h() * a0.sy) / 2, a0.rot)[0];
    const oy = a0.cy + rotate((-su * w() * a0.sx) / 2, (-sv * h() * a0.sy) / 2, a0.rot)[1];
    const [lx, ly] = rotate(e.x - ox, e.y - oy, -a0.rot);
    let sx = su ? lx / (su * w()) : a0.sx;
    let sy = sv ? ly / (sv * h()) : a0.sy;
    if (e.shift && su && sv) {
      const f = Math.max(Math.abs(sx / a0.sx), Math.abs(sy / a0.sy));
      sx = Math.sign(sx || 1) * Math.abs(a0.sx) * f;
      sy = Math.sign(sy || 1) * Math.abs(a0.sy) * f;
    }
    const [hx, hy] = rotate((su * w() * sx) / 2, (sv * h() * sy) / 2, a0.rot);
    affine = { ...a0, sx, sy, cx: ox + hx, cy: oy + hy };
  }

  const cursorFor = (g: Grab) => (g === "move" ? "move" : g === "rotate" ? "alias" : "crosshair");

  return {
    id: mode === "free" ? "free-transform" : "free-distort",
    label: mode === "free" ? "Free transform" : "Free distort",
    key: "",
    icon: icons.move,
    cursor: "move",
    activate: start,
    deactivate() {
      if (layer) apply(false);
    },
    cursorAt: (e) => cursorFor(drag?.grab ?? hit(e)),
    down(e) {
      if (!src) return;
      drag = { grab: hit(e), origin: e, affine: { ...affine }, quad: quad.map((p) => [...p]) as Quad };
    },
    move(e) {
      if (!drag) return;
      const { grab, origin, affine: a0, quad: q0 } = drag;
      const dx = e.x - origin.x;
      const dy = e.y - origin.y;
      if (grab === "move") {
        affine = { ...a0, cx: a0.cx + dx, cy: a0.cy + dy };
        quad = q0.map(([x, y]) => [x + dx, y + dy]) as Quad;
      } else if (grab === "rotate") {
        let rot = a0.rot + Math.atan2(e.y - a0.cy, e.x - a0.cx) - Math.atan2(origin.y - a0.cy, origin.x - a0.cx);
        if (e.shift) rot = Math.round(rot / (Math.PI / 12)) * (Math.PI / 12);
        affine = { ...a0, rot };
      } else if ("corner" in grab) {
        if (mode === "distort") {
          quad = q0.map((p) => [...p]) as Quad;
          quad[grab.corner] = [q0[grab.corner][0] + dx, q0[grab.corner][1] + dy];
        } else scaleTo(e, a0, SIGNS[grab.corner][0], SIGNS[grab.corner][1]);
      } else {
        const [su, sv] = [[0, -1], [1, 0], [0, 1], [-1, 0]][grab.edge];
        scaleTo(e, a0, su, sv);
      }
      editor.requestRender();
    },
    up() {
      drag = null;
    },
    keydown(e) {
      if (e.key === "Enter") apply();
      else if (e.key === "Escape") finish();
      else return false;
      return true;
    },
    overlay(ctx) {
      if (!src) return;
      const q = corners().map(([x, y]) => toScreen(editor.view, x, y));
      ctx.beginPath();
      q.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.lineWidth = 1;
      twoTone(ctx, () => ctx.stroke());
      const handles = mode === "free" ? [...q, ...q.map((p, i) => ({ x: (p.x + q[(i + 1) % 4].x) / 2, y: (p.y + q[(i + 1) % 4].y) / 2 }))] : q;
      ctx.fillStyle = "#fff";
      ctx.strokeStyle = "#222";
      for (const p of handles) {
        ctx.fillRect(p.x - 4, p.y - 4, 8, 8);
        ctx.strokeRect(p.x - 4.5, p.y - 4.5, 9, 9);
      }
      if (readout && mode === "free") {
        readout.textContent = `W ${Math.round(affine.sx * 100)}%  H ${Math.round(affine.sy * 100)}%  ${Math.round((affine.rot * 180) / Math.PI)}°`;
      }
    },
    options() {
      readout = el("span", { class: "readout" });
      const hint = mode === "free" ? "Drag handles to scale (Shift keeps proportions); drag outside the box to rotate (Shift snaps 15°)." : "Drag the corners.";
      return el("div", { class: "options" }, readout, el("span", { class: "hint" }, hint), button("Apply", () => apply(), "primary"), button("Cancel", () => finish()));
    },
  };
}

