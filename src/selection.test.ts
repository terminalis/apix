import { describe, expect, it } from "vitest";
import { combine, cropMask, decode, edgeSegments, encode, floodSelect, invertMask, isEmpty } from "./selection";
import type { Img } from "./ops/img";

const m = (...v: number[]) => Uint8Array.from(v);

describe("mask combine", () => {
  it("applies each mode", () => {
    const a = m(0, 255, 255, 100);
    const b = m(255, 0, 255, 200);
    expect(Array.from(combine(a, b, "new"))).toEqual([255, 0, 255, 200]);
    expect(Array.from(combine(a, b, "add"))).toEqual([255, 255, 255, 200]);
    expect(Array.from(combine(a, b, "subtract"))).toEqual([0, 255, 0, 55]);
    expect(Array.from(combine(a, b, "intersect"))).toEqual([0, 0, 255, 100]);
  });

  it("treats no base selection as empty", () => {
    expect(Array.from(combine(null, m(9, 0), "add"))).toEqual([9, 0]);
    expect(Array.from(combine(null, m(9, 0), "subtract"))).toEqual([0, 0]);
  });

  it("inverts and detects emptiness", () => {
    expect(Array.from(invertMask(m(0, 255, 10)))).toEqual([255, 0, 245]);
    expect(isEmpty(m(0, 0, 0))).toBe(true);
    expect(isEmpty(m(0, 1, 0))).toBe(false);
  });
});

describe("run-length encoding", () => {
  it("round-trips masks, including long runs and soft edges", () => {
    const mask = new Uint8Array(70000);
    mask.fill(255, 100, 69000);
    mask[50] = 17;
    const e = encode(mask);
    expect(e.length).toBeLessThan(20);
    expect(Array.from(decode(e, mask.length))).toEqual(Array.from(mask));
  });
});

describe("crop to layer space", () => {
  it("copies the overlap and leaves the rest unselected", () => {
    const doc = m(1, 2, 3, 4, 5, 6, 7, 8, 9);
    expect(Array.from(cropMask(doc, 3, 3, 1, 1, 3, 3))).toEqual([5, 6, 0, 8, 9, 0, 0, 0, 0]);
    expect(Array.from(cropMask(doc, 3, 3, -1, 0, 2, 1))).toEqual([0, 1]);
  });
});

describe("marching-ant edges", () => {
  it("traces a single pixel as four unit edges", () => {
    const segs = Array.from(edgeSegments(m(0, 0, 0, 0, 255, 0, 0, 0, 0), 3, 3));
    expect(segs).toHaveLength(16);
    const set = new Set<string>();
    for (let i = 0; i < segs.length; i += 4) set.add(segs.slice(i, i + 4).join(","));
    expect(set).toEqual(new Set(["1,1,2,1", "1,2,2,2", "1,1,1,2", "2,1,2,2"]));
  });

  it("merges a filled rectangle into four long edges", () => {
    const mask = new Uint8Array(10 * 10);
    for (let y = 2; y < 7; y++) for (let x = 3; x < 9; x++) mask[y * 10 + x] = 255;
    expect(edgeSegments(mask, 10, 10)).toHaveLength(16);
  });
});

describe("magic wand", () => {
  function img(rows: string[]): Img {
    const w = rows[0].length;
    const data = new Uint8ClampedArray(w * rows.length * 4);
    rows.join("").split("").forEach((ch, i) => data.set(ch === "#" ? [0, 0, 0, 255] : ch === "+" ? [20, 20, 20, 255] : [255, 255, 255, 255], i * 4));
    return { data, width: w, height: rows.length };
  }
  const picture = img(["##..#", "#+..#", "....#", "##..."]);
  const on = (mask: Uint8Array) => Array.from(mask, (v) => (v ? 1 : 0)).join("");

  it("fills the contiguous region within tolerance", () => {
    expect(on(floodSelect(picture, 0, 0, 0, true))).toBe("11000" + "10000" + "00000" + "00000");
    expect(on(floodSelect(picture, 0, 0, 30, true))).toBe("11000" + "11000" + "00000" + "00000");
  });

  it("selects every matching pixel when not contiguous", () => {
    expect(on(floodSelect(picture, 0, 0, 0, false))).toBe("11001" + "10001" + "00001" + "11000");
  });
});
