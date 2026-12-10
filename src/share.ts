import { ANCHORS, anchors, LINE, MAX_DEPTH, MAX_WOBBLE, span, type Doc, type Link, type Node, type Rule, type Shape } from "./model";

// The link holds the whole doc as readable query parameters:
//
//   ?depth=6&seg=2&alpha=0.8&lines=thin&bg=light&seed=1
//   &start=0,-0.57735;0.5,0.28868;-0.5,0.28868~0,1,1;1,2,1;2,0,1
//   &line=a52a2a
//   &a=008000~0.33333,0;0.5,-0.28868;0.66667,0~0,2,1;2,3,1;3,4,1;4,1,1
//   &v=0,0,2.4
//
// A shape is `points~links`. A point is `x,y` or `x,y,wobble`; a link is `from,to,rule`, with `m`
// after the rule when it is mirrored. Rule 0 is the line, rule 1 is `a`, and so on. A rule's
// points 0 and 1 are its start and end. They are left out when they sit at (0, 0) and (1, 0);
// otherwise they come first, as `color~start;end~points~links`. A colour that starts with `!` is
// hidden. `v` is the view: its centre, and the width it shows across the
// canvas's shorter side.

const num = (n: number) => String(Number(n.toFixed(5)));

const pointsText = (nodes: Node[]) =>
  nodes.map((n) => (n.wobble > 0 ? `${num(n.x)},${num(n.y)},${num(n.wobble)}` : `${num(n.x)},${num(n.y)}`)).join(";");
const linksText = (links: Link[]) => links.map((l) => `${l.from},${l.to},${l.rule}${l.mirror ? "m" : ""}`).join(";");

/** The query parameter of a rule: `line`, then `a`, `b`, `c`… */
export const ruleParam = (index: number) => (index === LINE ? "line" : String.fromCharCode(96 + index));

export function encodeDoc(doc: Doc): string {
  const parts: [string, string][] = [
    ["depth", String(doc.depth)],
    ["seg", num(doc.detail)],
    ["alpha", num(doc.opacity)],
    ["lines", doc.width],
    ["bg", doc.background],
    ["seed", String(doc.seed)],
    ["start", `${pointsText(doc.start.nodes)}~${linksText(doc.start.links)}`],
  ];
  doc.rules.forEach((r, i) => {
    const color = `${r.hidden ? "!" : ""}${r.color.slice(1)}`;
    const ends = r.nodes.slice(0, ANCHORS);
    const moved = ends.some((n, k) => n.x !== anchors()[k].x || n.y !== anchors()[k].y || n.wobble > 0);
    const shape = `${pointsText(r.nodes.slice(ANCHORS))}~${linksText(r.links)}`;
    parts.push([ruleParam(i), i === LINE ? color : `${color}~${moved ? `${pointsText(ends)}~` : ""}${shape}`]);
  });
  // These characters are all allowed in a query as they are, so the link stays readable.
  return parts.map(([k, v]) => `${k}=${v}`).join("&");
}

function fail(what: string): never {
  throw new Error(`The link's "${what}" part is not valid.`);
}

function number(text: string | null, what: string, min: number, max: number): number {
  const value = Number(text);
  if (text === null || text.trim() === "" || !Number.isFinite(value) || value < min || value > max) fail(what);
  return value;
}

function parsePoints(text: string, what: string, maxWobble = MAX_WOBBLE): Node[] {
  if (text === "") return [];
  return text.split(";").map((item) => {
    const parts = item.split(",");
    if (parts.length < 2 || parts.length > 3) fail(`${what} points`);
    return {
      x: number(parts[0], `${what} points`, -1e6, 1e6),
      y: number(parts[1], `${what} points`, -1e6, 1e6),
      wobble: parts.length === 3 ? number(parts[2], `${what} wobble`, 0, maxWobble) : 0,
    };
  });
}

function parseLinks(text: string, what: string, nodes: number, rules: number): Link[] {
  if (text === "") return [];
  return text.split(";").map((item) => {
    const m = /^(\d+),(\d+),(\d+)(m?)$/.exec(item);
    if (!m) fail(`${what} links`);
    const [from, to, rule] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (from >= nodes || to >= nodes || rule >= rules) fail(`${what} links`);
    return { from, to, rule, mirror: m[4] === "m" };
  });
}

function parseShape(text: string, what: string, rules: number, ends: Node[]): Shape {
  const parts = text.split("~");
  if (parts.length !== 2) fail(what);
  const maxWobble = ends.length === ANCHORS ? MAX_WOBBLE * span(ends) : MAX_WOBBLE;
  const nodes = [...ends, ...parsePoints(parts[0], what, maxWobble)];
  return { nodes, links: parseLinks(parts[1], what, nodes.length, rules) };
}

/** A rule's start and end, as the link writes them. */
function parseEnds(text: string, what: string): Node[] {
  const ends = parsePoints(text, what, Infinity);
  if (ends.length !== ANCHORS || ends[0].wobble > 0 || span(ends) === 0) fail(`${what} ends`);
  if (ends[1].wobble > MAX_WOBBLE * span(ends)) fail(`${what} wobble`);
  return ends;
}

/** Whether a query holds a doc at all. */
export const hasDoc = (params: URLSearchParams) => params.has("start");

export function decodeDoc(params: URLSearchParams): Doc {
  const ruleTexts: string[] = [];
  for (let i = 0; params.has(ruleParam(i)); i++) ruleTexts.push(params.get(ruleParam(i)) ?? "");
  if (ruleTexts.length === 0) fail("rules");
  const count = ruleTexts.length;
  const rules: Rule[] = ruleTexts.map((text, i) => {
    const [colorText, ...rest] = text.split("~");
    const hidden = colorText.startsWith("!");
    const hex = hidden ? colorText.slice(1) : colorText;
    if (!/^[0-9a-f]{6}$/i.test(hex)) fail(`${ruleParam(i)} colour`);
    const color = `#${hex.toLowerCase()}`;
    if (i === LINE) {
      if (rest.length > 0) fail("line");
      return { color, hidden, nodes: anchors(), links: [] };
    }
    if (rest.length !== 2 && rest.length !== 3) fail(ruleParam(i));
    const ends = rest.length === 3 ? parseEnds(rest[0], ruleParam(i)) : anchors();
    const shape = parseShape(rest.slice(-2).join("~"), ruleParam(i), count, ends);
    return { color, hidden, ...shape };
  });
  const lines = params.get("lines");
  const bg = params.get("bg");
  if (lines !== "thin" && lines !== "scaled") fail("lines");
  if (bg !== "light" && bg !== "dark") fail("bg");
  return {
    depth: number(params.get("depth"), "depth", 0, MAX_DEPTH),
    detail: number(params.get("seg"), "seg", 0.25, 50),
    opacity: number(params.get("alpha"), "alpha", 0, 1),
    width: lines,
    background: bg,
    seed: number(params.get("seed"), "seed", 0, 2 ** 32),
    start: parseShape(params.get("start") ?? "", "start", count, []),
    rules,
  };
}

export type SharedView = { x: number; y: number; span: number };

export function encodeView(view: SharedView): string {
  return [view.x, view.y, view.span].map((n) => String(Number(n.toPrecision(6)))).join(",");
}

export function decodeView(text: string): SharedView | null {
  const parts = text.split(",").map(Number);
  if (parts.length !== 3 || !parts.every(Number.isFinite) || parts[2] <= 0) return null;
  return { x: parts[0], y: parts[1], span: parts[2] };
}
