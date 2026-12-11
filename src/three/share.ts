import { ruleParam } from "../share";
import { ANCHORS, anchors, LINE, LINE_LOOK, MAX_DEPTH, MAX_WOBBLE, span, type Doc3, type Link3, type Node3, type Rule3, type Shape3 } from "./model";
import type { View } from "./viewport";

// The 3D link, like the 2D one but with a z for each point:
//
//   /3d/?depth=30&budget=1000000&alpha=0.85&bg=light&seed=1&look=box,0.15,0.15
//   &start=0,0.5,0;0,-0.5,0~0,1,1
//   &line=a52a2a
//   &a=008000~0.4,0,0;0.83,0.34,0~0,2,0;2,1,1;2,3,1t90
//   &v=0,0,0,0,0,-4
//
// A point is `x,y,z` or `x,y,z,wobble`. A link is `from,to,rule`, then `m` when it is mirrored and
// `t` and degrees when it is twisted. A rule's start and end are left out when they sit at
// (0, 0, 0) and (1, 0, 0); otherwise they come first, as `color~start;end~points~links`. `v` is the
// view: the point the camera looks at, then the camera. `look` is `line`, or `box,height,depth` for boxes around
// each segment, or `cube,height,depth` for boxes with the segment on an edge. A fourth
// value selects an adaptive surface and gives its roundness from 0 to 1.

const num = (n: number) => String(Number(n.toFixed(5)));


const linksText = (links: Link3[]) =>
  links.map((l) => `${l.from},${l.to},${l.rule}${l.mirror ? "m" : ""}${l.twist ? `t${num(l.twist)}` : ""}`).join(";");

export function encodeDoc3(doc: Doc3): string {
  // A small rounding error in a recursive transform is visible after zooming in.
  const coordinate = doc.look.kind === "surface" ? String : num;
  const pointsText = (nodes: Node3[]) =>
    nodes.map((n) => [n.x, n.y, n.z, ...(n.wobble > 0 ? [n.wobble] : [])].map(coordinate).join(",")).join(";");
  const parts: [string, string][] = [
    ["depth", String(doc.depth)],
    ["budget", String(doc.budget)],
    ["alpha", num(doc.opacity)],
    ["bg", doc.background],
    ["seed", String(doc.seed)],
    ["look", doc.look.kind === "line" ? "line" : [
      doc.look.place === "corner" ? "cube" : "box", num(doc.look.height), num(doc.look.depth),
      ...(doc.look.kind === "surface" ? [num(doc.look.roundness ?? 1)] : []),
    ].join(",")],
    ["start", `${pointsText(doc.start.nodes)}~${linksText(doc.start.links)}`],
  ];
  doc.rules.forEach((r, i) => {
    const color = `${r.hidden ? "!" : ""}${r.color.slice(1)}`;
    const ends = r.nodes.slice(0, ANCHORS);
    const plain = anchors();
    const moved = ends.some((n, k) => n.x !== plain[k].x || n.y !== plain[k].y || n.z !== plain[k].z || n.wobble > 0);
    const shape = `${pointsText(r.nodes.slice(ANCHORS))}~${linksText(r.links)}`;
    parts.push([ruleParam(i), i === LINE ? color : `${color}~${moved ? `${pointsText(ends)}~` : ""}${shape}`]);
  });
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

function parsePoints(text: string, what: string, maxWobble: number): Node3[] {
  if (text === "") return [];
  return text.split(";").map((item) => {
    const parts = item.split(",");
    if (parts.length < 3 || parts.length > 4) fail(`${what} points`);
    return {
      x: number(parts[0], `${what} points`, -1e6, 1e6),
      y: number(parts[1], `${what} points`, -1e6, 1e6),
      z: number(parts[2], `${what} points`, -1e6, 1e6),
      wobble: parts.length === 4 ? number(parts[3], `${what} wobble`, 0, maxWobble) : 0,
    };
  });
}

function parseLinks(text: string, what: string, nodes: number, rules: number): Link3[] {
  if (text === "") return [];
  return text.split(";").map((item) => {
    const m = /^(\d+),(\d+),(\d+)(m?)(?:t(-?[\d.]+))?$/.exec(item);
    if (!m) fail(`${what} links`);
    const [from, to, rule] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (from >= nodes || to >= nodes || rule >= rules) fail(`${what} links`);
    const twist = m[5] === undefined ? 0 : number(m[5], `${what} twist`, -360, 360);
    return { from, to, rule, mirror: m[4] === "m", twist };
  });
}

function parseShape(text: string, what: string, rules: number, ends: Node3[]): Shape3 {
  const parts = text.split("~");
  if (parts.length !== 2) fail(what);
  const maxWobble = ends.length === ANCHORS ? MAX_WOBBLE * span(ends) : MAX_WOBBLE;
  const nodes = [...ends, ...parsePoints(parts[0], what, maxWobble)];
  return { nodes, links: parseLinks(parts[1], what, nodes.length, rules) };
}

function parseEnds(text: string, what: string): Node3[] {
  const ends = parsePoints(text, what, Infinity);
  if (ends.length !== ANCHORS || ends[0].wobble > 0 || span(ends) === 0) fail(`${what} ends`);
  if (ends[1].wobble > MAX_WOBBLE * span(ends)) fail(`${what} wobble`);
  return ends;
}

export const hasDoc3 = (params: URLSearchParams) => params.has("start");

export function decodeDoc3(params: URLSearchParams): Doc3 {
  const texts: string[] = [];
  for (let i = 0; params.has(ruleParam(i)); i++) texts.push(params.get(ruleParam(i)) ?? "");
  if (texts.length === 0) fail("rules");
  const count = texts.length;
  const rules: Rule3[] = texts.map((text, i) => {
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
    return { color, hidden, ...parseShape(rest.slice(-2).join("~"), ruleParam(i), count, ends) };
  });
  const bg = params.get("bg");
  if (bg !== "light" && bg !== "dark") fail("bg");
  const lookText = params.get("look") ?? "";
  const lookParts = lookText.split(",");
  let look: Doc3["look"];
  if (lookText === "line") look = { ...LINE_LOOK };
  else if ((lookParts[0] === "box" || lookParts[0] === "cube") && (lookParts.length === 3 || lookParts.length === 4))
    look = {
      kind: lookParts.length === 4 ? "surface" : "box",
      ...(lookParts.length === 4 ? { roundness: number(lookParts[3], "roundness", 0, 1) } : {}),
      place: lookParts[0] === "cube" ? "corner" : "center",
      height: number(lookParts[1], "look", 0, 4),
      depth: number(lookParts[2], "look", 0, 4),
    };
  else fail("look");
  return {
    depth: number(params.get("depth"), "depth", 0, MAX_DEPTH),
    budget: number(params.get("budget"), "budget", 1000, 5_000_000),
    opacity: number(params.get("alpha"), "alpha", 0, 1),
    background: bg,
    seed: number(params.get("seed"), "seed", 0, 2 ** 32),
    look,
    start: parseShape(params.get("start") ?? "", "start", count, []),
    rules,
  };
}

export function encodeView(view: View): string {
  return [...view.target, ...view.position].map((n) => String(Number(n.toPrecision(12)))).join(",");
}

export function decodeView(text: string): View | null {
  const p = text.split(",").map(Number);
  if (p.length !== 6 || !p.every(Number.isFinite)) return null;
  if (p[0] === p[3] && p[1] === p[4] && p[2] === p[5]) return null;
  return { target: [p[0], p[1], p[2]], position: [p[3], p[4], p[5]] };
}
