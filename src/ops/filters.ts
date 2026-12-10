import {
  alphaPlane,
  blurImg,
  blurPlanes,
  boxBlurPlane,
  clamp,
  cloneImg,
  colorMap,
  createImg,
  fromPlanes,
  gaussPlane,
  hexToRgb,
  luma,
  lumaPlane,
  mixInto,
  mulberry32,
  pathBlur,
  remap,
  sample,
  toPlanes,
  type Img,
} from "./img";
import { color, range, select, type Op, type Params } from "./types";

const scale = (img: Img) => Math.max(img.width, img.height) / 1000;

type Recipe = (r: number, g: number, b: number, o: number[]) => void;

const contrast = (v: number, k: number) => (v - 127.5) * k + 127.5;

const PRESETS: Record<string, Recipe> = {
  "warm-fade": (r, g, b, o) => {
    o[0] = 24 + contrast(r, 0.85) * 0.92 + 14;
    o[1] = 18 + contrast(g, 0.85) * 0.9 + 4;
    o[2] = 20 + contrast(b, 0.85) * 0.82 - 8;
  },
  "cool-film": (r, g, b, o) => {
    const y = luma(r, g, b) / 255;
    o[0] = contrast(r, 1.08) - 12 * (1 - y) + 10 * y;
    o[1] = contrast(g, 1.08) + 4 * (1 - y);
    o[2] = contrast(b, 1.08) + 18 * (1 - y) - 8 * y;
  },
  noir: (r, g, b, o) => {
    const y = contrast(luma(r, g, b), 1.45);
    o[0] = o[1] = o[2] = y;
  },
  sepia: (r, g, b, o) => {
    o[0] = r * 0.393 + g * 0.769 + b * 0.189;
    o[1] = r * 0.349 + g * 0.686 + b * 0.168;
    o[2] = r * 0.272 + g * 0.534 + b * 0.131;
  },
  vintage: (r, g, b, o) => {
    const y = luma(r, g, b);
    const mix = (c: number) => y + (c - y) * 0.6;
    o[0] = 30 + mix(r) * 0.85 + 10;
    o[1] = 24 + mix(g) * 0.82 + 6;
    o[2] = 26 + mix(b) * 0.7;
  },
  vivid: (r, g, b, o) => {
    const y = luma(r, g, b);
    o[0] = contrast(y + (r - y) * 1.45, 1.12);
    o[1] = contrast(y + (g - y) * 1.45, 1.12);
    o[2] = contrast(y + (b - y) * 1.45, 1.12);
  },
  "cross-process": (r, g, b, o) => {
    const s = (v: number, k: number) => 255 / (1 + Math.exp(-k * (v / 255 - 0.5)));
    o[0] = s(r, 7);
    o[1] = s(g, 5) * 0.95 + 10;
    o[2] = b * 0.6 + 60;
  },
  matte: (r, g, b, o) => {
    const y = luma(r, g, b);
    const m = (c: number) => 28 + (y + (c - y) * 0.85) * 0.8;
    o[0] = m(r);
    o[1] = m(g);
    o[2] = m(b);
  },
};

function unsharp(img: Img, sigma: number, amount: number, threshold: number) {
  const blurred = blurImg(img, sigma);
  const d = img.data;
  const bd = blurred.data;
  for (let i = 0; i < d.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const diff = d[i + c] - bd[i + c];
      if (Math.abs(diff) >= threshold) d[i + c] = d[i + c] + diff * amount;
    }
  }
  return img;
}

function convolve3(img: Img, k: number[], bias = 0, gray = false): Img {
  const { width: w, height: h, data: s } = img;
  const out = createImg(w, h);
  const d = out.data;
  const [k0, k1, k2, k3, k4, k5, k6, k7, k8] = k;
  for (let y = 0; y < h; y++) {
    const r0 = Math.max(y - 1, 0) * w;
    const r1 = y * w;
    const r2 = Math.min(y + 1, h - 1) * w;
    for (let x = 0; x < w; x++) {
      const xl = x > 0 ? x - 1 : 0;
      const xr = x < w - 1 ? x + 1 : w - 1;
      const i0 = (r0 + xl) * 4, i1 = (r0 + x) * 4, i2 = (r0 + xr) * 4;
      const i3 = (r1 + xl) * 4, i4 = (r1 + x) * 4, i5 = (r1 + xr) * 4;
      const i6 = (r2 + xl) * 4, i7 = (r2 + x) * 4, i8 = (r2 + xr) * 4;
      const r = 0 + s[i0] * k0 + s[i1] * k1 + s[i2] * k2 + s[i3] * k3 + s[i4] * k4 + s[i5] * k5 + s[i6] * k6 + s[i7] * k7 + s[i8] * k8;
      const g = 0 + s[i0 + 1] * k0 + s[i1 + 1] * k1 + s[i2 + 1] * k2 + s[i3 + 1] * k3 + s[i4 + 1] * k4 + s[i5 + 1] * k5 + s[i6 + 1] * k6 + s[i7 + 1] * k7 + s[i8 + 1] * k8;
      const b = 0 + s[i0 + 2] * k0 + s[i1 + 2] * k1 + s[i2 + 2] * k2 + s[i3 + 2] * k3 + s[i4 + 2] * k4 + s[i5 + 2] * k5 + s[i6 + 2] * k6 + s[i7 + 2] * k7 + s[i8 + 2] * k8;
      if (gray) {
        d[i4] = d[i4 + 1] = d[i4 + 2] = luma(r, g, b) + bias;
      } else {
        d[i4] = r + bias;
        d[i4 + 1] = g + bias;
        d[i4 + 2] = b + bias;
      }
      d[i4 + 3] = s[i4 + 3];
    }
  }
  return out;
}

function median9(v: Float32Array) {
  const sw = (i: number, j: number) => {
    if (v[i] > v[j]) {
      const t = v[i];
      v[i] = v[j];
      v[j] = t;
    }
  };
  sw(1, 2); sw(4, 5); sw(7, 8); sw(0, 1); sw(3, 4); sw(6, 7); sw(1, 2); sw(4, 5); sw(7, 8);
  sw(0, 3); sw(5, 8); sw(4, 7); sw(3, 6); sw(1, 4); sw(2, 5); sw(4, 7); sw(4, 2); sw(6, 4); sw(4, 2);
  return v[4];
}

function median3(img: Img): Img {
  const { width: w, height: h, data: s } = img;
  const out = cloneImg(img);
  const d = out.data;
  const v = new Float32Array(9);
  for (let y = 0; y < h; y++) {
    const r0 = Math.max(y - 1, 0) * w;
    const r1 = y * w;
    const r2 = Math.min(y + 1, h - 1) * w;
    for (let x = 0; x < w; x++) {
      const xl = Math.max(x - 1, 0);
      const xr = Math.min(x + 1, w - 1);
      const o = (r1 + x) * 4;
      for (let c = 0; c < 3; c++) {
        v[0] = s[(r0 + xl) * 4 + c]; v[1] = s[(r0 + x) * 4 + c]; v[2] = s[(r0 + xr) * 4 + c];
        v[3] = s[(r1 + xl) * 4 + c]; v[4] = s[o + c]; v[5] = s[(r1 + xr) * 4 + c];
        v[6] = s[(r2 + xl) * 4 + c]; v[7] = s[(r2 + x) * 4 + c]; v[8] = s[(r2 + xr) * 4 + c];
        d[o + c] = median9(v);
      }
    }
  }
  return out;
}

function polarBlur(img: Img, cx: number, cy: number, mode: "spin" | "zoom", amount: number): Img {
  const { width: w, height: h } = img;
  const R = Math.ceil(Math.max(Math.hypot(cx, cy), Math.hypot(w - cx, cy), Math.hypot(cx, h - cy), Math.hypot(w - cx, h - cy))) + 2;
  const cols = Math.min(4096, Math.max(64, Math.ceil(2 * Math.PI * R)));
  const rows = R;
  const L = Math.log1p(R);
  const radiusOf = (row: number) => (mode === "spin" ? row : Math.expm1((row / rows) * L));
  const rowOf = (r: number) => (mode === "spin" ? r : (Math.log1p(r) / L) * rows);

  const n = cols * rows;
  const planes = [new Float32Array(n), new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  const cos = new Float32Array(cols);
  const sin = new Float32Array(cols);
  for (let c = 0; c < cols; c++) {
    cos[c] = Math.cos((c / cols) * 2 * Math.PI);
    sin[c] = Math.sin((c / cols) * 2 * Math.PI);
  }
  const px = [0, 0, 0, 0];
  for (let row = 0, j = 0; row < rows; row++) {
    const r = radiusOf(row);
    for (let c = 0; c < cols; c++, j++) {
      sample(img, cx + r * cos[c] - 0.5, cy + r * sin[c] - 0.5, px);
      planes[0][j] = px[0] * px[3];
      planes[1][j] = px[1] * px[3];
      planes[2][j] = px[2] * px[3];
      planes[3][j] = px[3];
    }
  }

  if (mode === "spin") {
    const half = Math.round(((amount / (2 * Math.PI)) * cols) / 2);
    if (half >= 1) for (const pl of planes) boxWrapRows(pl, cols, rows, half);
  } else {
    const span = Math.round((-Math.log(1 - amount / 2) / L) * rows);
    if (span >= 1) for (const pl of planes) trailingBoxColumns(pl, cols, rows, span);
  }

  const out = createImg(w, h);
  const d = out.data;
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i += 4) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const fc = ((Math.atan2(dy, dx) / (2 * Math.PI)) * cols + cols) % cols;
      const fr = Math.min(rows - 1, rowOf(Math.hypot(dx, dy)));
      const c0 = Math.floor(fc) % cols;
      const c1 = (c0 + 1) % cols;
      const r0 = Math.floor(fr);
      const r1 = Math.min(r0 + 1, rows - 1);
      const tc = fc - Math.floor(fc);
      const tr = fr - r0;
      const at = (pl: Float32Array) =>
        (pl[r0 * cols + c0] * (1 - tc) + pl[r0 * cols + c1] * tc) * (1 - tr) + (pl[r1 * cols + c0] * (1 - tc) + pl[r1 * cols + c1] * tc) * tr;
      const a = at(planes[3]);
      if (a > 0) {
        d[i] = at(planes[0]) / a;
        d[i + 1] = at(planes[1]) / a;
        d[i + 2] = at(planes[2]) / a;
      }
      d[i + 3] = a;
    }
  }
  return out;
}

function boxWrapRows(pl: Float32Array, cols: number, rows: number, r: number) {
  const k = Math.min(r, Math.floor((cols - 1) / 2));
  const inv = 1 / (2 * k + 1);
  const row = new Float32Array(cols);
  for (let y = 0; y < rows; y++) {
    const base = y * cols;
    row.set(pl.subarray(base, base + cols));
    let acc = 0;
    for (let i = -k; i <= k; i++) acc += row[(i + cols) % cols];
    for (let x = 0; x < cols; x++) {
      pl[base + x] = acc * inv;
      acc += row[(x + k + 1) % cols] - row[(x - k + cols) % cols];
    }
  }
}

function trailingBoxColumns(pl: Float32Array, cols: number, rows: number, span: number) {
  const pre = new Float64Array(rows + 1);
  for (let x = 0; x < cols; x++) {
    for (let y = 0; y < rows; y++) pre[y + 1] = pre[y] + pl[y * cols + x];
    for (let y = 0; y < rows; y++) {
      const lo = Math.max(0, y - span);
      pl[y * cols + x] = (pre[y + 1] - pre[lo]) / (y - lo + 1);
    }
  }
}

function screen(a: number, b: number) {
  return 255 - ((255 - a) * (255 - b)) / 255;
}

function underlay(img: Img, mask: Float32Array, rgb: [number, number, number]): Img {
  const d = img.data;
  for (let i = 0, j = 0; j < mask.length; i += 4, j++) {
    const sa = d[i + 3] / 255;
    const ba = clamp(mask[j], 0, 1);
    const oa = sa + ba * (1 - sa);
    if (oa <= 0) continue;
    for (let c = 0; c < 3; c++) d[i + c] = (d[i + c] * sa + rgb[c] * ba * (1 - sa)) / oa;
    d[i + 3] = oa * 255;
  }
  return img;
}

function shiftPlane(src: Float32Array, w: number, h: number, dx: number, dy: number) {
  const out = new Float32Array(src.length);
  const ix = Math.round(dx);
  const iy = Math.round(dy);
  for (let y = 0; y < h; y++) {
    const sy = y - iy;
    if (sy < 0 || sy >= h) continue;
    for (let x = 0; x < w; x++) {
      const sx = x - ix;
      if (sx >= 0 && sx < w) out[y * w + x] = src[sy * w + sx];
    }
  }
  return out;
}

function pixelate(img: Img, s: number): Img {
  const { width: w, height: h, data: d } = img;
  for (let by = 0; by < h; by += s) {
    for (let bx = 0; bx < w; bx += s) {
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let y = by; y < Math.min(by + s, h); y++)
        for (let x = bx; x < Math.min(bx + s, w); x++) {
          const i = (y * w + x) * 4;
          const al = d[i + 3];
          r += d[i] * al;
          g += d[i + 1] * al;
          b += d[i + 2] * al;
          a += al;
          n++;
        }
      for (let y = by; y < Math.min(by + s, h); y++)
        for (let x = bx; x < Math.min(bx + s, w); x++) {
          const i = (y * w + x) * 4;
          if (a > 0) {
            d[i] = r / a;
            d[i + 1] = g / a;
            d[i + 2] = b / a;
          }
          d[i + 3] = a / n;
        }
    }
  }
  return img;
}

const center = (img: Img, p: Params) => [(img.width * p.cx) / 100, (img.height * p.cy) / 100];
const steps = (n: number) => Array.from({ length: n }, (_, i) => i / (n - 1) - 0.5);
const centerParams = () => [range("cx", "Center X", 0, 100, 50, "%"), range("cy", "Center Y", 0, 100, 50, "%")];

export const filterGroups: Op[][] = [
  [
    {
      id: "effects",
      label: "Effects…",
      params: [
        select("preset", "Preset", [
          ["warm-fade", "Warm fade"],
          ["cool-film", "Cool film"],
          ["noir", "Noir"],
          ["sepia", "Sepia"],
          ["vintage", "Vintage"],
          ["vivid", "Vivid"],
          ["cross-process", "Cross process"],
          ["matte", "Matte"],
        ]),
        range("intensity", "Intensity", 0, 100, 100, "%"),
      ],
      run(img, p) {
        const t = p.intensity / 100;
        const recipe = PRESETS[p.preset];
        const c = [0, 0, 0];
        return colorMap(img, (r, g, b, o) => {
          recipe(r, g, b, c);
          o[0] = r + (c[0] - r) * t;
          o[1] = g + (c[1] - g) * t;
          o[2] = b + (c[2] - b) * t;
        });
      },
    },
  ],
  [
    {
      id: "sharpen",
      label: "Sharpen",
      params: [range("amount", "Amount", 0, 100, 40, "%")],
      run(img, p) {
        const a = p.amount / 100;
        return convolve3(img, [0, -a, 0, -a, 1 + 4 * a, -a, 0, -a, 0]);
      },
    },
    {
      id: "super-sharp",
      label: "Unsharp mask",
      params: [range("amount", "Amount", 0, 500, 120, "%"), range("radius", "Radius", 0.3, 50, 1.5, "px", 0.1), range("threshold", "Threshold", 0, 255, 2)],
      run: (img, p) => unsharp(img, p.radius, p.amount / 100, p.threshold),
    },
    {
      id: "clarity",
      label: "Clarity",
      params: [range("amount", "Amount", -100, 100, 40)],
      run(img, p) {
        const { width: w, height: h, data: d } = img;
        const l = lumaPlane(img);
        const base = gaussPlane(l, w, h, 20 * scale(img) + 4);
        const k = (p.amount / 100) * 1.5;
        for (let i = 0, j = 0; j < l.length; i += 4, j++) {
          const m = 1 - Math.abs(l[j] / 127.5 - 1) ** 2;
          const delta = (l[j] - base[j]) * k * m;
          d[i] += delta;
          d[i + 1] += delta;
          d[i + 2] += delta;
        }
        return img;
      },
    },
    {
      id: "dehaze",
      label: "Dehaze",
      params: [range("amount", "Amount", 0, 100, 50, "%")],
      run(img, p) {
        const { width: w, height: h, data: d } = img;
        const n = w * h;
        const dark = new Float32Array(n);
        for (let i = 0, j = 0; j < n; i += 4, j++) dark[j] = Math.min(d[i], d[i + 1], d[i + 2]);
        const r = 7;
        const tmp = new Float32Array(n);
        for (let y = 0; y < h; y++) {
          const row = y * w;
          for (let x = 0; x < w; x++) {
            let m = 255;
            const lo = x - r < 0 ? 0 : x - r;
            const hi = x + r > w - 1 ? w - 1 : x + r;
            for (let k = lo; k <= hi; k++) if (dark[row + k] < m) m = dark[row + k];
            tmp[row + x] = m;
          }
        }
        dark.fill(255);
        for (let k = -r; k <= r; k++) {
          for (let y = 0; y < h; y++) {
            const src = clamp(y + k, 0, h - 1) * w;
            const dst = y * w;
            for (let x = 0; x < w; x++) if (tmp[src + x] < dark[dst + x]) dark[dst + x] = tmp[src + x];
          }
        }
        const t0 = gaussPlane(dark, w, h, r);
        const hist = new Uint32Array(256);
        for (const v of t0) hist[Math.min(255, Math.round(v))]++;
        let A = 255;
        for (let acc = 0, v = 255; v >= 0; v--) {
          acc += hist[v];
          if (acc >= n * 0.001) {
            A = Math.max(1, v);
            break;
          }
        }
        const omega = (p.amount / 100) * 0.95;
        for (let i = 0, j = 0; j < n; i += 4, j++) {
          const t = Math.max(0.15, 1 - (omega * t0[j]) / A);
          for (let c = 0; c < 3; c++) d[i + c] = (d[i + c] - A) / t + A;
        }
        return img;
      },
    },
  ],
  [
    {
      id: "blur",
      label: "Blur",
      params: [range("radius", "Radius", 1, 50, 4, "px")],
      run(img, p) {
        const pl = toPlanes(img);
        const { width: w, height: h } = pl;
        return fromPlanes({ r: boxBlurPlane(pl.r, w, h, p.radius), g: boxBlurPlane(pl.g, w, h, p.radius), b: boxBlurPlane(pl.b, w, h, p.radius), a: boxBlurPlane(pl.a, w, h, p.radius), width: w, height: h });
      },
    },
    {
      id: "gaussian-blur",
      label: "Gaussian blur",
      params: [range("radius", "Radius", 0.5, 250, 8, "px", 0.5)],
      run: (img, p) => blurImg(img, p.radius),
    },
    {
      id: "motion-blur",
      label: "Motion blur",
      params: [range("angle", "Angle", -180, 180, 0, "°"), range("distance", "Distance", 1, 150, 30, "px")],
      run(img, p) {
        const a = (p.angle * Math.PI) / 180;
        const n = Math.max(2, Math.ceil(p.distance / 1.5));
        const ox = steps(n).map((t) => Math.cos(a) * p.distance * t);
        const oy = steps(n).map((t) => Math.sin(a) * p.distance * t);
        return pathBlur(img, n, (x, y, s, o) => {
          o[0] = x + ox[s];
          o[1] = y + oy[s];
        });
      },
    },
    {
      id: "radial-blur",
      label: "Radial blur",
      params: [range("angle", "Angle", 1, 60, 10, "°"), ...centerParams()],
      run(img, p) {
        const [cx, cy] = center(img, p);
        return polarBlur(img, cx, cy, "spin", (p.angle * Math.PI) / 180);
      },
    },
    {
      id: "zoom-blur",
      label: "Zoom blur",
      params: [range("amount", "Amount", 1, 100, 25, "%"), ...centerParams()],
      run(img, p) {
        const [cx, cy] = center(img, p);
        return polarBlur(img, cx, cy, "zoom", p.amount / 100);
      },
    },
    {
      id: "smooth",
      label: "Smooth",
      params: [range("radius", "Radius", 1, 30, 4, "px"), range("threshold", "Edge threshold", 1, 100, 25)],
      run(img, p) {
        const blurred = blurImg(img, p.radius);
        const edges = convolve3(img, [-1, -1, -1, -1, 8, -1, -1, -1, -1], 0, true);
        const d = img.data;
        const bd = blurred.data;
        const ed = edges.data;
        const k = 100 / p.threshold;
        for (let i = 0; i < d.length; i += 4) {
          const keep = clamp((Math.abs(ed[i]) / 255) * k, 0, 1);
          for (let c = 0; c < 4; c++) d[i + c] = bd[i + c] + (d[i + c] - bd[i + c]) * keep;
        }
        return img;
      },
    },
  ],
  [
    {
      id: "remove-noise",
      label: "Remove noise",
      params: [range("strength", "Strength", 1, 3, 1)],
      run(img, p) {
        let out = img;
        for (let i = 0; i < p.strength; i++) out = median3(out);
        return out;
      },
    },
    {
      id: "denoise",
      label: "Reduce color noise",
      params: [range("amount", "Amount", 1, 20, 4, "px")],
      run(img, p) {
        const { width: w, height: h, data: d } = img;
        const n = w * h;
        const cb = new Float32Array(n);
        const cr = new Float32Array(n);
        for (let i = 0, j = 0; j < n; i += 4, j++) {
          const y = luma(d[i], d[i + 1], d[i + 2]);
          cb[j] = d[i + 2] - y;
          cr[j] = d[i] - y;
        }
        const bb = gaussPlane(cb, w, h, p.amount);
        const br = gaussPlane(cr, w, h, p.amount);
        for (let i = 0, j = 0; j < n; i += 4, j++) {
          const y = luma(d[i], d[i + 1], d[i + 2]);
          const r = y + br[j];
          const b = y + bb[j];
          d[i] = r;
          d[i + 2] = b;
          d[i + 1] = (y - 0.2126 * r - 0.0722 * b) / 0.7152;
        }
        return img;
      },
    },
    {
      id: "noise",
      label: "Add noise",
      params: [range("amount", "Amount", 0, 100, 20, "%"), select("mode", "Mode", [["color", "Color"], ["mono", "Monochrome"]])],
      run(img, p) {
        const rnd = mulberry32(7);
        const a = (p.amount / 100) * 128;
        const d = img.data;
        for (let i = 0; i < d.length; i += 4) {
          if (p.mode === "mono") {
            const v = (rnd() - 0.5) * 2 * a;
            d[i] += v;
            d[i + 1] += v;
            d[i + 2] += v;
          } else for (let c = 0; c < 3; c++) d[i + c] += (rnd() - 0.5) * 2 * a;
        }
        return img;
      },
    },
    {
      id: "grain",
      label: "Film grain",
      params: [range("amount", "Amount", 0, 100, 35, "%"), range("size", "Size", 1, 5, 1.5, "", 0.1)],
      run(img, p) {
        const { width: w, height: h, data: d } = img;
        const rnd = mulberry32(11);
        let field = new Float32Array(w * h);
        for (let j = 0; j < field.length; j++) field[j] = rnd() + rnd() + rnd() - 1.5;
        if (p.size > 1) {
          field = gaussPlane(field, w, h, (p.size - 1) * 0.6);
          let m = 0;
          for (const v of field) m = Math.max(m, Math.abs(v));
          if (m > 0) for (let j = 0; j < field.length; j++) field[j] /= m / 1.5;
        }
        const a = (p.amount / 100) * 60;
        for (let i = 0, j = 0; j < field.length; i += 4, j++) {
          const l = luma(d[i], d[i + 1], d[i + 2]) / 255;
          const v = field[j] * a * (0.4 + 0.6 * (1 - Math.abs(l * 2 - 1)));
          d[i] += v;
          d[i + 1] += v;
          d[i + 2] += v;
        }
        return img;
      },
    },
  ],
  [
    {
      id: "fringe",
      label: "Color fringe",
      params: [range("amount", "Amount", 0, 100, 20), ...centerParams()],
      run(img, p) {
        const [cx, cy] = center(img, p);
        const k = (p.amount / 100) * 0.03;
        const red = remap(img, (x, y, o) => {
          o[0] = cx + (x - cx) * (1 - k);
          o[1] = cy + (y - cy) * (1 - k);
        });
        const blue = remap(img, (x, y, o) => {
          o[0] = cx + (x - cx) * (1 + k);
          o[1] = cy + (y - cy) * (1 + k);
        });
        const d = img.data;
        for (let i = 0; i < d.length; i += 4) {
          d[i] = red.data[i];
          d[i + 2] = blue.data[i + 2];
        }
        return img;
      },
    },
    {
      id: "rgb-split",
      label: "RGB split",
      params: [range("dx", "Offset X", -100, 100, 8, "px"), range("dy", "Offset Y", -100, 100, 0, "px")],
      run(img, p) {
        const red = remap(img, (x, y, o) => {
          o[0] = x - p.dx;
          o[1] = y - p.dy;
        });
        const blue = remap(img, (x, y, o) => {
          o[0] = x + p.dx;
          o[1] = y + p.dy;
        });
        const d = img.data;
        for (let i = 0; i < d.length; i += 4) {
          d[i] = red.data[i];
          d[i + 2] = blue.data[i + 2];
        }
        return img;
      },
    },
    {
      id: "scanlines",
      label: "Scanlines",
      params: [range("spacing", "Spacing", 2, 40, 4, "px"), range("thickness", "Thickness", 1, 20, 1, "px"), range("opacity", "Opacity", 0, 100, 50, "%")],
      run(img, p) {
        const { width: w, data: d } = img;
        const k = 1 - p.opacity / 100;
        for (let i = 0; i < d.length; i += 4) {
          const y = Math.floor(i / 4 / w);
          if (y % p.spacing < p.thickness) for (let c = 0; c < 3; c++) d[i + c] *= k;
        }
        return img;
      },
    },
    {
      id: "interference",
      label: "Interference",
      params: [range("amount", "Amount", 0, 100, 30), range("frequency", "Frequency", 1, 100, 20)],
      run(img, p) {
        const a = (p.amount / 100) * 40 * scale(img);
        const f = (p.frequency / 100) * 0.2;
        const ch = (shift: number) =>
          remap(img, (x, y, o) => {
            o[0] = x + Math.sin(y * f + shift) * a;
            o[1] = y;
          });
        const r = ch(0);
        const g = ch(0.6);
        const b = ch(1.2);
        const d = img.data;
        for (let i = 0; i < d.length; i += 4) {
          d[i] = r.data[i];
          d[i + 1] = g.data[i + 1];
          d[i + 2] = b.data[i + 2];
          d[i + 3] = Math.max(r.data[i + 3], g.data[i + 3], b.data[i + 3]);
        }
        return img;
      },
    },
    {
      id: "slice",
      label: "Slice",
      params: [range("height", "Slice height", 2, 200, 24, "px"), range("offset", "Max offset", 0, 300, 40, "px"), range("seed", "Variation", 1, 100, 1)],
      run(img, p) {
        const rnd = mulberry32(p.seed);
        const rows = new Float32Array(img.height);
        for (let y = 0; y < img.height; ) {
          const hgt = Math.max(1, Math.round(p.height * (0.5 + rnd())));
          const off = rnd() < 0.5 ? 0 : (rnd() * 2 - 1) * p.offset;
          for (let k = 0; k < hgt && y < img.height; k++, y++) rows[y] = off;
        }
        const w = img.width;
        return remap(img, (x, y, o) => {
          o[0] = (((x - rows[Math.floor(y)]) % w) + w) % w;
          o[1] = y;
        });
      },
    },
    {
      id: "wave",
      label: "Wave",
      params: [
        range("amplitude", "Amplitude", 0, 200, 12, "px"),
        range("wavelength", "Wavelength", 4, 1000, 120, "px"),
        select("direction", "Direction", [["horizontal", "Horizontal"], ["vertical", "Vertical"], ["both", "Both"]]),
      ],
      run(img, p) {
        const k = (2 * Math.PI) / p.wavelength;
        return remap(img, (x, y, o) => {
          o[0] = p.direction !== "vertical" ? x + Math.sin(y * k) * p.amplitude : x;
          o[1] = p.direction !== "horizontal" ? y + Math.sin(x * k) * p.amplitude : y;
        });
      },
    },
    {
      id: "reflect",
      label: "Reflect",
      params: [select("mode", "Mirror", [["left", "Left onto right"], ["right", "Right onto left"], ["top", "Top onto bottom"], ["bottom", "Bottom onto top"]])],
      run(img, p) {
        const { width: w, height: h } = img;
        return remap(img, (x, y, o) => {
          o[0] = p.mode === "left" && x > w / 2 ? w - x : p.mode === "right" && x < w / 2 ? w - x : x;
          o[1] = p.mode === "top" && y > h / 2 ? h - y : p.mode === "bottom" && y < h / 2 ? h - y : y;
        });
      },
    },
    {
      id: "fish-eye",
      label: "Fish-eye",
      params: [range("amount", "Amount", -100, 100, 50), ...centerParams()],
      run(img, p) {
        const [cx, cy] = center(img, p);
        const R = Math.min(img.width, img.height) / 2;
        const k = p.amount / 100;
        const e = k >= 0 ? 1 + k * 1.5 : 1 / (1 - k * 1.5);
        return remap(img, (x, y, o) => {
          const dx = (x - cx) / R;
          const dy = (y - cy) / R;
          const r = Math.hypot(dx, dy);
          const s = r > 0 && r < 1 ? r ** e / r : 1;
          o[0] = cx + dx * s * R;
          o[1] = cy + dy * s * R;
        });
      },
    },
    {
      id: "kaleidoscope",
      label: "Kaleidoscope",
      params: [range("segments", "Segments", 2, 24, 6), range("rotation", "Rotation", 0, 360, 0, "°"), ...centerParams()],
      run(img, p) {
        const [cx, cy] = center(img, p);
        const seg = (2 * Math.PI) / p.segments;
        const rot = (p.rotation * Math.PI) / 180;
        return remap(img, (x, y, o) => {
          const dx = x - cx;
          const dy = y - cy;
          const r = Math.hypot(dx, dy);
          let a = (((Math.atan2(dy, dx) - rot) % seg) + seg) % seg;
          if (a > seg / 2) a = seg - a;
          o[0] = cx + r * Math.cos(a + rot);
          o[1] = cy + r * Math.sin(a + rot);
        });
      },
    },
    {
      id: "polar",
      label: "Polar coordinates",
      params: [select("mode", "Mode", [["to-polar", "Rectangular to polar"], ["to-rect", "Polar to rectangular"]])],
      run(img, p) {
        const { width: w, height: h } = img;
        const cx = w / 2;
        const cy = h / 2;
        const maxR = Math.min(w, h) / 2;
        return remap(img, (x, y, o) => {
          if (p.mode === "to-polar") {
            const dx = x - cx;
            const dy = y - cy;
            o[0] = ((Math.atan2(dx, -dy) + Math.PI) / (2 * Math.PI)) * w;
            o[1] = (Math.hypot(dx, dy) / maxR) * h;
          } else {
            const th = (x / w) * 2 * Math.PI - Math.PI;
            const r = (y / h) * maxR;
            o[0] = cx + r * Math.sin(th);
            o[1] = cy - r * Math.cos(th);
          }
        });
      },
    },
  ],
  [
    {
      id: "vignette",
      label: "Vignette",
      params: [range("amount", "Amount", -100, 100, -50), range("size", "Size", 0, 100, 50), range("feather", "Feather", 0, 100, 50)],
      run(img, p) {
        const { width: w, height: h, data: d } = img;
        const inner = (p.size / 100) * 0.9;
        const outer = inner + 0.05 + (p.feather / 100) * 0.9;
        const a = p.amount / 100;
        for (let y = 0, i = 0; y < h; y++) {
          for (let x = 0; x < w; x++, i += 4) {
            const dist = Math.hypot((x + 0.5 - w / 2) / (w / 2), (y + 0.5 - h / 2) / (h / 2)) / Math.SQRT2;
            let t = clamp((dist - inner) / (outer - inner), 0, 1);
            t = t * t * (3 - 2 * t);
            for (let c = 0; c < 3; c++) d[i + c] = a < 0 ? d[i + c] * (1 + a * t) : d[i + c] + (255 - d[i + c]) * a * t;
          }
        }
        return img;
      },
    },
    {
      id: "bloom",
      label: "Bloom",
      params: [range("threshold", "Threshold", 0, 254, 180), range("radius", "Radius", 1, 100, 20, "px"), range("intensity", "Intensity", 0, 200, 80, "%")],
      run(img, p) {
        const bright = cloneImg(img);
        const k = 255 / (255 - p.threshold);
        colorMap(bright, (r, g, b, o) => {
          const m = clamp((luma(r, g, b) - p.threshold) * k, 0, 255) / 255;
          o[0] = r * m;
          o[1] = g * m;
          o[2] = b * m;
        });
        const glow = blurImg(bright, p.radius * scale(img) + 1);
        const t = p.intensity / 100;
        const d = img.data;
        for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] = screen(d[i + c], glow.data[i + c] * t);
        return img;
      },
    },
    {
      id: "glamour",
      label: "Glamour glow",
      params: [range("radius", "Radius", 1, 60, 12, "px"), range("amount", "Amount", 0, 100, 50, "%")],
      run(img, p) {
        const soft = blurImg(img, p.radius * scale(img) + 1);
        const d = img.data;
        for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) soft.data[i + c] = screen(d[i + c], soft.data[i + c] * 0.7);
        soft.data.forEach((_, i) => {
          if (i % 4 === 3) soft.data[i] = d[i];
        });
        return mixInto(img, soft, p.amount / 100);
      },
    },
  ],
  [
    {
      id: "inner-glow",
      label: "Inner glow",
      params: [color("color", "Color", "#fff4c8"), range("size", "Size", 1, 100, 12, "px"), range("opacity", "Opacity", 0, 100, 75, "%")],
      run(img, p) {
        const { width: w, height: h, data: d } = img;
        const a = alphaPlane(img);
        const blurred = gaussPlane(a, w, h, p.size / 2);
        const rgb = hexToRgb(p.color);
        const op = p.opacity / 100;
        for (let i = 0, j = 0; j < a.length; i += 4, j++) {
          const g = clamp((1 - blurred[j] / 255) * 2, 0, 1) * op * (a[j] / 255);
          for (let c = 0; c < 3; c++) d[i + c] = d[i + c] + (rgb[c] - d[i + c]) * g;
        }
        return img;
      },
    },
    {
      id: "outer-glow",
      label: "Outer glow",
      params: [color("color", "Color", "#ffd36b"), range("size", "Size", 1, 100, 16, "px"), range("opacity", "Opacity", 0, 100, 75, "%")],
      run(img, p) {
        const a = alphaPlane(img);
        const blurred = gaussPlane(a, img.width, img.height, p.size / 2);
        const op = p.opacity / 100;
        return underlay(img, blurred.map((v) => clamp((v / 255) * 2, 0, 1) * op), hexToRgb(p.color));
      },
    },
    {
      id: "outline",
      label: "Outline",
      params: [color("color", "Color", "#ffffff"), range("width", "Width", 1, 50, 4, "px")],
      run(img, p) {
        const a = alphaPlane(img);
        const grown = gaussPlane(a, img.width, img.height, p.width / 2);
        return underlay(img, grown.map((v) => clamp((v / 255) * 6, 0, 1)), hexToRgb(p.color));
      },
    },
    {
      id: "drop-shadow",
      label: "Drop shadow",
      params: [
        color("color", "Color", "#000000"),
        range("angle", "Angle", -180, 180, 135, "°"),
        range("distance", "Distance", 0, 200, 12, "px"),
        range("blur", "Blur", 0, 100, 10, "px"),
        range("opacity", "Opacity", 0, 100, 60, "%"),
      ],
      run(img, p) {
        const { width: w, height: h } = img;
        const ang = (p.angle * Math.PI) / 180;
        const shifted = shiftPlane(alphaPlane(img), w, h, -Math.cos(ang) * p.distance, Math.sin(ang) * p.distance);
        const blurred = gaussPlane(shifted, w, h, p.blur / 2);
        const op = p.opacity / 100;
        return underlay(img, blurred.map((v) => (v / 255) * op), hexToRgb(p.color));
      },
    },
    {
      id: "bevel",
      label: "Bevel",
      params: [range("size", "Size", 1, 50, 6, "px"), range("depth", "Depth", 1, 100, 50), range("angle", "Light angle", -180, 180, 120, "°")],
      run(img, p) {
        const { width: w, height: h, data: d } = img;
        const hm = gaussPlane(alphaPlane(img), w, h, p.size / 2);
        const ang = (p.angle * Math.PI) / 180;
        const lx = Math.cos(ang);
        const ly = -Math.sin(ang);
        const k = (p.depth / 100) * 4;
        for (let y = 0, i = 0; y < h; y++) {
          for (let x = 0; x < w; x++, i += 4) {
            if (d[i + 3] === 0) continue;
            const gx = hm[y * w + Math.min(x + 1, w - 1)] - hm[y * w + Math.max(x - 1, 0)];
            const gy = hm[Math.min(y + 1, h - 1) * w + x] - hm[Math.max(y - 1, 0) * w + x];
            const shade = clamp(((-gx * lx - gy * ly) / 255) * k, -1, 1);
            for (let c = 0; c < 3; c++) d[i + c] = shade > 0 ? d[i + c] + (255 - d[i + c]) * shade : d[i + c] * (1 + shade);
          }
        }
        return img;
      },
    },
  ],
  [
    {
      id: "sobel",
      label: "Find edges",
      params: [select("mode", "Style", [["dark", "Light edges on dark"], ["light", "Dark edges on light"]])],
      run(img, p) {
        const { width: w, height: h, data: s } = img;
        const l = lumaPlane(img);
        const out = createImg(w, h);
        const d = out.data;
        for (let y = 0, i = 0; y < h; y++) {
          const r0 = Math.max(y - 1, 0) * w;
          const r1 = y * w;
          const r2 = Math.min(y + 1, h - 1) * w;
          for (let x = 0; x < w; x++, i += 4) {
            const xl = x > 0 ? x - 1 : 0;
            const xr = x < w - 1 ? x + 1 : w - 1;
            const gx = l[r0 + xr] + 2 * l[r1 + xr] + l[r2 + xr] - l[r0 + xl] - 2 * l[r1 + xl] - l[r2 + xl];
            const gy = l[r2 + xl] + 2 * l[r2 + x] + l[r2 + xr] - l[r0 + xl] - 2 * l[r0 + x] - l[r0 + xr];
            const m = clamp(Math.hypot(gx, gy) / 4, 0, 255);
            d[i] = d[i + 1] = d[i + 2] = p.mode === "dark" ? m : 255 - m;
            d[i + 3] = s[i + 3];
          }
        }
        return out;
      },
    },
    {
      id: "pixelate",
      label: "Pixelate",
      params: [range("size", "Cell size", 2, 200, 12, "px")],
      run: (img, p) => pixelate(img, p.size),
    },
    {
      id: "mosaic",
      label: "Mosaic tiles",
      params: [range("size", "Tile size", 4, 200, 24, "px"), range("grout", "Grout width", 0, 20, 2, "px"), color("groutColor", "Grout color", "#1c1c1c")],
      run(img, p) {
        const out = pixelate(img, p.size);
        const { width: w, data: d } = out;
        const g = hexToRgb(p.groutColor);
        for (let i = 0; i < d.length; i += 4) {
          const x = (i / 4) % w;
          const y = Math.floor(i / 4 / w);
          const tx = x % p.size;
          const ty = y % p.size;
          if (tx < p.grout || ty < p.grout) {
            d[i] = g[0];
            d[i + 1] = g[1];
            d[i + 2] = g[2];
          } else {
            const edge = Math.min(tx - p.grout, ty - p.grout, p.size - 1 - tx, p.size - 1 - ty);
            if (edge < 2) for (let c = 0; c < 3; c++) d[i + c] *= 0.85 + edge * 0.075;
          }
        }
        return out;
      },
    },
    {
      id: "halftone",
      label: "Halftone",
      params: [range("size", "Dot size", 3, 60, 8, "px"), range("angle", "Angle", 0, 90, 45, "°"), select("mode", "Mode", [["mono", "Monochrome"], ["color", "CMY color"]])],
      run(img, p) {
        const { width: w, height: h } = img;
        const src = blurImg(img, p.size / 3);
        const out = createImg(w, h);
        const d = out.data;
        const px = [0, 0, 0, 0];
        const ink = (x: number, y: number, angDeg: number, channel: (c: number[]) => number) => {
          const a = (angDeg * Math.PI) / 180;
          const cos = Math.cos(a);
          const sin = Math.sin(a);
          const u = x * cos + y * sin;
          const v = -x * sin + y * cos;
          const cu = (Math.floor(u / p.size) + 0.5) * p.size;
          const cv = (Math.floor(v / p.size) + 0.5) * p.size;
          sample(src, cu * cos - cv * sin, cu * sin + cv * cos, px);
          const coverage = 1 - channel(px) / 255;
          const r = (p.size / 2) * Math.sqrt(coverage) * 1.42;
          const dist = Math.hypot(u - cu, v - cv);
          return clamp(r - dist + 0.5, 0, 1);
        };
        for (let y = 0, i = 0; y < h; y++) {
          for (let x = 0; x < w; x++, i += 4) {
            if (p.mode === "mono") {
              const k = ink(x, y, p.angle, (c) => luma(c[0], c[1], c[2]));
              d[i] = d[i + 1] = d[i + 2] = 255 * (1 - k);
            } else {
              d[i] = 255 * (1 - ink(x, y, p.angle + 15, (c) => c[0]));
              d[i + 1] = 255 * (1 - ink(x, y, p.angle + 75, (c) => c[1]));
              d[i + 2] = 255 * (1 - ink(x, y, p.angle, (c) => c[2]));
            }
            d[i + 3] = img.data[i + 3];
          }
        }
        return out;
      },
    },
  ],
];

export const filters: Op[] = filterGroups.flat();

export const lensBlur: Op = {
  id: "lens-blur",
  label: "Lens blur",
  params: [range("radius", "Blur", 0, 100, 12, "px"), range("bokeh", "Bokeh", 0, 100, 30, "%")],
  run(img, p) {
    if (p.radius <= 0) return img;
    const pl = toPlanes(img);
    const k = (p.bokeh / 100) * 4;
    for (let i = 0; i < pl.r.length; i++) {
      const a = pl.a[i] / 255;
      if (!a) continue;
      const l = luma(pl.r[i], pl.g[i], pl.b[i]) / a;
      if (l <= 170) continue;
      const boost = 1 + k * ((l - 170) / 85) ** 2;
      pl.r[i] *= boost;
      pl.g[i] *= boost;
      pl.b[i] *= boost;
    }
    return fromPlanes(blurPlanes(pl, p.radius / 2));
  },
};
