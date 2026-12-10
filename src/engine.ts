import { BACKGROUNDS, LINE, unitNodes, type Camera, type Doc, type Focus, type Node } from "./model";

/** Receives every segment that is drawn, in device pixels. */
export type Sink = (x1: number, y1: number, x2: number, y2: number, rule: number, length: number) => void;

export type Frame = {
  width: number;
  height: number;
  camera: Camera;
  /** Segments shorter than this many device pixels are drawn instead of replaced. */
  detail: number;
  /** false draws everything, for measuring. */
  cull: boolean;
};

const FIELDS = 8;
const TAU = Math.PI * 2;

function mix(h: number, k: number): number {
  h = Math.imul(h ^ Math.imul(k + 1, 0x9e3779b9), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

const unit = (h: number, k: number) => mix(h, k) / 4294967296;

/**
 * bounds[rule][level]: how far, in segment lengths, anything drawn from a segment of that rule
 * can reach from the segment's midpoint, with that many replacements left.
 */
function reach(doc: Doc, units: Node[][], depth: number): Float64Array[] {
  const rules = doc.rules;
  const table = rules.map(() => new Float64Array(depth + 1).fill(0.5));
  for (let level = 1; level <= depth; level++) {
    for (let k = 1; k < rules.length; k++) {
      const { links } = rules[k];
      const nodes = units[k];
      let best = 0.5;
      for (const link of links) {
        const a = nodes[link.from];
        const b = nodes[link.to];
        const slack = a.wobble + b.wobble;
        const mid = Math.hypot((a.x + b.x) / 2 - 0.5, (a.y + b.y) / 2) + slack / 2;
        const length = Math.hypot(b.x - a.x, b.y - a.y) + slack;
        best = Math.max(best, mid + length * table[link.rule][level - 1]);
      }
      table[k][level] = best;
    }
  }
  return table;
}

/** One drawing of a doc, done a slice at a time. Each random offset depends only on where it is in the tree, so a picture never changes with the view. */
export class Expansion {
  private stack = new Float64Array(FIELDS * 256);
  private top = 0;
  private reach: Float64Array[];
  /** Each rule's points with its start at (0, 0) and its end at (1, 0). */
  private units: Node[][];
  private scratch = new Float64Array(64);
  segments = 0;

  constructor(
    private doc: Doc,
    focus: Focus,
    private frame: Frame,
  ) {
    this.units = doc.rules.map((r) => unitNodes(r.nodes));
    this.reach = reach(doc, this.units, doc.depth);
    const seed = mix(doc.seed >>> 0, 0x1fe7);
    if (focus === "start") {
      const { nodes, links } = doc.start;
      for (let i = links.length - 1; i >= 0; i--) {
        const l = links[i];
        const a = nodes[l.from];
        const b = nodes[l.to];
        this.push(a.x, a.y, b.x, b.y, l.rule, doc.depth, l.mirror ? -1 : 1, mix(seed, i));
      }
    } else {
      const [a, b] = doc.rules[focus].nodes;
      this.push(a.x, a.y, b.x, b.y, focus, doc.depth, 1, seed);
    }
  }

  private push(x1: number, y1: number, x2: number, y2: number, rule: number, level: number, flip: number, hash: number) {
    if (this.top + FIELDS > this.stack.length) {
      const grown = new Float64Array(this.stack.length * 2);
      grown.set(this.stack);
      this.stack = grown;
    }
    const s = this.stack;
    const t = this.top;
    s[t] = x1;
    s[t + 1] = y1;
    s[t + 2] = x2;
    s[t + 3] = y2;
    s[t + 4] = rule;
    s[t + 5] = level;
    s[t + 6] = flip;
    s[t + 7] = hash;
    this.top = t + FIELDS;
  }

  get done(): boolean {
    return this.top === 0;
  }

  /** Handles up to `budget` segments. Returns true when the drawing is complete. */
  step(budget: number, sink: Sink): boolean {
    const { width, height, camera, detail, cull } = this.frame;
    const { scale } = camera;
    const ox = width / 2 - camera.x * scale;
    const oy = height / 2 - camera.y * scale;
    const rules = this.doc.rules;
    while (this.top > 0 && budget-- > 0) {
      this.top -= FIELDS;
      const t = this.top;
      const x1 = this.stack[t];
      const y1 = this.stack[t + 1];
      const x2 = this.stack[t + 2];
      const y2 = this.stack[t + 3];
      const rule = this.stack[t + 4];
      const level = this.stack[t + 5];
      const flip = this.stack[t + 6];
      const hash = this.stack[t + 7];
      this.segments++;

      const dx = x2 - x1;
      const dy = y2 - y1;
      // Math.hypot is slow in this loop. Dividing by the larger side first keeps the squares from
      // overflowing or vanishing, which is what hypot guards against.
      const ax = Math.abs(dx);
      const ay = Math.abs(dy);
      const big = ax > ay ? ax : ay;
      const length = big === 0 ? 0 : big * Math.sqrt((dx / big) * (dx / big) + (dy / big) * (dy / big)) * scale;

      if (cull) {
        const r = length * this.reach[rule][level];
        const mx = ((x1 + x2) / 2) * scale + ox;
        const my = ((y1 + y2) / 2) * scale + oy;
        if (mx + r < 0 || mx - r > width || my + r < 0 || my - r > height) continue;
      }

      const target = rules[rule];
      if (level === 0 || rule === LINE || length < detail) {
        if (!target.hidden) sink(x1 * scale + ox, y1 * scale + oy, x2 * scale + ox, y2 * scale + oy, rule, length);
        continue;
      }

      const { links } = target;
      const nodes = this.units[rule];
      if (this.scratch.length < nodes.length * 2) this.scratch = new Float64Array(nodes.length * 2);
      const p = this.scratch;
      const worldLength = length / scale;
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        const py = n.y * flip;
        let x = x1 + n.x * dx - py * dy;
        let y = y1 + n.x * dy + py * dx;
        if (n.wobble > 0) {
          const angle = unit(hash, i * 2) * TAU;
          const radius = unit(hash, i * 2 + 1) * n.wobble * worldLength;
          x += radius * Math.cos(angle);
          y += radius * Math.sin(angle);
        }
        p[i * 2] = x;
        p[i * 2 + 1] = y;
      }
      for (let i = links.length - 1; i >= 0; i--) {
        const l = links[i];
        this.push(
          p[l.from * 2],
          p[l.from * 2 + 1],
          p[l.to * 2],
          p[l.to * 2 + 1],
          l.rule,
          level - 1,
          l.mirror ? -flip : flip,
          mix(hash, i),
        );
      }
    }
    return this.top === 0;
  }
}

export type Box = { minX: number; minY: number; maxX: number; maxY: number };

/** The box around what a focus draws, in world units, from a quick coarse drawing. */
export function measure(doc: Doc, focus: Focus, budget = 60_000): Box | null {
  const seedBox = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const grow = (box: Box, x: number, y: number) => {
    box.minX = Math.min(box.minX, x);
    box.minY = Math.min(box.minY, y);
    box.maxX = Math.max(box.maxX, x);
    box.maxY = Math.max(box.maxY, y);
  };
  const shape = focus === "start" ? doc.start : doc.rules[focus];
  for (const n of shape.nodes) grow(seedBox, n.x, n.y);
  if (!Number.isFinite(seedBox.minX)) return null;
  const size = Math.max(seedBox.maxX - seedBox.minX, seedBox.maxY - seedBox.minY, 1e-6);
  const scale = 400 / size;
  const unhidden = { ...doc, rules: doc.rules.map((r) => ({ ...r, hidden: false })) };
  // A drawing too big for the budget is measured again with coarser segments: a partial run would
  // see only the first branches and crop the rest.
  let visible = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (let detail = 3, tries = 0; tries < 6; detail *= 4, tries++) {
    const run = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    const frame: Frame = { width: 0, height: 0, camera: { x: 0, y: 0, scale }, detail, cull: false };
    const finished = new Expansion(unhidden, focus, frame).step(budget, (x1, y1, x2, y2) => {
      grow(run, x1 / scale, y1 / scale);
      grow(run, x2 / scale, y2 / scale);
    });
    visible = run;
    if (finished) break;
  }
  const box = { ...seedBox };
  if (!Number.isFinite(visible.minX)) return box;
  grow(box, visible.minX, visible.minY);
  grow(box, visible.maxX, visible.maxY);
  return box;
}

/** A camera that fits a box into a rectangle of the canvas, with a margin. */
export function fit(box: Box, canvas: { width: number; height: number }, area: { x: number; y: number; width: number; height: number }): Camera {
  const w = Math.max(box.maxX - box.minX, 1e-6);
  const h = Math.max(box.maxY - box.minY, 1e-6);
  const margin = Math.min(48, Math.min(area.width, area.height) * 0.08);
  const scale = Math.min((area.width - margin * 2) / w, (area.height - margin * 2) / h);
  const cx = (box.minX + box.maxX) / 2;
  const cy = (box.minY + box.maxY) / 2;
  const ax = area.x + area.width / 2;
  const ay = area.y + area.height / 2;
  return { x: cx - (ax - canvas.width / 2) / scale, y: cy - (ay - canvas.height / 2) / scale, scale };
}

/** The part of a 2D context the painter uses; both the page's and the worker's contexts have it. */
type Context2D = Pick<
  OffscreenCanvasRenderingContext2D,
  "globalAlpha" | "fillStyle" | "strokeStyle" | "lineWidth" | "lineCap" | "fillRect" | "beginPath" | "moveTo" | "lineTo" | "stroke"
>;

type Batch = { color: string; width: number; coords: number[] };

/** Draws segments on a 2D canvas, a path per colour and width. */
export class CanvasPainter {
  private batches = new Map<number, Batch>();
  /** Segments waiting to be stroked. */
  pending = 0;

  constructor(
    private ctx: Context2D,
    private doc: Doc,
    private pixelRatio: number,
  ) {}

  readonly sink: Sink = (x1, y1, x2, y2, rule, length) => {
    const width =
      this.doc.width === "scaled" ? Math.max(1, Math.round(length / 10 / this.pixelRatio)) : 1;
    const key = rule * 4096 + Math.min(width, 4095);
    let batch = this.batches.get(key);
    if (!batch) {
      batch = { color: this.doc.rules[rule].color, width: width * this.pixelRatio, coords: [] };
      this.batches.set(key, batch);
    }
    batch.coords.push(x1, y1, x2, y2);
    this.pending++;
  };

  clear(width: number, height: number) {
    const ctx = this.ctx;
    ctx.globalAlpha = 1;
    ctx.fillStyle = BACKGROUNDS[this.doc.background];
    ctx.fillRect(0, 0, width, height);
  }

  flush() {
    this.pending = 0;
    const ctx = this.ctx;
    ctx.globalAlpha = this.doc.opacity;
    ctx.lineCap = "round";
    for (const batch of this.batches.values()) {
      if (batch.coords.length === 0) continue;
      ctx.strokeStyle = batch.color;
      ctx.lineWidth = batch.width;
      const c = batch.coords;
      // Wide segments are stroked one by one, as in 2014, so their round ends overlap into darker
      // joints. Thin ones share a path, which is much faster.
      const single = batch.width >= 3 * this.pixelRatio;
      ctx.beginPath();
      for (let i = 0; i < c.length; i += 4) {
        ctx.moveTo(c[i], c[i + 1]);
        ctx.lineTo(c[i + 2], c[i + 3]);
        if (single) {
          ctx.stroke();
          ctx.beginPath();
        }
      }
      if (!single) ctx.stroke();
      batch.coords.length = 0;
    }
  }
}
