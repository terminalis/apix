import { describe, expect, it } from "vitest";
import { adjustments } from "./adjustments";
import { curveLut, lookup3d, parseCube } from "./curves";
import { filters, lensBlur } from "./filters";
import { blendThroughMask, blurImg, createImg, hslToRgb, rgbToHsl, type Img } from "./img";
import { defaults, type Op } from "./types";

const all: Op[] = [...adjustments, ...filters];
const op = (id: string) => all.find((o) => o.id === id)!;

function solid(w: number, h: number, rgba: [number, number, number, number]): Img {
  const img = createImg(w, h);
  for (let i = 0; i < img.data.length; i += 4) img.data.set(rgba, i);
  return img;
}

function noisy(w: number, h: number): Img {
  const img = createImg(w, h);
  for (let i = 0; i < img.data.length; i += 4) {
    img.data[i] = (i * 7) % 256;
    img.data[i + 1] = (i * 13) % 256;
    img.data[i + 2] = (i * 29) % 256;
    img.data[i + 3] = 255;
  }
  return img;
}

const px = (img: Img, i = 0) => Array.from(img.data.slice(i * 4, i * 4 + 4));

describe("op registry", () => {
  it("has 21 adjustments and 37 filters with unique ids", () => {
    expect(adjustments).toHaveLength(21);
    expect(filters).toHaveLength(37);
    expect(new Set(all.map((o) => o.id)).size).toBe(all.length);
  });

  it("runs every op with default params on a small image without throwing or resizing", () => {
    for (const o of all) {
      const out = o.run(noisy(16, 12), defaults(o.params));
      expect([o.id, out.width, out.height, out.data.length]).toEqual([o.id, 16, 12, 16 * 12 * 4]);
    }
  });
});

describe("adjustments", () => {
  it("inverts and leaves alpha alone", () => {
    expect(px(op("invert").run(solid(2, 2, [10, 200, 255, 128]), {}))).toEqual([245, 55, 0, 128]);
  });

  it("is an identity at neutral settings", () => {
    for (const id of ["brightness-contrast", "hue-saturation", "vibrance", "exposure", "curves", "levels", "temperature-tint"]) {
      const src = noisy(8, 8);
      const out = op(id).run(noisy(8, 8), defaults(op(id).params));
      const diff = out.data.reduce((m, v, i) => Math.max(m, Math.abs(v - src.data[i])), 0);
      expect([id, diff <= 1]).toEqual([id, true]);
    }
  });

  it("thresholds and posterizes to the expected values", () => {
    expect(px(op("threshold").run(solid(1, 1, [200, 200, 200, 255]), { level: 128 }))).toEqual([255, 255, 255, 255]);
    expect(px(op("threshold").run(solid(1, 1, [40, 40, 40, 255]), { level: 128 }))).toEqual([0, 0, 0, 255]);
    expect(px(op("posterize").run(solid(1, 1, [100, 30, 220, 255]), { levels: 2 }))).toEqual([0, 0, 255, 255]);
  });

  it("maps levels endpoints", () => {
    const p = { inBlack: 50, gamma: 1, inWhite: 200, outBlack: 0, outWhite: 255 };
    expect(px(op("levels").run(solid(1, 1, [50, 125, 200, 255]), p))).toEqual([0, 128, 255, 255]);
  });

  it("stretches contrast with auto adjust", () => {
    const img = createImg(2, 1);
    img.data.set([60, 60, 60, 255, 180, 180, 180, 255]);
    expect(Array.from(op("auto").run(img, {}).data)).toEqual([0, 0, 0, 255, 255, 255, 255, 255]);
  });
});

describe("curves and LUTs", () => {
  it("builds an identity curve and keeps a monotone curve monotone", () => {
    expect(Array.from(curveLut([[0, 0], [255, 255]]))).toEqual(Array.from({ length: 256 }, (_, i) => i));
    const lut = curveLut([[0, 0], [64, 30], [128, 160], [255, 255]]);
    for (let i = 1; i < 256; i++) expect(lut[i]).toBeGreaterThanOrEqual(lut[i - 1]);
    expect(lut[64]).toBe(30);
  });

  it("parses a .cube file and looks up an identity LUT", () => {
    const rows: string[] = [];
    for (let b = 0; b < 2; b++) for (let g = 0; g < 2; g++) for (let r = 0; r < 2; r++) rows.push(`${r} ${g} ${b}`);
    const lut = parseCube(`TITLE "id"\nLUT_3D_SIZE 2\n${rows.join("\n")}\n`);
    const out = [0, 0, 0];
    lookup3d(lut, 30, 140, 250, out);
    expect(out.map(Math.round)).toEqual([30, 140, 250]);
  });

  it("rejects a malformed .cube file", () => {
    expect(() => parseCube("LUT_3D_SIZE 2\n0 0 0\n")).toThrow(/Expected 8/);
  });
});

describe("pixel helpers", () => {
  it("round-trips HSL", () => {
    const [h, s, l] = rgbToHsl(200, 80, 30);
    expect(hslToRgb(h, s, l).map(Math.round)).toEqual([200, 80, 30]);
  });

  it("blurs a solid image to itself, including alpha", () => {
    const out = blurImg(solid(20, 20, [90, 120, 30, 200]), 4);
    expect(px(out, 210).map(Math.round)).toEqual([90, 120, 30, 200]);
  });

  it("does not darken color at transparent edges when blurring", () => {
    const img = createImg(10, 1);
    for (let x = 0; x < 5; x++) img.data.set([255, 0, 0, 255], x * 4);
    const out = blurImg(img, 2);
    const edge = px(out, 5);
    expect(edge[0]).toBeGreaterThan(250);
    expect(edge[3]).toBeGreaterThan(0);
  });
});

describe("filters", () => {
  it("pixelates to cell averages", () => {
    const img = createImg(2, 1);
    img.data.set([0, 0, 0, 255, 200, 100, 50, 255]);
    expect(Array.from(op("pixelate").run(img, { size: 2 }).data)).toEqual([100, 50, 25, 255, 100, 50, 25, 255]);
  });

  it("adds a drop shadow behind transparent pixels only", () => {
    const img = createImg(9, 9);
    img.data.set([255, 255, 255, 255], (4 * 9 + 4) * 4);
    const out = op("drop-shadow").run(img, { color: "#000000", angle: 0, distance: 0, blur: 2, opacity: 100 });
    expect(px(out, 4 * 9 + 4)).toEqual([255, 255, 255, 255]);
    expect(px(out, 4 * 9 + 5)[3]).toBeGreaterThan(0);
  });

  it("keeps a solid image solid under radial and zoom blur", () => {
    for (const id of ["radial-blur", "zoom-blur"]) {
      const out = op(id).run(solid(40, 30, [200, 100, 50, 255]), defaults(op(id).params));
      const worst = out.data.reduce((m, v, i) => Math.max(m, Math.abs(v - [200, 100, 50, 255][i % 4])), 0);
      expect([id, worst <= 1]).toEqual([id, true]);
    }
  });

  it("barely changes an image with a 1° spin near the center", () => {
    const src = noisy(41, 41);
    const out = op("radial-blur").run(noisy(41, 41), { angle: 1, cx: 50, cy: 50 });
    const i = (20 * 41 + 21) * 4;
    expect(Math.abs(out.data[i] - src.data[i])).toBeLessThanOrEqual(2);
  });

  it("takes the true 3×3 median when removing noise", () => {
    let seed = 3;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * 255;
    for (let trial = 0; trial < 50; trial++) {
      const img = createImg(3, 3);
      const reds: number[] = [];
      for (let i = 0; i < 9; i++) {
        const v = Math.round(rnd());
        reds.push(v);
        img.data.set([v, 0, 0, 255], i * 4);
      }
      const out = op("remove-noise").run(img, { strength: 1 });
      expect(out.data[4 * 4]).toBe([...reds].sort((a, b) => a - b)[4]);
    }
  });

  it("is deterministic for randomized filters", () => {
    for (const id of ["noise", "grain", "slice"]) {
      const a = op(id).run(noisy(12, 12), defaults(op(id).params));
      const b = op(id).run(noisy(12, 12), defaults(op(id).params));
      expect([id, Array.from(a.data)]).toEqual([id, Array.from(b.data)]);
    }
  });
});

describe("selection masking", () => {
  it("keeps the source outside the mask and mixes partial values", () => {
    const src = solid(3, 1, [0, 0, 0, 255]);
    const out = solid(3, 1, [200, 100, 50, 255]);
    blendThroughMask(src, out, Uint8Array.from([0, 255, 51]));
    expect(Array.from(out.data)).toEqual([0, 0, 0, 255, 200, 100, 50, 255, 40, 20, 10, 255]);
  });
});

describe("lens blur", () => {
  it("keeps a solid mid-tone image unchanged and leaves zero blur alone", () => {
    const out = lensBlur.run(solid(20, 20, [90, 120, 60, 255]), { radius: 10, bokeh: 100 });
    expect(px(out, 210)).toEqual([90, 120, 60, 255]);
    const same = noisy(8, 8);
    expect(Array.from(lensBlur.run(noisy(8, 8), { radius: 0, bokeh: 50 }).data)).toEqual(Array.from(same.data));
  });
});
