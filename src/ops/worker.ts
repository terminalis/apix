import { blendThroughMask, cloneImg, type Img } from "./img";
import { opsById } from "./registry";

let source: Img | null = null;
let mask: Uint8Array | null = null;

self.onmessage = (e: MessageEvent) => {
  const m = e.data;
  if (m.type === "load") {
    source = m.img;
    mask = m.mask;
    return;
  }
  if (m.type === "mask") {
    mask = m.mask;
    return;
  }
  try {
    const op = opsById.get(m.id);
    if (!op) throw new Error(`Unknown operation ${m.id}`);
    if (!source) throw new Error("No image loaded");
    const out = op.run(cloneImg(source), m.params);
    if (mask) blendThroughMask(source, out, mask);
    (self as unknown as Worker).postMessage({ seq: m.seq, img: out }, [out.data.buffer]);
  } catch (err) {
    (self as unknown as Worker).postMessage({ seq: m.seq, error: err instanceof Error ? err.message : String(err) });
  }
};
