import type { Camera, Doc, Focus } from "./model";

export type RenderRequest = {
  id: number;
  doc: Doc;
  focus: Focus;
  camera: Camera;
  width: number;
  height: number;
  pixelRatio: number;
  /** A coarser drawing, for while a point is dragged. */
  draft: boolean;
};

export type ToWorker =
  | { type: "init"; canvas: OffscreenCanvas }
  | ({ type: "render" } & RenderRequest)
  | { type: "export"; id: number };

export type FromWorker =
  | { type: "progress"; id: number; segments: number }
  | { type: "done"; id: number; segments: number; ms: number; capped: boolean }
  | { type: "exported"; id: number; blob: Blob };
