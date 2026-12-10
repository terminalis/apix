import { describe, expect, it } from "vitest";
import { applyRamp, gradientRamp, paintCoverage, startMask } from "./cutout";

describe("cutout", () => {
  it("starts all hidden for Keep and all visible for Remove when the layer has no mask", () => {
    expect([...startMask(null, 3, true)]).toEqual([0, 0, 0]);
    expect([...startMask(null, 3, false)]).toEqual([255, 255, 255]);
    const existing = Uint8Array.from([10, 20]);
    const m = startMask(existing, 2, true);
    expect([...m]).toEqual([10, 20]);
    expect(m).not.toBe(existing);
  });

  it("reveals with Keep and hides with Remove, scaled by coverage and opacity", () => {
    const base = Uint8Array.from([0, 255, 100]);
    const cov = Uint8Array.from([255, 255, 0]);
    expect([...paintCoverage(base, cov, 1, true)]).toEqual([255, 255, 100]);
    expect([...paintCoverage(base, cov, 1, false)]).toEqual([0, 0, 100]);
    expect([...paintCoverage(Uint8Array.from([0]), Uint8Array.from([255]), 0.5, true)]).toEqual([128]);
  });

  it("ramps from kept at the start to hidden at the end", () => {
    const ramp = gradientRamp(4, 1, 0, 0, 4, 0, false, true);
    expect([...ramp].map((v) => +v.toFixed(3))).toEqual([0.875, 0.625, 0.375, 0.125]);
    const remove = gradientRamp(4, 1, 0, 0, 4, 0, false, false);
    expect([...remove].map((v) => +v.toFixed(3))).toEqual([0.125, 0.375, 0.625, 0.875]);
    expect([...applyRamp(Uint8Array.from([255, 255, 255, 255]), ramp)]).toEqual([223, 159, 96, 32]);
  });

  it("ramps radially from the start point", () => {
    const ramp = gradientRamp(3, 3, 1.5, 1.5, 3.5, 1.5, true, true);
    expect(ramp[4]).toBe(1);
    expect(ramp[0]).toBeCloseTo(1 - Math.SQRT2 / 2, 5);
  });
});
