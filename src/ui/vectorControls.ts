import type { Layer } from "../doc";
import type { Editor } from "../editor";
import { applyState, changeVector, FONTS, rendered, stateOf, type FrameContent, type ShapeContent, type Styles, type TextContent, type Vector, type VectorState } from "../vector";
import { checkbox, colorField, el, popover, segmented, slider, toggle } from "./controls";

export interface Target<V extends Vector> {
  get(): V;
  live(change: (v: V) => V): void;
  commit(label: string): void;
}

export function layerTarget<V extends Vector>(editor: Editor, layer: Layer): Target<V> {
  let start: VectorState | null = null;
  return {
    get: () => layer.vector as V,
    live(change) {
      if (!start) start = stateOf(layer);
      applyState(layer, rendered(layer, change(layer.vector as V)));
      editor.requestRender();
    },
    commit(label) {
      if (!start) return;
      editor.record(changeVector(label, layer, start, stateOf(layer)));
      start = null;
    },
  };
}

export function defaultsTarget<V extends Vector>(box: { value: V }): Target<V> {
  return { get: () => box.value, live: (change) => (box.value = change(box.value)), commit: () => {} };
}

const now = <V extends Vector>(t: Target<V>, label: string, change: (v: V) => V) => {
  t.live(change);
  t.commit(label);
};

const field = (label: string, control: HTMLElement) => el("label", { class: "field" }, label, control);

function select<T extends string>(options: [T, string][], get: () => T, set: (v: T) => void) {
  const s = el("select");
  for (const [v, label] of options) s.append(el("option", { value: v }, label));
  s.value = get();
  s.addEventListener("change", () => {
    s.blur();
    set(s.value as T);
  });
  return s;
}

export function styleControls<V extends Vector>(t: Target<V>): HTMLElement {
  const styles = () => t.get().styles;
  const setStyles = (change: (s: Styles) => Styles) => (v: V) => ({ ...v, styles: change(v.styles) });
  const outline = (patch: Partial<Styles["outline"]>) => setStyles((s) => ({ ...s, outline: { ...s.outline, ...patch } }));
  const shadow = (patch: Partial<Styles["shadow"]>) => setStyles((s) => ({ ...s, shadow: { ...s.shadow, ...patch } }));
  return popover("Styles", () => [
    el("h3", {}, "Outline"),
    checkbox("Show outline", () => styles().outline.on, (on) => now(t, "Outline", outline({ on }))),
    colorField("Color", () => styles().outline.color, (color) => t.live(outline({ color })), () => t.commit("Outline color")),
    slider("Width", 1, 100, () => styles().outline.width, (width) => t.live(outline({ width })), "px", 1, () => t.commit("Outline width")).el,
    el("h3", {}, "Shadow"),
    checkbox("Show shadow", () => styles().shadow.on, (on) => now(t, "Shadow", shadow({ on }))),
    colorField("Color", () => styles().shadow.color, (color) => t.live(shadow({ color })), () => t.commit("Shadow color")),
    slider("Blur", 0, 100, () => styles().shadow.blur, (blur) => t.live(shadow({ blur })), "px", 1, () => t.commit("Shadow blur")).el,
    slider("Offset X", -100, 100, () => styles().shadow.dx, (dx) => t.live(shadow({ dx })), "px", 1, () => t.commit("Shadow offset")).el,
    slider("Offset Y", -100, 100, () => styles().shadow.dy, (dy) => t.live(shadow({ dy })), "px", 1, () => t.commit("Shadow offset")).el,
  ]);
}

type TextVector = TextContent & Vector;

export function textControls(t: Target<TextVector>): HTMLElement[] {
  const v = () => t.get();
  const set = (patch: Partial<TextContent>) => (x: TextVector) => ({ ...x, ...patch });
  const format = popover("Format", () => [
    slider("Line height", 0.5, 3, () => v().lineHeight, (lineHeight) => t.live(set({ lineHeight })), "×", 0.05, () => t.commit("Line height")).el,
    slider("Letter spacing", -20, 100, () => v().letterSpacing, (letterSpacing) => t.live(set({ letterSpacing })), "px", 1, () => t.commit("Letter spacing")).el,
    slider("Box width", 20, 4000, () => Math.round(v().w), (w) => t.live((x) => ({ ...x, w })), "px", 1, () => t.commit("Text width")).el,
    field("Align", segmented([["left", "Left"], ["center", "Center"], ["right", "Right"], ["justify", "Justify"]], () => v().align, (align) => now(t, "Align text", set({ align })))),
    el(
      "div",
      { class: "segmented" },
      toggle("B", "Bold", () => v().bold, (bold) => now(t, "Bold", set({ bold }))),
      toggle("I", "Italic", () => v().italic, (italic) => now(t, "Italic", set({ italic }))),
      toggle("U", "Underline", () => v().underline, (underline) => now(t, "Underline", set({ underline }))),
      toggle("TT", "All caps", () => v().caps, (caps) => now(t, "All caps", set({ caps }))),
    ),
  ]);
  const extras = popover("Effects", () => [
    slider("Curve", -100, 100, () => v().curve, (curve) => t.live(set({ curve })), "", 1, () => t.commit("Curve text")).el,
    el("h3", {}, "Background"),
    checkbox("Show background", () => v().background.on, (on) => now(t, "Text background", set({ background: { ...v().background, on } }))),
    colorField("Color", () => v().background.color, (color) => t.live(set({ background: { ...v().background, color } })), () => t.commit("Text background")),
    slider("Padding", 0, 200, () => v().background.padding, (padding) => t.live(set({ background: { ...v().background, padding } })), "px", 1, () => t.commit("Text background")).el,
  ]);
  return [
    field("Font", select(FONTS.map((f) => [f, f] as [string, string]), () => v().font, (font) => now(t, "Font", set({ font })))),
    slider("Size", 4, 600, () => Math.round(v().size), (size) => t.live(set({ size })), "px", 1, () => t.commit("Font size")).el,
    colorField("Color", () => v().color, (color) => t.live(set({ color })), () => t.commit("Text color")),
    format,
    extras,
    styleControls(t),
  ];
}

type ShapeVector = ShapeContent & Vector;

export function shapeControls(t: Target<ShapeVector>): HTMLElement[] {
  const v = () => t.get();
  const set = (patch: Partial<ShapeContent>) => (x: ShapeVector) => ({ ...x, ...patch });
  const out: HTMLElement[] = [
    checkbox("Fill", () => v().fill !== null, (on) => now(t, "Shape fill", set({ fill: on ? "#3b82c4" : null }))),
    colorField("", () => v().fill ?? "#3b82c4", (fill) => t.live(set({ fill })), () => t.commit("Shape fill")),
  ];
  if (v().type === "rounded") out.push(slider("Radius", 0, 500, () => v().radius, (radius) => t.live(set({ radius })), "px", 1, () => t.commit("Corner radius")).el);
  if (v().type === "star") {
    out.push(slider("Points", 3, 40, () => v().points, (points) => t.live(set({ points })), "", 1, () => t.commit("Star points")).el);
    out.push(slider("Inner", 10, 100, () => Math.round(v().inner * 100), (p) => t.live(set({ inner: p / 100 })), "%", 1, () => t.commit("Star depth")).el);
  }
  if (v().type === "line") out.push(slider("Thickness", 1, 200, () => Math.round(v().h), (h) => t.live((x) => ({ ...x, h })), "px", 1, () => t.commit("Line thickness")).el);
  out.push(styleControls(t));
  return out;
}

type FrameVector = FrameContent & Vector;

export function frameControls(t: Target<FrameVector>, setImage: () => void): HTMLElement[] {
  const v = () => t.get();
  return [
    el("button", { type: "button", onclick: setImage }, "Set image…"),
    el("button", { type: "button", onclick: () => now(t, "Toggle fit", (x) => ({ ...x, fit: x.fit === "cover" ? "contain" : "cover" })) }, "Toggle fit"),
    field("Shape", select([["rect", "Rectangle"], ["rounded", "Rounded"], ["ellipse", "Ellipse"], ["star", "Star"]], () => v().shape, (shape) => now(t, "Frame shape", (x) => ({ ...x, shape })))),
    styleControls(t),
  ];
}
