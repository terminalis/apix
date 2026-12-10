import type { Lut3D, Point } from "./types";

export function curveLut(points: Point[]): Uint8ClampedArray {
  const pts = [...points].sort((a, b) => a[0] - b[0]);
  const lut = new Uint8ClampedArray(256);
  const n = pts.length;
  if (n === 1) return lut.fill(pts[0][1]);
  const dx: number[] = [];
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(pts[i + 1][0] - pts[i][0] || 1e-6);
    slope.push((pts[i + 1][1] - pts[i][1]) / dx[i]);
  }
  const m: number[] = [slope[0]];
  for (let i = 1; i < n - 1; i++) m.push(slope[i - 1] * slope[i] <= 0 ? 0 : (slope[i - 1] + slope[i]) / 2);
  m.push(slope[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (slope[i] === 0) {
      m[i] = m[i + 1] = 0;
      continue;
    }
    const a = m[i] / slope[i];
    const b = m[i + 1] / slope[i];
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * slope[i];
      m[i + 1] = t * b * slope[i];
    }
  }
  let seg = 0;
  for (let x = 0; x < 256; x++) {
    if (x <= pts[0][0]) {
      lut[x] = Math.round(pts[0][1]);
      continue;
    }
    if (x >= pts[n - 1][0]) {
      lut[x] = Math.round(pts[n - 1][1]);
      continue;
    }
    while (x > pts[seg + 1][0]) seg++;
    const h = dx[seg];
    const t = (x - pts[seg][0]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    const y =
      (2 * t3 - 3 * t2 + 1) * pts[seg][1] +
      (t3 - 2 * t2 + t) * h * m[seg] +
      (-2 * t3 + 3 * t2) * pts[seg + 1][1] +
      (t3 - t2) * h * m[seg + 1];
    lut[x] = Math.round(y);
  }
  return lut;
}

export function parseCube(text: string): Lut3D {
  let size = 0;
  const values: number[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("LUT_3D_SIZE")) {
      size = parseInt(line.split(/\s+/)[1], 10);
      continue;
    }
    if (/^[A-Z_]/.test(line)) continue;
    const parts = line.split(/\s+/).map(Number);
    if (parts.length === 3 && parts.every(Number.isFinite)) values.push(...parts);
  }
  if (size < 2) throw new Error("Not a 3D .cube LUT (missing LUT_3D_SIZE).");
  if (values.length !== size * size * size * 3) throw new Error(`Expected ${size ** 3} LUT entries, found ${values.length / 3}.`);
  return { size, data: Float32Array.from(values) };
}

export function lookup3d(lut: Lut3D, r: number, g: number, b: number, out: number[]) {
  const n = lut.size;
  const d = lut.data;
  const s = (n - 1) / 255;
  const fr = r * s, fg = g * s, fb = b * s;
  const r0 = Math.floor(fr), g0 = Math.floor(fg), b0 = Math.floor(fb);
  const r1 = Math.min(r0 + 1, n - 1), g1 = Math.min(g0 + 1, n - 1), b1 = Math.min(b0 + 1, n - 1);
  const tr = fr - r0, tg = fg - g0, tb = fb - b0;
  const idx = (ri: number, gi: number, bi: number) => (ri + gi * n + bi * n * n) * 3;
  for (let c = 0; c < 3; c++) {
    const c00 = d[idx(r0, g0, b0) + c] * (1 - tr) + d[idx(r1, g0, b0) + c] * tr;
    const c10 = d[idx(r0, g1, b0) + c] * (1 - tr) + d[idx(r1, g1, b0) + c] * tr;
    const c01 = d[idx(r0, g0, b1) + c] * (1 - tr) + d[idx(r1, g0, b1) + c] * tr;
    const c11 = d[idx(r0, g1, b1) + c] * (1 - tr) + d[idx(r1, g1, b1) + c] * tr;
    const c0 = c00 * (1 - tg) + c10 * tg;
    const c1 = c01 * (1 - tg) + c11 * tg;
    out[c] = (c0 * (1 - tb) + c1 * tb) * 255;
  }
}
