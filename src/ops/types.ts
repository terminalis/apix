import type { Img } from "./img";

export type Point = [number, number];
export type CurveSet = { rgb: Point[]; r: Point[]; g: Point[]; b: Point[] };
export interface Lut3D {
  size: number;
  data: Float32Array;
}

export type Param =
  | { kind: "range"; key: string; label: string; min: number; max: number; value: number; step?: number; unit?: string }
  | { kind: "select"; key: string; label: string; options: [string, string][]; value: string }
  | { kind: "color"; key: string; label: string; value: string }
  | { kind: "curves"; key: string; label: string }
  | { kind: "lut"; key: string; label: string };

export type Params = Record<string, any>;

export interface Op {
  id: string;
  label: string;
  keys?: string;
  histogram?: boolean;
  params: Param[];
  run(img: Img, p: Params): Img;
}

export const range = (key: string, label: string, min: number, max: number, value: number, unit = "", step = 1): Param => ({
  kind: "range",
  key,
  label,
  min,
  max,
  value,
  unit,
  step,
});

export const select = (key: string, label: string, options: [string, string][], value = options[0][0]): Param => ({
  kind: "select",
  key,
  label,
  options,
  value,
});

export const color = (key: string, label: string, value: string): Param => ({ kind: "color", key, label, value });

export function identityCurves(): CurveSet {
  const line = (): Point[] => [[0, 0], [255, 255]];
  return { rgb: line(), r: line(), g: line(), b: line() };
}

export function defaults(params: Param[]): Params {
  const p: Params = {};
  for (const param of params) {
    if (param.kind === "curves") p[param.key] = identityCurves();
    else if (param.kind === "lut") p[param.key] = null;
    else p[param.key] = param.value;
  }
  return p;
}
