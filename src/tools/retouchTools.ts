import { flatten } from "../compose";
import { context } from "../doc";
import type { Editor } from "../editor";
import type { Rect } from "../geometry";
import { hexToRgb, hslToRgb, luma, rgbToHsl, type Img } from "../ops/img";
import { bestHealOffset, healPoisson, healSoft, liquifyDab, newField, warpRegion, type Field, type LiquifyMethod } from "../retouch";
import { maskBounds } from "../transform";
import { withProgress } from "../ai";
import { pixelEdit, pixelsOf } from "../commands";
import { contextRect, inpaintAsync, type Resolve } from "../inpaint";
import { checkbox, el, segmented, slider } from "../ui/controls";
import { icons } from "../ui/icons";
import { toScreen } from "../view";
import { choice } from "./select";
import { dabTool, eachInDab, regionCopy, sliceRect, type DabStroke } from "./dab";
import type { Tool } from "./tool";

const label = (text: string, control: HTMLElement) => el("span", { class: "field" }, text, control);

export function dodgeBurnTool(editor: Editor): Tool {
  const o = { mode: "lighten" as "lighten" | "darken", range: "midtones" as "shadows" | "midtones" | "highlights" };
  return dabTool(editor, {
    id: "toning",
    label: "Dodge / Burn",
    key: "o",
    icon: icons.toning,
    size: 40,
    strength: 30,
    options: () => [
      label("Mode", segmented([["lighten", "Lighten"], ["darken", "Darken"]], () => o.mode, (v) => (o.mode = v))),
      label("Range", segmented([["shadows", "Shadows"], ["midtones", "Midtones"], ["highlights", "Highlights"]], () => o.range, (v) => (o.range = v))),
    ],
    dab(s, x, y) {
      const d = s.work;
      eachInDab(s, x, y, (i, wgt) => {
        const l = luma(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) / 255;
        const r = o.range === "shadows" ? (1 - l) ** 2 : o.range === "highlights" ? l * l : 1 - Math.abs(2 * l - 1);
        const k = wgt * r * 0.25;
        for (let c = 0; c < 3; c++) d[i * 4 + c] = o.mode === "lighten" ? d[i * 4 + c] + (255 - d[i * 4 + c]) * k : d[i * 4 + c] * (1 - k);
      });
    },
  });
}

export function spongeTool(editor: Editor): Tool {
  const o = { mode: "increase" as "increase" | "decrease", method: "saturation" as "vibrance" | "saturation" | "temperature" };
  return dabTool(editor, {
    id: "temper",
    label: "Sponge / Color",
    key: "r",
    icon: icons.sponge,
    size: 40,
    strength: 30,
    options: () => [
      label("Mode", segmented([["increase", "Increase"], ["decrease", "Decrease"]], () => o.mode, (v) => (o.mode = v))),
      label("Method", segmented([["vibrance", "Vibrance"], ["saturation", "Saturation"], ["temperature", "Temperature"]], () => o.method, (v) => (o.method = v))),
    ],
    dab(s, x, y) {
      const d = s.work;
      const sign = o.mode === "increase" ? 1 : -1;
      eachInDab(s, x, y, (i, wgt) => {
        const [r, g, b] = [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]];
        const k = sign * wgt * 0.2;
        if (o.method === "temperature") {
          d[i * 4] = r * (1 + k * 0.5);
          d[i * 4 + 2] = b * (1 - k * 0.5);
          return;
        }
        const y0 = luma(r, g, b);
        const sat = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
        const f = 1 + (o.method === "vibrance" ? k * (1 - sat) * 1.5 : k);
        d[i * 4] = y0 + (r - y0) * f;
        d[i * 4 + 1] = y0 + (g - y0) * f;
        d[i * 4 + 2] = y0 + (b - y0) * f;
      });
    },
  });
}

export function detailTool(editor: Editor): Tool {
  const o = { mode: "blur" as "blur" | "sharpen" | "smudge" };
  return dabTool(editor, {
    id: "detail",
    label: "Blur / Sharpen / Smudge",
    key: "d",
    icon: icons.detail,
    size: 50,
    strength: 50,
    spacing: 0.15,
    options: () => [label("Mode", segmented([["blur", "Blur"], ["sharpen", "Sharpen"], ["smudge", "Smudge"]], () => o.mode, (v) => (o.mode = v)))],
    dab(s, x, y) {
      const d = s.work;
      const r = Math.ceil(s.radius) + 1;
      if (o.mode === "smudge") {
        if (!s.last) return;
        const dx = Math.round(x - s.last.x);
        const dy = Math.round(y - s.last.y);
        const src = regionCopy(s, { x: Math.floor(x) - r - dx, y: Math.floor(y) - r - dy, w: r * 2 + 1, h: r * 2 + 1 });
        eachInDab(s, x, y, (i, wgt, px, py) => {
          if (!src.inside(px - dx, py - dy)) return;
          for (let c = 0; c < 4; c++) d[i * 4 + c] += (src.at(px - dx, py - dy, c) - d[i * 4 + c]) * wgt;
        });
        return;
      }
      const src = regionCopy(s, { x: Math.floor(x) - r - 1, y: Math.floor(y) - r - 1, w: r * 2 + 3, h: r * 2 + 3 });
      eachInDab(s, x, y, (i, wgt, px, py) => {
        for (let c = 0; c < 3; c++) {
          let sum = 0;
          for (let ky = -1; ky <= 1; ky++) for (let kx = -1; kx <= 1; kx++) sum += src.at(px + kx, py + ky, c);
          const mean = sum / 9;
          const v = src.at(px, py, c);
          d[i * 4 + c] = o.mode === "blur" ? v + (mean - v) * wgt : v + (v - mean) * wgt * 0.6;
        }
      });
    },
  });
}

export function colorReplaceTool(editor: Editor): Tool {
  const o = { mode: "auto" as "auto" | "hue" | "saturation" | "brightness" | "fill", tolerance: 32, hard: false };
  let target: [number, number, number] = [0, 0, 0];
  return dabTool(editor, {
    id: "replace",
    label: "Color replace",
    key: "a",
    icon: icons.replace,
    size: 40,
    strength: 100,
    hardness: () => (o.hard ? 0.95 : 0.3),
    options: () => [
      label("Mode", segmented([["auto", "Auto"], ["hue", "Hue"], ["saturation", "Saturation"], ["brightness", "Brightness"], ["fill", "Fill"]], () => o.mode, (v) => (o.mode = v))),
      slider("Tolerance", 0, 255, () => o.tolerance, (v) => (o.tolerance = v)).el,
      checkbox("Hard tip", () => o.hard, (v) => (o.hard = v)),
    ],
    start(s, e) {
      const x = Math.floor(e.x - s.layer.x), y = Math.floor(e.y - s.layer.y);
      if (x < 0 || y < 0 || x >= s.w || y >= s.h) return false;
      const i = (y * s.w + x) * 4;
      target = [s.orig[i], s.orig[i + 1], s.orig[i + 2]];
      return true;
    },
    dab(s, x, y) {
      const d = s.work;
      const p = hexToRgb(editor.primary);
      const [ph, ps, pl] = rgbToHsl(...p);
      eachInDab(s, x, y, (i, wgt) => {
        const o4 = i * 4;
        const src = [s.orig[o4], s.orig[o4 + 1], s.orig[o4 + 2]];
        if (Math.max(...src.map((v, c) => Math.abs(v - target[c]))) > o.tolerance) return;
        const [h, sat, l] = rgbToHsl(src[0], src[1], src[2]);
        const out =
          o.mode === "fill" ? p
          : o.mode === "hue" ? hslToRgb(ph, sat, l)
          : o.mode === "saturation" ? hslToRgb(h, ps, l)
          : o.mode === "brightness" ? hslToRgb(h, sat, pl)
          : hslToRgb(ph, ps, l);
        for (let c = 0; c < 3; c++) d[o4 + c] = src[c] + (out[c] - src[c]) * wgt;
      });
    },
  });
}

export function cloneTool(editor: Editor): Tool {
  const o = { mode: "paint" as "paint" | "source", aligned: true, allLayers: false };
  let source: { x: number; y: number } | null = null;
  let offset: { x: number; y: number } | null = null;
  let sampled: Uint8ClampedArray | null = null;

  const tool = dabTool(editor, {
    id: "clone",
    label: "Clone",
    key: "s",
    icon: icons.clone,
    size: 40,
    strength: 100,
    history: "Clone",
    options: () => [
      label("Mode", segmented([["paint", "Paint"], ["source", "Source"]], () => o.mode, (v) => (o.mode = v))),
      checkbox("Aligned", () => o.aligned, (v) => (o.aligned = v)),
      checkbox("Sample all layers", () => o.allLayers, (v) => (o.allLayers = v)),
    ],
    click(e) {
      if (o.mode !== "source" && !e.alt) return false;
      source = { x: e.x, y: e.y };
      offset = null;
      editor.notify("Clone source set.");
      editor.requestRender();
      return true;
    },
    start(s, e) {
      if (!source) {
        editor.notify("Alt-click (or use Source mode) to set where to clone from.");
        return false;
      }
      if (!offset || !o.aligned) offset = { x: Math.round(source.x - e.x), y: Math.round(source.y - e.y) };
      if (o.allLayers) {
        const doc = editor.doc!;
        const flat = flatten(doc, null);
        const full = context(flat).getImageData(0, 0, doc.width, doc.height).data;
        sampled = new Uint8ClampedArray(s.w * s.h * 4);
        for (let y = 0; y < s.h; y++) {
          for (let x = 0; x < s.w; x++) {
            const dx = x + s.layer.x, dy = y + s.layer.y;
            if (dx >= 0 && dy >= 0 && dx < doc.width && dy < doc.height) sampled.set(full.subarray((dy * doc.width + dx) * 4, (dy * doc.width + dx) * 4 + 4), (y * s.w + x) * 4);
          }
        }
      } else sampled = s.orig;
      return true;
    },
    dab(s, x, y) {
      if (!offset || !sampled) return;
      const d = s.work;
      const src = sampled;
      eachInDab(s, x, y, (i, wgt, px, py) => {
        const sx = px + offset!.x, sy = py + offset!.y;
        if (sx < 0 || sy < 0 || sx >= s.w || sy >= s.h) return;
        const j = (sy * s.w + sx) * 4;
        for (let c = 0; c < 4; c++) d[i * 4 + c] += (src[j + c] - d[i * 4 + c]) * wgt;
      });
    },
    overlay(ctx) {
      const p = editor.pointer;
      const at = tool.stroke() && offset && p ? { x: p.x + offset.x, y: p.y + offset.y } : source;
      if (!at) return;
      const s = toScreen(editor.view, at.x, at.y);
      ctx.lineWidth = 1;
      for (const [color, w] of [["#000", 3], ["#fff", 1]] as const) {
        ctx.strokeStyle = color;
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(s.x - 7, s.y);
        ctx.lineTo(s.x + 7, s.y);
        ctx.moveTo(s.x, s.y - 7);
        ctx.lineTo(s.x, s.y + 7);
        ctx.stroke();
      }
    },
  });
  return tool;
}

function healObject(editor: Editor, s: DabStroke, mask: Uint8Array, b: Rect, resolve: Resolve) {
  const hole = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) if (mask[i]) hole[i] = 255;
  const rect = contextRect(b, s.w, s.h);
  const position = editor.history.position;
  const canvas = s.layer.canvas;
  const orig = s.orig;
  withProgress("Removing object…", () => inpaintAsync({ data: new Uint8ClampedArray(orig), width: s.w, height: s.h }, hole, rect, resolve))
    .then((out) => {
      if (s.layer.canvas !== canvas || editor.history.position !== position) return;
      editor.exec(pixelEdit("Heal object", pixelsOf(s.layer), rect, sliceRect(orig, s.w, rect), sliceRect(out.data, s.w, rect)));
    })
    .catch((err) => editor.notify(`Heal failed: ${err instanceof Error ? err.message : String(err)}`));
}

export function healTool(editor: Editor): Tool {
  const o = { method: "spot" as "spot" | "soft" | "object", resolve: "balanced" as Resolve };
  let mask: Uint8Array | null = null;
  return dabTool(editor, {
    id: "heal",
    label: "Heal",
    key: "h",
    icon: icons.heal,
    size: 30,
    strength: 100,
    spacing: 0.15,
    options: () => {
      const resolve = label("Resolve", segmented([["speed", "Speed"], ["balanced", "Balanced"], ["high", "High"], ["ultra", "Ultra"]], () => o.resolve, (v) => (o.resolve = v)));
      resolve.hidden = o.method !== "object";
      const method = label("Method", segmented([["spot", "Spot"], ["soft", "Soft"], ["object", "Object"]], () => o.method, (v) => {
        o.method = v;
        resolve.hidden = v !== "object";
      }));
      return [method, resolve];
    },
    start(s) {
      mask = new Uint8Array(s.w * s.h);
      return true;
    },
    dab(s, x, y) {
      const m = mask!;
      const r = eachInDab(s, x, y, (i, wgt) => {
        m[i] = Math.max(m[i], Math.round(Math.min(1, wgt * 1.5) * 255));
      });
      for (let yy = r.y; yy < r.y + r.h; yy++) {
        for (let xx = r.x; xx < r.x + r.w; xx++) {
          const i = yy * s.w + xx;
          const a = m[i] / 255;
          if (!a) continue;
          s.work[i * 4] = s.orig[i * 4] + (230 - s.orig[i * 4]) * a * 0.6;
          s.work[i * 4 + 1] = s.orig[i * 4 + 1] * (1 - a * 0.6);
          s.work[i * 4 + 2] = s.orig[i * 4 + 2] * (1 - a * 0.6);
        }
      }
      return r;
    },
    finish(s): Rect | null {
      const m = mask!;
      mask = null;
      s.work.set(s.orig);
      const b = maskBounds(m, s.w, s.h);
      if (!b) return null;
      if (o.method === "object") {
        healObject(editor, s, m, b, o.resolve);
        return { x: 0, y: 0, w: 0, h: 0 };
      }
      const margin = 2;
      const bounds = { x: b.x - margin, y: b.y - margin, w: b.w + margin * 2, h: b.h + margin * 2 };
      const img: Img = { data: s.work, width: s.w, height: s.h };
      const off = o.method === "spot" ? bestHealOffset(img, m, bounds) : null;
      if (off) healPoisson(img, m, bounds, off);
      else healSoft(img, m, bounds);
      if (o.method === "spot" && !off) editor.notify("No matching texture nearby; used a soft fill.");
      return bounds;
    },
  });
}

export function liquifyTool(editor: Editor): Tool {
  const o = { method: "push" as LiquifyMethod };
  let session: { layerCanvas: HTMLCanvasElement; position: number; orig: Img; field: Field } | null = null;
  return dabTool(editor, {
    id: "liquify",
    label: "Liquify",
    key: "q",
    icon: icons.liquify,
    size: 80,
    strength: 50,
    spacing: 0.1,
    options: () => [
      choice(
        "Method",
        [["push", "Push"], ["grow", "Grow"], ["shrink", "Shrink"], ["twirl-right", "Twirl right"], ["twirl-left", "Twirl left"], ["restore", "Restore"]],
        () => o.method,
        (v) => (o.method = v),
      ),
    ],
    start(s) {
      const stale = !session || session.layerCanvas !== s.layer.canvas || session.position !== editor.history.position;
      if (stale) session = { layerCanvas: s.layer.canvas, position: -1, orig: { data: s.orig.slice(), width: s.w, height: s.h }, field: newField(s.w, s.h) };
      return true;
    },
    dab(s, x, y) {
      const f = session!.field;
      const mx = s.last ? x - s.last.x : 0;
      const my = s.last ? y - s.last.y : 0;
      if (o.method === "push" && !s.last) return { x: 0, y: 0, w: 0, h: 0 };
      const r = liquifyDab(f, o.method, x, y, s.radius, s.strength, mx, my);
      const before = s.sel ? regionCopy(s, r) : null;
      warpRegion(session!.orig, f, r, s.work);
      if (before && s.sel) {
        for (let yy = r.y; yy < r.y + r.h; yy++) {
          for (let xx = r.x; xx < r.x + r.w; xx++) {
            const i = yy * s.w + xx;
            const m = s.sel[i] / 255;
            for (let c = 0; c < 4; c++) s.work[i * 4 + c] = before.at(xx, yy, c) + (s.work[i * 4 + c] - before.at(xx, yy, c)) * m;
          }
        }
      }
      return r;
    },
    after() {
      if (session) session.position = editor.history.position;
    },
  });
}

