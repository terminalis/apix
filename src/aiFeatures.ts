import {
  ensureModels,
  generativeEdit,
  modelsStatus,
  providerReady,
  subjectMask,
  upscaleCanvas,
  withProgress,
} from "./ai";
import { autoRotate, expandPlan, fillContext, smartLayout, superScaleAllowed } from "./aiGeometry";
import { addLayer, compound, pixelsOf, placementOf, replaceCanvas, setLayerProp } from "./commands";
import { flatten } from "./compose";
import { cloneCanvas, context, createCanvas, newLayer, type Layer } from "./doc";
import { paintStep } from "./edit";
import type { Editor } from "./editor";
import { intersect, type Rect } from "./geometry";
import { frameCommand, transformDoc } from "./image";
import { contextRect, inpaintAsync } from "./inpaint";
import { cropMask, maskCanvas } from "./selection";
import { maskBounds } from "./transform";
import { preferencesDialog } from "./ui/preferences";

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

async function subjectReady(purpose: string) {
  const status = await modelsStatus();
  if (status.some((m) => m.id === "mask-hq" && m.present)) return true;
  return ensureModels(["mask-standard"], purpose);
}

async function layerMask(editor: Editor, purpose: string): Promise<{ layer: Layer; mask: Uint8Array } | null> {
  const layer = editor.pixelLayer(purpose);
  if (!layer || !(await subjectReady(purpose))) return null;
  const mask = await withProgress("Finding the subject…", () => subjectMask(layer.canvas));
  return { layer, mask };
}

const report = (editor: Editor, what: string) => (err: unknown) => editor.notify(`${what} failed: ${message(err)}`);

export function selectSubject(editor: Editor) {
  layerMask(editor, "Select subject")
    .then((r) => {
      const doc = editor.doc;
      if (!r || !doc) return;
      const { width: w, height: h } = r.layer.canvas;
      editor.setSelection("Select subject", cropMask(r.mask, w, h, -r.layer.x, -r.layer.y, doc.width, doc.height));
    })
    .catch(report(editor, "Select subject"));
}

export function autoMask(editor: Editor) {
  layerMask(editor, "AI Auto Mask")
    .then((r) => {
      if (!r) return;
      const { width: w, height: h } = r.layer.canvas;
      editor.exec(replaceCanvas("Mask", r.layer, placementOf(r.layer), { ...placementOf(r.layer), mask: maskCanvas(r.mask, w, h) }));
      editor.maskTarget = true;
      editor.changed();
    })
    .catch(report(editor, "AI Auto Mask"));
}

export function dilate(mask: Uint8Array, w: number, h: number, r: number) {
  const tmp = new Uint8Array(mask.length);
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = 0;
      for (let d = -r; d <= r && !v; d++) {
        const xx = x + d;
        if (xx >= 0 && xx < w) v = mask[y * w + xx];
      }
      tmp[y * w + x] = v;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = 0;
      for (let d = -r; d <= r && !v; d++) {
        const yy = y + d;
        if (yy >= 0 && yy < h) v = tmp[yy * w + x];
      }
      out[y * w + x] = v;
    }
  }
  return out;
}

export function extractLayers(editor: Editor) {
  layerMask(editor, "AI extract layers")
    .then(async (r) => {
      const doc = editor.doc;
      if (!r || !doc) return;
      const { layer, mask } = r;
      const { width: w, height: h } = layer.canvas;
      const subject = cloneCanvas(layer.canvas);
      const sctx = context(subject);
      sctx.globalCompositeOperation = "destination-in";
      sctx.drawImage(maskCanvas(mask, w, h), 0, 0);
      const hole = dilate(Uint8Array.from(mask, (v) => (v >= 128 ? 255 : 0)), w, h, 4);
      const b = maskBounds(hole, w, h);
      const background = cloneCanvas(layer.canvas);
      if (b) {
        const bctx = context(background);
        const img = bctx.getImageData(0, 0, w, h);
        const out = await withProgress("Filling the background…", () =>
          inpaintAsync({ data: img.data, width: w, height: h }, hole, contextRect(b, w, h, 0.5, 64), "balanced"),
        );
        bctx.putImageData(new ImageData(new Uint8ClampedArray(out.data), w, h), 0, 0);
      }
      const index = doc.layers.indexOf(layer);
      editor.exec(
        compound("Extract layers", [
          addLayer("Extract layers", doc, newLayer(`${layer.name} background`, background, layer.x, layer.y), index + 1),
          addLayer("Extract layers", doc, newLayer(`${layer.name} subject`, subject, layer.x, layer.y), index + 2),
          setLayerProp("Extract layers", layer, "visible", layer.visible, false),
        ]),
      );
    })
    .catch(report(editor, "AI extract layers"));
}

async function upscaleBy(source: HTMLCanvasElement, factor: number, onTile: (done: number, total: number) => void) {
  if (factor === 2 || factor === 4) return upscaleCanvas(source, factor, onTile);
  if (factor === 8) return upscaleCanvas(await upscaleCanvas(source, 4, onTile), 2, onTile);
  const four = await upscaleCanvas(source, 4, onTile);
  const out = createCanvas(source.width * factor, source.height * factor);
  const ctx = context(out);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(four, 0, 0, out.width, out.height);
  return out;
}

export async function superScale(editor: Editor, factor: number) {
  const doc = editor.doc;
  if (!doc) return;
  if (!superScaleAllowed(doc.width, doc.height, factor)) return editor.notify("The result would exceed 25 megapixels.");
  if (!(await ensureModels(["upscale-x2", "upscale-x4"], "AI super scale"))) return;
  const raster = doc.layers.filter((l) => !l.vector);
  const pixels = new Map<Layer, HTMLCanvasElement>();
  try {
    await withProgress("Upscaling…", async (progress) => {
      for (const [i, layer] of raster.entries()) {
        pixels.set(layer, await upscaleBy(layer.canvas, factor, (done, total) => progress((i + done / total) / raster.length)));
      }
    });
  } catch (err) {
    return report(editor, "AI super scale")(err);
  }
  transformDoc(editor, "Super scale", doc.width * factor, doc.height * factor, factor, factor, 0, 0, pixels);
}

export function smartResize(editor: Editor, width: number, height: number, method: "fill" | "fit", rotate: boolean) {
  const doc = editor.doc;
  if (!doc) return;
  const size = rotate ? autoRotate(doc.width, doc.height, width, height) : { w: width, h: height };
  const l = smartLayout(doc.width, doc.height, size.w, size.h, method);
  transformDoc(editor, "Image resize", size.w, size.h, l.scale, l.scale, l.x, l.y);
}

export async function providerOrSetup(what: string) {
  if (await providerReady()) return true;
  await preferencesDialog(`${what} needs an AI provider: set a base URL, model and API key.`);
  return false;
}

function blurMask(mask: Uint8Array, w: number, h: number, r: number, passes = 2) {
  let a = Float32Array.from(mask);
  let b = new Float32Array(mask.length);
  const n = 2 * r + 1;
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let s = 0;
        for (let d = -r; d <= r; d++) s += a[y * w + Math.min(w - 1, Math.max(0, x + d))];
        b[y * w + x] = s / n;
      }
    }
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let s = 0;
        for (let d = -r; d <= r; d++) s += b[Math.min(h - 1, Math.max(0, y + d)) * w + x];
        a[y * w + x] = s / n;
      }
    }
  }
  return Uint8Array.from(a, (v, i) => Math.max(mask[i], Math.round(v)));
}

const scaled = (source: CanvasImageSource, w: number, h: number) => {
  const out = createCanvas(w, h);
  const ctx = context(out);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, w, h);
  return out;
};

export async function generateFill(editor: Editor, prompt: string): Promise<{ canvas: HTMLCanvasElement; rect: Rect } | null> {
  const doc = editor.doc;
  if (!doc?.selection) return null;
  const sel = maskBounds(doc.selection.mask, doc.width, doc.height);
  if (!sel) return null;
  const { rect, size } = fillContext(sel, doc.width, doc.height);
  const region = createCanvas(rect.w, rect.h);
  context(region).drawImage(flatten(doc, null), -rect.x, -rect.y);
  const selMask = cropMask(doc.selection.mask, doc.width, doc.height, rect.x, rect.y, rect.w, rect.h);
  const keep = dilate(Uint8Array.from(selMask, (v) => (v >= 128 ? 255 : 0)), rect.w, rect.h, 8).map((v) => 255 - v);
  const result = await generativeEdit(scaled(region, size.w, size.h), scaled(maskCanvas(keep, rect.w, rect.h), size.w, size.h), prompt, `${size.w}x${size.h}`);
  const back = scaled(result, rect.w, rect.h);
  const ctx = context(back);
  ctx.globalCompositeOperation = "destination-in";
  ctx.drawImage(maskCanvas(blurMask(selMask, rect.w, rect.h, 4), rect.w, rect.h), 0, 0);
  return { canvas: back, rect };
}

export function applyFill(editor: Editor, fill: { canvas: HTMLCanvasElement; rect: Rect }, asLayer: boolean) {
  const doc = editor.doc;
  if (!doc) return;
  if (asLayer) {
    const above = doc.layers.findIndex((l) => l.id === doc.activeId) + 1;
    editor.exec(addLayer("Generative fill", doc, newLayer("Generative fill", fill.canvas, fill.rect.x, fill.rect.y), above));
    return;
  }
  const layer = editor.pixelLayer("Generative fill");
  if (!layer) return;
  const r = intersect({ x: fill.rect.x - layer.x, y: fill.rect.y - layer.y, w: fill.rect.w, h: fill.rect.h }, { x: 0, y: 0, w: layer.canvas.width, h: layer.canvas.height });
  if (!r) return editor.notify("The selection is outside the active layer.");
  editor.exec(paintStep("Generative fill", pixelsOf(layer), r, (ctx) => ctx.drawImage(fill.canvas, fill.rect.x - layer.x, fill.rect.y - layer.y)));
}

export const EXPAND_PROMPT = "Extend the scene naturally beyond its borders, matching the existing content, lighting and perspective.";

export async function generativeExpand(editor: Editor, width: number, height: number, prompt: string) {
  const doc = editor.doc;
  if (!doc || (width <= doc.width && height <= doc.height)) return;
  const plan = expandPlan(doc.width, doc.height, width, height);
  const { rect, size, offset } = plan;
  const region = createCanvas(rect.w, rect.h);
  context(region).drawImage(flatten(doc, null), offset.x - rect.x, offset.y - rect.y);
  const keep = createCanvas(rect.w, rect.h);
  const kctx = context(keep);
  kctx.fillStyle = "#000";
  const inset = 8;
  kctx.fillRect(offset.x - rect.x + inset, offset.y - rect.y + inset, doc.width - inset * 2, doc.height - inset * 2);
  let result: HTMLCanvasElement;
  try {
    result = await withProgress("Generating…", () => generativeEdit(scaled(region, size.w, size.h), scaled(keep, size.w, size.h), prompt.trim() || EXPAND_PROMPT, `${size.w}x${size.h}`));
  } catch (err) {
    return report(editor, "AI generative expand")(err);
  }
  const fill = createCanvas(width, height);
  context(fill).drawImage(result, rect.x, rect.y, rect.w, rect.h);
  editor.exec(
    compound("Generative expand", [
      frameCommand(doc, "Generative expand", { x: -offset.x, y: -offset.y, w: width, h: height }),
      addLayer("Generative expand", doc, newLayer("Generative expand", fill, 0, 0), 0),
    ]),
  );
}
