import { addLayer } from "../commands";
import { newLayer } from "../doc";
import type { Editor } from "../editor";
import { normRect } from "../geometry";
import { button, el, twoTone } from "../ui/controls";
import { icons } from "../ui/icons";
import { frameControls, layerTarget } from "../ui/vectorControls";
import { defaultStyles, renderVector, type FrameContent, type Vector } from "../vector";
import { toScreen } from "../view";
import { choice } from "./select";
import { hitVector, outlineLayer } from "./textTool";
import type { Tool, ToolEvent } from "./tool";

type FrameVector = FrameContent & Vector;

const newFrame = (shape: FrameContent["shape"], w: number, h: number): FrameVector => ({
  kind: "frame",
  shape,
  image: null,
  fit: "cover",
  w,
  h,
  rotation: 0,
  flipX: false,
  flipY: false,
  styles: defaultStyles(),
});

export function frameTool(editor: Editor, pickImage: () => Promise<HTMLCanvasElement | null>): Tool {
  const o = { shape: "rect" as FrameContent["shape"] };
  let drag: { a: ToolEvent; b: ToolEvent } | null = null;

  const activeFrame = () => (editor.layer?.vector?.kind === "frame" ? editor.layer : null);

  function add(x: number, y: number, w: number, h: number) {
    const doc = editor.doc!;
    const v = newFrame(o.shape, w, h);
    const canvas = renderVector(v);
    const layer = newLayer("Frame", canvas, Math.round(x + w / 2 - canvas.width / 2), Math.round(y + h / 2 - canvas.height / 2));
    layer.vector = v;
    const above = doc.layers.findIndex((l) => l.id === doc.activeId) + 1;
    editor.exec(addLayer("Add frame", doc, layer, above));
  }

  async function setImage() {
    const layer = activeFrame();
    if (!layer) return;
    try {
      const image = await pickImage();
      if (!image || layer.vector?.kind !== "frame") return;
      const t = layerTarget<FrameVector>(editor, layer);
      t.live((v) => ({ ...v, image }));
      t.commit("Set frame image");
    } catch (err) {
      editor.notify(`Error: ${(err as Error).message}`);
    }
  }

  return {
    id: "frame",
    label: "Frame",
    key: "n",
    icon: icons.frame,
    cursor: "crosshair",
    optionsKey: () => `${activeFrame()?.id ?? "none"}`,

    down(e) {
      const doc = editor.doc;
      if (!doc) return;
      const hit = hitVector(editor, e, "frame");
      if (hit) {
        doc.activeId = hit.id;
        editor.changed();
        return;
      }
      drag = { a: e, b: e };
    },
    move(e) {
      if (!drag) return;
      drag.b = e;
      editor.requestRender();
    },
    up() {
      const d = drag;
      drag = null;
      if (!d) return;
      const r = normRect(d.a.x, d.a.y, d.b.x, d.b.y);
      if (r.w < 8 || r.h < 8) {
        editor.requestRender();
        return;
      }
      add(r.x, r.y, r.w, r.h);
    },
    overlay(ctx) {
      if (drag) {
        const a = toScreen(editor.view, drag.a.x, drag.a.y);
        const b = toScreen(editor.view, drag.b.x, drag.b.y);
        twoTone(ctx, () => ctx.strokeRect(Math.min(a.x, b.x) + 0.5, Math.min(a.y, b.y) + 0.5, Math.abs(b.x - a.x), Math.abs(b.y - a.y)));
        return;
      }
      const l = activeFrame();
      if (l) outlineLayer(ctx, editor, l);
    },
    options() {
      const layer = activeFrame();
      if (layer) return el("div", { class: "options" }, ...frameControls(layerTarget(editor, layer), setImage));
      return el(
        "div",
        { class: "options" },
        button("Add frame", () => {
          const doc = editor.doc;
          if (!doc) return;
          const s = Math.round(Math.min(doc.width, doc.height) * 0.5);
          add((doc.width - s) / 2, (doc.height - s) / 2, s, s);
        }),
        choice("Shape", [["rect", "Rectangle"], ["rounded", "Rounded"], ["ellipse", "Ellipse"], ["star", "Star"]], () => o.shape, (v) => (o.shape = v)),
        el("span", { class: "hint" }, "Drag to draw a frame, then Set image."),
      );
    },
  };
}
