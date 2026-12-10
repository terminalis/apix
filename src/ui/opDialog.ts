import { pixelEdit, pixelsOf } from "../commands";
import { context, createCanvas } from "../doc";
import type { Editor } from "../editor";
import { histogram, type Img } from "../ops/img";
import { PreviewSession, type OpRunner } from "../ops/runner";
import { cropMask, isEmpty } from "../selection";
import { defaults, type Op, type Params } from "../ops/types";
import { button, el } from "./controls";
import { histogramCanvas } from "./curveEditor";
import { buildControls, type PickLut } from "./paramControls";

const labelOf = (op: Op) => op.label.replace(/…$/, "");

export async function runOp(editor: Editor, runner: OpRunner, op: Op, pickLut: PickLut) {
  const layer = editor.pixelLayer(labelOf(op));
  if (!layer) return;
  const { width: w, height: h } = layer.canvas;
  const doc = editor.doc!;
  const mask = doc.selection ? cropMask(doc.selection.mask, doc.width, doc.height, layer.x, layer.y, w, h) : null;
  if (mask && isEmpty(mask)) {
    editor.notify("The selection does not cover the active layer.");
    return;
  }
  const before = context(layer.canvas).getImageData(0, 0, w, h);
  runner.load({ data: before.data.slice(), width: w, height: h }, mask);

  const commit = (img: Img) => {
    const after = new ImageData(new Uint8ClampedArray(img.data), w, h);
    editor.exec(pixelEdit(labelOf(op), pixelsOf(layer), { x: 0, y: 0, w, h }, before, after));
  };

  if (op.params.length === 0) {
    editor.notify(`${labelOf(op)}…`);
    try {
      commit(await runner.run(op.id, {}));
      editor.notify("");
    } catch (err) {
      editor.notify(`Error: ${(err as Error).message}`);
    }
    return;
  }

  const params: Params = defaults(op.params);
  const preview = createCanvas(w, h);
  let ready = false;
  let showPreview = true;
  const status = el("p", { class: "dialog-text op-status" });

  const session = new PreviewSession(
    runner,
    op.id,
    (img) => {
      context(preview).putImageData(new ImageData(new Uint8ClampedArray(img.data), w, h), 0, 0);
      ready = true;
      status.textContent = session.pending ? "Working…" : "";
      editor.requestRender();
    },
    (err) => {
      status.textContent = `Error: ${err.message}`;
    },
  );

  editor.preview = {
    layerId: layer.id,
    space: "layer",
    draw: (ctx, l) => ctx.drawImage(showPreview && ready ? preview : l.canvas, 0, 0),
  };

  const update = () => {
    status.textContent = "Working…";
    session.update(params);
  };

  const sourceImg: Img = { data: before.data, width: w, height: h };
  const built = buildControls(op.params, params, update, {
    histogram: histogram(sourceImg),
    pickLut,
    onError: (message) => (status.textContent = message),
  });
  const controls = op.histogram ? [histogramCanvas(histogram(sourceImg)), ...built.controls] : built.controls;

  const previewToggle = el("input", { type: "checkbox", checked: true });
  previewToggle.addEventListener("change", () => {
    showPreview = previewToggle.checked;
    editor.requestRender();
  });

  const dialog = el("dialog", { class: "op-dialog" });
  const finish = () => {
    editor.preview = null;
    dialog.close();
    dialog.remove();
    editor.requestRender();
  };

  const apply = async () => {
    applyBtn.disabled = true;
    status.textContent = "Working…";
    const result = await session.settled();
    if (!result) {
      applyBtn.disabled = false;
      return;
    }
    commit(result);
    finish();
  };

  const reset = () => {
    built.reset();
    update();
  };

  const applyBtn = button("Apply", apply, "primary");
  dialog.append(
    el("h2", {}, labelOf(op)),
    el("div", { class: "op-controls" }, ...controls),
    status,
    el(
      "div",
      { class: "row op-footer" },
      el("label", { class: "field" }, previewToggle, "Preview"),
      el("span", { class: "spacer" }),
      button("Reset", reset),
      button("Cancel", finish),
      applyBtn,
    ),
  );
  dialog.addEventListener("cancel", (e) => {
    e.preventDefault();
    finish();
  });
  document.body.append(dialog);
  dialog.showModal();
  update();
}
