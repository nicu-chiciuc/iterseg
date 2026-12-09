import { PALETTE, type Doc, type Link, type Node, type Rule } from "./model";

/**
 * An edge-rewriting L-system, the form most curves in books are given in. Every capital letter
 * draws a segment; a capital with a production becomes a rule, one without is the plain line.
 * `f` moves without drawing. `+` turns left, `-` right, `|` turns around, `[` and `]` save and
 * restore the turtle.
 *
 * A node-rewriting system (the book's plants with `X` and `F → FF`) names its node letters in
 * `nodes`. Such a letter draws nothing, but it still needs a size here, since every rule replaces
 * a segment: it gets the size its own production reaches, so the drawing matches the book's.
 */
export type LSystem = {
  angle: number;
  axiom: string;
  rules: Record<string, string>;
  n: number;
  /** The direction the axiom starts in, in degrees; 90 is up. */
  heading?: number;
  /** Node letters, for a system whose `F` doubles each step. */
  nodes?: string[];
};

type Point = [number, number];
type Segment = { a: Point; b: Point; symbol: string };

/** How far a letter moves the turtle facing heading h: one step, or for a node letter its own size. */
type Step = (symbol: string, h: number) => Point;
const unitStep: Step = (_, h) => [Math.cos(h), Math.sin(h)];

export function turtle(text: string, angle: number, heading = 0, step: Step = unitStep): { segments: Segment[]; end: Point } {
  let x = 0;
  let y = 0;
  let h = (heading * Math.PI) / 180;
  const stack: [number, number, number][] = [];
  const segments: Segment[] = [];
  const turn = (angle * Math.PI) / 180;
  for (const c of text) {
    if (c === "+") h += turn;
    else if (c === "-") h -= turn;
    else if (c === "|") h += Math.PI;
    else if (c === "[") stack.push([x, y, h]);
    else if (c === "]") [x, y, h] = stack.pop() ?? [x, y, h];
    else if (c === "f" || (c >= "A" && c <= "Z")) {
      const [dx, dy] = step(c, h);
      const nx = x + dx;
      const ny = y + dy;
      segments.push({ a: [x, y], b: [nx, ny], symbol: c });
      x = nx;
      y = ny;
    }
  }
  return { segments, end: [x, y] };
}

/** The symbols that become rules, in rule order after the plain line. */
export const ruleSymbols = (sys: LSystem) => Object.keys(sys.rules).filter((s) => s !== "f");

/**
 * The size of each node letter, as a vector in the frame where the turtle faces 0: what its
 * production reaches when every node inside it is half as big (F doubles each step).
 */
function nodeSizes(sys: LSystem): Map<string, Point> {
  const sizes = new Map<string, Point>((sys.nodes ?? []).map((s) => [s, [1, 0]]));
  const rotate = ([x, y]: Point, h: number): Point => [x * Math.cos(h) - y * Math.sin(h), x * Math.sin(h) + y * Math.cos(h)];
  for (let i = 0; i < 60; i++) {
    for (const symbol of sizes.keys()) {
      const { end } = turtle(sys.rules[symbol], sys.angle, 0, (c, h) => {
        const size = sizes.get(c);
        return size ? rotate([size[0] / 2, size[1] / 2], h) : unitStep(c, h);
      });
      sizes.set(symbol, end);
    }
  }
  return sizes;
}

/** Builds the doc that draws the same curve: each production becomes a rule between (0, 0) and (1, 0). */
export function fromLSystem(sys: LSystem, look: Pick<Doc, "width"> & Partial<Doc> = { width: "thin" }): Doc {
  const symbols = ruleSymbols(sys);
  const sizes = nodeSizes(sys);
  const rotate = ([x, y]: Point, h: number): Point => [x * Math.cos(h) - y * Math.sin(h), x * Math.sin(h) + y * Math.cos(h)];
  // Inside a production, a node is half its own size; in the axiom, its full size.
  const stepIn = (factor: number): Step => (c, h) => {
    const size = sizes.get(c);
    return size ? rotate([size[0] * factor, size[1] * factor], h) : unitStep(c, h);
  };
  const usesGap = (sys.axiom + Object.values(sys.rules).join("")).includes("f");
  const gap = 1 + symbols.length;
  const ruleOf = (c: string) => (c === "f" ? gap : symbols.includes(c) ? 1 + symbols.indexOf(c) : 0);

  const shape = (segments: Segment[], map: (p: Point) => Point, ends: Point[] = []) => {
    const nodes: Node[] = [];
    const indexOf = (p: Point) => {
      const [x, y] = map(p);
      let i = nodes.findIndex((n) => Math.abs(n.x - x) < 1e-9 && Math.abs(n.y - y) < 1e-9);
      if (i < 0) i = nodes.push({ x, y, wobble: 0 }) - 1;
      return i;
    };
    for (const p of ends) indexOf(p);
    const links: Link[] = segments.map((s) => ({ from: indexOf(s.a), to: indexOf(s.b), rule: ruleOf(s.symbol), mirror: false }));
    return { nodes, links };
  };

  // The turtle's y points up and the canvas's down, so every y flips.
  const start = shape(turtle(sys.axiom, sys.angle, sys.heading ?? 0, stepIn(1)).segments, ([x, y]) => [x, -y]);
  const rules: Rule[] = [{ color: PALETTE[0], hidden: false, nodes: [{ x: 0, y: 0, wobble: 0 }, { x: 1, y: 0, wobble: 0 }], links: [] }];
  symbols.forEach((symbol, i) => {
    const { segments, end } = turtle(sys.rules[symbol], sys.angle, 0, stepIn(0.5));
    // Dividing by the end point, as complex numbers, puts the start at 0 and the end at 1.
    const d = end[0] * end[0] + end[1] * end[1];
    const map = ([x, y]: Point): Point => [(x * end[0] + y * end[1]) / d, -(y * end[0] - x * end[1]) / d];
    const r = shape(segments, map, [[0, 0], end]);
    rules.push({ color: PALETTE[1 + (i % (PALETTE.length - 1))], hidden: sizes.has(symbol), ...r });
  });
  if (usesGap) rules.push({ color: PALETTE[5], hidden: true, nodes: [{ x: 0, y: 0, wobble: 0 }, { x: 1, y: 0, wobble: 0 }], links: [] });
  return { seed: 1, depth: sys.n, detail: 1, opacity: 0.85, background: "light", ...look, start, rules };
}
