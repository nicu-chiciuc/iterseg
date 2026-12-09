import { LINE, type Doc, type Link, type Node, type Rule, type Shape } from "./model";

// The link holds the whole doc: compact JSON, deflated, in base64url, as `?s=`. `?v=` is the view.

type Packed = [
  version: 1,
  seed: number,
  depth: number,
  detail: number,
  opacity: number,
  width: 0 | 1,
  background: 0 | 1,
  start: [number[], number[]],
  rules: [color: string, hidden: 0 | 1, nodes: number[], links: number[]][],
];

const round = (n: number) => Math.round(n * 1e5) / 1e5;

const packNodes = (nodes: Node[]) => nodes.flatMap((n) => [round(n.x), round(n.y), round(n.wobble)]);
const packLinks = (links: Link[]) => links.flatMap((l) => [l.from, l.to, l.rule, l.mirror ? 1 : 0]);

function pack(doc: Doc): Packed {
  return [
    1,
    doc.seed,
    doc.depth,
    round(doc.detail),
    round(doc.opacity),
    doc.width === "scaled" ? 1 : 0,
    doc.background === "light" ? 1 : 0,
    [packNodes(doc.start.nodes), packLinks(doc.start.links)],
    doc.rules.map((r) => [r.color, r.hidden ? 1 : 0, packNodes(r.nodes), packLinks(r.links)]),
  ];
}

function fail(what: string): never {
  throw new Error(`The link's ${what} is not valid.`);
}

function num(value: unknown, what: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) fail(what);
  return value;
}

function numbers(value: unknown, what: string, group: number): number[] {
  if (!Array.isArray(value) || value.length % group !== 0) fail(what);
  return value.map((v) => num(v, what, -1e6, 1e6));
}

function shape(nodesRaw: unknown, linksRaw: unknown, ruleCount: number, what: string): Shape {
  const n = numbers(nodesRaw, `${what} points`, 3);
  const l = numbers(linksRaw, `${what} links`, 4);
  const nodes: Node[] = [];
  for (let i = 0; i < n.length; i += 3) nodes.push({ x: n[i], y: n[i + 1], wobble: num(n[i + 2], `${what} wobble`, 0, 2) });
  const links: Link[] = [];
  for (let i = 0; i < l.length; i += 4) {
    const [from, to, rule, mirror] = l.slice(i, i + 4);
    if (![from, to].every((x) => Number.isInteger(x) && x >= 0 && x < nodes.length)) fail(`${what} links`);
    if (!Number.isInteger(rule) || rule < 0 || rule >= ruleCount) fail(`${what} links`);
    links.push({ from, to, rule, mirror: mirror === 1 });
  }
  return { nodes, links };
}

function unpack(raw: unknown): Doc {
  if (!Array.isArray(raw) || raw[0] !== 1 || raw.length !== 9) fail("format");
  const [, seed, depth, detail, opacity, width, background, start, rulesRaw] = raw;
  if (!Array.isArray(rulesRaw) || rulesRaw.length < 1 || rulesRaw.length > 32) fail("rules");
  const count = rulesRaw.length;
  const rules: Rule[] = rulesRaw.map((r: unknown, i: number) => {
    if (!Array.isArray(r) || r.length !== 4) fail("rules");
    const [color, hidden, nodes, links] = r;
    if (typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color)) fail("colours");
    const s = shape(nodes, links, count, `rule ${i}`);
    if (i !== LINE && (s.nodes.length < 2 || s.nodes[0].x !== 0 || s.nodes[0].y !== 0 || s.nodes[1].x !== 1 || s.nodes[1].y !== 0)) fail("rule ends");
    return { color, hidden: hidden === 1, ...s };
  });
  if (!Array.isArray(start) || start.length !== 2) fail("start");
  return {
    seed: num(seed, "seed", 0, 2 ** 32),
    depth: num(depth, "depth", 0, 30),
    detail: num(detail, "detail", 0.25, 50),
    opacity: num(opacity, "opacity", 0, 1),
    width: width === 1 ? "scaled" : "thin",
    background: background === 1 ? "light" : "dark",
    start: shape(start[0], start[1], count, "start"),
    rules,
  };
}

function toBase64Url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const s = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes;
}

async function through(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

export async function encodeDoc(doc: Doc): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(pack(doc)));
  return toBase64Url(await through(json, new CompressionStream("deflate-raw")));
}

export async function decodeDoc(text: string): Promise<Doc> {
  let raw: unknown;
  try {
    const json = await through(fromBase64Url(text), new DecompressionStream("deflate-raw"));
    raw = JSON.parse(new TextDecoder().decode(json));
  } catch {
    fail("data");
  }
  return unpack(raw);
}

/** The view in a link: the centre and how many world units fit across the canvas's shorter side. */
export type SharedView = { x: number; y: number; span: number };

export function encodeView(view: SharedView): string {
  return [view.x, view.y, view.span].map((n) => Number(n.toPrecision(6))).join(",");
}

export function decodeView(text: string): SharedView | null {
  const parts = text.split(",").map(Number);
  if (parts.length !== 3 || !parts.every(Number.isFinite) || parts[2] <= 0) return null;
  return { x: parts[0], y: parts[1], span: parts[2] };
}
