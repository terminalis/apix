export interface View {
  zoom: number;
  panX: number;
  panY: number;
}

export const MIN_ZOOM = 0.01;
export const MAX_ZOOM = 64;
const PRESETS = [0.01, 0.02, 0.03, 0.05, 0.0625, 0.0833, 0.125, 0.1667, 0.25, 0.3333, 0.5, 0.6667, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64];

export function toDoc(v: View, sx: number, sy: number) {
  return { x: (sx - v.panX) / v.zoom, y: (sy - v.panY) / v.zoom };
}

export function toScreen(v: View, x: number, y: number) {
  return { x: x * v.zoom + v.panX, y: y * v.zoom + v.panY };
}

export function zoomAt(v: View, zoom: number, sx: number, sy: number): View {
  const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
  const d = toDoc(v, sx, sy);
  return { zoom: z, panX: sx - d.x * z, panY: sy - d.y * z };
}

export function fit(docW: number, docH: number, vw: number, vh: number, margin: number, upscale = false): View {
  let zoom = Math.min((vw - 2 * margin) / docW, (vh - 2 * margin) / docH);
  if (!upscale) zoom = Math.min(zoom, 1);
  zoom = Math.max(MIN_ZOOM, zoom);
  return { zoom, panX: Math.round((vw - docW * zoom) / 2), panY: Math.round((vh - docH * zoom) / 2) };
}

export function cover(docW: number, docH: number, vw: number, vh: number): View {
  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.max(vw / docW, vh / docH)));
  return { zoom, panX: Math.round((vw - docW * zoom) / 2), panY: Math.round((vh - docH * zoom) / 2) };
}

export function nextZoom(zoom: number, dir: 1 | -1) {
  if (dir > 0) return PRESETS.find((p) => p > zoom + 1e-9) ?? MAX_ZOOM;
  return [...PRESETS].reverse().find((p) => p < zoom - 1e-9) ?? MIN_ZOOM;
}
