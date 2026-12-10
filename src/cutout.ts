export function startMask(existing: Uint8Array | null, size: number, keep: boolean) {
  return existing ? existing.slice() : new Uint8Array(size).fill(keep ? 0 : 255);
}

export function paintCoverage(base: Uint8Array, coverage: Uint8Array, opacity: number, keep: boolean, out = base.slice()) {
  const v = keep ? 255 : 0;
  for (let i = 0; i < out.length; i++) {
    const a = (coverage[i] / 255) * opacity;
    if (a) out[i] = Math.round(base[i] * (1 - a) + v * a);
  }
  return out;
}

export function gradientRamp(w: number, h: number, x0: number, y0: number, x1: number, y1: number, radial: boolean, keep: boolean) {
  const out = new Float32Array(w * h);
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len2 = dx * dx + dy * dy || 1;
  const len = Math.sqrt(len2);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x + 0.5 - x0;
      const py = y + 0.5 - y0;
      const t = radial ? Math.hypot(px, py) / len : (px * dx + py * dy) / len2;
      const c = Math.min(1, Math.max(0, t));
      out[y * w + x] = keep ? 1 - c : c;
    }
  }
  return out;
}

export function applyRamp(base: Uint8Array, ramp: Float32Array) {
  return Uint8Array.from(base, (m, i) => Math.round(m * ramp[i]));
}
