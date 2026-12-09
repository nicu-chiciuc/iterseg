import type { FromWorker, RenderRequest, ToWorker } from "./messages";

export type RenderStatus = { busy: boolean; segments: number; ms: number; capped: boolean };

/** The main thread's side of the render worker, which owns the canvas. */
export class Renderer {
  private worker = new Worker(new URL("./render.worker.ts", import.meta.url), { type: "module" });
  private next = 1;
  private latest = 0;
  private exports = new Map<number, (blob: Blob) => void>();

  constructor(canvas: HTMLCanvasElement, onStatus: (status: RenderStatus) => void) {
    const offscreen = canvas.transferControlToOffscreen();
    this.send({ type: "init", canvas: offscreen }, [offscreen]);
    this.worker.onmessage = (event: MessageEvent<FromWorker>) => {
      const m = event.data;
      if (m.type === "exported") {
        this.exports.get(m.id)?.(m.blob);
        this.exports.delete(m.id);
      } else if (m.id === this.latest) {
        onStatus({ busy: m.type === "progress", segments: m.segments, ms: m.type === "done" ? m.ms : 0, capped: m.type === "done" && m.capped });
      }
    };
    this.worker.onerror = (event) => {
      console.error("Render worker failed:", event.message);
    };
  }

  private send(message: ToWorker, transfer: Transferable[] = []) {
    this.worker.postMessage(message, transfer);
  }

  render(request: Omit<RenderRequest, "id">) {
    this.latest = this.next++;
    this.send({ type: "render", id: this.latest, ...request });
  }

  /** The last finished picture, as a PNG. */
  exportPng(): Promise<Blob> {
    const id = this.next++;
    return new Promise((resolve) => {
      this.exports.set(id, resolve);
      this.send({ type: "export", id });
    });
  }

  dispose() {
    this.worker.terminate();
  }
}
