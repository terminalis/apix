import { flatten } from "./compose";
import { context, createCanvas, createDoc, newLayer, type Doc, type Layer } from "./doc";
import { parseStack, stackXml, type OraLayer } from "./ora";
import { imagePdf, zlib } from "./pdf";
import type { Vector } from "./vector";
import { unzip, zip, type ZipEntry } from "./zip";

const THUMBNAIL = 256;

export async function pngBytes(canvas: HTMLCanvasElement) {
  return encodeCanvas(canvas, "image/png");
}

export async function encodeCanvas(canvas: HTMLCanvasElement, type: string, quality?: number) {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  if (!blob) throw new Error("The image could not be encoded.");
  return new Uint8Array(await blob.arrayBuffer());
}

async function decodePng(bytes: Uint8Array | undefined, what: string) {
  if (!bytes) throw new Error(`The project is missing ${what}.`);
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart]));
  const canvas = createCanvas(bitmap.width, bitmap.height);
  context(canvas).drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas;
}

export function scaledCopy(source: HTMLCanvasElement, max: number) {
  const scale = Math.min(1, max / Math.max(source.width, source.height));
  const out = createCanvas(Math.max(1, Math.round(source.width * scale)), Math.max(1, Math.round(source.height * scale)));
  const ctx = context(out);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, out.width, out.height);
  return out;
}

export async function saveProject(doc: Doc): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const entries: ZipEntry[] = [{ name: "mimetype", data: encoder.encode("image/openraster") }];
  const layers: OraLayer[] = [];
  for (const [i, l] of doc.layers.entries()) {
    const base = `data/layer${i + 1}`;
    entries.push({ name: `${base}.png`, data: await pngBytes(l.canvas) });
    if (l.mask) entries.push({ name: `${base}-mask.png`, data: await pngBytes(l.mask) });
    if (l.vector) {
      let json: unknown = l.vector;
      if (l.vector.kind === "frame") {
        const frameImage = l.vector.image;
        const image = frameImage ? `${base}-frame.png` : null;
        if (frameImage && image) entries.push({ name: image, data: await pngBytes(frameImage) });
        json = { ...l.vector, image };
      }
      entries.push({ name: `${base}.json`, data: encoder.encode(JSON.stringify(json)) });
    }
    layers.push({
      name: l.name,
      src: `${base}.png`,
      x: l.x,
      y: l.y,
      opacity: l.opacity,
      visible: l.visible,
      blend: l.blend,
      mask: l.mask ? `${base}-mask.png` : null,
      vector: l.vector ? `${base}.json` : null,
    });
  }
  const merged = flatten(doc, null);
  entries.splice(1, 0, { name: "stack.xml", data: encoder.encode(stackXml({ width: doc.width, height: doc.height, background: doc.background, layers })) });
  entries.push({ name: "mergedimage.png", data: await pngBytes(merged) });
  entries.push({ name: "Thumbnails/thumbnail.png", data: await pngBytes(scaledCopy(merged, THUMBNAIL)) });
  return zip(entries);
}

async function readVector(files: Map<string, Uint8Array>, path: string): Promise<Vector> {
  const bytes = files.get(path);
  if (!bytes) throw new Error(`The project is missing ${path}.`);
  const v = JSON.parse(new TextDecoder().decode(bytes));
  if (v.kind === "frame") v.image = v.image ? await decodePng(files.get(v.image), v.image) : null;
  return v as Vector;
}

export async function openProject(bytes: Uint8Array, name: string): Promise<Doc> {
  const files = await unzip(bytes);
  const xml = files.get("stack.xml");
  if (!xml) throw new Error("The file is not an OpenRaster image (no stack.xml).");
  const image = parseStack(new TextDecoder().decode(xml));
  const layers: Layer[] = [];
  for (const o of image.layers) {
    const layer = newLayer(o.name, await decodePng(files.get(o.src), o.src), o.x, o.y);
    layer.opacity = o.opacity;
    layer.visible = o.visible;
    layer.blend = o.blend;
    if (o.mask) {
      const mask = await decodePng(files.get(o.mask), o.mask);
      layer.mask = createCanvas(layer.canvas.width, layer.canvas.height);
      context(layer.mask).drawImage(mask, 0, 0);
    }
    if (o.vector) layer.vector = await readVector(files, o.vector);
    layers.push(layer);
  }
  if (!layers.length) layers.push(newLayer("Background", createCanvas(image.width, image.height)));
  const doc = createDoc(name, image.width, image.height, layers[layers.length - 1]);
  doc.layers = layers;
  doc.background = image.background;
  return doc;
}

export type SaveFormat = "jpg" | "png" | "webp" | "pdf" | "ora";

export interface SaveChoice {
  name: string;
  format: SaveFormat;
  quality: number;
  transparent: boolean;
  width: number;
  height: number;
}

const MIME: Record<"jpg" | "png" | "webp", string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

function resized(source: HTMLCanvasElement, width: number, height: number) {
  if (source.width === width && source.height === height) return source;
  const out = createCanvas(width, height);
  const ctx = context(out);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, width, height);
  return out;
}

export function outputCanvas(doc: Doc, c: SaveChoice) {
  const opaque = c.format === "jpg" || c.format === "pdf" || !c.transparent;
  const flat = flatten(doc, opaque ? "#ffffff" : null);
  return c.format === "pdf" || c.format === "ora" ? flat : resized(flat, c.width, c.height);
}

export async function saveBytes(doc: Doc, c: SaveChoice): Promise<Uint8Array> {
  if (c.format === "ora") return saveProject(doc);
  const canvas = outputCanvas(doc, c);
  if (c.format !== "pdf") return encodeCanvas(canvas, MIME[c.format], c.format === "png" ? undefined : c.quality / 100);
  const { data } = context(canvas).getImageData(0, 0, canvas.width, canvas.height);
  const rgb = new Uint8Array(canvas.width * canvas.height * 3);
  for (let i = 0, j = 0; i < data.length; i += 4, j += 3) {
    rgb[j] = data[i];
    rgb[j + 1] = data[i + 1];
    rgb[j + 2] = data[i + 2];
  }
  return imagePdf(canvas.width, canvas.height, await zlib(rgb));
}
