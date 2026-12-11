import type { Doc } from "../model";
import { PRESETS as FLAT } from "../presets";
import { anchors, PALETTE, point, type Doc3, type Link3, type Node3, type Rule3, type Shape3 } from "./model";

export type Preset3 = { name: string; source: string; doc: Doc3 };
export type Section3 = { title: string; presets: Preset3[] };

type N = [x: number, y: number, z?: number, wobble?: number];
type L = [from: number, to: number, rule: number, twist?: number, mirror?: boolean];

const nodes = (list: N[]): Node3[] => list.map(([x, y, z = 0, w = 0]) => point(x, y, z, w));
const links = (list: L[]): Link3[] =>
  list.map(([from, to, rule, twist = 0, mirror = false]) => ({ from, to, rule, twist, mirror }));
const shape = (n: N[], l: L[]): Shape3 => ({ nodes: nodes(n), links: links(l) });
/** A rule: its own nodes come after its two ends, (0, 0, 0) and (1, 0, 0), which are nodes 0 and 1. */
const rule = (index: number, own: N[], list: L[], hidden = false): Rule3 => ({
  color: PALETTE[index],
  hidden,
  nodes: [...anchors(), ...nodes(own)],
  links: links(list),
});
const line = (): Rule3 => ({ color: PALETTE[0], hidden: false, nodes: anchors(), links: [] });

/** Boxes as thick as a seventh of their length show each segment's frame, and its twist. */
const box = { kind: "box" as const, height: 0.14, depth: 0.14 };
const base = { seed: 1, depth: 30, budget: 1_000_000, opacity: 0.85, background: "light" as const, look: box };

/** A 2D preset in 3D: flat, and with every rule's links twisted by `twist` degrees. */
function lift(name: string, twist = 0, look: Partial<Doc3> = {}): Doc3 {
  const flat = FLAT.find((p) => p.name === name);
  if (!flat) throw new Error(`No 2D preset is called ${name}.`);
  return fromFlat(flat.doc, twist, look);
}

export function fromFlat(doc: Doc, twist = 0, look: Partial<Doc3> = {}): Doc3 {
  return {
    ...base,
    seed: doc.seed,
    depth: doc.depth,
    opacity: doc.opacity,
    background: doc.background,
    start: {
      nodes: doc.start.nodes.map((n) => point(n.x, n.y, 0, n.wobble)),
      links: doc.start.links.map((l) => ({ ...l, twist: 0 })),
    },
    rules: doc.rules.map((r) => ({
      color: r.color,
      hidden: r.hidden,
      nodes: r.nodes.map((n) => point(n.x, n.y, 0, n.wobble)),
      links: r.links.map((l) => ({ ...l, twist: l.rule === 0 ? 0 : twist })),
    })),
    ...look,
  };
}

// Solids for start shapes, each edge one segment of rule A.
const r3 = Math.sqrt(3);
const tetra = shape(
  [[0, -1, 0], [0.9428, 0.3333, 0], [-0.4714, 0.3333, 0.8165], [-0.4714, 0.3333, -0.8165]],
  [[0, 1, 1], [0, 2, 1], [0, 3, 1], [1, 2, 1], [2, 3, 1], [3, 1, 1]],
);
const cube = shape(
  [[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5], [-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]],
  [[0, 1, 1], [1, 2, 1], [2, 3, 1], [3, 0, 1], [4, 5, 1], [5, 6, 1], [6, 7, 1], [7, 4, 1], [0, 4, 1], [1, 5, 1], [2, 6, 1], [3, 7, 1]],
);
const octa = shape(
  [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]],
  [[0, 2, 1], [2, 1, 1], [1, 3, 1], [3, 0, 1], [0, 4, 1], [4, 1, 1], [1, 5, 1], [5, 0, 1], [2, 4, 1], [4, 3, 1], [3, 5, 1], [5, 2, 1]],
);
/** One upright segment of rule A, from the ground up. */
const trunk = shape([[0, 0.5, 0], [0, -0.5, 0]], [[0, 1, 1]]);

/** A branch that splits into `count` branches around itself, each leaning out by `lean` degrees. */
function tree(count: number, lean: number, at: number, reach: number, wobble = 0, turn = 0): Rule3 {
  const own: N[] = [[at, 0]];
  const list: L[] = [[0, 2, 0], [2, 1, 1, turn]];
  const t = (lean * Math.PI) / 180;
  for (let k = 0; k < count; k++) {
    const phi = (k / count) * 2 * Math.PI;
    own.push([at + reach * Math.cos(t), reach * Math.sin(t) * Math.cos(phi), reach * Math.sin(t) * Math.sin(phi), wobble]);
    list.push([2, 3 + k, 1, turn]);
  }
  return rule(1, own, list);
}

export const SECTIONS3: Section3[] = [
  {
    title: "Trees",
    presets: [
      { name: "Three-way tree", source: "", doc: { ...base, start: trunk, rules: [line(), tree(3, 38, 0.4, 0.55)] } },
      { name: "Twisting tree", source: "", doc: { ...base, start: trunk, rules: [line(), tree(2, 32, 0.35, 0.6, 0, 90)] } },
      { name: "Windblown tree", source: "", doc: { ...base, seed: 7, start: trunk, rules: [line(), tree(3, 40, 0.4, 0.55, 0.12, 35)] } },
      { name: "Five-way bush", source: "", doc: { ...base, start: trunk, rules: [line(), tree(5, 55, 0.3, 0.45)] } },
    ],
  },
  {
    title: "Turned curves",
    presets: [
      { name: "Turned Koch curve", source: "Koch, 1904, twisted 90°", doc: lift("Koch curve", 90) },
      { name: "Turned dragon", source: "Heighway dragon, twisted 90°", doc: lift("Heighway dragon", 90) },
      { name: "Turned Lévy curve", source: "Lévy C curve, twisted 90°", doc: lift("Lévy C curve", 90) },
      { name: "Turned terdragon", source: "Terdragon, twisted 120°", doc: lift("Terdragon", 120) },
      { name: "Turned Peano curve", source: "Peano curve, twisted 90°", doc: lift("Peano curve", 90) },
      { name: "Turned plant", source: "Plant f, twisted 90°", doc: lift("Plant f", 90) },
    ],
  },
  {
    title: "Solids",
    presets: [
      {
        name: "Koch tetrahedron",
        source: "",
        doc: { ...base, start: tetra, rules: [line(), rule(1, [[1 / 3, 0], [0.5, 0, r3 / 6], [2 / 3, 0]], [[0, 2, 1], [2, 3, 1], [3, 4, 1], [4, 1, 1]])] },
      },
      {
        name: "Crumpled cube",
        source: "",
        doc: {
          ...base,
          start: cube,
          rules: [line(), rule(1, [[1 / 3, 0], [1 / 3, 1 / 3], [2 / 3, 1 / 3], [2 / 3, 0]], [[0, 2, 1, 90], [2, 3, 1, 90], [3, 4, 1, 90], [4, 5, 1, 90], [5, 1, 1, 90]])],
        },
      },
      {
        name: "Dragon octahedron",
        source: "",
        doc: { ...base, start: octa, rules: [line(), rule(1, [[0.5, 0.5]], [[0, 2, 1, 90], [2, 1, 1, 90, true]])] },
      },
    ],
  },
  {
    title: "Flat, as in 2D",
    presets: [
      { name: "Koch snowflake", source: "Koch, 1904", doc: lift("Koch snowflake") },
      { name: "Heighway dragon", source: "The Algorithmic Beauty of Plants, fig. 1.10a", doc: lift("Heighway dragon") },
      { name: "Plant f", source: "The Algorithmic Beauty of Plants, fig. 1.24f", doc: lift("Plant f") },
    ],
  },
];

export const PRESETS3: Preset3[] = SECTIONS3.flatMap((s) => s.presets);
