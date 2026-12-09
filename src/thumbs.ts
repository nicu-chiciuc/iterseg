import { CanvasPainter, Expansion, fit, measure } from "./engine";
import type { Doc, Focus } from "./model";

/** Draws a small picture of what a focus draws, on the main thread, with a cap on the work. */
export function drawThumb(canvas: HTMLCanvasElement, doc: Doc, focus: Focus) {
  const ratio = window.devicePixelRatio || 1;
  const cssWidth = canvas.clientWidth || 72;
  const cssHeight = canvas.clientHeight || 48;
  const width = Math.round(cssWidth * ratio);
  const height = Math.round(cssHeight * ratio);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const shown = { ...doc, depth: Math.min(doc.depth, 8), opacity: Math.max(doc.opacity, 0.9) };
  const painter = new CanvasPainter(ctx, shown, ratio);
  painter.clear(width, height);
  const box = measure(shown, focus, 8_000);
  if (!box) return;
  const camera = fit(box, { width: cssWidth, height: cssHeight }, { x: 0, y: 0, width: cssWidth, height: cssHeight });
  const expansion = new Expansion(shown, focus, {
    width,
    height,
    camera: { ...camera, scale: camera.scale * ratio },
    detail: 1.5 * ratio,
    cull: true,
  });
  expansion.step(25_000, painter.sink);
  painter.flush();
}
