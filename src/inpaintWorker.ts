import { inpaint } from "./inpaint";

self.onmessage = (e: MessageEvent) => {
  const { img, mask, bounds, resolve } = e.data;
  try {
    inpaint(img, mask, bounds, resolve);
    (self as unknown as Worker).postMessage({ img }, [img.data.buffer]);
  } catch (err) {
    (self as unknown as Worker).postMessage({ error: err instanceof Error ? err.message : String(err) });
  }
};
