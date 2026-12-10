import { curveLut, lookup3d } from "./curves";
import { applyLuts, clamp, colorMap, gaussPlane, hexToRgb, hslToRgb, luma, lumaPlane, lutFrom, rgbToHsl, type Img } from "./img";
import { color, range, type CurveSet, type Op } from "./types";

const srgbToLinear = (v: number) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const linearToSrgb = (c: number) => 255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

function percentile(hist: Uint32Array, total: number, p: number) {
  let acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= total * p) return v;
  }
  return 255;
}

function addDetail(img: Img, sigma: number, gain: (l: number) => number, baseScale = 1) {
  const { width: w, height: h, data: d } = img;
  const l = lumaPlane(img);
  const base = gaussPlane(l, w, h, sigma);
  for (let i = 0, j = 0; j < l.length; i += 4, j++) {
    const detail = l[j] - base[j];
    const target = 128 + (base[j] - 128) * baseScale + detail * gain(l[j]);
    const delta = target - l[j];
    d[i] += delta;
    d[i + 1] += delta;
    d[i + 2] += delta;
  }
  return img;
}

function vibrance(img: Img, vib: number, sat: number) {
  return colorMap(img, (r, g, b, o) => {
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const s = (max - min) / 255;
    const k = (1 + sat) * (1 + vib * (1 - s));
    const y = luma(r, g, b);
    o[0] = y + (r - y) * k;
    o[1] = y + (g - y) * k;
    o[2] = y + (b - y) * k;
  });
}

export const levelsLut = (ib: number, gamma: number, iw: number, ob: number, ow: number) =>
  lutFrom((v) => {
    const t = clamp((v - ib) / Math.max(1, iw - ib), 0, 1) ** (1 / gamma);
    return ob + t * (ow - ob);
  });

export const adjustments: Op[] = [
  {
    id: "auto",
    label: "Auto adjust",
    keys: "Ctrl+Shift+L",
    params: [],
    run(img) {
      const d = img.data;
      const hists = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
      let total = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] === 0) continue;
        total++;
        hists[0][d[i]]++;
        hists[1][d[i + 1]]++;
        hists[2][d[i + 2]]++;
      }
      if (!total) return img;
      const luts = hists.map((h) => {
        const lo = percentile(h, total, 0.005);
        const hi = Math.max(lo + 1, percentile(h, total, 0.995));
        return levelsLut(lo, 1, hi, 0, 255);
      });
      return applyLuts(img, luts[0], luts[1], luts[2]);
    },
  },
  {
    id: "pop",
    label: "Pop",
    params: [range("amount", "Amount", 0, 100, 50, "%")],
    run(img, p) {
      const a = p.amount / 100;
      const sigma = Math.max(img.width, img.height) / 120;
      addDetail(img, sigma, (l) => 1 + a * 1.2 * (1 - Math.abs(l / 127.5 - 1) ** 2));
      return vibrance(img, a * 0.6, a * 0.1);
    },
  },
  {
    id: "bw",
    label: "Black & white",
    params: [range("red", "Reds", -200, 300, 30, "%"), range("green", "Greens", -200, 300, 59, "%"), range("blue", "Blues", -200, 300, 11, "%")],
    run: (img, p) =>
      colorMap(img, (r, g, b, o) => {
        o[0] = o[1] = o[2] = (r * p.red + g * p.green + b * p.blue) / 100;
      }),
  },
  {
    id: "brightness-contrast",
    label: "Brightness / contrast",
    params: [range("brightness", "Brightness", -100, 100, 0), range("contrast", "Contrast", -100, 100, 0)],
    run(img, p) {
      const c = p.contrast / 100;
      const k = c >= 0 ? 1 / Math.max(0.01, 1 - c) : 1 + c;
      const lut = lutFrom((v) => (v + p.brightness * 1.5 - 127.5) * k + 127.5);
      return applyLuts(img, lut, lut, lut);
    },
  },
  {
    id: "temperature-tint",
    label: "Temperature / tint",
    params: [range("temperature", "Temperature", -100, 100, 0), range("tint", "Tint", -100, 100, 0)],
    run(img, p) {
      const t = p.temperature / 100;
      const m = p.tint / 100;
      return applyLuts(
        img,
        lutFrom((v) => v * (1 + 0.2 * t + 0.08 * m)),
        lutFrom((v) => v * (1 - 0.16 * m)),
        lutFrom((v) => v * (1 - 0.2 * t + 0.08 * m)),
      );
    },
  },
  {
    id: "hue-saturation",
    label: "Hue / saturation",
    keys: "Ctrl+U",
    params: [range("hue", "Hue", -180, 180, 0, "°"), range("saturation", "Saturation", -100, 100, 0), range("lightness", "Lightness", -100, 100, 0)],
    run(img, p) {
      const dh = p.hue / 360;
      const s = p.saturation / 100;
      const l = p.lightness / 100;
      return colorMap(img, (r, g, b, o) => {
        let [hh, ss, ll] = rgbToHsl(r, g, b);
        hh = (hh + dh + 1) % 1;
        ss = s >= 0 ? ss + (1 - ss) * s * ss : ss * (1 + s);
        ll = l >= 0 ? ll + (1 - ll) * l : ll * (1 + l);
        const c = hslToRgb(hh, ss, ll);
        o[0] = c[0];
        o[1] = c[1];
        o[2] = c[2];
      });
    },
  },
  {
    id: "vibrance",
    label: "Vibrance",
    params: [range("vibrance", "Vibrance", -100, 100, 0), range("saturation", "Saturation", -100, 100, 0)],
    run: (img, p) => vibrance(img, p.vibrance / 100, p.saturation / 100),
  },
  {
    id: "hdr",
    label: "HDR",
    params: [range("strength", "Strength", 0, 100, 50, "%"), range("radius", "Radius", 1, 100, 30)],
    run(img, p) {
      const s = p.strength / 100;
      const sigma = (Math.max(img.width, img.height) / 400) * p.radius * 0.5;
      addDetail(img, sigma, () => 1 + s * 2, 1 - s * 0.6);
      return vibrance(img, s * 0.3, 0);
    },
  },
  {
    id: "color-balance",
    label: "Color balance",
    params: [
      range("sr", "Shadows cyan–red", -100, 100, 0),
      range("sg", "Shadows magenta–green", -100, 100, 0),
      range("sb", "Shadows yellow–blue", -100, 100, 0),
      range("mr", "Midtones cyan–red", -100, 100, 0),
      range("mg", "Midtones magenta–green", -100, 100, 0),
      range("mb", "Midtones yellow–blue", -100, 100, 0),
      range("hr", "Highlights cyan–red", -100, 100, 0),
      range("hg", "Highlights magenta–green", -100, 100, 0),
      range("hb", "Highlights yellow–blue", -100, 100, 0),
    ],
    run(img, p) {
      const k = 0.5;
      return colorMap(img, (r, g, b, o) => {
        const l = luma(r, g, b) / 255;
        const ws = (1 - l) ** 2;
        const wh = l * l;
        const wm = 1 - ws - wh;
        o[0] = r + k * (p.sr * ws + p.mr * wm + p.hr * wh);
        o[1] = g + k * (p.sg * ws + p.mg * wm + p.hg * wh);
        o[2] = b + k * (p.sb * ws + p.mb * wm + p.hb * wh);
      });
    },
  },
  {
    id: "lookup",
    label: "Color lookup (.cube)…",
    params: [{ kind: "lut", key: "lut", label: "LUT file" }, range("intensity", "Intensity", 0, 100, 100, "%")],
    run(img, p) {
      if (!p.lut) return img;
      const t = p.intensity / 100;
      const c = [0, 0, 0];
      return colorMap(img, (r, g, b, o) => {
        lookup3d(p.lut, r, g, b, c);
        o[0] = r + (c[0] - r) * t;
        o[1] = g + (c[1] - g) * t;
        o[2] = b + (c[2] - b) * t;
      });
    },
  },
  {
    id: "monochrome",
    label: "Monochrome",
    params: [color("tint", "Color", "#c08a4a"), range("intensity", "Intensity", 0, 100, 100, "%")],
    run(img, p) {
      const [cr, cg, cb] = hexToRgb(p.tint);
      const t = p.intensity / 100;
      const duo = (c: number, y: number) => (y < 128 ? (c * y) / 128 : c + ((255 - c) * (y - 128)) / 127);
      return colorMap(img, (r, g, b, o) => {
        const y = luma(r, g, b);
        o[0] = y + (duo(cr, y) - y) * t;
        o[1] = y + (duo(cg, y) - y) * t;
        o[2] = y + (duo(cb, y) - y) * t;
      });
    },
  },
  {
    id: "highlights-shadows",
    label: "Highlights / shadows",
    params: [range("shadows", "Shadows", 0, 100, 30), range("highlights", "Highlights", 0, 100, 0)],
    run(img, p) {
      const { width: w, height: h, data: d } = img;
      const mask = gaussPlane(lumaPlane(img), w, h, Math.max(w, h) / 150);
      const s = p.shadows / 100;
      const hl = p.highlights / 100;
      for (let i = 0, j = 0; j < mask.length; i += 4, j++) {
        const m = mask[j] / 255;
        const ws = s * (1 - m) ** 2;
        const wh = hl * m * m;
        for (let c = 0; c < 3; c++) d[i + c] = d[i + c] + (255 - d[i + c]) * ws * 0.8 - d[i + c] * wh * 0.6;
      }
      return img;
    },
  },
  {
    id: "exposure",
    label: "Exposure",
    params: [range("exposure", "Exposure", -5, 5, 0, "EV", 0.01), range("offset", "Offset", -0.5, 0.5, 0, "", 0.001), range("gamma", "Gamma", 0.1, 3, 1, "", 0.01)],
    run(img, p) {
      const k = 2 ** p.exposure;
      const lut = lutFrom((v) => {
        const lin = clamp(srgbToLinear(v) * k + p.offset, 0, 1);
        return linearToSrgb(lin ** (1 / p.gamma));
      });
      return applyLuts(img, lut, lut, lut);
    },
  },
  {
    id: "curves",
    label: "Curves…",
    keys: "Ctrl+M",
    params: [{ kind: "curves", key: "curves", label: "Curves" }],
    run(img, p) {
      const c = p.curves as CurveSet;
      const all = curveLut(c.rgb);
      const r = curveLut(c.r);
      const g = curveLut(c.g);
      const b = curveLut(c.b);
      const chain = (ch: Uint8ClampedArray) => lutFrom((v) => all[ch[v]]);
      return applyLuts(img, chain(r), chain(g), chain(b));
    },
  },
  {
    id: "levels",
    label: "Levels…",
    keys: "Ctrl+L",
    histogram: true,
    params: [
      range("inBlack", "Input black", 0, 254, 0),
      range("gamma", "Midtones (gamma)", 0.1, 9.99, 1, "", 0.01),
      range("inWhite", "Input white", 1, 255, 255),
      range("outBlack", "Output black", 0, 255, 0),
      range("outWhite", "Output white", 0, 255, 255),
    ],
    run(img, p) {
      const lut = levelsLut(p.inBlack, p.gamma, Math.max(p.inWhite, p.inBlack + 1), p.outBlack, p.outWhite);
      return applyLuts(img, lut, lut, lut);
    },
  },
  {
    id: "threshold",
    label: "Threshold",
    params: [range("level", "Level", 0, 255, 128)],
    run: (img, p) =>
      colorMap(img, (r, g, b, o) => {
        o[0] = o[1] = o[2] = luma(r, g, b) >= p.level ? 255 : 0;
      }),
  },
  {
    id: "alpha-threshold",
    label: "Alpha threshold",
    params: [range("level", "Level", 1, 255, 128)],
    run(img, p) {
      const d = img.data;
      for (let i = 3; i < d.length; i += 4) d[i] = d[i] >= p.level ? 255 : 0;
      return img;
    },
  },
  {
    id: "posterize",
    label: "Posterize",
    params: [range("levels", "Levels", 2, 32, 6)],
    run(img, p) {
      const n = p.levels - 1;
      const lut = lutFrom((v) => (Math.round((v / 255) * n) / n) * 255);
      return applyLuts(img, lut, lut, lut);
    },
  },
  {
    id: "desaturate",
    label: "Desaturate",
    keys: "Ctrl+Shift+U",
    params: [],
    run: (img) =>
      colorMap(img, (r, g, b, o) => {
        o[0] = o[1] = o[2] = luma(r, g, b);
      }),
  },
  {
    id: "invert",
    label: "Invert",
    keys: "Ctrl+I",
    params: [],
    run(img) {
      const lut = lutFrom((v) => 255 - v);
      return applyLuts(img, lut, lut, lut);
    },
  },
  {
    id: "solarize",
    label: "Solarize",
    params: [range("threshold", "Threshold", 0, 255, 128)],
    run(img, p) {
      const lut = lutFrom((v) => (v > p.threshold ? 255 - v : v));
      return applyLuts(img, lut, lut, lut);
    },
  },
];

