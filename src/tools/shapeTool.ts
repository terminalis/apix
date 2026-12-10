import { addLayer, pixelsOf } from "../commands";
import { context, createCanvas, newLayer, type Layer } from "../doc";
import { paintStep } from "../edit";
import type { Editor } from "../editor";
import { cropMask, maskCanvas } from "../selection";
import { el, segmented, twoTone } from "../ui/controls";
import { icons } from "../ui/icons";
import { defaultsTarget, layerTarget, shapeControls } from "../ui/vectorControls";
import { defaultStyles, renderVector, type ShapeContent, type ShapeType, type Vector } from "../vector";
import { toScreen } from "../view";
import { outlineLayer } from "./textTool";
import type { Tool, ToolEvent } from "./tool";

type ShapeVector = ShapeContent & Vector;

const TYPES: [ShapeType, string][] = [["rect", "Rectangle"], ["rounded", "Rounded"], ["ellipse", "Ellipse"], ["line", "Line"], ["star", "Star"]];

export const newShape = (type: ShapeType): ShapeVector => ({
  kind: "shape",
  type,
  fill: "#3b82c4",
  radius: 24,
  points: 5,
  inner: 0.45,
  w: 100,
  h: type === "line" ? 8 : 100,
  rotation: 0,
  flipX: false,
  flipY: false,
  styles: defaultStyles(),
});

function geometry(type: ShapeType, a: ToolEvent, b: ToolEvent, thickness: number) {
  let dx = b.x - a.x;
  let dy = b.y - a.y;
  if (type === "line") {
    let angle = Math.atan2(dy, dx);
    if (b.shift) angle = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
    const len = Math.hypot(dx, dy);
    return { cx: a.x + (Math.cos(angle) * len) / 2, cy: a.y + (Math.sin(angle) * len) / 2, w: len + thickness, h: thickness, rotation: (angle * 180) / Math.PI };
  }
  if (b.shift) {
    const s = Math.max(Math.abs(dx), Math.abs(dy));
    dx = Math.sign(dx || 1) * s;
    dy = Math.sign(dy || 1) * s;
  }
  return { cx: a.x + dx / 2, cy: a.y + dy / 2, w: Math.abs(dx), h: Math.abs(dy), rotation: 0 };
}

export function shapeTool(editor: Editor): Tool {
  const o = { mode: "design" as "design" | "draw" };
  const defaults = { value: newShape("rect") };
  let drag: { a: ToolEvent; b: ToolEvent } | null = null;

  const activeShape = () => (editor.layer?.vector?.kind === "shape" ? editor.layer : null);

  function place(v: ShapeVector, cx: number, cy: number) {
    const canvas = renderVector(v);
    return { canvas, x: Math.round(cx - canvas.width / 2), y: Math.round(cy - canvas.height / 2) };
  }

  function drawInto(layer: Layer, v: ShapeVector, cx: number, cy: number) {
    const doc = editor.doc!;
    const p = place(v, cx, cy);
    const { width: w, height: h } = layer.canvas;
    const local = { x: p.x - layer.x, y: p.y - layer.y };
    const rect = { x: Math.max(0, local.x), y: Math.max(0, local.y), w: 0, h: 0 };
    rect.w = Math.min(w, local.x + p.canvas.width) - rect.x;
    rect.h = Math.min(h, local.y + p.canvas.height) - rect.y;
    if (rect.w <= 0 || rect.h <= 0) return;
    let shape = p.canvas;
    if (doc.selection) {
      shape = createCanvas(w, h);
      const sc = context(shape);
      sc.drawImage(p.canvas, local.x, local.y);
      sc.globalCompositeOperation = "destination-in";
      sc.drawImage(maskCanvas(cropMask(doc.selection.mask, doc.width, doc.height, layer.x, layer.y, w, h), w, h), 0, 0);
      editor.exec(paintStep("Draw shape", pixelsOf(layer), rect, (ctx) => ctx.drawImage(shape, 0, 0)));
      return;
    }
    editor.exec(paintStep("Draw shape", pixelsOf(layer), rect, (ctx) => ctx.drawImage(shape, local.x, local.y)));
  }

  return {
    id: "shape",
    label: "Shape",
    key: "u",
    icon: icons.shape,
    cursor: "crosshair",
    optionsKey: () => `${activeShape()?.id ?? "none"}:${o.mode}:${defaults.value.type}`,

    down(e) {
      if (editor.doc) drag = { a: e, b: e };
    },
    move(e) {
      if (!drag) return;
      drag.b = e;
      editor.requestRender();
    },
    up(e) {
      const d = drag;
      drag = null;
      const doc = editor.doc;
      if (!d || !doc) return;
      const type = defaults.value.type;
      const g = geometry(type, d.a, e, defaults.value.h);
      if (g.w < 2 || (type !== "line" && g.h < 2)) {
        editor.requestRender();
        return;
      }
      const v: ShapeVector = { ...defaults.value, w: g.w, h: g.h, rotation: g.rotation };
      if (o.mode === "draw") {
        const layer = editor.pixelLayer("Drawing a shape");
        if (layer) drawInto(layer, v, g.cx, g.cy);
        return;
      }
      const p = place(v, g.cx, g.cy);
      const layer = newLayer(TYPES.find(([t]) => t === type)![1], p.canvas, p.x, p.y);
      layer.vector = v;
      const above = doc.layers.findIndex((l) => l.id === doc.activeId) + 1;
      editor.exec(addLayer("Add shape", doc, layer, above));
    },

    overlay(ctx) {
      if (!drag) {
        const l = activeShape();
        if (l) outlineLayer(ctx, editor, l);
        return;
      }
      const type = defaults.value.type;
      const g = geometry(type, drag.a, drag.b, defaults.value.h);
      const c = toScreen(editor.view, g.cx, g.cy);
      const z = editor.view.zoom;
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate((g.rotation * Math.PI) / 180);
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (type === "ellipse") ctx.ellipse(0, 0, (g.w * z) / 2, (g.h * z) / 2, 0, 0, Math.PI * 2);
      else ctx.rect((-g.w * z) / 2, (-g.h * z) / 2, g.w * z, g.h * z);
      twoTone(ctx, () => ctx.stroke());
      ctx.restore();
    },

    options() {
      const layer = o.mode === "design" ? activeShape() : null;
      const setType = (type: ShapeType) => {
        defaults.value = { ...defaults.value, type, h: type === "line" ? 8 : defaults.value.type === "line" ? 100 : defaults.value.h };
        const l = activeShape();
        const v = l?.vector as ShapeVector | undefined;
        if (l && v && v.type !== "line" && type !== "line") {
          const t = layerTarget<ShapeVector>(editor, l);
          t.live((x) => ({ ...x, type }));
          t.commit("Shape type");
        }
        editor.changed();
      };
      return el(
        "div",
        { class: "options" },
        el("span", { class: "field" }, "Mode", segmented([["design", "Design"], ["draw", "Draw"]], () => o.mode, (m) => {
          o.mode = m;
          editor.changed();
        })),
        el("span", { class: "field" }, "Type", segmented(TYPES, () => (layer?.vector as ShapeVector | undefined)?.type ?? defaults.value.type, setType)),
        ...(layer ? shapeControls(layerTarget(editor, layer)) : shapeControls(defaultsTarget(defaults))),
      );
    },
  };
}
