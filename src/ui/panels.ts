import type { Actions } from "../actions";
import { setLayerProp } from "../commands";
import { drawLayer } from "../compose";
import { BLEND_MODES, type Blend, type Layer } from "../doc";
import type { Editor } from "../editor";
import { kindName } from "../vector";
import { MAX_ZOOM, MIN_ZOOM, nextZoom, zoomAt } from "../view";
import { el, icon, twoTone } from "./controls";
import { icons } from "./icons";

const THUMB_W = 44;
const THUMB_H = 32;

function thumbnail(source: HTMLCanvasElement, kind: "pixels" | "mask", targeted: boolean) {
  const dpr = window.devicePixelRatio;
  const tw = THUMB_W * dpr;
  const th = THUMB_H * dpr;
  const c = el("canvas", { class: `thumb ${kind}${targeted ? " targeted" : ""}`, width: tw, height: th });
  const ctx = c.getContext("2d") as CanvasRenderingContext2D;
  const s = Math.min(tw / source.width, th / source.height);
  const [x, y, w, h] = [(tw - source.width * s) / 2, (th - source.height * s) / 2, source.width * s, source.height * s];
  ctx.imageSmoothingQuality = "high";
  if (kind === "pixels") {
    ctx.drawImage(source, x, y, w, h);
    return c;
  }
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, tw, th);
  const white = el("canvas", { width: tw, height: th });
  const wc = white.getContext("2d") as CanvasRenderingContext2D;
  wc.drawImage(source, x, y, w, h);
  wc.globalCompositeOperation = "source-in";
  wc.fillStyle = "#fff";
  wc.fillRect(0, 0, tw, th);
  ctx.drawImage(white, 0, 0);
  return c;
}

function actionButton(a: { label: string; run: () => void; enabled: () => boolean }, svg: string) {
  const b = el("button", { type: "button", class: "icon-btn", title: a.label }, icon(svg));
  b.addEventListener("click", a.run);
  return { b, sync: () => (b.disabled = !a.enabled()) };
}

export function mountLayersPanel(root: HTMLElement, editor: Editor, actions: Actions) {
  const list = el("ul", { class: "layer-list" });
  const opacity = el("input", { type: "range", min: "0", max: "100" });
  const opacityValue = el("span", { class: "readout" });
  let opacityFrom: number | null = null;

  opacity.addEventListener("input", () => {
    const layer = editor.layer;
    if (!layer) return;
    if (opacityFrom === null) opacityFrom = layer.opacity;
    layer.opacity = +opacity.value / 100;
    opacityValue.textContent = `${opacity.value}%`;
    editor.requestRender();
  });
  opacity.addEventListener("change", () => {
    const layer = editor.layer;
    if (!layer || opacityFrom === null) return;
    if (opacityFrom !== layer.opacity) editor.record(setLayerProp("Layer opacity", layer, "opacity", opacityFrom, layer.opacity));
    opacityFrom = null;
  });

  const buttons = [
    actionButton(actions.newLayer, icons.plus),
    actionButton(actions.layerUp, icons.up),
    actionButton(actions.layerDown, icons.down),
    actionButton(actions.deleteLayer, icons.trash),
  ];

  const blend = el("select");
  for (const [value, label] of BLEND_MODES) blend.append(el("option", { value }, label));
  blend.addEventListener("change", () => {
    blend.blur();
    const layer = editor.layer;
    if (layer && blend.value !== layer.blend) editor.exec(setLayerProp("Blend mode", layer, "blend", layer.blend, blend.value as Blend));
  });

  root.append(
    el("label", { class: "field" }, "Blend", blend),
    el("label", { class: "field" }, "Opacity", opacity, opacityValue),
    list,
    el("footer", { class: "panel-actions" }, ...buttons.map((x) => x.b)),
  );

  list.addEventListener("dblclick", (e) => {
    const name = (e.target as HTMLElement).closest(".layer")?.querySelector<HTMLElement>(".layer-name");
    const id = Number(name?.parentElement?.dataset.id);
    const layer = editor.doc?.layers.find((l) => l.id === id);
    if (name && layer) rename(layer, name);
  });

  function rename(layer: Layer, name: HTMLElement) {
    const input = el("input", { type: "text", value: layer.name, class: "rename" });
    name.replaceWith(input);
    input.focus();
    input.select();
    let done = false;
    const finish = (commit: boolean) => {
      if (done) return;
      done = true;
      const value = input.value.trim();
      if (commit && value && value !== layer.name) editor.exec(setLayerProp("Rename layer", layer, "name", layer.name, value));
      else editor.changed();
    };
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") finish(true);
      if (e.key === "Escape") finish(false);
      e.stopPropagation();
    });
    input.addEventListener("blur", () => finish(true));
  }

  editor.onChange(() => {
    const doc = editor.doc;
    buttons.forEach((x) => x.sync());
    const layer = editor.layer;
    opacity.disabled = blend.disabled = !layer;
    if (layer) blend.value = layer.blend;
    if (layer && opacityFrom === null) {
      opacity.value = String(Math.round(layer.opacity * 100));
      opacityValue.textContent = `${opacity.value}%`;
    }
    if (!doc) {
      list.replaceChildren();
      return;
    }
    list.replaceChildren(
      ...[...doc.layers].reverse().map((l) => {
        const eye = el("button", { type: "button", class: "icon-btn eye", title: l.visible ? "Hide layer" : "Show layer" }, icon(l.visible ? icons.eye : icons.eyeOff));
        eye.addEventListener("click", (e) => {
          e.stopPropagation();
          editor.exec(setLayerProp(l.visible ? "Hide layer" : "Show layer", l, "visible", l.visible, !l.visible));
        });
        const name = el("span", { class: "layer-name" }, l.name);
        const kind = kindName(l);
        const label = el("span", { class: "layer-label" }, name, el("span", { class: "layer-kind" }, kind[0].toUpperCase() + kind.slice(1)));
        const active = l.id === doc.activeId;
        const onMask = active && editor.editingMask;
        const thumbs = [thumbnail(l.canvas, "pixels", active && !onMask && !!l.mask)];
        if (l.mask) thumbs.push(thumbnail(l.mask, "mask", onMask));
        const row = el("li", { class: active ? "layer active" : "layer" }, eye, ...thumbs, label);
        row.dataset.id = String(l.id);
        row.addEventListener("pointerdown", (e) => {
          const t = e.target as HTMLElement;
          if (t.closest(".eye, .rename")) return;
          const maskTarget = t.classList.contains("mask") || (doc.activeId === l.id && !t.classList.contains("pixels") && editor.maskTarget);
          if (doc.activeId === l.id && maskTarget === editor.maskTarget) return;
          doc.activeId = l.id;
          editor.maskTarget = maskTarget;
          editor.changed();
        });
        return row;
      }),
    );
  });
}

export function mountHistoryPanel(root: HTMLElement, editor: Editor) {
  const list = el("ol", { class: "history-list" });
  root.append(list);
  editor.onChange(() => {
    if (!editor.doc) {
      list.replaceChildren();
      return;
    }
    const h = editor.history;
    list.replaceChildren(
      ...h.labels.map((label, i) => {
        const cls = i === h.position ? "step current" : i > h.position ? "step undone" : "step";
        const li = el("li", { class: cls }, label);
        li.addEventListener("click", () => h.jumpTo(i));
        return li;
      }),
    );
    list.querySelector(".current")?.scrollIntoView({ block: "nearest" });
  });
}

export function mountStatusbar(root: HTMLElement, editor: Editor) {
  const size = el("span");
  const zoom = el("span");
  const pos = el("span");
  const target = el("span", { class: "target" });
  const msg = el("span", { class: "message" });
  root.append(size, zoom, pos, target, msg);
  editor.onRender(() => {
    const doc = editor.doc;
    size.textContent = doc ? `${doc.width} × ${doc.height} px` : "";
    zoom.textContent = doc ? `${Math.round(editor.view.zoom * 1000) / 10}%` : "";
    const p = editor.pointer;
    pos.textContent = doc && p ? `${Math.floor(p.x)}, ${Math.floor(p.y)}` : "";
    target.textContent = editor.editingMask ? "Editing mask" : "";
    msg.textContent = editor.message;
  });
}

const NAV_W = 150;
const NAV_H = 84;

const zoomToSlider = (z: number) => (100 * Math.log(z / MIN_ZOOM)) / Math.log(MAX_ZOOM / MIN_ZOOM);
const sliderToZoom = (t: number) => MIN_ZOOM * Math.pow(MAX_ZOOM / MIN_ZOOM, t / 100);

export function mountNavigatorPanel(root: HTMLElement, editor: Editor) {
  const dpr = window.devicePixelRatio;
  const thumb = el("canvas", { class: "nav-thumb", width: NAV_W * dpr, height: NAV_H * dpr });
  thumb.style.width = `${NAV_W}px`;
  thumb.style.height = `${NAV_H}px`;
  const ctx = thumb.getContext("2d") as CanvasRenderingContext2D;
  const image = el("canvas", { width: NAV_W * dpr, height: NAV_H * dpr });
  const tile = el("canvas", { width: 8 * dpr, height: 8 * dpr });
  const tc = tile.getContext("2d") as CanvasRenderingContext2D;
  tc.fillStyle = "#aaa";
  tc.fillRect(0, 0, tile.width, tile.height);
  tc.fillStyle = "#888";
  tc.fillRect(0, 0, tile.width / 2, tile.height / 2);
  tc.fillRect(tile.width / 2, tile.height / 2, tile.width / 2, tile.height / 2);
  const checker = ctx.createPattern(tile, "repeat") as CanvasPattern;
  const readout = (label: string) => {
    const value = el("span");
    return { el: el("span", { class: "nav-value" }, el("span", { class: "nav-label" }, label), value), value };
  };
  const [px, py, dw, dh] = ["X", "Y", "W", "H"].map(readout);
  const range = el("input", { type: "range", min: "0", max: "100", step: "0.1" });
  const field = el("input", { type: "number", min: String(MIN_ZOOM * 100), max: String(MAX_ZOOM * 100), class: "num" });
  const zoomCentered = (zoom: number) => editor.setView(zoomAt(editor.view, zoom, editor.viewport.w / 2, editor.viewport.h / 2));
  const step = (dir: 1 | -1, label: string) => {
    const b = el("button", { type: "button", class: "icon-btn", title: label }, dir > 0 ? "+" : "−");
    b.addEventListener("click", () => zoomCentered(nextZoom(editor.view.zoom, dir)));
    return b;
  };
  range.addEventListener("input", () => zoomCentered(sliderToZoom(+range.value)));
  field.addEventListener("change", () => {
    if (+field.value > 0) zoomCentered(+field.value / 100);
    field.blur();
  });

  let place = { s: 1, x: 0, y: 0 };
  const center = (e: PointerEvent) => {
    const doc = editor.doc;
    if (!doc) return;
    const r = thumb.getBoundingClientRect();
    const x = ((e.clientX - r.left) * dpr - place.x) / place.s;
    const y = ((e.clientY - r.top) * dpr - place.y) / place.s;
    const z = editor.view.zoom;
    editor.setView({ zoom: z, panX: Math.round(editor.viewport.w / 2 - x * z), panY: Math.round(editor.viewport.h / 2 - y * z) });
  };
  thumb.addEventListener("pointerdown", (e) => {
    thumb.setPointerCapture(e.pointerId);
    center(e);
  });
  thumb.addEventListener("pointermove", (e) => {
    if (thumb.hasPointerCapture(e.pointerId)) center(e);
  });

  root.append(
    el("div", { class: "nav-body" }, thumb, el("div", { class: "nav-readouts" }, px.el, py.el, dw.el, dh.el)),
    el("div", { class: "nav-zoom" }, step(-1, "Zoom out"), range, step(1, "Zoom in"), field, "%"),
  );

  editor.onChange(() => {
    const doc = editor.doc;
    const ic = image.getContext("2d") as CanvasRenderingContext2D;
    ic.clearRect(0, 0, image.width, image.height);
    if (!doc) return;
    const s = Math.min(image.width / doc.width, image.height / doc.height);
    place = { s, x: Math.round((image.width - doc.width * s) / 2), y: Math.round((image.height - doc.height * s) / 2) };
    ic.fillStyle = checker;
    ic.fillRect(place.x, place.y, Math.round(doc.width * s), Math.round(doc.height * s));
    ic.save();
    ic.setTransform(s, 0, 0, s, place.x, place.y);
    ic.beginPath();
    ic.rect(0, 0, doc.width, doc.height);
    ic.clip();
    ic.imageSmoothingQuality = "high";
    if (doc.background) {
      ic.fillStyle = doc.background;
      ic.fillRect(0, 0, doc.width, doc.height);
    }
    for (const l of doc.layers) if (l.visible) drawLayer(ic, l);
    ic.restore();
  });

  editor.onRender(() => {
    const doc = editor.doc;
    ctx.clearRect(0, 0, thumb.width, thumb.height);
    const disabled = !doc;
    range.disabled = field.disabled = disabled;
    if (!doc) {
      for (const r of [px, py, dw, dh]) r.value.textContent = "";
      return;
    }
    ctx.drawImage(image, 0, 0);
    const { zoom, panX, panY } = editor.view;
    const x = place.x + (-panX / zoom) * place.s;
    const y = place.y + (-panY / zoom) * place.s;
    ctx.lineWidth = Math.max(1, dpr);
    twoTone(ctx, () => ctx.strokeRect(x, y, (editor.viewport.w / zoom) * place.s, (editor.viewport.h / zoom) * place.s));
    const p = editor.pointer;
    px.value.textContent = p ? String(Math.floor(p.x)) : "";
    py.value.textContent = p ? String(Math.floor(p.y)) : "";
    dw.value.textContent = String(doc.width);
    dh.value.textContent = String(doc.height);
    if (document.activeElement !== range) range.value = String(zoomToSlider(zoom));
    if (document.activeElement !== field) field.value = String(Math.round(zoom * 1000) / 10);
  });
}
