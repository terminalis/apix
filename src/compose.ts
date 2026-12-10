import { context, createCanvas, type Doc, type Layer } from "./doc";

export interface Preview {
  layerId: number;
  space: "layer" | "doc";
  draw(ctx: CanvasRenderingContext2D, layer: Layer): void;
  mask?: HTMLCanvasElement;
}

let scratch: HTMLCanvasElement | null = null;

function scratchFor(w: number, h: number) {
  if (!scratch || scratch.width < w || scratch.height < h) {
    scratch = createCanvas(Math.max(w, scratch?.width ?? 0), Math.max(h, scratch?.height ?? 0));
  }
  return scratch;
}

export function drawLayer(ctx: CanvasRenderingContext2D, layer: Layer, preview: Preview | null = null) {
  ctx.save();
  ctx.globalAlpha = layer.opacity;
  ctx.globalCompositeOperation = layer.blend;
  if (preview?.space === "doc") {
    preview.draw(ctx, layer);
    ctx.restore();
    return;
  }
  const mask = preview?.mask ?? layer.mask;
  if (!preview && !mask) {
    ctx.drawImage(layer.canvas, layer.x, layer.y);
    ctx.restore();
    return;
  }
  const { width: w, height: h } = layer.canvas;
  const s = scratchFor(w, h);
  const sc = s.getContext("2d") as CanvasRenderingContext2D;
  sc.save();
  sc.clearRect(0, 0, w, h);
  if (preview) preview.draw(sc, layer);
  else sc.drawImage(layer.canvas, 0, 0);
  sc.restore();
  if (mask) {
    sc.save();
    sc.globalCompositeOperation = "destination-in";
    sc.drawImage(mask, 0, 0);
    sc.restore();
  }
  ctx.drawImage(s, 0, 0, w, h, layer.x, layer.y, w, h);
  ctx.restore();
}

export function flatten(doc: Doc, fallback: string | null) {
  const out = createCanvas(doc.width, doc.height);
  const ctx = context(out);
  const background = doc.background ?? fallback;
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, doc.width, doc.height);
  }
  for (const l of doc.layers) if (l.visible) drawLayer(ctx, l);
  return out;
}

export function compositeLayers(layers: Layer[]) {
  if (!layers.length) return null;
  const x0 = Math.min(...layers.map((l) => l.x));
  const y0 = Math.min(...layers.map((l) => l.y));
  const x1 = Math.max(...layers.map((l) => l.x + l.canvas.width));
  const y1 = Math.max(...layers.map((l) => l.y + l.canvas.height));
  const out = createCanvas(x1 - x0, y1 - y0);
  const ctx = context(out);
  ctx.translate(-x0, -y0);
  for (const l of layers) drawLayer(ctx, l);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return { canvas: out, x: x0, y: y0 };
}
