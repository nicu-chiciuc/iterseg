import type { Doc } from "../model";
import { PRESETS as FLAT } from "../presets";
import { anchors, PALETTE, point, type Doc3, type Link3, type Look, type Node3, type Rule3, type Shape3 } from "./model";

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
const box: Look = { kind: "box", height: 0.14, depth: 0.14, place: "center" };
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

/** The input cube: one segment along x, whose frame is the unit cube with y down and z away. */
const unitCube = shape([[0, 0, 0], [1, 0, 0]], [[0, 1, 1]]);
/** Cubes drawn whole, with the segment on their edge: each rule's frame shows as its cube. */
const cubeLook: Look = { kind: "box", height: 1, depth: 1, place: "corner" };
/** Squares: cubes with no depth. */
const squareLook: Look = { kind: "box", height: 1, depth: 0, place: "corner" };

type C = [x: number, y: number, z: number, size: number];

/**
 * A rule made of smaller cubes inside the unit cube, as in an iterated function system: each is
 * its corner and its side. Its segment runs along x from that corner, so its frame is that cube.
 */
function cubes(index: number, list: C[], extra: L[] = []): Rule3 {
  const own: N[] = [];
  const all = () => [[0, 0, 0], [1, 0, 0], ...own];
  const at = (x: number, y: number, z: number) => {
    const i = all().findIndex(([a, b, c]) => Math.abs(a - x) < 1e-9 && Math.abs(b - y) < 1e-9 && Math.abs((c ?? 0) - z) < 1e-9);
    if (i >= 0) return i;
    own.push([x, y, z]);
    return all().length - 1;
  };
  const list2: L[] = list.map(([x, y, z, s]) => [at(x, y, z), at(x + s, y, z), index]);
  return rule(index, own, [...extra, ...list2]);
}

const thirds = [0, 1 / 3, 2 / 3];
/** The 27 thirds of the cube, with how many of their coordinates are in the middle. */
const third = (x: number, y: number, z: number): { c: C; middle: number } => ({ c: [x, y, z, 1 / 3], middle: [x, y, z].filter((v) => v === 1 / 3).length });
const grid3 = thirds.flatMap((x) => thirds.flatMap((y) => thirds.map((z) => third(x, y, z))));
const corner3 = (c: C) => c.slice(0, 3).every((v) => v !== 1 / 3);
/** Eight corner cubes and twelve edge cubes. The shader lab uses the same
 * opening parameter and can hand the rule back to the free-form editor. */
export function jerusalem(gap = (Math.SQRT2 - 1) ** 2): Doc3 {
  const corner = (1 - gap) / 2;
  const ends = [0, 1 - corner];
  const sides = [0, 1 - gap];
  const children: C[] = [
    ...ends.flatMap(x => ends.flatMap(y => ends.map((z): C => [x, y, z, corner]))),
    ...sides.flatMap(p => sides.flatMap((q): C[] => [[corner, p, q, gap], [p, corner, q, gap], [p, q, corner, gap]])),
  ];
  return { ...base, depth: 5, look: cubeLook, start: unitCube, rules: [line(), cubes(1, children)] };
}

const sections: Section3[] = [
  {
    title: "Cubes",
    presets: [
      {
        name: "Menger sponge",
        source: "Menger, 1926: 20 of 27 thirds",
        doc: { ...base, depth: 4, look: cubeLook, start: unitCube, rules: [line(), cubes(1, grid3.filter((g) => g.middle < 2).map((g) => g.c))] },
      },
      {
        name: "Jerusalem cube",
        source: "Baird, 2011: corner cubes √2−1, edge cubes (√2−1)²",
        doc: jerusalem(),
      },
      {
        name: "Mosely snowflake",
        source: "Mosely: 19 of 27, without the corners",
        doc: { ...base, depth: 4, look: cubeLook, start: unitCube, rules: [line(), cubes(1, grid3.filter((g) => !corner3(g.c)).map((g) => g.c))] },
      },
      {
        name: "Sierpinski–Menger snowflake",
        source: "The 8 corners and the centre",
        doc: { ...base, depth: 5, look: cubeLook, start: unitCube, rules: [line(), cubes(1, grid3.filter((g) => corner3(g.c) || g.middle === 3).map((g) => g.c))] },
      },
      {
        name: "Vicsek cube",
        source: "Vicsek: the centre and the 6 faces",
        doc: { ...base, depth: 5, look: cubeLook, start: unitCube, rules: [line(), cubes(1, grid3.filter((g) => g.middle >= 2).map((g) => g.c))] },
      },
      {
        name: "Cantor dust",
        source: "Cantor: the 8 corner thirds",
        doc: { ...base, depth: 5, look: cubeLook, start: unitCube, rules: [line(), cubes(1, grid3.filter((g) => corner3(g.c)).map((g) => g.c))] },
      },
      {
        name: "Cube tetrix",
        source: "4 half cubes on alternate corners",
        doc: {
          ...base,
          depth: 7,
          look: cubeLook,
          start: unitCube,
          rules: [line(), cubes(1, [[0, 0, 0, 0.5], [0.5, 0.5, 0], [0.5, 0, 0.5], [0, 0.5, 0.5]].map(([x, y, z]): C => [x, y, z, 0.5]))],
        },
      },
    ],
  },
  {
    title: "Squares",
    presets: [
      {
        name: "Sierpinski carpet",
        source: "Sierpinski, 1916: 8 of 9 thirds",
        doc: {
          ...base,
          depth: 5,
          look: squareLook,
          start: unitCube,
          rules: [line(), cubes(1, thirds.flatMap((x) => thirds.map((y): C => [x, y, 0, 1 / 3])).filter(([x, y]) => !(x === 1 / 3 && y === 1 / 3)))],
        },
      },
      {
        name: "Vicsek fractal",
        source: "Vicsek, 1983: the centre and 4 sides",
        doc: {
          ...base,
          depth: 5,
          look: squareLook,
          start: unitCube,
          rules: [line(), cubes(1, thirds.flatMap((x) => thirds.map((y): C => [x, y, 0, 1 / 3])).filter(([x, y]) => x === 1 / 3 || y === 1 / 3))],
        },
      },
      {
        name: "Pythagoras tree",
        source: "Bosman, 1942",
        // The square itself, then a square on each side of a right triangle on its top.
        doc: {
          ...base,
          depth: 12,
          look: squareLook,
          start: shape([[1, 0, 0], [0, 0, 0]], [[0, 1, 1]]),
          rules: [line(), rule(1, [[0, 1], [0.5, 1.5], [1, 1]], [[0, 1, 0], [2, 3, 1], [3, 4, 1]])],
        },
      },
    ],
  },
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

// The same editable documents, with a surface finish and room to refine on zoom.
function surface(name: string, color: string, roundness: number, depth: number, stem = color): Preset3 {
  const preset = sections.flatMap(s => s.presets).find(p => p.name === name)!;
  const doc = preset.doc;
  return {
    ...preset,
    doc: {
      ...doc, depth, opacity: 1, background: "dark", look: { ...doc.look, kind: "surface", roundness },
      rules: doc.rules.map((r,i) => ({ ...r, color: i ? color : stem })),
    },
  };
}
const studies = [
  surface("Windblown tree", "#63d7af", 1, 16, "#ce8c58"),
  surface("Turned dragon", "#6faefb", 1, 24),
  surface("Jerusalem cube", "#efb376", 0.19, 9),
];
export const SECTIONS3: Section3[] = [
  { title: "Surfaces", presets: studies },
  ...sections.map(section => ({
    ...section,
    presets: section.presets.filter(p => !studies.some(s => s.name === p.name)),
  })),
];

export const PRESETS3: Preset3[] = SECTIONS3.flatMap((s) => s.presets);
