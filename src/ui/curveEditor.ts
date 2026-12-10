import { curveLut } from "../ops/curves";
import type { CurveSet, Point } from "../ops/types";
import { el } from "./controls";

const SIZE = 256;
const HIT = 7;
const CHANNEL_COLORS: Record<keyof CurveSet, string> = { rgb: "#e6e6ea", r: "#ff6b6b", g: "#6bdc8b", b: "#6ba8ff" };

export function drawHistogram(ctx: CanvasRenderingContext2D, hist: Uint32Array, w: number, h: number) {
  const max = Math.log1p(Math.max(...hist));
  ctx.fillStyle = "rgba(255,255,255,0.14)";
  for (let v = 0; v < 256; v++) {
    const bh = (Math.log1p(hist[v]) / max) * h;
    ctx.fillRect((v / 256) * w, h - bh, w / 256 + 0.5, bh);
  }
}

export function histogramCanvas(hist: Uint32Array) {
  const c = el("canvas", { class: "histogram", width: SIZE, height: 80 });
  const ctx = c.getContext("2d") as CanvasRenderingContext2D;
  ctx.fillStyle = "#141518";
  ctx.fillRect(0, 0, SIZE, 80);
  drawHistogram(ctx, hist, SIZE, 80);
  return c;
}

export function curveEditor(curves: CurveSet, hist: Uint32Array, onChange: () => void) {
  let channel: keyof CurveSet = "rgb";
  let drag: number | null = null;
  const dpr = window.devicePixelRatio;
  const canvas = el("canvas", { class: "curve-canvas", width: SIZE * dpr, height: SIZE * dpr });
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const picker = el("select");
  for (const [v, label] of [["rgb", "RGB"], ["r", "Red"], ["g", "Green"], ["b", "Blue"]]) picker.append(el("option", { value: v }, label));
  picker.addEventListener("change", () => {
    channel = picker.value as keyof CurveSet;
    draw();
  });

  const pts = () => curves[channel];

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#141518";
    ctx.fillRect(0, 0, SIZE, SIZE);
    drawHistogram(ctx, hist, SIZE, SIZE);
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.beginPath();
    for (const f of [0.25, 0.5, 0.75]) {
      ctx.moveTo(f * SIZE, 0);
      ctx.lineTo(f * SIZE, SIZE);
      ctx.moveTo(0, f * SIZE);
      ctx.lineTo(SIZE, f * SIZE);
    }
    ctx.moveTo(0, SIZE);
    ctx.lineTo(SIZE, 0);
    ctx.stroke();
    const lut = curveLut(pts());
    ctx.strokeStyle = CHANNEL_COLORS[channel];
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let x = 0; x < 256; x++) {
      const y = SIZE - 0.5 - lut[x];
      if (x === 0) ctx.moveTo(x + 0.5, y);
      else ctx.lineTo(x + 0.5, y);
    }
    ctx.stroke();
    ctx.fillStyle = CHANNEL_COLORS[channel];
    for (const [x, y] of pts()) ctx.fillRect(x - 3.5, SIZE - 1 - y - 3.5, 7, 7);
  }

  function pos(e: PointerEvent): Point {
    const r = canvas.getBoundingClientRect();
    const x = Math.round(((e.clientX - r.left) / r.width) * 255);
    const y = Math.round(255 - ((e.clientY - r.top) / r.height) * 255);
    return [Math.min(255, Math.max(0, x)), Math.min(255, Math.max(0, y))];
  }

  function sortPoints() {
    const moving = drag === null ? null : pts()[drag];
    pts().sort((a, b) => a[0] - b[0]);
    if (moving) drag = pts().indexOf(moving);
  }

  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    const [x, y] = pos(e);
    const hit = pts().findIndex(([px, py]) => Math.abs(px - x) <= HIT && Math.abs(py - y) <= HIT);
    if (hit >= 0) drag = hit;
    else {
      pts().push([x, y]);
      drag = pts().length - 1;
      sortPoints();
      onChange();
    }
    draw();
  });

  canvas.addEventListener("pointermove", (e) => {
    if (drag === null) return;
    const list = pts();
    const [x, y] = pos(e);
    const lo = drag > 0 ? list[drag - 1][0] + 1 : 0;
    const hi = drag < list.length - 1 ? list[drag + 1][0] - 1 : 255;
    list[drag] = [Math.min(hi, Math.max(lo, x)), y];
    draw();
    onChange();
  });

  canvas.addEventListener("pointerup", () => (drag = null));

  canvas.addEventListener("dblclick", (e) => {
    const [x, y] = pos(e as PointerEvent);
    const list = pts();
    const hit = list.findIndex(([px, py]) => Math.abs(px - x) <= HIT && Math.abs(py - y) <= HIT);
    if (hit > 0 && hit < list.length - 1) {
      list.splice(hit, 1);
      draw();
      onChange();
    }
  });

  draw();
  return {
    el: el("div", { class: "curve-editor" }, el("label", { class: "field" }, "Channel", picker), canvas, el("p", { class: "hint" }, "Click to add a point, drag to shape, double-click to remove.")),
    redraw: draw,
  };
}
