import type { Rect } from "./geometry";
import { createImg, sample, type Img } from "./ops/img";

export type Turn = "cw" | "ccw";
export type Axis = "h" | "v";
export type StrokePosition = "inside" | "center" | "outside";
export type Matrix3 = number[];

const INF = 1e20;

function dt1d(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array) {
  let k = 0;
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
  }
}

export function distanceTransform(feature: (i: number) => boolean, w: number, h: number): Float32Array {
  const n = Math.max(w, h);
  const f = new Float64Array(n);
  const d = new Float64Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  const grid = new Float64Array(w * h);
  for (let i = 0; i < grid.length; i++) grid[i] = feature(i) ? 0 : INF;
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = grid[y * w + x];
    dt1d(f, h, d, v, z);
    for (let y = 0; y < h; y++) grid[y * w + x] = d[y];
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = grid[y * w + x];
    dt1d(f, w, d, v, z);
    for (let x = 0; x < w; x++) grid[y * w + x] = d[x];
  }
  return Float32Array.from(grid, Math.sqrt);
}

export function strokeMask(mask: Uint8Array, w: number, h: number, width: number, position: StrokePosition): Uint8Array {
  const inner = position === "inside" ? width : position === "center" ? width / 2 : 0;
  const outer = position === "outside" ? width : position === "center" ? width / 2 : 0;
  const toSelected = outer > 0 ? distanceTransform((i) => mask[i] >= 128, w, h) : null;
  const toUnselected = inner > 0 ? distanceTransform((i) => mask[i] < 128, w, h) : null;
  const out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) {
    const selected = mask[i] >= 128;
    const reach = selected ? inner : outer;
    const dist = selected ? toUnselected?.[i] : toSelected?.[i];
    if (!reach || dist === undefined) continue;
    out[i] = Math.round(Math.min(1, Math.max(0, reach + 1 - dist)) * 255);
  }
  return out;
}

export function maskBounds(mask: Uint8Array, w: number, h: number): Rect | null {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

export function rotateMask(mask: Uint8Array, w: number, h: number, turn: Turn): Uint8Array {
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const nx = turn === "cw" ? h - 1 - y : y;
      const ny = turn === "cw" ? x : w - 1 - x;
      out[ny * h + nx] = mask[y * w + x];
    }
  }
  return out;
}

export function flipMask(mask: Uint8Array, w: number, h: number, axis: Axis): Uint8Array {
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      out[y * w + x] = axis === "h" ? mask[y * w + (w - 1 - x)] : mask[(h - 1 - y) * w + x];
    }
  }
  return out;
}

export function rotateRect(r: Rect, w: number, h: number, turn: Turn): Rect {
  return turn === "cw" ? { x: h - (r.y + r.h), y: r.x, w: r.h, h: r.w } : { x: r.y, y: w - (r.x + r.w), w: r.h, h: r.w };
}

export function flipRect(r: Rect, w: number, h: number, axis: Axis): Rect {
  return axis === "h" ? { ...r, x: w - (r.x + r.w) } : { ...r, y: h - (r.y + r.h) };
}

export function anchorOffset(anchor: number, oldW: number, oldH: number, newW: number, newH: number) {
  const ax = anchor % 3;
  const ay = Math.floor(anchor / 3);
  return { x: Math.round(((newW - oldW) * ax) / 2), y: Math.round(((newH - oldH) * ay) / 2) };
}

export function solveHomography(src: [number, number][], dst: [number, number][]): Matrix3 {
  const A: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i];
    const [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let c = 0; c < 8; c++) {
    let pivot = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[pivot][c])) pivot = r;
    [A[c], A[pivot]] = [A[pivot], A[c]];
    if (Math.abs(A[c][c]) < 1e-12) throw new Error("The corners are degenerate.");
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const k = A[r][c] / A[c][c];
      for (let j = c; j < 9; j++) A[r][j] -= k * A[c][j];
    }
  }
  return [...A.map((row, i) => row[8] / row[i]), 1];
}

export function applyHomography(H: Matrix3, x: number, y: number): [number, number] {
  const w = H[6] * x + H[7] * y + H[8];
  return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
}

export type Quad = [[number, number], [number, number], [number, number], [number, number]];

export function warpToQuad(src: Img, quad: Quad, bounds: Rect): Img {
  const { width: w, height: h } = src;
  const inverse = solveHomography(quad, [[0, 0], [w, 0], [w, h], [0, h]]);
  const out = createImg(bounds.w, bounds.h);
  const d = out.data;
  const px = [0, 0, 0, 0];
  for (let y = 0, i = 0; y < bounds.h; y++) {
    for (let x = 0; x < bounds.w; x++, i += 4) {
      const [u, v] = applyHomography(inverse, bounds.x + x + 0.5, bounds.y + y + 0.5);
      if (u < 0 || v < 0 || u > w || v > h) continue;
      sample(src, u - 0.5, v - 0.5, px);
      d[i] = px[0];
      d[i + 1] = px[1];
      d[i + 2] = px[2];
      d[i + 3] = px[3];
    }
  }
  return out;
}

export function quadBounds(quad: Quad): Rect {
  const xs = quad.map((p) => p[0]);
  const ys = quad.map((p) => p[1]);
  const x = Math.floor(Math.min(...xs));
  const y = Math.floor(Math.min(...ys));
  return { x, y, w: Math.ceil(Math.max(...xs)) - x, h: Math.ceil(Math.max(...ys)) - y };
}
