import { describe, expect, it } from "vitest";
import { fitRect, justifyGap, recenter, rotatedSize, starPoints, wrapLines } from "./vector";

const mono = (s: string) => s.length * 10;

describe("text wrapping", () => {
  it("wraps words greedily within the width and keeps paragraphs", () => {
    const lines = wrapLines("one two three four\nfive", 100, mono);
    expect(lines.map((l) => l.text)).toEqual(["one two", "three four", "five"]);
    expect(lines.map((l) => l.last)).toEqual([false, true, true]);
    expect(lines[0].width).toBe(70);
  });

  it("breaks a word longer than the width", () => {
    expect(wrapLines("abcdefghijkl", 50, mono).map((l) => l.text)).toEqual(["abcde", "fghij", "kl"]);
  });

  it("keeps empty lines", () => {
    expect(wrapLines("a\n\nb", 100, mono).map((l) => l.text)).toEqual(["a", "", "b"]);
  });

  it("spreads justification over the gaps between words", () => {
    expect(justifyGap("a b c", 30, 100)).toBe(35);
    expect(justifyGap("abc", 30, 100)).toBe(0);
  });
});

describe("geometry", () => {
  it("places star points alternating outer and inner radius", () => {
    const pts = starPoints(5, 0.5, 100, 100);
    expect(pts).toHaveLength(10);
    expect(pts[0][0]).toBeCloseTo(50);
    expect(pts[0][1]).toBeCloseTo(0);
    expect(Math.hypot(pts[1][0] - 50, pts[1][1] - 50)).toBeCloseTo(25, 0);
  });

  it("fits an image by cover or contain, centered", () => {
    expect(fitRect(200, 100, 100, 100, "cover")).toEqual({ x: -50, y: 0, w: 200, h: 100 });
    expect(fitRect(200, 100, 100, 100, "contain")).toEqual({ x: 0, y: 25, w: 100, h: 50 });
  });

  it("measures the bounding box of a rotated rectangle", () => {
    expect(rotatedSize(100, 50, 0)).toEqual({ w: 100, h: 50 });
    const r = rotatedSize(100, 50, 90);
    expect([Math.round(r.w), Math.round(r.h)]).toEqual([50, 100]);
  });

  it("keeps the center when a layer's canvas size changes", () => {
    expect(recenter(10, 100, 60)).toBe(30);
    expect(recenter(10, 100, 61)).toBe(30);
  });
});
