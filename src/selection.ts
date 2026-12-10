import { createCanvas } from "./doc";
import type { Img } from "./ops/img";

export type SelectMode = "new" | "add" | "subtract" | "intersect";

export interface Selection {
  mask: Uint8Array;
  canvas: HTMLCanvasElement;
  segments: Float32Array;
}

export function combine(base: Uint8Array | null, shape: Uint8Array, mode: SelectMode): Uint8Array {
  const out = new Uint8Array(shape.length);
  for (let i = 0; i < shape.length; i++) {
    const a = base ? base[i] : 0;
    const b = shape[i];
    out[i] = mode === "new" ? b : mode === "add" ? Math.max(a, b) : mode === "subtract" ? Math.min(a, 255 - b) : Math.min(a, b);
  }
  return out;
}

export function invertMask(mask: Uint8Array) {
  return mask.map((v) => 255 - v);
}

export function isEmpty(mask: Uint8Array) {
  for (let i = 0; i < mask.length; i++) if (mask[i]) return false;
  return true;
}

export function encode(mask: Uint8Array): Uint32Array {
  const runs: number[] = [];
  let i = 0;
  while (i < mask.length) {
    const v = mask[i];
    let j = i + 1;
    while (j < mask.length && mask[j] === v) j++;
    runs.push(v, j - i);
    i = j;
  }
  return Uint32Array.from(runs);
}

export function decode(runs: Uint32Array, length: number): Uint8Array {
  const out = new Uint8Array(length);
  for (let i = 0, at = 0; i < runs.length; i += 2) {
    out.fill(runs[i], at, at + runs[i + 1]);
    at += runs[i + 1];
  }
  return out;
}

export function cropMask(mask: Uint8Array, w: number, h: number, x: number, y: number, lw: number, lh: number) {
  const out = new Uint8Array(lw * lh);
  for (let ly = 0; ly < lh; ly++) {
    const dy = y + ly;
    if (dy < 0 || dy >= h) continue;
    for (let lx = 0; lx < lw; lx++) {
      const dx = x + lx;
      if (dx >= 0 && dx < w) out[ly * lw + lx] = mask[dy * w + dx];
    }
  }
  return out;
}

export function edgeSegments(mask: Uint8Array, w: number, h: number): Float32Array {
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] >= 128;
  const out: number[] = [];
  for (let y = 0; y <= h; y++) {
    let start = -1;
    for (let x = 0; x <= w; x++) {
      const edge = x < w && on(x, y - 1) !== on(x, y);
      if (edge && start < 0) start = x;
      if (!edge && start >= 0) {
        out.push(start, y, x, y);
        start = -1;
      }
    }
  }
  const open = new Int32Array(w + 1).fill(-1);
  for (let y = 0; y <= h; y++) {
    for (let x = 0; x <= w; x++) {
      const edge = y < h && on(x - 1, y) !== on(x, y);
      if (edge && open[x] < 0) open[x] = y;
      if (!edge && open[x] >= 0) {
        out.push(x, open[x], x, y);
        open[x] = -1;
      }
    }
  }
  return Float32Array.from(out);
}

export function floodSelect(img: Img, sx: number, sy: number, tolerance: number, contiguous: boolean): Uint8Array {
  const { width: w, height: h, data: d } = img;
  const out = new Uint8Array(w * h);
  if (sx < 0 || sy < 0 || sx >= w || sy >= h) return out;
  const s = (sy * w + sx) * 4;
  const seed = [d[s], d[s + 1], d[s + 2], d[s + 3]];
  const match = (p: number) => {
    const i = p * 4;
    return (
      Math.abs(d[i] - seed[0]) <= tolerance &&
      Math.abs(d[i + 1] - seed[1]) <= tolerance &&
      Math.abs(d[i + 2] - seed[2]) <= tolerance &&
      Math.abs(d[i + 3] - seed[3]) <= tolerance
    );
  };
  if (!contiguous) {
    for (let p = 0; p < w * h; p++) if (match(p)) out[p] = 255;
    return out;
  }
  const stack = [sx, sy];
  while (stack.length) {
    const y = stack.pop() as number;
    let x = stack.pop() as number;
    while (x > 0 && !out[y * w + x - 1] && match(y * w + x - 1)) x--;
    let up = false;
    let down = false;
    for (; x < w && !out[y * w + x] && match(y * w + x); x++) {
      out[y * w + x] = 255;
      if (y > 0) {
        const m = !out[(y - 1) * w + x] && match((y - 1) * w + x);
        if (m && !up) stack.push(x, y - 1);
        up = m;
      }
      if (y < h - 1) {
        const m = !out[(y + 1) * w + x] && match((y + 1) * w + x);
        if (m && !down) stack.push(x, y + 1);
        down = m;
      }
    }
  }
  return out;
}

export function maskCanvas(mask: Uint8Array, w: number, h: number) {
  const c = createCanvas(w, h);
  const img = new ImageData(w, h);
  for (let i = 0; i < mask.length; i++) img.data[i * 4 + 3] = mask[i];
  (c.getContext("2d") as CanvasRenderingContext2D).putImageData(img, 0, 0);
  return c;
}

export function maskFromCanvas(c: HTMLCanvasElement) {
  const d = (c.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D).getImageData(0, 0, c.width, c.height).data;
  const mask = new Uint8Array(c.width * c.height);
  for (let i = 0; i < mask.length; i++) mask[i] = d[i * 4 + 3];
  return mask;
}

export function makeSelection(mask: Uint8Array, w: number, h: number): Selection | null {
  if (isEmpty(mask)) return null;
  return { mask, canvas: maskCanvas(mask, w, h), segments: edgeSegments(mask, w, h) };
}
