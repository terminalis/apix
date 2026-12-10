import type { Img } from "./img";
import type { Params } from "./types";

type Waiter = { resolve: (img: Img) => void; reject: (err: Error) => void };

export class OpRunner {
  private worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  private seq = 0;
  private waiting = new Map<number, Waiter>();

  constructor() {
    this.worker.onmessage = (e) => {
      const { seq, img, error } = e.data;
      const w = this.waiting.get(seq);
      this.waiting.delete(seq);
      if (error) w?.reject(new Error(error));
      else w?.resolve(img);
    };
    this.worker.onerror = (e) => {
      for (const w of this.waiting.values()) w.reject(new Error(e.message || "The image worker failed."));
      this.waiting.clear();
    };
  }

  load(img: Img, mask: Uint8Array | null) {
    this.worker.postMessage({ type: "load", img, mask }, mask ? [img.data.buffer, mask.buffer] : [img.data.buffer]);
  }

  setMask(mask: Uint8Array | null) {
    this.worker.postMessage({ type: "mask", mask }, mask ? [mask.buffer] : []);
  }

  run(id: string, params: Params): Promise<Img> {
    const seq = ++this.seq;
    return new Promise((resolve, reject) => {
      this.waiting.set(seq, { resolve, reject });
      this.worker.postMessage({ type: "run", seq, id, params });
    });
  }
}

export class PreviewSession {
  private version = 0;
  private doneVersion = -1;
  private params: Params = {};
  private running: Promise<void> | null = null;
  result: Img | null = null;

  constructor(
    private runner: OpRunner,
    private opId: string,
    private onResult: (img: Img) => void,
    private onError: (err: Error) => void,
  ) {}

  update(params: Params) {
    this.params = params;
    this.version++;
    if (!this.running) this.running = this.pump();
  }

  private async pump() {
    while (this.doneVersion !== this.version) {
      const v = this.version;
      try {
        this.result = await this.runner.run(this.opId, this.params);
        this.doneVersion = v;
        this.onResult(this.result);
      } catch (err) {
        this.onError(err as Error);
        break;
      }
    }
    this.running = null;
  }

  get pending() {
    return this.doneVersion !== this.version;
  }

  async settled(): Promise<Img | null> {
    while (this.running) await this.running;
    return this.doneVersion === this.version ? this.result : null;
  }
}
