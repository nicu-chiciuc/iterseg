import { extent } from "./engine";
import { BOX_BUDGET, type Doc3, type Focus } from "./model";

export const SURFACE_BUDGET = 120_000;

/** How many segments a drawing may have: boxes cost more to draw than lines. */
export const budgetOf = (doc: Doc3) =>
  doc.look.kind === "surface"
    ? Math.min(doc.budget, SURFACE_BUDGET)
    : doc.look.kind === "box"
      ? Math.min(doc.budget, BOX_BUDGET)
      : doc.budget;

/**
 * Boxes as small as a pixel cannot be seen, so in a drawing of boxes a segment shorter than this
 * part of the whole is drawn, not replaced. Lines stay visible however short, so they go on.
 */
export const BOX_SMALLEST = 1 / 160;
export const smallestOf = (doc: Doc3, focus: Focus) =>
  doc.look.kind !== "line" ? extent(doc, focus) * BOX_SMALLEST : 0;

/** And a box is never thinner than this part of the whole, so a fine curve reads as a wire. */
export const BOX_THINNEST = 1 / 300;
