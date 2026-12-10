import { changeFrame, changeSelection, compound } from "../commands";
import { croppedFrame, frameOf } from "../doc";
import type { Editor } from "../editor";
import { aspectFrom, fitAspect, normRect, type Rect } from "../geometry";
import { transformDoc } from "../image";
import { button, el, segmented } from "../ui/controls";
import { icons } from "../ui/icons";
import { toScreen } from "../view";
import type { Tool, ToolEvent } from "./tool";

type Constraint = "free" | "ratio" | "size";

const RATIOS: [string, string][] = [
  ["1:1", "1:1 (Square)"], ["4:3", "4:3 (Monitor)"], ["14:9", "14:9"], ["16:9", "16:9 (Widescreen)"], ["16:10", "16:10"],
  ["2:1", "2:1"], ["3:1", "3:1 (Panorama)"], ["4:1", "4:1"], ["3:2", "3:2 (35mm film)"], ["5:4", "5:4"], ["7:5", "7:5"],
  ["19:10", "19:10"], ["21:9", "21:9 (Cinemascope)"], ["32:9", "32:9 (Super ultra wide)"],
];

const SIZES: [string, string][] = [
  ["180:180", "Facebook profile"], ["851:315", "Facebook cover"], ["1200:900", "Facebook post"], ["1280:720", "Facebook ad"],
  ["180:180", "Instagram profile"], ["1080:1080", "Instagram post"], ["1080:1920", "Instagram story"],
  ["150:150", "Twitter profile"], ["1500:500", "Twitter header"], ["1024:512", "Twitter image"], ["1200:628", "Twitter card"], ["1200:675", "Twitter ad"],
  ["800:800", "YouTube profile"], ["2560:1440", "YouTube channel art"], ["1280:720", "YouTube thumb"],
  ["1024:768", "Web mini 1024×768"], ["1280:800", "Web small 1280×800"], ["1366:768", "Web common 1366×768"], ["1440:900", "Web medium 1440×900"],
  ["1920:1080", "Full HD 1920×1080"], ["3840:2160", "Ultra HD 3840×2160"],
  ["2480:3508", "Paper A4"], ["1748:2480", "Paper A5"], ["1280:1748", "Paper A6"], ["2400:3300", "Paper letter"],
];

type Mode = "new" | "move" | "n" | "s" | "e" | "w" | "nw" | "ne" | "sw" | "se";

const HANDLE = 7;
const CURSORS: Record<Mode, string> = {
  new: "crosshair",
  move: "move",
  n: "ns-resize",
  s: "ns-resize",
  e: "ew-resize",
  w: "ew-resize",
  nw: "nwse-resize",
  se: "nwse-resize",
  ne: "nesw-resize",
  sw: "nesw-resize",
};

export function cropTool(editor: Editor): Tool {
  let rect: Rect | null = null;
  let drag: { mode: Mode; start: Rect; origin: ToolEvent } | null = null;
  let constraint: Constraint = "free";
  let cw = 1;
  let ch = 1;
  let fields: { width: HTMLInputElement; height: HTMLInputElement } | null = null;

  const ratio = () => cw / ch;
  const current = (): Rect | null => rect ?? (editor.doc ? { x: 0, y: 0, w: editor.doc.width, h: editor.doc.height } : null);

  function hit(e: ToolEvent): Mode {
    const r = current();
    if (!r) return "new";
    const a = toScreen(editor.view, r.x, r.y);
    const b = toScreen(editor.view, r.x + r.w, r.y + r.h);
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const handles: [Mode, number, number][] = [
      ["nw", a.x, a.y], ["n", mx, a.y], ["ne", b.x, a.y], ["e", b.x, my],
      ["se", b.x, b.y], ["s", mx, b.y], ["sw", a.x, b.y], ["w", a.x, my],
    ];
    for (const [mode, hx, hy] of handles) {
      if (Math.abs(e.sx - hx) <= HANDLE && Math.abs(e.sy - hy) <= HANDLE) return mode;
    }
    if (e.sx > a.x && e.sx < b.x && e.sy > a.y && e.sy < b.y) return "move";
    return "new";
  }

  function reset() {
    const doc = editor.doc;
    drag = null;
    rect = doc && constraint !== "free" ? fitAspect(doc.width, doc.height, ratio()) : null;
    editor.requestRender();
  }

  function resize(w: number, h: number) {
    const r = current();
    if (!r) return;
    if (constraint !== "free") {
      if (w !== r.w) h = w / ratio();
      else w = h * ratio();
    }
    rect = { x: r.x, y: r.y, w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) };
    editor.requestRender();
  }

  function apply() {
    const doc = editor.doc;
    const r = current();
    if (!doc || !r) return;
    const unchanged = r.x === 0 && r.y === 0 && r.w === doc.width && r.h === doc.height;
    if (constraint === "size" && r.w >= 1 && r.h >= 1 && (!unchanged || r.w !== cw || r.h !== ch)) {
      const sx = cw / r.w;
      const sy = ch / r.h;
      transformDoc(editor, "Crop", cw, ch, sx, sy, -r.x * sx, -r.y * sy);
    } else if (!unchanged && r.w >= 1 && r.h >= 1) {
      const frame = changeFrame("Crop", doc, frameOf(doc), croppedFrame(doc, r));
      editor.exec(doc.selection ? compound("Crop", [changeSelection("Crop", doc, doc.selection, null), frame]) : frame);
    }
    reset();
  }

  return {
    id: "crop",
    label: "Crop",
    key: "c",
    icon: icons.crop,
    cursor: "crosshair",
    cursorAt: (e) => CURSORS[drag?.mode ?? hit(e)],
    activate: reset,
    deactivate: reset,

    down(e) {
      const start = current();
      if (start) drag = { mode: hit(e), start, origin: e };
    },

    move(e) {
      if (!drag) return;
      const { mode, start, origin } = drag;
      const dx = e.x - origin.x;
      const dy = e.y - origin.y;
      const fixed = constraint !== "free";
      if (mode === "new") {
        rect = fixed ? aspectFrom(origin.x, origin.y, e.x, e.y, ratio()) : normRect(origin.x, origin.y, e.x, e.y);
      } else if (mode === "move") {
        rect = { ...start, x: Math.round(start.x + dx), y: Math.round(start.y + dy) };
      } else if (fixed && mode.length === 2) {
        const ax = mode.includes("w") ? start.x + start.w : start.x;
        const ay = mode.includes("n") ? start.y + start.h : start.y;
        const bx = mode.includes("w") ? start.x : start.x + start.w;
        const by = mode.includes("n") ? start.y : start.y + start.h;
        rect = aspectFrom(ax, ay, bx + dx, by + dy, ratio());
      } else if (fixed) {
        const cx = start.x + start.w / 2;
        const cy = start.y + start.h / 2;
        if (mode === "n" || mode === "s") {
          const t = mode === "n" ? start.y + dy : start.y;
          const b = mode === "s" ? start.y + start.h + dy : start.y + start.h;
          const h = Math.abs(b - t);
          rect = normRect(cx - (h * ratio()) / 2, t, cx + (h * ratio()) / 2, b);
        } else {
          const l = mode === "w" ? start.x + dx : start.x;
          const r = mode === "e" ? start.x + start.w + dx : start.x + start.w;
          const w = Math.abs(r - l);
          rect = normRect(l, cy - w / ratio() / 2, r, cy + w / ratio() / 2);
        }
      } else {
        let l = start.x, t = start.y, r = start.x + start.w, b = start.y + start.h;
        if (mode.includes("w")) l += dx;
        if (mode.includes("e")) r += dx;
        if (mode.includes("n")) t += dy;
        if (mode.includes("s")) b += dy;
        rect = normRect(l, t, r, b);
      }
      editor.requestRender();
    },

    up() {
      drag = null;
      if (rect && (rect.w < 1 || rect.h < 1)) {
        if (constraint === "free") rect = null;
        else reset();
      }
      editor.requestRender();
    },

    keydown(e) {
      if (e.key === "Enter") apply();
      else if (e.key === "Escape") reset();
      else return false;
      return true;
    },

    overlay(ctx) {
      const r = current();
      if (!r) return;
      if (fields && document.activeElement !== fields.width && document.activeElement !== fields.height) {
        fields.width.value = String(r.w);
        fields.height.value = String(r.h);
      }
      const a = toScreen(editor.view, r.x, r.y);
      const b = toScreen(editor.view, r.x + r.w, r.y + r.h);
      const w = b.x - a.x;
      const h = b.y - a.y;
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      ctx.beginPath();
      ctx.rect(0, 0, editor.viewport.w, editor.viewport.h);
      ctx.rect(a.x, a.y, w, h);
      ctx.fill("evenodd");
      ctx.strokeStyle = "rgba(255,255,255,0.35)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const f of [1 / 3, 2 / 3]) {
        ctx.moveTo(a.x + w * f, a.y);
        ctx.lineTo(a.x + w * f, b.y);
        ctx.moveTo(a.x, a.y + h * f);
        ctx.lineTo(b.x, a.y + h * f);
      }
      ctx.stroke();
      ctx.strokeStyle = "#fff";
      ctx.strokeRect(a.x + 0.5, a.y + 0.5, w - 1, h - 1);
      ctx.fillStyle = "#fff";
      ctx.strokeStyle = "rgba(0,0,0,0.6)";
      for (const [hx, hy] of [[a.x, a.y], [(a.x + b.x) / 2, a.y], [b.x, a.y], [b.x, (a.y + b.y) / 2], [b.x, b.y], [(a.x + b.x) / 2, b.y], [a.x, b.y], [a.x, (a.y + b.y) / 2]]) {
        ctx.fillRect(hx - 4, hy - 4, 8, 8);
        ctx.strokeRect(hx - 4.5, hy - 4.5, 9, 9);
      }
    },

    optionsKey: () => constraint,

    options() {
      const num = (value: number, set: (v: number) => void) => {
        const input = el("input", { type: "number", class: "num", min: "1", max: "65535", value: String(value) });
        input.addEventListener("change", () => {
          const v = Math.round(Number(input.value));
          if (v >= 1) set(v);
          input.blur();
        });
        return input;
      };
      const field = (label: string, input: HTMLElement) => el("label", { class: "field" }, label, input);
      const r = current();
      const width = num(r?.w ?? 1, (v) => resize(v, current()?.h ?? v));
      const height = num(r?.h ?? 1, (v) => resize(current()?.w ?? v, v));
      fields = { width, height };

      const choose = (c: Constraint) => {
        const doc = editor.doc;
        constraint = c;
        if (c === "ratio") [cw, ch] = [1, 1];
        if (c === "size" && doc) [cw, ch] = [doc.width, doc.height];
        reset();
        editor.changed();
      };
      const parts: HTMLElement[] = [field("Width", width), field("Height", height), el("span", { class: "field" }, "Constraint", segmented([["free", "Free"], ["ratio", "Ratio"], ["size", "Size"]], () => constraint, choose))];

      if (constraint !== "free") {
        const setW = num(cw, (v) => {
          cw = v;
          preset.value = "";
          reset();
        });
        const setH = num(ch, (v) => {
          ch = v;
          preset.value = "";
          reset();
        });
        const presets: [string, string][] = constraint === "ratio" ? [["original", "Original"], ...RATIOS] : SIZES;
        const preset = el("select", {}, el("option", { value: "" }, "None"), ...presets.map(([value, text]) => el("option", { value }, text)));
        preset.addEventListener("change", () => {
          const doc = editor.doc;
          preset.blur();
          if (!preset.value || !doc) return;
          [cw, ch] = preset.value === "original" ? [doc.width, doc.height] : preset.value.split(":").map(Number);
          setW.value = String(cw);
          setH.value = String(ch);
          reset();
        });
        parts.push(field("W", setW), field("H", setH), field("Preset", preset));
      }
      return el("div", { class: "options" }, ...parts, button("Reset", reset), button("Apply", apply, "primary"));
    },
  };
}
