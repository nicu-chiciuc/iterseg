/** A point of a shape. In a rule, (0, 0) and (1, 0) are the ends of the segment it replaces. */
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

/** What the canvas shows: the start shape, or one rule applied to the segment from (0, 0) to (1, 0). */
export type Focus = "start" | number;

export type Camera = { x: number; y: number; scale: number };

export const LINE = 0;
export const ANCHORS = 2;

export const BACKGROUNDS = { dark: "#0d0d0f", light: "#f7f7f5" } as const;

export const PALETTE = ["#4cc9f0", "#f72585", "#b5e48c", "#ffd166", "#9b5de5", "#ff8c42", "#2ec4b6"];

export function ruleName(index: number): string {
  return index === LINE ? "Line" : String.fromCharCode(64 + index);
}

export function anchors(): Node[] {
  return [
    { x: 0, y: 0, wobble: 0 },
    { x: 1, y: 0, wobble: 0 },
  ];
}

export function newRule(doc: Doc): Rule {
  return {
    color: PALETTE[(doc.rules.length - 1) % PALETTE.length],
    hidden: false,
    nodes: anchors(),
    links: [{ from: 0, to: 1, rule: LINE, mirror: false }],
  };
}

export function blankDoc(): Doc {
  return {
    seed: 1,
    depth: 6,
    detail: 2,
    opacity: 0.8,
    width: "thin",
    background: "dark",
    start: {
      nodes: [
        { x: -0.5, y: 0, wobble: 0 },
        { x: 0.5, y: 0, wobble: 0 },
      ],
      links: [{ from: 0, to: 1, rule: 1, mirror: false }],
    },
    rules: [
      { color: "#e8e6e3", hidden: false, nodes: anchors(), links: [] },
      {
        color: PALETTE[0],
        hidden: false,
        nodes: [...anchors(), { x: 0.5, y: -0.3, wobble: 0 }],
        links: [
          { from: 0, to: 2, rule: 1, mirror: false },
          { from: 2, to: 1, rule: 1, mirror: false },
        ],
      },
    ],
  };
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
