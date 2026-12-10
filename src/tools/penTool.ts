import type { Editor } from "../editor";
import { hexToRgb, mulberry32 } from "../ops/img";
import { slider } from "../ui/controls";
import { icons } from "../ui/icons";
import { choice } from "./select";
import { roundStroke, strokeTool, type Point } from "./paint";
import type { Tool } from "./tool";

export type PenVariant = "plain" | "neon" | "sketchy" | "parallel" | "trail" | "shaded" | "furry" | "crayon" | "ink";

const VARIANTS: [PenVariant, string][] = [
  ["plain", "Plain"], ["neon", "Neon"], ["sketchy", "Sketchy"], ["parallel", "Parallel"], ["trail", "Trail"],
  ["shaded", "Shaded"], ["furry", "Furry"], ["crayon", "Crayon"], ["ink", "Ink"],
];

export function penTool(editor: Editor): Tool {
  const o = { variant: "sketchy" as PenVariant, amount: 30 };
  let path: Point[] = [];
  let width = 0;
  let rnd = mulberry32(1);

  const rgba = (a: number) => {
    const [r, g, b] = hexToRgb(editor.primary);
    return `rgba(${r},${g},${b},${a})`;
  };

  const line = (ctx: CanvasRenderingContext2D, a: Point, b: Point, w: number, style: string) => {
    ctx.lineWidth = w;
    ctx.strokeStyle = style;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  };

  const near = (p: Point, reach: number) =>
    path.slice(-300, -1).flatMap((q) => {
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      return d > 0 && d < reach ? [{ q, d }] : [];
    });

  function segment(ctx: CanvasRenderingContext2D, from: Point, to: Point, size: number): number {
    path.push(to);
    const amount = o.amount / 100;
    const reach = 20 + amount * 100;
    switch (o.variant) {
      case "plain":
        return roundStroke.segment(ctx, from, to, size);
      case "neon": {
        ctx.save();
        ctx.shadowColor = editor.primary;
        ctx.shadowBlur = size * 2 + amount * 30;
        line(ctx, from, to, size, rgba(1));
        ctx.shadowBlur = 0;
        line(ctx, from, to, Math.max(1, size * 0.35), "rgba(255,255,255,0.9)");
        ctx.restore();
        return size * 3 + amount * 60;
      }
      case "sketchy": {
        line(ctx, from, to, size, rgba(1));
        for (const { q } of near(to, reach)) {
          const dx = q.x - to.x, dy = q.y - to.y;
          line(ctx, { x: to.x + dx * 0.3, y: to.y + dy * 0.3 }, { x: q.x - dx * 0.3, y: q.y - dy * 0.3 }, Math.max(0.5, size / 3), rgba(0.08 + amount * 0.1));
        }
        return reach;
      }
      case "shaded": {
        for (const { q, d } of near(to, reach)) line(ctx, to, q, Math.max(0.5, size / 3), rgba((1 - d / reach) * (0.06 + amount * 0.12)));
        return reach;
      }
      case "furry": {
        line(ctx, from, to, size, rgba(1));
        for (const { q } of near(to, reach)) {
          const dx = q.x - to.x, dy = q.y - to.y;
          line(ctx, { x: to.x + dx * 0.5, y: to.y + dy * 0.5 }, { x: to.x - dx * 0.5, y: to.y - dy * 0.5 }, Math.max(0.5, size / 4), rgba(0.06 + amount * 0.1));
        }
        return reach;
      }
      case "parallel": {
        const strands = 2 + Math.round(amount * 8);
        const spacing = size * 1.6;
        for (let k = 0; k < strands; k++) {
          const off = (k - (strands - 1) / 2) * spacing;
          const nx = -0.7071 * off, ny = 0.7071 * off;
          line(ctx, { x: from.x + nx, y: from.y + ny }, { x: to.x + nx, y: to.y + ny }, size, rgba(1));
        }
        return (strands * spacing) / 2 + size;
      }
      case "trail": {
        const echoes = 2 + Math.round(amount * 10);
        const dx = to.x - from.x, dy = to.y - from.y;
        const len = Math.hypot(dx, dy) || 1;
        for (let k = echoes; k >= 0; k--) {
          const back = k * size * 1.5;
          const ox = (-dx / len) * back, oy = (-dy / len) * back;
          line(ctx, { x: from.x + ox, y: from.y + oy }, { x: to.x + ox, y: to.y + oy }, size, rgba(k ? (1 - k / (echoes + 1)) * 0.5 : 1));
        }
        return echoes * size * 1.5 + size;
      }
      case "crayon": {
        const dist = Math.hypot(to.x - from.x, to.y - from.y);
        const steps = Math.max(1, Math.ceil(dist));
        const grains = 3 + Math.round(amount * 20);
        ctx.fillStyle = rgba(0.5);
        for (let k = 0; k <= steps; k++) {
          const cx = from.x + ((to.x - from.x) * k) / steps, cy = from.y + ((to.y - from.y) * k) / steps;
          for (let g = 0; g < grains; g++) {
            const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * size;
            ctx.fillRect(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 1, 1);
          }
        }
        return size + 1;
      }
      case "ink": {
        const speed = Math.hypot(to.x - from.x, to.y - from.y);
        const target = size * Math.min(3, Math.max(0.3, 2.5 - speed / (10 + amount * 40)));
        width = width ? width * 0.7 + target * 0.3 : target;
        line(ctx, from, to, width, rgba(1));
        return size * 3;
      }
    }
  }

  return strokeTool(editor, {
    id: "pen",
    label: "Pen",
    key: "p",
    icon: icons.pen,
    size: 3,
    op: "source-over",
    maskColor: () => editor.primary,
    options: () => [
      choice("Variant", VARIANTS, () => o.variant, (v) => (o.variant = v)),
      slider("Amount", 1, 100, () => o.amount, (v) => (o.amount = v), "%").el,
    ],
    begin(ctx, p, size) {
      path = [p];
      width = 0;
      rnd = mulberry32(7);
      return o.variant === "plain" || o.variant === "ink" ? roundStroke.begin(ctx, p, size) : size;
    },
    segment,
  });
}

