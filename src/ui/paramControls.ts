import { defaults, type CurveSet, type Lut3D, type Param, type Params } from "../ops/types";
import { button, el, slider } from "./controls";
import { curveEditor } from "./curveEditor";

export type PickLut = () => Promise<{ name: string; lut: Lut3D } | null>;

export interface ControlOptions {
  histogram?: Uint32Array;
  pickLut?: PickLut;
  onError?: (message: string) => void;
}

export function buildControls(params: Param[], values: Params, onChange: () => void, opts: ControlOptions = {}) {
  const controls: HTMLElement[] = [];
  const resetters: (() => void)[] = [];

  for (const p of params) {
    if (p.kind === "range") {
      const s = slider(p.label, p.min, p.max, () => values[p.key], (v) => {
        values[p.key] = v;
        onChange();
      }, p.unit ?? "", p.step ?? 1);
      controls.push(s.el);
      resetters.push(s.sync);
    } else if (p.kind === "select") {
      const sel = el("select");
      for (const [value, label] of p.options) sel.append(el("option", { value }, label));
      sel.value = values[p.key];
      sel.addEventListener("change", () => {
        values[p.key] = sel.value;
        onChange();
      });
      controls.push(el("label", { class: "field" }, p.label, sel));
      resetters.push(() => (sel.value = values[p.key]));
    } else if (p.kind === "color") {
      const input = el("input", { type: "color", value: values[p.key] });
      input.addEventListener("input", () => {
        values[p.key] = input.value;
        onChange();
      });
      controls.push(el("label", { class: "field" }, p.label, input));
      resetters.push(() => (input.value = values[p.key]));
    } else if (p.kind === "curves") {
      const editor = curveEditor(values[p.key] as CurveSet, opts.histogram ?? new Uint32Array(256), onChange);
      controls.push(editor.el);
      resetters.push(editor.redraw);
    } else if (p.kind === "lut") {
      const name = el("span", { class: "readout" }, "No file loaded");
      const load = button("Load .cube…", async () => {
        try {
          const picked = await opts.pickLut?.();
          if (!picked) return;
          values[p.key] = picked.lut;
          name.textContent = picked.name;
          onChange();
        } catch (err) {
          opts.onError?.(`Error: ${(err as Error).message}`);
        }
      });
      controls.push(el("div", { class: "field" }, p.label, load, name));
      resetters.push(() => (name.textContent = "No file loaded"));
    }
  }

  const reset = () => {
    const fresh = defaults(params);
    for (const p of params) {
      if (p.kind === "curves") Object.assign(values[p.key], fresh[p.key]);
      else values[p.key] = fresh[p.key];
    }
    for (const r of resetters) r();
  };

  return { controls, reset };
}
