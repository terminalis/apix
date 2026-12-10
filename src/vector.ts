import type { Command } from "./history";
import { context, createCanvas, type Layer } from "./doc";

export interface Styles {
  outline: { on: boolean; color: string; width: number };
  shadow: { on: boolean; color: string; blur: number; dx: number; dy: number };
}

export interface TextContent {
  kind: "text";
  text: string;
  font: string;
  size: number;
  color: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  caps: boolean;
  align: "left" | "center" | "right" | "justify";
  lineHeight: number;
  letterSpacing: number;
  curve: number;
  background: { on: boolean; color: string; padding: number };
}

export type ShapeType = "rect" | "rounded" | "ellipse" | "line" | "star";

export interface ShapeContent {
  kind: "shape";
  type: ShapeType;
  fill: string | null;
  radius: number;
  points: number;
  inner: number;
}

export interface FrameContent {
  kind: "frame";
  shape: Exclude<ShapeType, "line">;
  image: HTMLCanvasElement | null;
  fit: "cover" | "contain";
}

export type Vector = (TextContent | ShapeContent | FrameContent) & {
  w: number;
  h: number;
  rotation: number;
  flipX: boolean;
  flipY: boolean;
  styles: Styles;
};

export const FONTS = [
  "Arial", "Helvetica", "Verdana", "Tahoma", "Trebuchet MS", "Segoe UI", "Georgia", "Times New Roman",
  "Garamond", "Palatino Linotype", "Courier New", "Consolas", "Impact", "Comic Sans MS", "system-ui",
  "serif", "sans-serif", "monospace",
];

export const defaultStyles = (): Styles => ({
  outline: { on: false, color: "#000000", width: 4 },
  shadow: { on: false, color: "#000000", blur: 8, dx: 4, dy: 4 },
});

export interface Line {
  text: string;
  width: number;
  last: boolean;
}

export function wrapLines(text: string, maxWidth: number, measure: (s: string) => number): Line[] {
  const lines: Line[] = [];
  for (const paragraph of text.split("\n")) {
    const words = paragraph.split(/ +/).filter((w, _i, all) => w || all.length === 1);
    let current = "";
    const push = (s: string) => lines.push({ text: s, width: measure(s), last: false });
    for (let word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (measure(candidate) <= maxWidth) {
        current = candidate;
        continue;
      }
      if (current) push(current);
      current = "";
      while (measure(word) > maxWidth && word.length > 1) {
        let n = word.length - 1;
        while (n > 1 && measure(word.slice(0, n)) > maxWidth) n--;
        push(word.slice(0, n));
        word = word.slice(n);
      }
      current = word;
    }
    lines.push({ text: current, width: measure(current), last: true });
  }
  return lines;
}

export function justifyGap(text: string, wordsWidth: number, maxWidth: number) {
  const gaps = (text.match(/ /g) ?? []).length;
  return gaps ? (maxWidth - wordsWidth) / gaps : 0;
}

export function starPoints(points: number, inner: number, w: number, h: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 ? inner : 1;
    const a = (i * Math.PI) / points - Math.PI / 2;
    out.push([w / 2 + (Math.cos(a) * r * w) / 2, h / 2 + (Math.sin(a) * r * h) / 2]);
  }
  return out;
}

export function fitRect(iw: number, ih: number, bw: number, bh: number, mode: "cover" | "contain") {
  const s = mode === "cover" ? Math.max(bw / iw, bh / ih) : Math.min(bw / iw, bh / ih);
  const w = iw * s;
  const h = ih * s;
  return { x: (bw - w) / 2, y: (bh - h) / 2, w, h };
}

export function rotatedSize(w: number, h: number, degrees: number) {
  const a = (degrees * Math.PI) / 180;
  const c = Math.abs(Math.cos(a));
  const s = Math.abs(Math.sin(a));
  return { w: w * c + h * s, h: w * s + h * c };
}

export const recenter = (start: number, oldSize: number, newSize: number) => Math.round(start + oldSize / 2 - newSize / 2);

const fontString = (t: TextContent, size = t.size) =>
  `${t.italic ? "italic " : ""}${t.bold ? "bold " : ""}${size}px ${/^[a-z-]+$/.test(t.font) ? t.font : `"${t.font}"`}`;

function textMetrics(t: TextContent & { w: number }) {
  const ctx = context(createCanvas(1, 1));
  ctx.font = fontString(t);
  ctx.letterSpacing = `${t.letterSpacing}px`;
  const shown = t.caps ? t.text.toUpperCase() : t.text;
  const lines = wrapLines(shown, Math.max(t.size, t.w), (s) => ctx.measureText(s).width);
  const lineHeight = t.size * t.lineHeight;
  const pad = t.background.on ? t.background.padding : 0;
  return { lines, lineHeight, pad, height: lines.length * lineHeight + pad * 2 };
}

export function textHeight(t: TextContent & { w: number }) {
  return Math.ceil(textMetrics(t).height);
}

function pathFor(ctx: CanvasRenderingContext2D, shape: Exclude<ShapeType, "line">, w: number, h: number, v: { radius?: number; points?: number; inner?: number }) {
  ctx.beginPath();
  if (shape === "rect") ctx.rect(0, 0, w, h);
  else if (shape === "rounded") ctx.roundRect(0, 0, w, h, Math.min(v.radius ?? 24, w / 2, h / 2));
  else if (shape === "ellipse") ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  else starPoints(v.points ?? 5, v.inner ?? 0.45, w, h).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

function applyShadow(ctx: CanvasRenderingContext2D, s: Styles) {
  if (!s.shadow.on) return;
  ctx.shadowColor = s.shadow.color;
  ctx.shadowBlur = s.shadow.blur;
  ctx.shadowOffsetX = s.shadow.dx;
  ctx.shadowOffsetY = s.shadow.dy;
}

function drawText(ctx: CanvasRenderingContext2D, t: TextContent & { w: number; styles: Styles }) {
  const m = textMetrics(t);
  if (t.background.on) {
    ctx.fillStyle = t.background.color;
    ctx.fillRect(0, 0, t.w, m.height);
  }
  ctx.font = fontString(t);
  ctx.letterSpacing = `${t.letterSpacing}px`;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = t.color;
  ctx.strokeStyle = t.styles.outline.color;
  ctx.lineWidth = t.styles.outline.width * 2;
  ctx.lineJoin = "round";
  applyShadow(ctx, t.styles);
  const inner = t.w - m.pad * 2;
  m.lines.forEach((line, i) => {
    const baseline = m.pad + i * m.lineHeight + (m.lineHeight + t.size * 0.7) / 2;
    const startX = t.align === "center" ? (inner - line.width) / 2 : t.align === "right" ? inner - line.width : 0;
    const x0 = m.pad + Math.max(0, startX);
    const glyph = (s: string, x: number, y: number) => {
      if (t.styles.outline.on) ctx.strokeText(s, x, y);
      ctx.fillText(s, x, y);
    };
    if (t.curve) {
      const span = (t.curve / 100) * Math.PI;
      const radius = (inner / Math.abs(span)) * (1 + (i * m.lineHeight) / Math.max(1, inner));
      const cx = m.pad + inner / 2;
      const cy = t.curve > 0 ? baseline + radius : baseline - radius;
      let along = -line.width / 2;
      for (const ch of line.text) {
        const cw = ctx.measureText(ch).width;
        const a = (along + cw / 2) / radius;
        ctx.save();
        ctx.translate(cx + Math.sin(a) * radius, cy - Math.cos(a) * radius * Math.sign(t.curve));
        ctx.rotate(t.curve > 0 ? a : -a);
        glyph(ch, -cw / 2, 0);
        ctx.restore();
        along += cw;
      }
      return;
    }
    if (t.align === "justify" && !line.last) {
      const words = line.text.split(" ");
      const gap = justifyGap(line.text, words.reduce((sum, w) => sum + ctx.measureText(w).width, 0), inner);
      let x = m.pad;
      for (const word of words) {
        glyph(word, x, baseline);
        x += ctx.measureText(word).width + gap;
      }
    } else glyph(line.text, x0, baseline);
    if (t.underline) {
      ctx.save();
      ctx.shadowColor = "transparent";
      ctx.fillRect(t.align === "justify" && !line.last ? m.pad : x0, baseline + t.size * 0.1, t.align === "justify" && !line.last ? inner : line.width, Math.max(1, t.size / 15));
      ctx.restore();
    }
  });
}

function drawShape(ctx: CanvasRenderingContext2D, s: ShapeContent & { w: number; h: number; styles: Styles }) {
  applyShadow(ctx, s.styles);
  ctx.strokeStyle = s.styles.outline.color;
  ctx.lineWidth = s.styles.outline.width;
  if (s.type === "line") {
    ctx.lineCap = "round";
    ctx.lineWidth = s.h;
    ctx.strokeStyle = s.fill ?? s.styles.outline.color;
    ctx.beginPath();
    ctx.moveTo(s.h / 2, s.h / 2);
    ctx.lineTo(s.w - s.h / 2, s.h / 2);
    ctx.stroke();
    return;
  }
  pathFor(ctx, s.type, s.w, s.h, s);
  if (s.fill) {
    ctx.fillStyle = s.fill;
    ctx.fill();
  }
  if (s.styles.outline.on) {
    if (s.fill) ctx.shadowColor = "transparent";
    ctx.stroke();
  }
}

function drawFrame(ctx: CanvasRenderingContext2D, f: FrameContent & { w: number; h: number; styles: Styles }) {
  pathFor(ctx, f.shape, f.w, f.h, { radius: 24, points: 5, inner: 0.45 });
  ctx.save();
  applyShadow(ctx, f.styles);
  ctx.fillStyle = "#b8b8bc";
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.clip();
  if (f.image) {
    ctx.clearRect(0, 0, f.w, f.h);
    const r = fitRect(f.image.width, f.image.height, f.w, f.h, f.fit);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(f.image, r.x, r.y, r.w, r.h);
  } else {
    const s = Math.min(f.w, f.h) * 0.12;
    ctx.fillStyle = "#e8e8ec";
    ctx.fillRect(f.w / 2 - s, f.h / 2 - s / 6, s * 2, s / 3);
    ctx.fillRect(f.w / 2 - s / 6, f.h / 2 - s, s / 3, s * 2);
  }
  ctx.restore();
  if (f.styles.outline.on) {
    ctx.strokeStyle = f.styles.outline.color;
    ctx.lineWidth = f.styles.outline.width;
    ctx.stroke();
  }
}

export function renderVector(v: Vector): HTMLCanvasElement {
  const h = v.kind === "text" ? textHeight(v as TextContent & { w: number }) : v.h;
  const shadow = v.styles.shadow.on ? v.styles.shadow.blur * 2 + Math.max(Math.abs(v.styles.shadow.dx), Math.abs(v.styles.shadow.dy)) : 0;
  const outline = v.styles.outline.on ? v.styles.outline.width : 0;
  const curve = v.kind === "text" && v.curve ? (v as TextContent).size * 2 + Math.abs(v.curve) * 2 : 0;
  const margin = Math.ceil(shadow + outline + curve + 2);
  const content = createCanvas(Math.max(1, Math.ceil(v.w) + margin * 2), Math.max(1, Math.ceil(h) + margin * 2));
  const cc = context(content);
  cc.translate(margin, margin);
  if (v.kind === "text") drawText(cc, v as TextContent & { w: number; styles: Styles });
  else if (v.kind === "shape") drawShape(cc, v as ShapeContent & { w: number; h: number; styles: Styles });
  else drawFrame(cc, v as FrameContent & { w: number; h: number; styles: Styles });
  if (!v.rotation && !v.flipX && !v.flipY) return content;
  const size = rotatedSize(content.width, content.height, v.rotation);
  const out = createCanvas(Math.ceil(size.w), Math.ceil(size.h));
  const oc = context(out);
  oc.save();
  oc.translate(out.width / 2, out.height / 2);
  oc.rotate((v.rotation * Math.PI) / 180);
  oc.scale(v.flipX ? -1 : 1, v.flipY ? -1 : 1);
  oc.imageSmoothingQuality = "high";
  oc.drawImage(content, -content.width / 2, -content.height / 2);
  oc.restore();
  return out;
}

export interface VectorState {
  vector: Vector | null;
  canvas: HTMLCanvasElement;
  x: number;
  y: number;
}

export const stateOf = (l: Layer): VectorState => ({ vector: l.vector, canvas: l.canvas, x: l.x, y: l.y });

export function rendered(l: Layer, vector: Vector): VectorState {
  const canvas = renderVector(vector);
  return { vector, canvas, x: recenter(l.x, l.canvas.width, canvas.width), y: recenter(l.y, l.canvas.height, canvas.height) };
}

export function applyState(l: Layer, s: VectorState) {
  l.vector = s.vector;
  l.canvas = s.canvas;
  l.x = s.x;
  l.y = s.y;
}

export function changeVector(label: string, layer: Layer, before: VectorState, after: VectorState): Command {
  return { label, redo: () => applyState(layer, after), undo: () => applyState(layer, before) };
}

export const kindName = (l: Layer) => (l.vector ? { text: "text", shape: "shape", frame: "frame" }[l.vector.kind] : "image");

export function transformVector(v: Vector, t: { sx?: number; sy?: number; rotate?: number; flipX?: boolean; flipY?: boolean }): Vector {
  const sx = t.sx ?? 1;
  const sy = t.sy ?? 1;
  const out = {
    ...v,
    w: Math.max(1, v.w * Math.abs(sx)),
    h: Math.max(1, v.h * Math.abs(sy)),
    rotation: (((v.rotation + (t.rotate ?? 0)) % 360) + 360) % 360,
    flipX: v.flipX !== (sx < 0) !== !!t.flipX,
    flipY: v.flipY !== (sy < 0) !== !!t.flipY,
  } as Vector;
  if (out.kind === "text") out.size = Math.max(1, (v as TextContent).size * Math.abs(sy));
  return out;
}
