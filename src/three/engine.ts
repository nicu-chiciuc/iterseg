import { DetailQueue, reach, type DetailView } from "./detail";
import { LINE, type Doc3, type Focus, type Link3, type Node3 } from "./model";

// The 3D drawing. A segment here is not enough to place a rule: the rule could still spin around
// it. So each segment also carries an "up" direction, at right angles to it, and passes one on to
// every segment that replaces it. A flat rule (all z = 0) with no twist draws what the 2D version
// draws.

export type Box = { min: [number, number, number]; max: [number, number, number] };

export type Built = {
  /** Two points per segment: x1, y1, z1, x2, y2, z2. */
  positions: Float32Array;
  /** The rule of each segment, once per point, so the two ends of a segment share its colour. */
  rules: Uint8Array;
  /** The up direction of each segment, which turns a box or a plane drawn along it. */
  ups: Float32Array;
  /** -1 for a mirrored segment, whose frame has up on the other side; otherwise 1. */
  flips: Int8Array;
  segments: number;
  /** The depth drawn: the doc's depth, or less to stay under the segment budget. */
  depth: number;
  /** True if visible segments could still be subdivided at this pixel scale. */
  limited?: boolean;
  culled?: boolean;
  box: Box | null;
};

const FIELDS = 13;
const TAU = Math.PI * 2;

function mix(h: number, k: number): number {
  h = Math.imul(h ^ Math.imul(k + 1, 0x9e3779b9), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

const unit = (h: number, k: number) => mix(h, k) / 4294967296;

type V = [number, number, number];

const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const length = (a: V) => Math.hypot(a[0], a[1], a[2]);
const scale = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k];
const normal = (a: V): V => scale(a, 1 / length(a));

/**
 * The up direction a segment along `d` starts with: d turned a quarter left around z, as in 2D.
 * A segment along z has no such turn; it takes y.
 */
export function defaultUp(d: V): V {
  const n = normal(d);
  const side: V = [-n[1], n[0], 0];
  if (length(side) > 1e-9) return normal(side);
  return [0, 1, 0];
}

/** Turns `v` around the unit axis `a` by `degrees`. */
function turn(v: V, a: V, degrees: number): V {
  if (degrees === 0) return v;
  const t = (degrees * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const k = cross(a, v);
  const d = dot(a, v) * (1 - c);
  return [v[0] * c + k[0] * s + a[0] * d, v[1] * c + k[1] * s + a[1] * d, v[2] * c + k[2] * s + a[2] * d];
}

/** The up direction a link starts with, in the frame where it is drawn, twist included. */
export function linkUp(from: Node3, to: Node3, link: Link3): V {
  const d: V = [to.x - from.x, to.y - from.y, to.z - from.z];
  if (length(d) === 0) return [0, 1, 0];
  return turn(defaultUp(d), normal(d), link.twist);
}

/**
 * A link's up direction in its rule's own coordinates, as the drawing turns it: worked out in the
 * frame where the rule's start is at the origin and its end at (1, 0, 0), then turned back.
 */
export function linkUpInRule(nodes: Node3[], link: Link3): V {
  const [s, e] = nodes;
  const d: V = [e.x - s.x, e.y - s.y, e.z - s.z];
  const size = length(d);
  if (size === 0) return linkUp(nodes[link.from], nodes[link.to], link);
  const x = normal(d);
  const y = defaultUp(x);
  const z = cross(x, y);
  const local = (n: Node3): Node3 => {
    const p: V = [n.x - s.x, n.y - s.y, n.z - s.z];
    return { x: dot(p, x), y: dot(p, y), z: dot(p, z), wobble: 0 };
  };
  const u = linkUp(local(nodes[link.from]), local(nodes[link.to]), link);
  return [u[0] * x[0] + u[1] * y[0] + u[2] * z[0], u[0] * x[1] + u[1] * y[1] + u[2] * z[1], u[0] * x[2] + u[1] * y[2] + u[2] * z[2]];
}

type Unit = { nodes: Float64Array; wobble: Float64Array; ups: Float64Array };

/**
 * A rule's points in the frame where its start is at the origin, its end at (1, 0, 0), and its own
 * up direction along y. Wobble scales with them. Each link's up direction is in that frame too.
 */
function unitRule(nodes: Node3[], links: Link3[]): Unit {
  const [a, b] = nodes;
  const d: V = [b.x - a.x, b.y - a.y, b.z - a.z];
  const ends = length(d);
  const size = ends || 1;
  const x: V = ends === 0 ? [1, 0, 0] : normal(d);
  const y = defaultUp(x);
  const z = cross(x, y);
  const out = new Float64Array(nodes.length * 3);
  const wobble = new Float64Array(nodes.length);
  nodes.forEach((n, i) => {
    const p: V = [n.x - a.x, n.y - a.y, n.z - a.z];
    out[i * 3] = dot(p, x) / size;
    out[i * 3 + 1] = dot(p, y) / size;
    out[i * 3 + 2] = dot(p, z) / size;
    wobble[i] = n.wobble / size;
  });
  const ups = new Float64Array(links.length * 3);
  links.forEach((l, i) => {
    const node = (k: number): Node3 => ({ x: out[k * 3], y: out[k * 3 + 1], z: out[k * 3 + 2], wobble: 0 });
    const up = linkUp(node(l.from), node(l.to), l);
    ups.set(up, i * 3);
  });
  return { nodes: out, wobble, ups };
}

/** counts[rule][level]: how many segments a segment of that rule becomes with that many levels left. */
function counts(doc: Doc3, depth: number): Float64Array[] {
  const table = doc.rules.map(() => new Float64Array(depth + 1).fill(1));
  for (let level = 1; level <= depth; level++) {
    for (let k = 1; k < doc.rules.length; k++) {
      let sum = 0;
      for (const l of doc.rules[k].links) sum += table[l.rule][level - 1];
      table[k][level] = sum;
    }
  }
  return table;
}

/** The start of a drawing: the start shape's links, or a rule's own segment. */
function roots(doc: Doc3, focus: Focus): { a: Node3; b: Node3; rule: number; up: V; flip: number }[] {
  if (focus === "start") {
    return doc.start.nodes.length === 0
      ? []
      : doc.start.links.map((l) => ({
          a: doc.start.nodes[l.from],
          b: doc.start.nodes[l.to],
          rule: l.rule,
          up: linkUp(doc.start.nodes[l.from], doc.start.nodes[l.to], l),
          flip: l.mirror ? -1 : 1,
        }));
  }
  const [a, b] = doc.rules[focus].nodes;
  const d: V = [b.x - a.x, b.y - a.y, b.z - a.z];
  return [{ a, b, rule: focus, up: defaultUp(d), flip: 1 }];
}

/** The deepest depth, up to the doc's, whose drawing stays under the budget. */
export function depthFor(doc: Doc3, focus: Focus, budget: number): number {
  const table = counts(doc, doc.depth);
  const starts = roots(doc, focus);
  let depth = 0;
  for (let d = 1; d <= doc.depth; d++) {
    let total = 0;
    for (const r of starts) total += table[r.rule][d];
    if (total > budget) break;
    depth = d;
  }
  return depth;
}

/** How big what a focus starts from is: the diagonal of its points' box. */
export function extent(doc: Doc3, focus: Focus): number {
  const nodes = focus === "start" ? doc.start.nodes : doc.rules[focus].nodes;
  if (nodes.length === 0) return 1;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const n of nodes) {
    [n.x, n.y, n.z].forEach((v, i) => {
      min[i] = Math.min(min[i], v);
      max[i] = Math.max(max[i], v);
    });
  }
  return Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) || 1;
}

/**
 * Draws a doc's focus to the depth that fits the budget. Segments shorter than `smallest` are
 * drawn instead of replaced.
 */
export function build(doc: Doc3, focus: Focus, budget: number, smallest = 0, view?: DetailView): Built {
  const depth = view ? doc.depth : depthFor(doc, focus, budget);
  const starts = roots(doc, focus);
  let most = Math.max(budget, starts.length);
  if (!view) {
    const table = counts(doc, depth);
    most = 0;
    for (const r of starts) most += table[r.rule][depth];
  }
  const positions = new Float32Array(Math.max(1, most) * 6);
  const ruleOf = new Uint8Array(Math.max(1, most) * 2);
  const upOf = new Float32Array(Math.max(1, most) * 3);
  const flipOf = new Int8Array(Math.max(1, most));
  const units = doc.rules.map((r) => unitRule(r.nodes, r.links));
  const min: V = [Infinity, Infinity, Infinity];
  const max: V = [-Infinity, -Infinity, -Infinity];

  const queue = view && new DetailQueue(view, reach(doc, units), most);
  let deepest = 0, limited = false, expansions = 0;
  let stack = new Float64Array(FIELDS * (queue ? most : 256));
  let top = 0;
  const push = (
    x1: number, y1: number, z1: number,
    x2: number, y2: number, z2: number,
    ux: number, uy: number, uz: number,
    rule: number, level: number, flip: number, hash: number,
  ) => {
    let t = top;
    if (queue) {
      const size = Math.hypot(x2-x1, y2-y1, z2-z1);
      if (!size || !Number.isFinite(size)) return;
      const slot = queue.insert((x1+x2)/2, (y1+y2)/2, (z1+z2)/2, size, rule, level);
      if (slot < 0) return;
      t = slot * FIELDS;
    }
    if (t + FIELDS > stack.length) {
      const grown = new Float64Array(stack.length * 2);
      grown.set(stack);
      stack = grown;
    }
    stack[t] = x1;
    stack[t + 1] = y1;
    stack[t + 2] = z1;
    stack[t + 3] = x2;
    stack[t + 4] = y2;
    stack[t + 5] = z2;
    stack[t + 6] = ux;
    stack[t + 7] = uy;
    stack[t + 8] = uz;
    stack[t + 9] = rule;
    stack[t + 10] = level;
    stack[t + 11] = flip;
    stack[t + 12] = hash;
    if (!queue) top = t + FIELDS;
  };

  const seed = mix(doc.seed >>> 0, 0x1fe7);
  for (let i = starts.length - 1; i >= 0; i--) {
    const r = starts[i];
    push(r.a.x, r.a.y, r.a.z, r.b.x, r.b.y, r.b.z, r.up[0], r.up[1], r.up[2], r.rule, depth, r.flip, mix(seed, i));
  }

  let scratch = new Float64Array(64);
  let segments = 0;
  while (queue ? queue.count > 0 : top > 0) {
    top = queue ? queue.take() * FIELDS : top - FIELDS;
    const st = stack;
    const x1 = st[top], y1 = st[top + 1], z1 = st[top + 2];
    const x2 = st[top + 3], y2 = st[top + 4], z2 = st[top + 5];
    const ux = st[top + 6], uy = st[top + 7], uz = st[top + 8];
    const rule = st[top + 9];
    const level = st[top + 10];
    const flip = st[top + 11];
    const hash = st[top + 12];

    const target = doc.rules[rule];
    const lx = x2 - x1, ly = y2 - y1, lz = z2 - z1;
    let stop = level === 0 || rule === LINE || (smallest > 0 && lx * lx + ly * ly + lz * lz < smallest * smallest);
    if (queue && !stop) {
      if (!queue.shouldSplit(top / FIELDS)) stop = true;
      // The work cap also bounds single-child chains and repeated culling.
      else if (segments + queue.count + target.links.length > most || ++expansions > most * 2) {
        limited = stop = true;
      }
    }
    if (stop) {
      if (!target.hidden) {
        deepest = Math.max(deepest, depth - level);
        const o = segments * 6;
        positions[o] = x1;
        positions[o + 1] = y1;
        positions[o + 2] = z1;
        positions[o + 3] = x2;
        positions[o + 4] = y2;
        positions[o + 5] = z2;
        ruleOf[segments * 2] = rule;
        ruleOf[segments * 2 + 1] = rule;
        upOf[segments * 3] = ux;
        upOf[segments * 3 + 1] = uy;
        upOf[segments * 3 + 2] = uz;
        flipOf[segments] = flip;
        segments++;
        if (x1 < min[0]) min[0] = x1;
        if (y1 < min[1]) min[1] = y1;
        if (z1 < min[2]) min[2] = z1;
        if (x1 > max[0]) max[0] = x1;
        if (y1 > max[1]) max[1] = y1;
        if (z1 > max[2]) max[2] = z1;
        if (x2 < min[0]) min[0] = x2;
        if (y2 < min[1]) min[1] = y2;
        if (z2 < min[2]) min[2] = z2;
        if (x2 > max[0]) max[0] = x2;
        if (y2 > max[1]) max[1] = y2;
        if (z2 > max[2]) max[2] = z2;
      }
      continue;
    }

    // The frame of this segment: along it (as long as it), up, and the third side, all as long.
    const dx = x2 - x1, dy = y2 - y1, dz = z2 - z1;
    const size = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (size === 0) continue;
    const ex = (uy * dz - uz * dy) / size;
    const ey = (uz * dx - ux * dz) / size;
    const ez = (ux * dy - uy * dx) / size;
    // Up and side, scaled to the segment. The side is the segment's direction crossed with up,
    // which here is -(up × d); written out so it needs no normalising.
    const upx = ux * size * flip, upy = uy * size * flip, upz = uz * size * flip;
    const sx = -ex * size, sy = -ey * size, sz = -ez * size;

    const { nodes, wobble, ups } = units[rule];
    const count = wobble.length;
    if (scratch.length < count * 3) scratch = new Float64Array(count * 3);
    const p = scratch;
    for (let i = 0; i < count; i++) {
      const nx = nodes[i * 3], ny = nodes[i * 3 + 1], nz = nodes[i * 3 + 2];
      let x = x1 + nx * dx + ny * upx + nz * sx;
      let y = y1 + nx * dy + ny * upy + nz * sy;
      let z = z1 + nx * dz + ny * upz + nz * sz;
      const w = wobble[i];
      if (w > 0) {
        // A point anywhere in a ball around it, the same for the same place in the tree.
        const cz = unit(hash, i * 3) * 2 - 1;
        const angle = unit(hash, i * 3 + 1) * TAU;
        const radius = Math.cbrt(unit(hash, i * 3 + 2)) * w * size;
        const ring = Math.sqrt(1 - cz * cz);
        x += radius * ring * Math.cos(angle);
        y += radius * ring * Math.sin(angle);
        z += radius * cz;
      }
      p[i * 3] = x;
      p[i * 3 + 1] = y;
      p[i * 3 + 2] = z;
    }

    const links = target.links;
    for (let i = links.length - 1; i >= 0; i--) {
      const l = links[i];
      const ax = p[l.from * 3], ay = p[l.from * 3 + 1], az = p[l.from * 3 + 2];
      const bx = p[l.to * 3], by = p[l.to * 3 + 1], bz = p[l.to * 3 + 2];
      // The link's up, carried into this segment's frame. A mirrored segment turns its frame
      // inside out, so up turns back again, as a 2D mirror keeps the left side on the left.
      const lx = ups[i * 3], ly = ups[i * 3 + 1], lz = ups[i * 3 + 2];
      let vx = (lx * dx + ly * upx + lz * sx) * flip;
      let vy = (lx * dy + ly * upy + lz * sy) * flip;
      let vz = (lx * dz + ly * upz + lz * sz) * flip;
      // Wobble bends the link, so up is made square to it again.
      const cx = bx - ax, cy = by - ay, cz = bz - az;
      const cc = cx * cx + cy * cy + cz * cz;
      if (cc > 0) {
        const along = (vx * cx + vy * cy + vz * cz) / cc;
        vx -= along * cx;
        vy -= along * cy;
        vz -= along * cz;
      }
      let vl = Math.sqrt(vx * vx + vy * vy + vz * vz);
      if (vl < 1e-12) {
        const fallback = defaultUp([cx, cy, cz]);
        vx = fallback[0];
        vy = fallback[1];
        vz = fallback[2];
        vl = 1;
      }
      push(ax, ay, az, bx, by, bz, vx / vl, vy / vl, vz / vl, l.rule, level - 1, l.mirror ? -flip : flip, mix(hash, i));
    }
  }

  return {
    positions,
    rules: ruleOf,
    ups: upOf,
    flips: flipOf,
    segments,
    depth: queue ? deepest : depth,
    culled: queue?.culled,
    limited: queue ? limited : undefined,
    box: segments > 0 ? { min, max } : null,
  };
}
