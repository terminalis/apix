import { button, el } from "./controls";

const MAX = 8192;

function modal<T>(title: string, body: HTMLElement[], read: () => T | null): Promise<T | null> {
  const dialog = el("dialog", { class: "form-dialog" });
  return new Promise((resolve) => {
    const close = (v: T | null) => {
      dialog.close();
      dialog.remove();
      resolve(v);
    };
    dialog.append(el("h2", {}, title), el("div", { class: "op-controls" }, ...body), el("div", { class: "row end" }, button("Cancel", () => close(null)), button("Apply", () => close(read()), "primary")));
    dialog.addEventListener("cancel", (e) => {
      e.preventDefault();
      close(null);
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}

function sizeFields(w: number, h: number) {
  const width = el("input", { type: "number", min: "1", max: String(MAX), value: String(w) });
  const height = el("input", { type: "number", min: "1", max: String(MAX), value: String(h) });
  const keep = el("input", { type: "checkbox", checked: true });
  const clamp = (v: number) => Math.min(MAX, Math.max(1, Math.round(v) || 1));
  width.addEventListener("input", () => {
    if (keep.checked && +width.value > 0) height.value = String(clamp((+width.value * h) / w));
  });
  height.addEventListener("input", () => {
    if (keep.checked && +height.value > 0) width.value = String(clamp((+height.value * w) / h));
  });
  return {
    els: [el("label", { class: "field" }, "Width (px)", width), el("label", { class: "field" }, "Height (px)", height), el("label", { class: "field inline" }, keep, "Keep proportions")],
    read: () => ({ width: clamp(+width.value), height: clamp(+height.value) }),
    keep,
  };
}

export function imageSizeDialog(w: number, h: number) {
  const f = sizeFields(w, h);
  return modal("Image size", f.els, f.read);
}

export function canvasSizeDialog(w: number, h: number) {
  const f = sizeFields(w, h);
  f.keep.checked = false;
  let anchor = 4;
  const cells = Array.from({ length: 9 }, (_, i) => {
    const b = el("button", { type: "button", class: i === anchor ? "anchor active" : "anchor", title: "Anchor" });
    b.addEventListener("click", () => {
      anchor = i;
      cells.forEach((c, j) => c.classList.toggle("active", j === i));
    });
    return b;
  });
  const grid = el("div", { class: "anchor-grid" }, ...cells);
  return modal("Canvas size", [...f.els, el("div", { class: "field" }, "Anchor", grid)], () => ({ ...f.read(), anchor }));
}
