import { withProgress } from "../ai";
import { superScaleAllowed } from "../aiGeometry";
import { applyFill, generateFill } from "../aiFeatures";
import { flatten } from "../compose";
import type { Rect } from "../geometry";
import type { Editor } from "../editor";
import { button, checkbox, el, segmented } from "./controls";

function modal(title: string, body: HTMLElement[], actions: (close: () => void) => HTMLElement[], cls = "") {
  const dialog = el("dialog", { class: `form-dialog ${cls}` });
  const close = () => {
    dialog.close();
    dialog.remove();
  };
  dialog.append(el("h2", {}, title), el("div", { class: "op-controls" }, ...body), el("div", { class: "row end" }, ...actions(close)));
  dialog.addEventListener("cancel", (e) => {
    e.preventDefault();
    close();
  });
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

const check = (label: string, get: () => boolean, set: (v: boolean) => void) => {
  const c = checkbox(label, get, set);
  c.classList.add("inline");
  return c;
};

const field = (label: string, control: HTMLElement) => el("label", { class: "field" }, el("span", { class: "field-label" }, label), control);

function numberInput(value: number, onInput: (v: number) => void) {
  const input = el("input", { type: "number", min: "1", max: "16000", value: String(value) });
  input.addEventListener("input", () => {
    const v = Math.round(+input.value);
    if (v >= 1 && v <= 16000) onInput(v);
  });
  return input;
}

export function superScaleDialog(w: number, h: number): Promise<number | null> {
  return new Promise((resolve) => {
    const factors = [2, 3, 4, 8];
    let factor = factors.find((f) => superScaleAllowed(w, h, f)) ?? 0;
    const rows = factors.map((f) => {
      const allowed = superScaleAllowed(w, h, f);
      const input = el("input", { type: "radio", name: "scale", checked: f === factor, disabled: !allowed });
      input.addEventListener("change", () => (factor = f));
      return el("label", { class: "field inline" }, input, `Scale ${f}x (${w * f} × ${h * f} px)`);
    });
    modal(
      "AI super scale",
      [el("p", { class: "dialog-text" }, "Results are limited to about 25 megapixels."), ...rows],
      (close) => [
        button("Cancel", () => (close(), resolve(null))),
        Object.assign(button("Scale up", () => (close(), resolve(factor)), "primary"), { disabled: !factor }),
      ],
    );
  });
}

const SMART_PRESETS: [string, number, number, boolean][] = [
  ["Square", 1, 1, true],
  ["Wide", 16, 9, true],
  ["Tall", 9, 16, true],
  ["Landscape", 4, 3, true],
  ["Portrait", 3, 4, true],
  ["Tiktok video", 1080, 1920, false],
  ["Instagram square", 1080, 1080, false],
  ["Instagram post", 1080, 1350, false],
  ["Instagram story", 1080, 1920, false],
  ["Instagram reels", 1080, 1920, false],
  ["Facebook post", 1200, 630, false],
  ["Facebook story", 1080, 1920, false],
  ["Facebook reels", 1080, 1920, false],
  ["Facebook profile", 850, 850, false],
  ["Facebook event", 1920, 1005, false],
  ["X post", 1600, 900, false],
  ["X cover", 1500, 500, false],
  ["X profile", 400, 400, false],
  ["Youtube shorts", 1080, 1920, false],
  ["Youtube profile", 800, 800, false],
  ["Youtube thumbnail", 1280, 720, false],
  ["Youtube channel art", 2048, 1152, false],
  ["Pinterest pin", 1000, 1500, false],
  ["Pinterest square pin", 1000, 1000, false],
  ["Pinterest long pin", 1000, 2100, false],
  ["A6 (105 × 148 mm)", 1240, 1748, false],
  ["A5 (148 × 210 mm)", 1748, 2480, false],
  ["A4 (210 × 297 mm)", 2480, 3508, false],
  ["A3 (297 × 420 mm)", 3508, 4960, false],
  ["B5 (185 × 275 mm)", 2079, 2953, false],
  ["B4 (257 × 364 mm)", 2953, 4169, false],
  ["B3 (382 × 546 mm)", 4169, 5906, false],
  ["Flyer 4.25 × 5.5 in", 1275, 1650, false],
  ["Flyer 5.5 × 8.5 in", 1650, 2550, false],
  ["Flyer 8.5 × 11 in", 2550, 3300, false],
];

const aspectInside = (w: number, h: number, aw: number, ah: number) =>
  w / h > aw / ah ? { w: Math.round((h * aw) / ah), h } : { w, h: Math.round((w * ah) / aw) };

export function smartResizeDialog(
  w: number,
  h: number,
): Promise<{ width: number; height: number; method: "fill" | "fit"; rotate: boolean } | null> {
  return new Promise((resolve) => {
    const v = { width: w, height: h, lock: true, method: "fill" as "fill" | "fit", rotate: false };
    let ratio = w / h;
    const width = numberInput(w, (n) => {
      v.width = n;
      if (v.lock) height.value = String((v.height = Math.max(1, Math.round(n / ratio))));
    });
    const height = numberInput(h, (n) => {
      v.height = n;
      if (v.lock) width.value = String((v.width = Math.max(1, Math.round(n * ratio))));
    });
    const set = (nw: number, nh: number) => {
      width.value = String((v.width = nw));
      height.value = String((v.height = nh));
      ratio = nw / nh;
    };
    const presets = el(
      "div",
      { class: "preset-list" },
      button(`Reset (${w} × ${h})`, () => set(w, h), "preset"),
      ...SMART_PRESETS.map(([name, a, b, aspect]) => {
        const size = aspect ? aspectInside(w, h, a, b) : { w: a, h: b };
        return button(`${name} — ${aspect ? `${a}:${b}` : `${a} × ${b}`}`, () => set(size.w, size.h), "preset");
      }),
    );
    modal(
      "Smart resize",
      [
        field("Width", width),
        field("Height", height),
        check("Lock proportions", () => v.lock, (b) => {
          v.lock = b;
          ratio = v.width / v.height;
        }),
        field("Method", segmented([["fill", "Fill"], ["fit", "Fit"]], () => v.method, (m) => (v.method = m))),
        check("Auto rotate to best fit", () => v.rotate, (b) => (v.rotate = b)),
        presets,
      ],
      (close) => [button("Cancel", () => (close(), resolve(null))), button("Apply", () => (close(), resolve({ ...v })), "primary")],
      "smart-dialog",
    );
  });
}

export function generativeFillDialog(editor: Editor) {
  const v = { prompt: "", asLayer: true };
  let result: { canvas: HTMLCanvasElement; rect: Rect } | null = null;
  const prompt = el("textarea", { rows: 3, placeholder: "Describe what to put in the selection" });
  prompt.addEventListener("input", () => (v.prompt = prompt.value));
  const preview = el("canvas", { class: "fill-preview", width: 1, height: 1 });
  const status = el("p", { class: "dialog-text" });
  const apply = button("Apply", () => {
    if (result) applyFill(editor, result, v.asLayer);
    close();
  }, "primary");
  apply.disabled = true;
  const generate = button("Generate", async () => {
    if (!v.prompt.trim()) return void (status.textContent = "Enter a prompt.");
    status.textContent = "";
    try {
      result = await withProgress("Generating…", () => generateFill(editor, v.prompt.trim()));
      if (!result) return;
      const doc = editor.doc!;
      preview.width = result.rect.w;
      preview.height = result.rect.h;
      const ctx = preview.getContext("2d")!;
      ctx.drawImage(flatten(doc, null), -result.rect.x, -result.rect.y);
      ctx.drawImage(result.canvas, 0, 0);
      apply.disabled = false;
    } catch (err) {
      status.textContent = err instanceof Error ? err.message : String(err);
    }
  });
  let close = () => {};
  modal(
    "AI Generative fill",
    [field("Prompt", prompt), check("As new layer", () => v.asLayer, (b) => (v.asLayer = b)), preview, status],
    (c) => {
      close = c;
      return [button("Cancel", c), generate, apply];
    },
    "fill-dialog",
  );
}

const aspectAround = (w: number, h: number, aw: number, ah: number) =>
  w / h > aw / ah ? { w, h: Math.round((w * ah) / aw) } : { w: Math.round((h * aw) / ah), h };

export function expandDialog(w: number, h: number): Promise<{ width: number; height: number; prompt: string } | null> {
  return new Promise((resolve) => {
    const v = { width: Math.round(w * 1.5), height: Math.round(h * 1.5), prompt: "" };
    const width = numberInput(v.width, (n) => (v.width = n));
    const height = numberInput(v.height, (n) => (v.height = n));
    const set = (s: { w: number; h: number }) => {
      width.value = String((v.width = s.w));
      height.value = String((v.height = s.h));
    };
    const presets: [string, { w: number; h: number }][] = [
      ["1.5x High", { w, h: Math.round(h * 1.5) }],
      ["1.5x Wide", { w: Math.round(w * 1.5), h }],
      ["1.5x Size", { w: Math.round(w * 1.5), h: Math.round(h * 1.5) }],
      ["2x Size", { w: w * 2, h: h * 2 }],
      ["Square", aspectAround(w, h, 1, 1)],
      ["Portrait", aspectAround(w, h, 3, 4)],
      ["Post", aspectAround(w, h, 4, 5)],
      ["Story", aspectAround(w, h, 9, 16)],
      ["Wide", aspectAround(w, h, 16, 9)],
    ];
    const prompt = el("textarea", { rows: 2, placeholder: "Optional: describe what to add around the image" });
    prompt.addEventListener("input", () => (v.prompt = prompt.value));
    const status = el("p", { class: "dialog-text" });
    modal(
      "AI generative expand",
      [
        el("div", { class: "preset-grid" }, ...presets.map(([name, s]) => button(name, () => set(s), "preset"))),
        field("Width", width),
        field("Height", height),
        field("Prompt", prompt),
        status,
      ],
      (close) => [
        button("Cancel", () => (close(), resolve(null))),
        button("Apply", () => {
          if (v.width < w || v.height < h || (v.width === w && v.height === h)) {
            status.textContent = `The new size must be at least ${w} × ${h} and larger in one direction.`;
            return;
          }
          close();
          resolve({ ...v });
        }, "primary"),
      ],
    );
  });
}
