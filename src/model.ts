/** A point of a shape. In a rule, points 0 and 1 are the start and end of the segment it replaces. */
export type Node = { x: number; y: number; wobble: number };

/** A directed segment between two nodes, drawn again with the rule it names. */
export type Link = { from: number; to: number; rule: number; mirror: boolean };

/** Rule 0 is the plain line: it is drawn as it is. Every other rule replaces a segment with its own links. */
export type Rule = { color: string; hidden: boolean; nodes: Node[]; links: Link[] };

export type Shape = { nodes: Node[]; links: Link[] };

export type Doc = {
  seed: number;
  depth: number;
  /** Segments shorter than this, in CSS pixels, are drawn instead of replaced. */
  detail: number;
  opacity: number;
  width: "thin" | "scaled";
  background: "dark" | "light";
  start: Shape;
  rules: Rule[];
};

/** What the canvas shows: the start shape, or one rule applied to the segment between its own ends. */
export type Focus = "start" | number;

export type Camera = { x: number; y: number; scale: number };

export const LINE = 0;
/** The farthest a point can wobble, in lengths of the rule's segment, from its start to its end. */
export const MAX_WOBBLE = 2;
export const MAX_DEPTH = 200;
export const ANCHORS = 2;

export const BACKGROUNDS = { dark: "#0d0d0f", light: "#ffffff" } as const;

/** The 2014 version's colours: brown is the plain line, then green, blue, red, and so on. */
export const PALETTE = ["#a52a2a", "#008000", "#0000ff", "#ff0000", "#d4a800", "#808080", "#ff00ff", "#00a0a0"];

export function ruleName(index: number): string {
  return index === LINE ? "Line" : String.fromCharCode(64 + index);
}

/** A rule's start and end: across from (0, 0) to (1, 0), or upward from (0, 0) to (0, -1). */
export function anchors(upright = false): Node[] {
  return [
    { x: 0, y: 0, wobble: 0 },
    upright ? { x: 0, y: -1, wobble: 0 } : { x: 1, y: 0, wobble: 0 },
  ];
}

export function newRule(doc: Doc, upright = false): Rule {
  return {
    color: PALETTE[doc.rules.length % PALETTE.length],
    hidden: false,
    nodes: anchors(upright),
    links: [{ from: 0, to: 1, rule: LINE, mirror: false }],
  };
}

/** How far apart a rule's start and end are. */
export function span(nodes: Node[]): number {
  return Math.hypot(nodes[1].x - nodes[0].x, nodes[1].y - nodes[0].y);
}

/**
 * A rule's points moved, turned and scaled so its start is at (0, 0) and its end at (1, 0), the
 * form the drawing uses. Wobble scales with them.
 */
export function unitNodes(nodes: Node[]): Node[] {
  const [a, b] = nodes;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = dx * dx + dy * dy;
  // Ends on one spot have no direction; the editor never lets them meet.
  if (d === 0) return nodes;
  const length = Math.sqrt(d);
  return nodes.map((n) => {
    const x = n.x - a.x;
    const y = n.y - a.y;
    return { x: (x * dx + y * dy) / d, y: (y * dx - x * dy) / d, wobble: n.wobble / length };
  });
}

export function shapeOf(doc: Doc, focus: Focus): Shape {
  return focus === "start" ? doc.start : doc.rules[focus];
}

export function withShape(doc: Doc, focus: Focus, shape: Shape): Doc {
  if (focus === "start") return { ...doc, start: shape };
  return { ...doc, rules: doc.rules.map((rule, i) => (i === focus ? { ...rule, ...shape } : rule)) };
}

/** Removes a node and every link that touches it. */
export function removeNode(shape: Shape, index: number): Shape {
  return {
    nodes: shape.nodes.filter((_, i) => i !== index),
    links: shape.links
      .filter((l) => l.from !== index && l.to !== index)
      .map((l) => ({ ...l, from: l.from > index ? l.from - 1 : l.from, to: l.to > index ? l.to - 1 : l.to })),
  };
}

/** Removes a rule; links that used it become plain lines. */
export function removeRule(doc: Doc, index: number): Doc {
  const relink = (links: Link[]) =>
    links.map((l) => ({ ...l, rule: l.rule === index ? LINE : l.rule > index ? l.rule - 1 : l.rule }));
  return {
    ...doc,
    start: { ...doc.start, links: relink(doc.start.links) },
    rules: doc.rules.filter((_, i) => i !== index).map((r) => ({ ...r, links: relink(r.links) })),
  };
}
