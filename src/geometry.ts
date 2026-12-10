export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function normRect(x0: number, y0: number, x1: number, y1: number): Rect {
  const x = Math.round(Math.min(x0, x1));
  const y = Math.round(Math.min(y0, y1));
  return { x, y, w: Math.round(Math.max(x0, x1)) - x, h: Math.round(Math.max(y0, y1)) - y };
}

export function fitAspect(w: number, h: number, ratio: number): Rect {
  const rw = Math.max(1, Math.round(Math.min(w, h * ratio)));
  const rh = Math.max(1, Math.round(Math.min(h, w / ratio)));
  return { x: Math.round((w - rw) / 2), y: Math.round((h - rh) / 2), w: rw, h: rh };
}

export function aspectFrom(ax: number, ay: number, x: number, y: number, ratio: number): Rect {
  let w = Math.abs(x - ax);
  let h = Math.abs(y - ay);
  if (w / ratio >= h) h = w / ratio;
  else w = h * ratio;
  return normRect(ax, ay, x < ax ? ax - w : ax + w, y < ay ? ay - h : ay + h);
}

export function intersect(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const w = Math.min(a.x + a.w, b.x + b.w) - x;
  const h = Math.min(a.y + a.h, b.y + b.h) - y;
  return w > 0 && h > 0 ? { x, y, w, h } : null;
}

export function unionPoint(r: Rect | null, px: number, py: number, radius: number): Rect {
  const x0 = Math.floor(px - radius);
  const y0 = Math.floor(py - radius);
  const x1 = Math.ceil(px + radius);
  const y1 = Math.ceil(py + radius);
  if (!r) return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  const x = Math.min(r.x, x0);
  const y = Math.min(r.y, y0);
  return { x, y, w: Math.max(r.x + r.w, x1) - x, h: Math.max(r.y + r.h, y1) - y };
}
