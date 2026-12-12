import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { context, createCanvas } from "./doc";
import { button, el } from "./ui/controls";

export const MASK_SIZE = 1024;
const SETTINGS_KEY = "apix.ai";

export interface ProviderSettings {
  baseUrl: string;
  model: string;
}

export function providerSettings(): ProviderSettings {
  const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}");
  return { baseUrl: saved.baseUrl ?? "", model: saved.model ?? "" };
}

export function saveProviderSettings(s: ProviderSettings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify({ baseUrl: s.baseUrl.trim(), model: s.model.trim() }));
}

export interface ModelStatus {
  id: string;
  name: string;
  size: number;
  present: boolean;
}

export type KeyState = "saved" | "session" | "none";

export const keyState = () => invoke<KeyState>("ai_key_state");
export const setKey = (key: string) => invoke<KeyState>("ai_key_set", { key });
export const clearKey = () => invoke<void>("ai_key_clear");
export const modelsStatus = () => invoke<ModelStatus[]>("models_status");
export const removeModel = (id: string) => invoke<void>("model_remove", { id });

export const megabytes = (bytes: number) => `${Math.round(bytes / 1e6)} MB`;

export async function downloadModel(id: string, onProgress: (f: number) => void) {
  const unlisten = await listen<{ id: string; received: number; total: number }>("model-progress", (e) => {
    if (e.payload.id === id) onProgress(e.payload.received / e.payload.total);
  });
  try {
    await invoke("model_download", { id });
  } finally {
    unlisten();
  }
}

export async function withProgress<T>(label: string, task: (progress: (f: number) => void) => Promise<T>): Promise<T> {
  const bar = el("progress", { max: 1, value: 0 });
  bar.removeAttribute("value");
  const dialog = el("dialog", { class: "form-dialog progress-dialog" }, el("h2", {}, label), bar);
  dialog.addEventListener("cancel", (e) => e.preventDefault());
  document.body.append(dialog);
  dialog.showModal();
  try {
    return await task((f) => (bar.value = f));
  } finally {
    dialog.close();
    dialog.remove();
  }
}

export async function ensureModels(ids: string[], purpose: string): Promise<boolean> {
  const status = await modelsStatus();
  const missing = status.filter((m) => ids.includes(m.id) && !m.present);
  if (!missing.length) return true;
  const total = missing.reduce((s, m) => s + m.size, 0);
  const ok = await confirmDialog(
    "Download model",
    `${purpose} runs on this computer and needs ${missing.map((m) => m.name).join(" and ")} (${megabytes(total)}), downloaded once from huggingface.co.`,
    "Download",
  );
  if (!ok) return false;
  for (const m of missing) await withProgress(`Downloading ${m.name}…`, (p) => downloadModel(m.id, p));
  return true;
}

export function confirmDialog(title: string, text: string, confirm: string): Promise<boolean> {
  const dialog = el("dialog", { class: "form-dialog" });
  return new Promise((resolve) => {
    const close = (v: boolean) => {
      dialog.close();
      dialog.remove();
      resolve(v);
    };
    dialog.append(el("h2", {}, title), el("p", { class: "dialog-text" }, text), el("div", { class: "row end" }, button("Cancel", () => close(false)), button(confirm, () => close(true), "primary")));
    dialog.addEventListener("cancel", (e) => {
      e.preventDefault();
      close(false);
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}

const rgbaOf = (canvas: HTMLCanvasElement) => new Uint8Array(context(canvas).getImageData(0, 0, canvas.width, canvas.height).data.buffer);

export async function subjectMask(source: HTMLCanvasElement): Promise<Uint8Array> {
  const square = createCanvas(MASK_SIZE, MASK_SIZE);
  const sctx = context(square);
  sctx.imageSmoothingQuality = "high";
  sctx.drawImage(source, 0, 0, MASK_SIZE, MASK_SIZE);
  const raw = new Uint8Array(await invoke<ArrayBuffer>("segment", rgbaOf(square)));
  const small = createCanvas(MASK_SIZE, MASK_SIZE);
  const img = new ImageData(MASK_SIZE, MASK_SIZE);
  for (let i = 0; i < raw.length; i++) img.data[i * 4 + 3] = raw[i];
  context(small).putImageData(img, 0, 0);
  const full = createCanvas(source.width, source.height);
  const fctx = context(full);
  fctx.imageSmoothingQuality = "high";
  fctx.drawImage(small, 0, 0, source.width, source.height);
  const d = fctx.getImageData(0, 0, source.width, source.height).data;
  const mask = new Uint8Array(source.width * source.height);
  for (let i = 0; i < mask.length; i++) mask[i] = d[i * 4 + 3];
  return mask;
}

export async function upscaleCanvas(source: HTMLCanvasElement, factor: 2 | 4, onTile: (done: number, total: number) => void) {
  const unlisten = await listen<{ done: number; total: number }>("upscale-progress", (e) => onTile(e.payload.done, e.payload.total));
  try {
    const { width: w, height: h } = source;
    const rgb = new Uint8Array(
      await invoke<ArrayBuffer>("upscale", rgbaOf(source), { headers: { "x-width": String(w), "x-height": String(h), "x-factor": String(factor) } }),
    );
    const ow = w * factor;
    const oh = h * factor;
    const alpha = createCanvas(ow, oh);
    const actx = context(alpha);
    actx.imageSmoothingQuality = "high";
    actx.drawImage(source, 0, 0, ow, oh);
    const a = actx.getImageData(0, 0, ow, oh).data;
    const img = new ImageData(ow, oh);
    for (let i = 0; i < ow * oh; i++) {
      img.data[i * 4] = rgb[i * 4];
      img.data[i * 4 + 1] = rgb[i * 4 + 1];
      img.data[i * 4 + 2] = rgb[i * 4 + 2];
      img.data[i * 4 + 3] = a[i * 4 + 3];
    }
    const out = createCanvas(ow, oh);
    context(out).putImageData(img, 0, 0);
    return out;
  } finally {
    unlisten();
  }
}

const pngBytes = (canvas: HTMLCanvasElement) =>
  new Promise<Uint8Array>((resolve, reject) =>
    canvas.toBlob((b) => (b ? b.arrayBuffer().then((a) => resolve(new Uint8Array(a))) : reject(new Error("Could not encode the image."))), "image/png"),
  );

export async function generativeEdit(image: HTMLCanvasElement, mask: HTMLCanvasElement, prompt: string, size: string) {
  const { baseUrl, model } = providerSettings();
  const [img, msk] = await Promise.all([pngBytes(image), pngBytes(mask)]);
  const body = new Uint8Array(img.length + msk.length);
  body.set(img);
  body.set(msk, img.length);
  const result = await invoke<ArrayBuffer>("ai_edit", body, {
    headers: {
      "x-base-url": encodeURIComponent(baseUrl),
      "x-model": encodeURIComponent(model),
      "x-prompt": encodeURIComponent(prompt),
      "x-size": size,
      "x-image-length": String(img.length),
    },
  });
  const bitmap = await createImageBitmap(new Blob([result], { type: "image/png" }));
  const out = createCanvas(bitmap.width, bitmap.height);
  context(out).drawImage(bitmap, 0, 0);
  bitmap.close();
  return out;
}

export async function providerReady() {
  const s = providerSettings();
  return !!s.baseUrl && !!s.model && (await keyState()) !== "none";
}
