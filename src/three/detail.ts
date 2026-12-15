import type { Doc3 } from "./model";

/** Inward-facing world planes, and the camera's positive depth plane in world coordinates. */
export type DetailView = {
  planes: number[][];
  depth: number[];
  focalPixels: number;
  minPixels: number;
};

type Unit = { nodes: Float64Array; wobble: Float64Array };

/** Conservative radius about each segment's midpoint, in segment lengths. A child can
 * extend outside its parent. Include both the centre drift and stretch caused by wobble. */
export function reach(doc: Doc3, units: Unit[]) {
  const { height, depth, place } = doc.look;
  const radius =
    place === "corner"
      ? Math.hypot(0.5, height, depth)
      : Math.hypot(0.5, height / 2, depth / 2) + Math.min(height, depth) / 2;
  const bounds = units.map(() => new Float64Array(doc.depth + 1).fill(radius));
  for (let level = 1; level <= doc.depth; level++) {
    for (let i = 1; i < units.length; i++) {
      const { nodes: n, wobble } = units[i];
      for (const { from, to, rule } of doc.rules[i].links) {
        const a = from * 3,
          b = to * 3;
        const slack = wobble[from] + wobble[to];
        const offset = (Math.hypot(n[a] + n[b] - 1, n[a + 1] + n[b + 1], n[a + 2] + n[b + 2]) + slack) / 2;
        const span = Math.hypot(n[a] - n[b], n[a + 1] - n[b + 1], n[a + 2] - n[b + 2]) + slack;
        bounds[i][level] = Math.max(bounds[i][level], offset + span * bounds[rule][level - 1]);
      }
    }
  }
  return bounds;
}

/** A max heap of offsets into the expansion stack. Refining the largest visible segment
 * first leaves a complete drawing at every budget, even for rules with unequal scales. */
export class DetailQueue {
  private heap: Uint32Array;
  private scores: Float64Array;
  private spare: number[] = [];
  private next = 0;
  count = 0;
  culled = false;
  constructor(
    private view: DetailView,
    private bounds: Float64Array[],
    capacity: number,
  ) {
    this.heap = new Uint32Array(capacity);
    this.scores = new Float64Array(capacity);
  }

  insert(x: number, y: number, z: number, length: number, rule: number, level: number) {
    const { planes, depth: d, focalPixels, minPixels } = this.view;
    const distance = d[0] * x + d[1] * y + d[2] * z + d[3];
    const pixel = Math.max(distance, 0) / focalPixels;
    const radius = this.bounds[rule][level] * length + 2 * pixel;
    for (const p of planes) {
      if (p[0] * x + p[1] * y + p[2] * z + p[3] < -radius) {
        this.culled = true;
        return -1;
      }
    }
    const slot = this.spare.pop() ?? this.next++;
    // The nearer end can be much larger on screen than the midpoint.
    const size = (length * focalPixels) / Math.max(distance - length * 0.5, 1e-12);
    const score = rule && level && size > minPixels ? size : 0;
    this.scores[slot] = score;
    let i = this.count++;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.scores[this.heap[parent]] >= score) break;
      this.heap[i] = this.heap[parent];
      i = parent;
    }
    this.heap[i] = slot;
    return slot;
  }

  take() {
    const first = this.heap[0];
    const last = this.heap[--this.count];
    let i = 0;
    while (2 * i + 1 < this.count) {
      let child = 2 * i + 1;
      if (child + 1 < this.count && this.scores[this.heap[child + 1]] > this.scores[this.heap[child]]) child++;
      if (this.scores[this.heap[child]] <= this.scores[last]) break;
      this.heap[i] = this.heap[child];
      i = child;
    }
    this.heap[i] = last;
    this.spare.push(first);
    return first;
  }

  shouldSplit(slot: number) {
    return this.scores[slot] > 0;
  }
}
