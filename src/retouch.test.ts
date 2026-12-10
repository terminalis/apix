import { describe, expect, it } from "vitest";
import { createImg, type Img } from "./ops/img";
import { bestHealOffset, disperse, falloff, healPoisson, healSoft, liquifyDab, newField, warpRegion } from "./retouch";

function gradientImg(w: number, h: number): Img {
  const img = createImg(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) img.data.set([x * 8, y * 8, 100, 255], (y * w + x) * 4);
  return img;
}

function holeMask(w: number, h: number, x0: number, y0: number, x1: number, y1: number) {
  const m = new Uint8Array(w * h);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) m[y * w + x] = 255;
  return m;
}

describe("falloff", () => {
  it("is 1 at the center, 0 at the edge, and harder with hardness", () => {
    expect(falloff(0, 10, 0)).toBe(1);
    expect(falloff(10, 10, 0)).toBe(0);
    expect(falloff(5, 10, 1)).toBe(1);
    expect(falloff(5, 10, 0)).toBeLessThan(falloff(5, 10, 0.5));
  });
});

describe("heal", () => {
  it("soft-fills a hole in a smooth gradient almost exactly", () => {
    const src = gradientImg(20, 20);
    const img = gradientImg(20, 20);
    const mask = holeMask(20, 20, 6, 6, 13, 13);
    for (let i = 0; i < mask.length; i++) if (mask[i]) img.data.set([255, 0, 255, 255], i * 4);
    healSoft(img, mask, { x: 4, y: 4, w: 12, h: 12 });
    let worst = 0;
    for (let i = 0; i < img.data.length; i++) worst = Math.max(worst, Math.abs(img.data[i] - src.data[i]));
    expect(worst).toBeLessThanOrEqual(2);
  });

  it("restores repeated texture from a matching offset", () => {
    const w = 40;
    const img = createImg(w, 20);
    for (let y = 0; y < 20; y++) for (let x = 0; x < w; x++) img.data.set([(x % 10) * 25, (y % 10) * 25, 0, 255], (y * w + x) * 4);
    const truth = new Uint8ClampedArray(img.data);
    const mask = holeMask(w, 20, 22, 6, 27, 11);
    for (let i = 0; i < mask.length; i++) if (mask[i]) img.data.set([255, 255, 255, 255], i * 4);
    const bounds = { x: 20, y: 4, w: 9, h: 9 };
    const off = bestHealOffset(img, mask, bounds);
    expect(off).not.toBeNull();
    healPoisson(img, mask, bounds, off!);
    let worst = 0;
    for (let i = 0; i < img.data.length; i++) worst = Math.max(worst, Math.abs(img.data[i] - truth[i]));
    expect(worst).toBeLessThanOrEqual(2);
  });
});

describe("liquify", () => {
  it("leaves the image unchanged with an empty field", () => {
    const src = gradientImg(10, 10);
    const out = new Uint8ClampedArray(src.data.length);
    warpRegion(src, newField(10, 10), { x: 0, y: 0, w: 10, h: 10 }, out);
    expect(Array.from(out)).toEqual(Array.from(src.data));
  });

  it("pushes content along the drag", () => {
    const src = createImg(21, 21);
    src.data.set([255, 0, 0, 255], (10 * 21 + 8) * 4);
    const f = newField(21, 21);
    liquifyDab(f, "push", 9, 10, 6, 1, 2, 0);
    const out = new Uint8ClampedArray(src.data.length);
    warpRegion(src, f, { x: 0, y: 0, w: 21, h: 21 }, out);
    let best = 0;
    let at = -1;
    for (let x = 0; x < 21; x++) if (out[(10 * 21 + x) * 4] > best) [best, at] = [out[(10 * 21 + x) * 4], x];
    expect(at).toBeGreaterThan(8);
  });

  it("restores toward the original", () => {
    const f = newField(9, 9);
    liquifyDab(f, "grow", 4, 4, 4, 1, 0, 0);
    const before = Math.abs(f.dx[4 * 9 + 6]);
    liquifyDab(f, "restore", 4, 4, 4, 1, 0, 0);
    expect(Math.abs(f.dx[4 * 9 + 6])).toBeLessThan(before);
  });
});

describe("disperse", () => {
  it("removes the masked area and scatters it deterministically", () => {
    const img = createImg(40, 20);
    for (let y = 5; y < 15; y++) for (let x = 2; x < 12; x++) img.data.set([0, 0, 255, 255], (y * 40 + x) * 4);
    const mask = holeMask(40, 20, 2, 5, 12, 15);
    const opts = { angle: 0, distance: 20, size: 2, amount: 100 };
    const a = disperse(img, mask, opts);
    const b = disperse(img, mask, opts);
    expect(Array.from(a.data)).toEqual(Array.from(b.data));
    const opaque = (o: Img, x0: number, x1: number) => {
      let n = 0;
      for (let y = 0; y < 20; y++) for (let x = x0; x < x1; x++) if (o.data[(y * 40 + x) * 4 + 3] > 0) n++;
      return n;
    };
    expect(opaque(a, 12, 40)).toBeGreaterThan(0);
    expect(opaque(a, 2, 12)).toBeLessThan(100);
  });
});
