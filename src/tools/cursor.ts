import type { Editor } from "../editor";
import { toScreen } from "../view";

export function brushCursor(ctx: CanvasRenderingContext2D, editor: Editor, radius: number) {
  const p = editor.pointer;
  if (!p) return;
  const s = toScreen(editor.view, p.x, p.y);
  const r = radius * editor.view.zoom;
  if (r < 2) return;
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(0,0,0,0.7)";
  ctx.beginPath();
  ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = "rgba(255,255,255,0.8)";
  ctx.beginPath();
  ctx.arc(s.x, s.y, r + 1, 0, Math.PI * 2);
  ctx.stroke();
}
