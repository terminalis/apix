import { describe, expect, it } from "vitest";
import { aspectFrom, fitAspect, intersect, normRect, unionPoint } from "./geometry";

describe("geometry", () => {
  it("normalizes a dragged rect in any direction", () => {
    expect(normRect(10.4, 20.6, 2.2, 5.1)).toEqual({ x: 2, y: 5, w: 8, h: 16 });
  });

  it("intersects rects and returns null when disjoint", () => {
    expect(intersect({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: -5, w: 10, h: 10 })).toEqual({ x: 5, y: 0, w: 5, h: 5 });
    expect(intersect({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 5, h: 5 })).toBeNull();
  });

  it("grows bounds to include a point with a radius", () => {
    let b = unionPoint(null, 10, 10, 2);
    b = unionPoint(b, 20, 5, 2);
    expect(b).toEqual({ x: 8, y: 3, w: 14, h: 9 });
  });

  it("fits the largest centred rect of an aspect", () => {
    expect(fitAspect(1920, 1080, 1)).toEqual({ x: 420, y: 0, w: 1080, h: 1080 });
    expect(fitAspect(1920, 1080, 851 / 315)).toEqual({ x: 0, y: 185, w: 1920, h: 711 });
    expect(fitAspect(1920, 1080, 16 / 9)).toEqual({ x: 0, y: 0, w: 1920, h: 1080 });
  });

  it("grows an aspect rect from a fixed corner towards the pointer", () => {
    expect(aspectFrom(100, 100, 300, 120, 2)).toEqual({ x: 100, y: 100, w: 200, h: 100 });
    expect(aspectFrom(100, 100, 90, 0, 2)).toEqual({ x: -100, y: 0, w: 200, h: 100 });
    expect(aspectFrom(100, 100, 100, 100, 1)).toEqual({ x: 100, y: 100, w: 0, h: 0 });
  });
});
