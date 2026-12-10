import { describe, expect, it } from "vitest";
import { autoRotate, expandPlan, fillContext, nearestEditSize, smartLayout, superScaleAllowed, toAspect } from "./aiGeometry";

describe("edit sizes", () => {
  it("picks the closest aspect", () => {
    expect(nearestEditSize(100, 100)).toEqual({ w: 1024, h: 1024 });
    expect(nearestEditSize(1920, 1080)).toEqual({ w: 1536, h: 1024 });
    expect(nearestEditSize(1080, 1920)).toEqual({ w: 1024, h: 1536 });
    expect(nearestEditSize(120, 100)).toEqual({ w: 1024, h: 1024 });
  });

  it("grows a rect to an aspect and keeps it inside the image", () => {
    expect(toAspect({ x: 0, y: 10, w: 100, h: 100 }, { w: 1536, h: 1024 }, 400, 300)).toEqual({ x: 0, y: 10, w: 150, h: 100 });
    expect(toAspect({ x: 350, y: 0, w: 50, h: 100 }, { w: 1024, h: 1024 }, 400, 300)).toEqual({ x: 300, y: 0, w: 100, h: 100 });
  });

  it("builds the fill context from the selection", () => {
    const { rect, size } = fillContext({ x: 100, y: 100, w: 40, h: 40 }, 1000, 800);
    expect(size).toEqual({ w: 1024, h: 1024 });
    expect(rect).toEqual({ x: 80, y: 80, w: 80, h: 80 });
  });
});

describe("generative expand", () => {
  it("centres the old canvas and sends the new one at an edit aspect", () => {
    const p = expandPlan(1200, 800, 1800, 800);
    expect(p.offset).toEqual({ x: 300, y: 0 });
    expect(p.size).toEqual({ w: 1536, h: 1024 });
    expect(p.rect).toEqual({ x: 0, y: -200, w: 1800, h: 1200 });
  });
});

describe("smart resize", () => {
  it("covers or fits the new size", () => {
    expect(smartLayout(1920, 1080, 1080, 1080, "fill")).toEqual({ scale: 1, x: -420, y: 0 });
    expect(smartLayout(1920, 1080, 1080, 1080, "fit")).toEqual({ scale: 0.5625, x: 0, y: 236.25 });
  });

  it("matches the target's orientation to the image's", () => {
    expect(autoRotate(1920, 1080, 1080, 1920)).toEqual({ w: 1920, h: 1080 });
    expect(autoRotate(1920, 1080, 1600, 900)).toEqual({ w: 1600, h: 900 });
    expect(autoRotate(800, 1200, 1080, 1080)).toEqual({ w: 1080, h: 1080 });
  });
});

it("limits super scale to about 25 MP", () => {
  expect(superScaleAllowed(1200, 800, 4)).toBe(true);
  expect(superScaleAllowed(1200, 800, 8)).toBe(false);
});
