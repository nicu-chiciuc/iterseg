import { PALETTE } from "../model";

/** A point of a shape. In a rule, points 0 and 1 are the start and end of the segment it replaces. */
export type Node3 = { x: number; y: number; z: number; wobble: number };

/**
 * A directed segment between two nodes, drawn again with the rule it names. In 3D a rule can still
 * spin around the segment it replaces; `twist` turns it by that many degrees.
 */
export type Link3 = { from: number; to: number; rule: number; mirror: boolean; twist: number };

export type Rule3 = { color: string; hidden: boolean; nodes: Node3[]; links: Link3[] };

export type Shape3 = { nodes: Node3[]; links: Link3[] };

/**
 * How each drawn segment looks. A segment is the edge of a small frame that the rules move, turn
 * and scale; a box shows that frame: as long as the segment, `height` along its up direction and
 * `depth` across, both in lengths of the segment. A depth of 0 is a flat strip. `center` puts the
 * segment through the middle of the box; `corner` puts it on an edge, so a box of height and depth
 * 1 is the frame's whole cube, with the segment's start at one corner.
 */
export type Look = { kind: "line" | "box" | "surface"; roundness?: number; height: number; depth: number; place: "center" | "corner" };

export type Doc3 = {
  seed: number;
  look: Look;
  depth: number;
  /** The most segments a drawing has; depth stops early to stay under it. */
  budget: number;
  opacity: number;
  background: "dark" | "light";
  start: Shape3;
  rules: Rule3[];
};

export type Focus = "start" | number;

export const LINE = 0;
export const ANCHORS = 2;
export const MAX_DEPTH = 60;
export const MAX_WOBBLE = 2;
export const BUDGETS = [50_000, 200_000, 500_000, 1_000_000, 2_000_000] as const;
/** Boxes cost much more than lines to draw, so a drawing of boxes stops at this many. */
export const BOX_BUDGET = 300_000;
export const LINE_LOOK: Look = { kind: "line", height: 0.1, depth: 0.1, place: "center" };

export const BACKGROUNDS = { dark: "#0d0d0f", light: "#ffffff" } as const;

export { PALETTE };

export function ruleName(index: number): string {
  return index === LINE ? "Line" : String.fromCharCode(64 + index);
}

export const point = (x: number, y: number, z = 0, wobble = 0): Node3 => ({ x, y, z, wobble });

/** A rule's start and end: across from (0, 0, 0) to (1, 0, 0), or upward to (0, -1, 0). */
export function anchors(upright = false): Node3[] {
  return [point(0, 0), upright ? point(0, -1) : point(1, 0)];
}

export function newRule(doc: Doc3, upright = false): Rule3 {
  return {
    color: PALETTE[doc.rules.length % PALETTE.length],
    hidden: false,
    nodes: anchors(upright),
    links: [{ from: 0, to: 1, rule: LINE, mirror: false, twist: 0 }],
  };
}

export function span(nodes: Node3[]): number {
  return Math.hypot(nodes[1].x - nodes[0].x, nodes[1].y - nodes[0].y, nodes[1].z - nodes[0].z);
}

export function shapeOf(doc: Doc3, focus: Focus): Shape3 {
  return focus === "start" ? doc.start : doc.rules[focus];
}

export function withShape(doc: Doc3, focus: Focus, shape: Shape3): Doc3 {
  if (focus === "start") return { ...doc, start: shape };
  return { ...doc, rules: doc.rules.map((rule, i) => (i === focus ? { ...rule, ...shape } : rule)) };
}

export function removeNode(shape: Shape3, index: number): Shape3 {
  return {
    nodes: shape.nodes.filter((_, i) => i !== index),
    links: shape.links
      .filter((l) => l.from !== index && l.to !== index)
      .map((l) => ({ ...l, from: l.from > index ? l.from - 1 : l.from, to: l.to > index ? l.to - 1 : l.to })),
  };
}

export function removeRule(doc: Doc3, index: number): Doc3 {
  const relink = (links: Link3[]) =>
    links.map((l) => ({ ...l, rule: l.rule === index ? LINE : l.rule > index ? l.rule - 1 : l.rule }));
  return {
    ...doc,
    start: { ...doc.start, links: relink(doc.start.links) },
    rules: doc.rules.filter((_, i) => i !== index).map((r) => ({ ...r, links: relink(r.links) })),
  };
}
