import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { readFile, writeFile } from "@tauri-apps/plugin-fs";
import { addLayer } from "./commands";
import { compositeLayers, flatten } from "./compose";
import { context, createCanvas, createDoc, newLayer } from "./doc";
import type { Editor } from "./editor";
import { parseCube } from "./ops/curves";
import { openProject, pngBytes, saveBytes, type SaveFormat } from "./project";
import { urlDialog } from "./ui/fileDialogs";
import { saveDialog, unsavedDialog } from "./ui/saveDialog";

const OPEN_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif"];
const FORMAT_NAMES: Record<SaveFormat, string> = { jpg: "JPEG", png: "PNG", webp: "WebP", pdf: "PDF", ora: "OpenRaster" };

function baseName(path: string) {
  const file = path.split(/[\\/]/).pop() ?? path;
  return file.replace(/\.[^.]+$/, "") || "Untitled";
}

async function decode(blob: Blob) {
  const bitmap = await createImageBitmap(blob);
  const canvas = createCanvas(bitmap.width, bitmap.height);
  context(canvas).drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas;
}

export function newDocument(editor: Editor, name: string, width: number, height: number, fill: string | null) {
  const canvas = createCanvas(width, height);
  if (fill) {
    const ctx = context(canvas);
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, width, height);
  }
  const layer = newLayer("Background", canvas);
  editor.load(createDoc(name, width, height, layer), "New");
}

export async function importBlob(editor: Editor, blob: Blob, name: string, asLayer: boolean) {
  const canvas = await decode(blob);
  const doc = editor.doc;
  if (!doc || !asLayer) {
    const layer = newLayer("Background", canvas);
    editor.load(createDoc(name, canvas.width, canvas.height, layer), "Open");
    return;
  }
  const layer = newLayer(name, canvas, Math.round((doc.width - canvas.width) / 2), Math.round((doc.height - canvas.height) / 2));
  const above = doc.layers.findIndex((l) => l.id === doc.activeId) + 1;
  editor.exec(addLayer("Add image", doc, layer, above));
}

export async function pickImageCanvas() {
  const path = await open({ multiple: false, directory: false, filters: [{ name: "Images", extensions: OPEN_EXTENSIONS }] });
  if (!path) return null;
  return decode(new Blob([await readFile(path)]));
}

export async function openImage(editor: Editor, asLayer: boolean) {
  const extensions = asLayer ? OPEN_EXTENSIONS : [...OPEN_EXTENSIONS, "ora"];
  const path = await open({ multiple: false, directory: false, filters: [{ name: "Images", extensions }] });
  if (path) await openBytes(editor, path, await readFile(path), asLayer);
}

export async function openLaunchFile(editor: Editor) {
  const path = await invoke<string | null>("launch_path");
  if (path) await openBytes(editor, path, new Uint8Array(await invoke<ArrayBuffer>("launch_bytes")), false);
}

async function openBytes(editor: Editor, path: string, bytes: Uint8Array<ArrayBuffer>, asLayer: boolean) {
  if (!asLayer && path.toLowerCase().endsWith(".ora")) {
    if (await confirmDiscard(editor)) editor.load(await openProject(bytes, baseName(path)), "Open");
    return;
  }
  if (!asLayer && !(await confirmDiscard(editor))) return;
  await importBlob(editor, new Blob([bytes]), baseName(path), asLayer);
}

export async function pickCube() {
  const path = await open({ multiple: false, directory: false, filters: [{ name: "3D LUT", extensions: ["cube"] }] });
  if (!path) return null;
  const text = new TextDecoder().decode(await readFile(path));
  return { name: baseName(path), lut: parseCube(text) };
}

export async function saveDocument(editor: Editor, format?: SaveFormat) {
  const doc = editor.doc;
  if (!doc) return false;
  const choice = await saveDialog(doc, format);
  if (!choice) return false;
  const path = await save({ defaultPath: `${choice.name}.${choice.format}`, filters: [{ name: FORMAT_NAMES[choice.format], extensions: [choice.format] }] });
  if (!path) return false;
  await writeFile(path, await saveBytes(doc, choice));
  doc.name = baseName(path);
  if (choice.format === "ora") editor.markSaved();
  editor.notify(`Saved ${path}`);
  return true;
}

async function exportPng(editor: Editor, canvas: HTMLCanvasElement, name: string) {
  const path = await save({ defaultPath: `${name}.png`, filters: [{ name: "PNG", extensions: ["png"] }] });
  if (!path) return;
  await writeFile(path, await pngBytes(canvas));
  editor.notify(`Exported ${path}`);
}

export async function quickExportImage(editor: Editor) {
  const doc = editor.doc;
  if (doc) await exportPng(editor, flatten(doc, null), doc.name);
}

export async function quickExportLayer(editor: Editor) {
  const layer = editor.layer;
  const flat = layer && compositeLayers([layer]);
  if (flat) await exportPng(editor, flat.canvas, layer.name);
}

export async function confirmDiscard(editor: Editor) {
  if (!editor.dirty || !editor.doc) return true;
  const answer = await unsavedDialog(editor.doc.name);
  if (answer === "cancel") return false;
  if (answer === "discard") return true;
  const written = await saveDocument(editor, "ora");
  if (written && editor.dirty) editor.notify("Only an OpenRaster project save keeps the layers; the changes still count as unsaved.");
  return !editor.dirty;
}

export async function closeDocument(editor: Editor) {
  if (await confirmDiscard(editor)) editor.close();
}

export async function openUrl(editor: Editor, asLayer: boolean) {
  const url = await urlDialog();
  if (!url || (!asLayer && !(await confirmDiscard(editor)))) return;
  editor.notify(`Loading ${url}`);
  const bytes = new Uint8Array(await invoke<ArrayBuffer>("fetch_url", { url }));
  const path = new URL(url).pathname;
  let name = path;
  try {
    name = decodeURIComponent(path);
  } catch {}
  await importBlob(editor, new Blob([bytes]), baseName(name), asLayer);
}

export async function printImage(editor: Editor) {
  const doc = editor.doc;
  if (!doc) return;
  const url = URL.createObjectURL(new Blob([(await pngBytes(flatten(doc, null))) as BlobPart], { type: "image/png" }));
  const img = document.createElement("img");
  img.src = url;
  await img.decode();
  const sheet = document.createElement("div");
  sheet.id = "print-sheet";
  sheet.append(img);
  document.body.append(sheet);
  const cleanup = () => {
    sheet.remove();
    URL.revokeObjectURL(url);
  };
  window.addEventListener("afterprint", cleanup, { once: true });
  window.print();
}
