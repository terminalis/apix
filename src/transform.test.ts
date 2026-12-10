import { describe, expect, it } from "vitest";
import {
  anchorOffset,
  applyHomography,
  distanceTransform,
  flipMask,
  flipRect,
  maskBounds,
  rotateMask,
  rotateRect,
  solveHomography,
  strokeMask,
  quadBounds,
  warpToQuad,
  type Quad,
} from "./transform";

describe("distance transform", () => {
  it("measures Euclidean distance to the nearest feature pixel", () => {
    const w = 5;
    const d = distanceTransform((i) => i === 12, w, 5);
    expect(d[12]).toBe(0);
    expect(d[13]).toBe(1);
    expect(d[18]).toBeCloseTo(Math.SQRT2);
    expect(d[0]).toBeCloseTo(Math.hypot(2, 2));
  });
});

describe("selection stroke", () => {
  const dot = new Uint8Array(49);
  dot[24] = 255;

  it("strokes outside a single pixel with an antialiased ring", () => {
    const s = strokeMask(dot, 7, 7, 1, "outside");
    expect(s[24]).toBe(0);
    expect([s[23], s[25], s[17], s[31]]).toEqual([255, 255, 255, 255]);
    expect(s[16]).toBeGreaterThan(100);
    expect(s[16]).toBeLessThan(200);
    expect(s[10]).toBe(0);
  });

  it("strokes inside a block along its border only", () => {
    const block = new Uint8Array(25);
    for (let y = 1; y < 4; y++) for (let x = 1; x < 4; x++) block[y * 5 + x] = 255;
    const s = strokeMask(block, 5, 5, 1, "inside");
    expect(s[12]).toBe(0);
    expect([s[6], s[7], s[8], s[11], s[13], s[16], s[17], s[18]]).toEqual(Array(8).fill(255));
    expect(s[0]).toBe(0);
  });
});

describe("mask geometry", () => {
  it("finds the bounds of selected pixels", () => {
    const m = new Uint8Array(20);
    m[6] = 255;
    m[13] = 40;
    expect(maskBounds(m, 5, 4)).toEqual({ x: 1, y: 1, w: 3, h: 2 });
    expect(maskBounds(new Uint8Array(4), 2, 2)).toBeNull();
  });

  it("rotates and flips masks exactly", () => {
    const m = Uint8Array.from([1, 2, 3, 4, 5, 6]);
    expect(Array.from(rotateMask(m, 3, 2, "cw"))).toEqual([4, 1, 5, 2, 6, 3]);
    expect(Array.from(rotateMask(m, 3, 2, "ccw"))).toEqual([3, 6, 2, 5, 1, 4]);
    expect(Array.from(flipMask(m, 3, 2, "h"))).toEqual([3, 2, 1, 6, 5, 4]);
    expect(Array.from(flipMask(m, 3, 2, "v"))).toEqual([4, 5, 6, 1, 2, 3]);
  });

  it("maps layer rectangles under document rotation and flips", () => {
    const r = { x: 1, y: 2, w: 3, h: 4 };
    expect(rotateRect(r, 10, 8, "cw")).toEqual({ x: 2, y: 1, w: 4, h: 3 });
    expect(rotateRect(r, 10, 8, "ccw")).toEqual({ x: 2, y: 6, w: 4, h: 3 });
    expect(flipRect(r, 10, 8, "h")).toEqual({ x: 6, y: 2, w: 3, h: 4 });
    expect(flipRect(r, 10, 8, "v")).toEqual({ x: 1, y: 2, w: 3, h: 4 });
  });

  it("places old content in a resized canvas by anchor", () => {
    expect(anchorOffset(0, 10, 10, 20, 30)).toEqual({ x: 0, y: 0 });
    expect(anchorOffset(4, 10, 10, 20, 30)).toEqual({ x: 5, y: 10 });
    expect(anchorOffset(8, 10, 10, 6, 4)).toEqual({ x: -4, y: -6 });
  });
});

describe("homography", () => {
  it("maps four source corners onto four destination corners", () => {
    const src: [number, number][] = [[0, 0], [100, 0], [100, 50], [0, 50]];
    const dst: [number, number][] = [[10, 5], [120, -10], [90, 70], [-5, 60]];
    const H = solveHomography(src, dst);
    src.forEach(([x, y], i) => {
      const [u, v] = applyHomography(H, x, y);
      expect(u).toBeCloseTo(dst[i][0], 6);
      expect(v).toBeCloseTo(dst[i][1], 6);
    });
  });
});

describe("distort warp", () => {
  it("reproduces the image when the quad is its own rectangle", () => {
    const src = { data: new Uint8ClampedArray(4 * 3 * 4), width: 4, height: 3 };
    for (let i = 0; i < src.data.length; i += 4) src.data.set([i * 5, 255 - i * 5, 40, 255], i);
    const out = warpToQuad(src, [[10, 20], [14, 20], [14, 23], [10, 23]], { x: 10, y: 20, w: 4, h: 3 });
    expect(Array.from(out.data)).toEqual(Array.from(src.data));
  });

  it("leaves pixels outside the quad transparent and bounds the quad", () => {
    const src = { data: new Uint8ClampedArray(4 * 4 * 4).fill(255), width: 4, height: 4 };
    const quad: Quad = [[2, 0], [4, 2], [2, 4], [0, 2]];
    const b = quadBounds(quad);
    expect(b).toEqual({ x: 0, y: 0, w: 4, h: 4 });
    const out = warpToQuad(src, quad, b);
    expect(out.data[3]).toBe(0);
    expect(out.data[(1 * 4 + 1) * 4 + 3]).toBe(255);
  });
});
