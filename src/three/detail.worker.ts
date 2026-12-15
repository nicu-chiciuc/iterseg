import type { DetailView } from "./detail";
import { build, type Built } from "./engine";
import type { Doc3, Focus } from "./model";

export type Request = { doc: Doc3; focus: Focus; budget: number; view: DetailView; id: number };
export type Drawing = { result: Built; ms: number; id: number };

self.onmessage = ({ data }: MessageEvent<Request>) => {
  const { doc, focus, budget, view, id } = data;
  const started = performance.now();
  const result = build(doc, focus, budget, 0, view);
  const message: Drawing = { result, ms: performance.now() - started, id };
  self.postMessage(message, {
    transfer: [result.positions.buffer, result.ups.buffer, result.flips.buffer, result.rules.buffer],
  });
};
