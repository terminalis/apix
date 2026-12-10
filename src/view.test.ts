import { describe, expect, it } from "vitest";
import { cover, fit, nextZoom, toDoc, toScreen, zoomAt } from "./view";

describe("view math", () => {
  const v = { zoom: 2, panX: 10, panY: 20 };

  it("round-trips screen and document points", () => {
    const d = toDoc(v, 110, 220);
    expect(d).toEqual({ x: 50, y: 100 });
    expect(toScreen(v, d.x, d.y)).toEqual({ x: 110, y: 220 });
  });

  it("keeps the point under the cursor fixed when zooming", () => {
    const before = toDoc(v, 300, 400);
    const z = zoomAt(v, 3, 300, 400);
    expect(z.zoom).toBe(3);
    const after = toDoc(z, 300, 400);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it("clamps zoom", () => {
    expect(zoomAt(v, 1000, 0, 0).zoom).toBe(64);
    expect(zoomAt(v, 0.0001, 0, 0).zoom).toBe(0.01);
  });

  it("fits and centers a document", () => {
    const f = fit(2000, 1000, 1040, 1040, 20);
    expect(f.zoom).toBe(0.5);
    expect(f.panX).toBe(20);
    expect(f.panY).toBe(270);
  });

  it("does not upscale small documents on fit unless asked", () => {
    expect(fit(100, 100, 1000, 1000, 0).zoom).toBe(1);
    expect(fit(100, 100, 1000, 1000, 0, true).zoom).toBe(10);
  });

  it("steps through zoom presets", () => {
    expect(nextZoom(1, 1)).toBe(1.5);
    expect(nextZoom(1, -1)).toBe(0.75);
    expect(nextZoom(1.2, 1)).toBe(1.5);
    expect(nextZoom(1.2, -1)).toBe(1);
    expect(nextZoom(64, 1)).toBe(64);
  });

  it("covers the viewport with the document", () => {
    const c = cover(1920, 1080, 659, 691);
    expect(c.zoom).toBeCloseTo(691 / 1080);
    expect(c.panY).toBe(0);
    expect(c.panX).toBe(Math.round((659 - 1920 * c.zoom) / 2));
  });
});
