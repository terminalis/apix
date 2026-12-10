export interface Img {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface Planes {
  r: Float32Array;
  g: Float32Array;
  b: Float32Array;
  a: Float32Array;
  width: number;
  height: number;
}

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

export function createImg(width: number, height: number): Img {
  return { data: new Uint8ClampedArray(width * height * 4), width, height };
}

export function cloneImg(img: Img): Img {
  return { data: new Uint8ClampedArray(img.data), width: img.width, height: img.height };
}

export const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function colorMap(img: Img, f: (r: number, g: number, b: number, out: number[]) => void): Img {
  const d = img.data;
  const out = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) {
    f(d[i], d[i + 1], d[i + 2], out);
    d[i] = out[0];
    d[i + 1] = out[1];
    d[i + 2] = out[2];
  }
  return img;
}

export function applyLuts(img: Img, lr: ArrayLike<number>, lg: ArrayLike<number>, lb: ArrayLike<number>): Img {
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = lr[d[i]];
    d[i + 1] = lg[d[i + 1]];
    d[i + 2] = lb[d[i + 2]];
  }
  return img;
}

export function lutFrom(f: (v: number) => number) {
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) lut[v] = Math.round(f(v));
  return lut;
}

export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h /= 6;
  return [h, s, l];
}

function hue2rgb(p: number, q: number, t: number) {
  if (t < 0) t += 1;
  if (t > 1) t -= 1;
  if (t < 1 / 6) return p + (q - p) * 6 * t;
  if (t < 1 / 2) return q;
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
  return p;
}

export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [hue2rgb(p, q, h + 1 / 3) * 255, hue2rgb(p, q, h) * 255, hue2rgb(p, q, h - 1 / 3) * 255];
}

export function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function toPlanes(img: Img): Planes {
  const n = img.width * img.height;
  const p: Planes = { r: new Float32Array(n), g: new Float32Array(n), b: new Float32Array(n), a: new Float32Array(n), width: img.width, height: img.height };
  const d = img.data;
  for (let i = 0, j = 0; j < n; i += 4, j++) {
    const a = d[i + 3] / 255;
    p.r[j] = d[i] * a;
    p.g[j] = d[i + 1] * a;
    p.b[j] = d[i + 2] * a;
    p.a[j] = d[i + 3];
  }
  return p;
}

export function fromPlanes(p: Planes): Img {
  const img = createImg(p.width, p.height);
  const d = img.data;
  for (let i = 0, j = 0; j < p.r.length; i += 4, j++) {
    const a = p.a[j];
    const k = a > 0 ? 255 / a : 0;
    d[i] = p.r[j] * k;
    d[i + 1] = p.g[j] * k;
    d[i + 2] = p.b[j] * k;
    d[i + 3] = a;
  }
  return img;
}

function boxH(src: Float32Array, dst: Float32Array, w: number, h: number, r: number) {
  const inv = 1 / (2 * r + 1);
  const last = w - 1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let acc = 0;
    for (let k = -r; k <= r; k++) acc += src[row + clamp(k, 0, last)];
    for (let x = 0; x < w; x++) {
      dst[row + x] = acc * inv;
      acc += src[row + Math.min(x + r + 1, last)] - src[row + Math.max(x - r, 0)];
    }
  }
}

function boxV(src: Float32Array, dst: Float32Array, w: number, h: number, r: number) {
  const inv = 1 / (2 * r + 1);
  const last = h - 1;
  const acc = new Float64Array(w);
  for (let k = -r; k <= r; k++) {
    const row = clamp(k, 0, last) * w;
    for (let x = 0; x < w; x++) acc[x] += src[row + x];
  }
  for (let y = 0; y < h; y++) {
    const out = y * w;
    const add = Math.min(y + r + 1, last) * w;
    const sub = Math.max(y - r, 0) * w;
    for (let x = 0; x < w; x++) {
      dst[out + x] = acc[x] * inv;
      acc[x] += src[add + x] - src[sub + x];
    }
  }
}

function boxRadii(sigma: number) {
  const n = 3;
  const wIdeal = Math.sqrt((12 * sigma * sigma) / n + 1);
  let wl = Math.floor(wIdeal);
  if (wl % 2 === 0) wl--;
  const m = Math.round((12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4));
  return [0, 1, 2].map((i) => ((i < m ? wl : wl + 2) - 1) / 2);
}

export function boxBlurPlane(src: Float32Array, w: number, h: number, r: number) {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  boxH(src, tmp, w, h, r);
  boxV(tmp, out, w, h, r);
  return out;
}

export function gaussPlane(src: Float32Array, w: number, h: number, sigma: number) {
  if (sigma < 0.3) return new Float32Array(src);
  let a = new Float32Array(src);
  let b = new Float32Array(src.length);
  for (const r of boxRadii(sigma)) {
    if (r < 1) continue;
    boxH(a, b, w, h, r);
    boxV(b, a, w, h, r);
  }
  return a;
}

export function blurPlanes(p: Planes, sigma: number): Planes {
  const { width: w, height: h } = p;
  return { r: gaussPlane(p.r, w, h, sigma), g: gaussPlane(p.g, w, h, sigma), b: gaussPlane(p.b, w, h, sigma), a: gaussPlane(p.a, w, h, sigma), width: w, height: h };
}

export function blurImg(img: Img, sigma: number): Img {
  return fromPlanes(blurPlanes(toPlanes(img), sigma));
}

export function lumaPlane(img: Img) {
  const d = img.data;
  const out = new Float32Array(img.width * img.height);
  for (let i = 0, j = 0; j < out.length; i += 4, j++) out[j] = luma(d[i], d[i + 1], d[i + 2]);
  return out;
}

export function alphaPlane(img: Img) {
  const d = img.data;
  const out = new Float32Array(img.width * img.height);
  for (let i = 3, j = 0; j < out.length; i += 4, j++) out[j] = d[i];
  return out;
}

export function sample(img: Img, x: number, y: number, out: number[]) {
  const { width: w, height: h, data: d } = img;
  x = x < 0 ? 0 : x > w - 1 ? w - 1 : x;
  y = y < 0 ? 0 : y > h - 1 ? h - 1 : y;
  const x0 = x | 0;
  const y0 = y | 0;
  const x1 = x0 + 1 < w ? x0 + 1 : x0;
  const y1 = y0 + 1 < h ? y0 + 1 : y0;
  const fx = x - x0;
  const fy = y - y0;
  const i00 = (y0 * w + x0) * 4;
  const i10 = (y0 * w + x1) * 4;
  const i01 = (y1 * w + x0) * 4;
  const i11 = (y1 * w + x1) * 4;
  const a00 = d[i00 + 3] * (1 - fx) * (1 - fy);
  const a10 = d[i10 + 3] * fx * (1 - fy);
  const a01 = d[i01 + 3] * (1 - fx) * fy;
  const a11 = d[i11 + 3] * fx * fy;
  const sa = a00 + a10 + a01 + a11;
  if (sa > 0) {
    const k = 1 / sa;
    out[0] = (d[i00] * a00 + d[i10] * a10 + d[i01] * a01 + d[i11] * a11) * k;
    out[1] = (d[i00 + 1] * a00 + d[i10 + 1] * a10 + d[i01 + 1] * a01 + d[i11 + 1] * a11) * k;
    out[2] = (d[i00 + 2] * a00 + d[i10 + 2] * a10 + d[i01 + 2] * a01 + d[i11 + 2] * a11) * k;
  } else out[0] = out[1] = out[2] = 0;
  out[3] = sa;
}

export function remap(img: Img, map: (x: number, y: number, out: number[]) => void): Img {
  const res = createImg(img.width, img.height);
  const d = res.data;
  const pt = [0, 0];
  const px = [0, 0, 0, 0];
  let i = 0;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++, i += 4) {
      map(x + 0.5, y + 0.5, pt);
      sample(img, pt[0] - 0.5, pt[1] - 0.5, px);
      d[i] = px[0];
      d[i + 1] = px[1];
      d[i + 2] = px[2];
      d[i + 3] = px[3];
    }
  }
  return res;
}

export function pathBlur(img: Img, samples: number, at: (x: number, y: number, s: number, out: number[]) => void): Img {
  const res = createImg(img.width, img.height);
  const d = res.data;
  const pt = [0, 0];
  const px = [0, 0, 0, 0];
  let i = 0;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++, i += 4) {
      let sr = 0, sg = 0, sb = 0, sa = 0;
      for (let s = 0; s < samples; s++) {
        at(x, y, s, pt);
        sample(img, pt[0], pt[1], px);
        sr += px[0] * px[3];
        sg += px[1] * px[3];
        sb += px[2] * px[3];
        sa += px[3];
      }
      if (sa > 0) {
        d[i] = sr / sa;
        d[i + 1] = sg / sa;
        d[i + 2] = sb / sa;
      }
      d[i + 3] = sa / samples;
    }
  }
  return res;
}

export function mixInto(a: Img, b: Img, t: number): Img {
  const da = a.data;
  const db = b.data;
  for (let i = 0; i < da.length; i++) da[i] = da[i] + (db[i] - da[i]) * t;
  return a;
}

export function histogram(img: Img) {
  const h = new Uint32Array(256);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 0) h[Math.round(luma(d[i], d[i + 1], d[i + 2]))]++;
  return h;
}

export function blendThroughMask(src: Img, out: Img, m: Uint8Array) {
  const s = src.data;
  const d = out.data;
  for (let p = 0, i = 0; p < m.length; p++, i += 4) {
    const t = m[p] / 255;
    if (t === 1) continue;
    for (let c = 0; c < 4; c++) d[i + c] = s[i + c] + (d[i + c] - s[i + c]) * t;
  }
}
