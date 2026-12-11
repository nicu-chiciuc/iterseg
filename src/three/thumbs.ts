import { build, extent } from "./engine";
import { BACKGROUNDS, type Doc3, type Focus } from "./model";
import { BOX_THINNEST, budgetOf, smallestOf } from "./sizes";
import { thumbRenderer } from "./viewport";

/** A small picture of what a focus draws, from the same side as a new view, with a cap on the work. */
export function drawThumb3(canvas: HTMLCanvasElement, doc: Doc3, focus: Focus) {
  const ratio = window.devicePixelRatio || 1;
  const width = Math.round((canvas.clientWidth || 72) * ratio);
  const height = Math.round((canvas.clientHeight || 48) * ratio);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const built = build(doc, focus, Math.min(budgetOf(doc), doc.look.kind !== "line" ? 6_000 : 12_000), smallestOf(doc, focus) * 2);
  thumbRenderer().draw(canvas, built, doc.rules.map((r) => r.color), doc.look, extent(doc, focus) * BOX_THINNEST * 2, BACKGROUNDS[doc.background]);
}
