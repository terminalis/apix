import type { Rect } from "./geometry";

export const EDIT_SIZES = [
  { w: 1024, h: 1024 },
  { w: 1536, h: 1024 },
  { w: 1024, h: 1536 },
];

export const SUPER_SCALE_LIMIT = 25_000_000;

export function nearestEditSize(w: number, h: number) {
  const a = Math.log(w / h);
  return EDIT_SIZES.reduce((best, s) => (Math.abs(Math.log(s.w / s.h) - a) < Math.abs(Math.log(best.w / best.h) - a) ? s : best));
}

export function toAspect(r: Rect, size: { w: number; h: number }, width: number, height: number): Rect {
  const target = size.w / size.h;
  let w = r.w;
  let h = r.h;
  if (w / h < target) w = Math.round(h * target);
  else h = Math.round(w / target);
  const place = (start: number, len: number, oldLen: number, limit: number) => {
    let s = Math.round(start - (len - oldLen) / 2);
    if (len <= limit) s = Math.min(Math.max(0, s), limit - len);
    return s;
  };
  return { x: place(r.x, w, r.w, width), y: place(r.y, h, r.h, height), w, h };
}

export function fillContext(sel: Rect, width: number, height: number) {
  const gx = Math.round(sel.w / 2);
  const gy = Math.round(sel.h / 2);
  const x = Math.max(0, sel.x - gx);
  const y = Math.max(0, sel.y - gy);
  const grown = { x, y, w: Math.min(width, sel.x + sel.w + gx) - x, h: Math.min(height, sel.y + sel.h + gy) - y };
  const size = nearestEditSize(grown.w, grown.h);
  return { rect: toAspect(grown, size, width, height), size };
}

export function expandPlan(oldW: number, oldH: number, newW: number, newH: number) {
  const offset = { x: Math.round((newW - oldW) / 2), y: Math.round((newH - oldH) / 2) };
  const size = nearestEditSize(newW, newH);
  return { offset, size, rect: toAspect({ x: 0, y: 0, w: newW, h: newH }, size, newW, newH) };
}

export function smartLayout(oldW: number, oldH: number, newW: number, newH: number, method: "fill" | "fit") {
  const scale = (method === "fill" ? Math.max : Math.min)(newW / oldW, newH / oldH);
  return { scale, x: (newW - oldW * scale) / 2, y: (newH - oldH * scale) / 2 };
}

export function autoRotate(oldW: number, oldH: number, newW: number, newH: number) {
  const landscape = oldW >= oldH;
  return newW !== newH && landscape !== newW > newH ? { w: newH, h: newW } : { w: newW, h: newH };
}

export const superScaleAllowed = (w: number, h: number, factor: number) => w * factor * h * factor <= SUPER_SCALE_LIMIT;
