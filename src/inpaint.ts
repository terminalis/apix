import type { Rect } from "./geometry";
import type { Img } from "./ops/img";

export type Resolve = "speed" | "balanced" | "high" | "ultra";

const SETTINGS: Record<Resolve, { radius: number; iterations: number }> = {
  speed: { radius: 2, iterations: 2 },
  balanced: { radius: 3, iterations: 4 },
  high: { radius: 3, iterations: 7 },
  ultra: { radius: 4, iterations: 10 },
};

interface Level {
  w: number;
  h: number;
  px: Float32Array;
  hole: Uint8Array;
}

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

function downsample(l: Level): Level {
  const w = Math.max(1, l.w >> 1);
  const h = Math.max(1, l.h >> 1);
  const px = new Float32Array(w * h * 4);
  const hole = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let n = 0;
      const acc = [0, 0, 0, 0];
      let anyHole = 0;
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const sx = Math.min(l.w - 1, x * 2 + dx);
          const sy = Math.min(l.h - 1, y * 2 + dy);
          const i = sy * l.w + sx;
          if (l.hole[i]) anyHole = 1;
          else {
            for (let c = 0; c < 4; c++) acc[c] += l.px[i * 4 + c];
            n++;
          }
        }
      }
      const o = y * w + x;
      hole[o] = anyHole;
      if (n) for (let c = 0; c < 4; c++) px[o * 4 + c] = acc[c] / n;
    }
  }
  return { w, h, px, hole };
}

function onionFill(l: Level) {
  const known = Uint8Array.from(l.hole, (v) => 1 - v);
  let remaining = l.hole.reduce((s, v) => s + v, 0);
  while (remaining > 0) {
    const next: number[] = [];
    for (let y = 0; y < l.h; y++) {
      for (let x = 0; x < l.w; x++) {
        const i = y * l.w + x;
        if (known[i]) continue;
        const acc = [0, 0, 0, 0];
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= l.w || yy >= l.h) continue;
            const j = yy * l.w + xx;
            if (!known[j]) continue;
            for (let c = 0; c < 4; c++) acc[c] += l.px[j * 4 + c];
            n++;
          }
        }
        if (n) {
          for (let c = 0; c < 4; c++) l.px[i * 4 + c] = acc[c] / n;
          next.push(i);
        }
      }
    }
    if (!next.length) break;
    for (const i of next) known[i] = 1;
    remaining -= next.length;
  }
}

function validSources(l: Level, r: number) {
  const valid = new Uint8Array(l.w * l.h);
  const list: number[] = [];
  for (let y = r; y < l.h - r; y++) {
    for (let x = r; x < l.w - r; x++) {
      let ok = 1;
      for (let dy = -r; dy <= r && ok; dy++) for (let dx = -r; dx <= r; dx++) if (l.hole[(y + dy) * l.w + x + dx]) { ok = 0; break; }
      if (ok) {
        valid[y * l.w + x] = 1;
        list.push(y * l.w + x);
      }
    }
  }
  return { valid, list };
}

function targetsOf(l: Level, r: number) {
  const t = new Uint8Array(l.w * l.h);
  for (let y = 0; y < l.h; y++) {
    for (let x = 0; x < l.w; x++) {
      if (!l.hole[y * l.w + x]) continue;
      for (let dy = -r; dy <= r; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= l.h) continue;
        for (let dx = -r; dx <= r; dx++) {
          const xx = x + dx;
          if (xx >= 0 && xx < l.w) t[yy * l.w + xx] = 1;
        }
      }
    }
  }
  return t;
}

function distance(l: Level, p: number, q: number, r: number, cutoff: number) {
  const { w, h, px } = l;
  const px0 = p % w;
  const py0 = (p - px0) / w;
  const qx0 = q % w;
  const qy0 = (q - qx0) / w;
  let d = 0;
  for (let dy = -r; dy <= r; dy++) {
    const py = py0 + dy;
    if (py < 0 || py >= h) continue;
    for (let dx = -r; dx <= r; dx++) {
      const pxx = px0 + dx;
      if (pxx < 0 || pxx >= w) continue;
      const a = (py * w + pxx) * 4;
      const b = ((qy0 + dy) * w + qx0 + dx) * 4;
      const e0 = px[a] - px[b];
      const e1 = px[a + 1] - px[b + 1];
      const e2 = px[a + 2] - px[b + 2];
      const e3 = px[a + 3] - px[b + 3];
      d += e0 * e0 + e1 * e1 + e2 * e2 + e3 * e3;
    }
    if (d >= cutoff) return d;
  }
  return d;
}

function patchMatch(l: Level, r: number, targets: Uint8Array, valid: Uint8Array, nnf: Int32Array, cost: Float64Array, iters: number, rand: () => number) {
  const { w, h } = l;
  const maxRadius = Math.max(w, h);
  for (let i = 0; i < w * h; i++) if (targets[i]) cost[i] = distance(l, i, nnf[i], r, Infinity);
  for (let it = 0; it < iters; it++) {
    const forward = it % 2 === 0;
    const step = forward ? 1 : -1;
    for (let k = 0; k < w * h; k++) {
      const p = forward ? k : w * h - 1 - k;
      if (!targets[p]) continue;
      const x = p % w;
      const y = (p - x) / w;
      const tryCandidate = (q: number) => {
        if (q < 0 || q >= w * h || !valid[q]) return;
        const d = distance(l, p, q, r, cost[p]);
        if (d < cost[p]) {
          cost[p] = d;
          nnf[p] = q;
        }
      };
      const nx = x - step;
      if (nx >= 0 && nx < w && targets[p - step]) {
        const q = nnf[p - step] + step;
        if ((q % w) - (nnf[p - step] % w) === step) tryCandidate(q);
      }
      const ny = y - step;
      if (ny >= 0 && ny < h && targets[p - step * w]) tryCandidate(nnf[p - step * w] + step * w);
      const bx = nnf[p] % w;
      const by = (nnf[p] - bx) / w;
      for (let rad = maxRadius; rad >= 1; rad >>= 1) {
        const qx = Math.round(bx + (rand() * 2 - 1) * rad);
        const qy = Math.round(by + (rand() * 2 - 1) * rad);
        if (qx >= 0 && qy >= 0 && qx < w && qy < h) tryCandidate(qy * w + qx);
      }
    }
  }
}

function vote(l: Level, r: number, targets: Uint8Array, nnf: Int32Array, cost: Float64Array) {
  const { w, h } = l;
  let total = 0;
  let n = 0;
  for (let i = 0; i < w * h; i++) {
    if (targets[i]) {
      total += cost[i];
      n++;
    }
  }
  const sigma = total / Math.max(1, n) + 1e-6;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!l.hole[i]) continue;
      const acc = [0, 0, 0, 0];
      let wsum = 0;
      for (let dy = -r; dy <= r; dy++) {
        const py = y - dy;
        if (py < 0 || py >= h) continue;
        for (let dx = -r; dx <= r; dx++) {
          const pxx = x - dx;
          if (pxx < 0 || pxx >= w) continue;
          const p = py * w + pxx;
          if (!targets[p]) continue;
          const q = nnf[p];
          const s = (q + dy * w + dx) * 4;
          const wt = Math.exp(-cost[p] / sigma);
          for (let c = 0; c < 4; c++) acc[c] += l.px[s + c] * wt;
          wsum += wt;
        }
      }
      if (wsum > 0) for (let c = 0; c < 4; c++) l.px[i * 4 + c] = acc[c] / wsum;
    }
  }
}

function randomValid(list: number[], rand: () => number) {
  return list[Math.floor(rand() * list.length)];
}

export function inpaint(img: Img, mask: Uint8Array, bounds: Rect, resolve: Resolve = "balanced", seed = 1) {
  const { radius: r, iterations } = SETTINGS[resolve];
  const x0 = Math.max(0, bounds.x);
  const y0 = Math.max(0, bounds.y);
  const x1 = Math.min(img.width, bounds.x + bounds.w);
  const y1 = Math.min(img.height, bounds.y + bounds.h);
  const w = x1 - x0;
  const h = y1 - y0;
  if (w <= 0 || h <= 0) return;
  const base: Level = { w, h, px: new Float32Array(w * h * 4), hole: new Uint8Array(w * h) };
  let holeCount = 0;
  let hx0 = w, hy0 = h, hx1 = 0, hy1 = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const s = (y + y0) * img.width + x + x0;
      const i = y * w + x;
      for (let c = 0; c < 4; c++) base.px[i * 4 + c] = img.data[s * 4 + c];
      if (mask[s]) {
        base.hole[i] = 1;
        holeCount++;
        hx0 = Math.min(hx0, x); hy0 = Math.min(hy0, y); hx1 = Math.max(hx1, x); hy1 = Math.max(hy1, y);
      }
    }
  }
  if (!holeCount) return;
  const levels = [base];
  const holeSize = Math.max(hx1 - hx0 + 1, hy1 - hy0 + 1);
  for (let s = holeSize; s > r * 4; s >>= 1) {
    const last = levels[levels.length - 1];
    if (Math.min(last.w, last.h) >> 1 < r * 6) break;
    levels.push(downsample(last));
  }
  const rand = rng(seed);
  let prev: { nnf: Int32Array; w: number; h: number } | null = null;
  for (let li = levels.length - 1; li >= 0; li--) {
    const l = levels[li];
    const { valid, list } = validSources(l, r);
    if (!list.length) {
      onionFill(l);
      prev = null;
      continue;
    }
    const targets = targetsOf(l, r);
    const nnf = new Int32Array(l.w * l.h);
    const cost = new Float64Array(l.w * l.h);
    for (let p = 0; p < l.w * l.h; p++) {
      if (!targets[p]) continue;
      let q = -1;
      if (prev) {
        const x = p % l.w;
        const y = (p - x) / l.w;
        const cx = Math.min(prev.w - 1, x >> 1);
        const cy = Math.min(prev.h - 1, y >> 1);
        const c = prev.nnf[cy * prev.w + cx];
        if (c >= 0) {
          const qx = (c % prev.w) * 2 + (x & 1);
          const qy = Math.floor(c / prev.w) * 2 + (y & 1);
          if (qx < l.w && qy < l.h && valid[qy * l.w + qx]) q = qy * l.w + qx;
        }
      }
      nnf[p] = q >= 0 ? q : randomValid(list, rand);
    }
    if (prev) {
      for (let p = 0; p < l.w * l.h; p++) if (targets[p]) cost[p] = distance(l, p, nnf[p], r, Infinity);
      vote(l, r, targets, nnf, cost);
    } else onionFill(l);
    for (let it = 0; it < iterations; it++) {
      patchMatch(l, r, targets, valid, nnf, cost, 2, rand);
      vote(l, r, targets, nnf, cost);
    }
    const kept = new Int32Array(l.w * l.h).fill(-1);
    for (let p = 0; p < l.w * l.h; p++) if (targets[p]) kept[p] = nnf[p];
    prev = { nnf: kept, w: l.w, h: l.h };
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!base.hole[i]) continue;
      const s = (y + y0) * img.width + x + x0;
      for (let c = 0; c < 4; c++) img.data[s * 4 + c] = base.px[i * 4 + c];
    }
  }
}

export function contextRect(hole: Rect, width: number, height: number, factor = 1.5, min = 48): Rect {
  const gx = Math.max(min, Math.round(hole.w * factor));
  const gy = Math.max(min, Math.round(hole.h * factor));
  const x = Math.max(0, hole.x - gx);
  const y = Math.max(0, hole.y - gy);
  return { x, y, w: Math.min(width, hole.x + hole.w + gx) - x, h: Math.min(height, hole.y + hole.h + gy) - y };
}

export function inpaintAsync(img: Img, mask: Uint8Array, bounds: Rect, resolve: Resolve): Promise<Img> {
  const worker = new Worker(new URL("./inpaintWorker.ts", import.meta.url), { type: "module" });
  return new Promise<Img>((done, fail) => {
    worker.onmessage = (e) => (e.data.error ? fail(new Error(e.data.error)) : done(e.data.img));
    worker.onerror = (e) => fail(new Error(e.message || "The fill failed."));
    worker.postMessage({ img, mask, bounds, resolve }, [img.data.buffer, mask.buffer]);
  }).finally(() => worker.terminate());
}
