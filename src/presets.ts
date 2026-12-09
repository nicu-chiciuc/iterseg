import { fromLSystem } from "./lsystem";
import { anchors, PALETTE, type Doc, type Link, type Node, type Rule } from "./model";

export type Preset = { name: string; source: string; doc: Doc };
export type Section = { title: string; presets: Preset[] };

type N = [x: number, y: number, wobble?: number];
type L = [from: number, to: number, rule: number, mirror?: boolean];

const nodes = (list: N[]): Node[] => list.map(([x, y, wobble = 0]) => ({ x, y, wobble }));
const links = (list: L[]): Link[] => list.map(([from, to, rule, mirror = false]) => ({ from, to, rule, mirror }));

/** A rule: its own nodes come after the two ends, (0, 0) and (1, 0), which are nodes 0 and 1. */
const rule = (index: number, own: N[], list: L[], hidden = false): Rule => ({
  color: PALETTE[index],
  hidden,
  nodes: [...anchors(), ...nodes(own)],
  links: links(list),
});
const line = (): Rule => ({ color: PALETTE[0], hidden: false, nodes: anchors(), links: [] });

const base = { seed: 1, detail: 1, opacity: 0.85, width: "scaled" as const, background: "light" as const };
const thin = { width: "thin" as const };
const scaled = { width: "scaled" as const };

/** One segment of rule A, from bottom to top. */
const upright = { nodes: nodes([[0, 0.5], [0, -0.5]]), links: links([[0, 1, 1]]) };
/** One segment of rule A, from left to right. */
const across = { nodes: nodes([[-0.5, 0], [0.5, 0]]), links: links([[0, 1, 1]]) };

/** Deep enough that the smallest segment, not the depth, ends most drawings. */
const DEEP = 20;

const ABOP = "The Algorithmic Beauty of Plants";
const phi = (1 + Math.sqrt(5)) / 2;
const golden = Math.pow(1 / phi, 1 / phi);
const goldenAngle = Math.acos((1 + golden ** 2 - golden ** 4) / (2 * golden));

export const SECTIONS: Section[] = [
  {
    title: "Koch curves",
    presets: [
      { name: "Koch snowflake", source: "Koch, 1904", doc: fromLSystem({ heading: 180, angle: 60, axiom: "F--F--F", rules: { F: "F+F--F+F" }, n: DEEP }, thin) },
      { name: "Koch curve", source: "Koch, 1904", doc: fromLSystem({ angle: 60, axiom: "F", rules: { F: "F+F--F+F" }, n: DEEP }, thin) },
      { name: "Anti-snowflake", source: "Koch, 1904", doc: fromLSystem({ angle: 60, axiom: "F++F++F", rules: { F: "F+F--F+F" }, n: DEEP }, thin) },
      { name: "Cesàro curve", source: "Cesàro, 1905; Mandelbrot", doc: fromLSystem({ angle: 85, axiom: "F", rules: { F: "F+F--F+F" }, n: DEEP }, thin) },
      { name: "Cesàro square", source: "Mandelbrot", doc: fromLSystem({ angle: 85, axiom: "F+++F+++F+++F", rules: { F: "F+F--F+F" }, n: DEEP }, thin) },
      { name: "Quadratic snowflake", source: `${ABOP}, fig. 1.7b`, doc: fromLSystem({ heading: 90, angle: 90, axiom: "-F", rules: { F: "F+F-F-F+F" }, n: DEEP }, thin) },
      { name: "Quadratic Koch island", source: `${ABOP}, fig. 1.6`, doc: fromLSystem({ heading: 90, angle: 90, axiom: "F-F-F-F", rules: { F: "F-F+F+FF-F-F+F" }, n: DEEP }, thin) },
      { name: "32-segment island", source: `${ABOP}, fig. 1.7a`, doc: fromLSystem({ heading: 90, angle: 90, axiom: "F-F-F-F", rules: { F: "F+FF-FF-F-F+F+FF-F-F+F+FF+FF-F" }, n: DEEP }, thin) },
      { name: "Minkowski sausage", source: "Mandelbrot", doc: fromLSystem({ angle: 90, axiom: "F", rules: { F: "F+F-F-FF+F+F-F" }, n: DEEP }, thin) },
      { name: "Islands and lakes", source: `${ABOP}, fig. 1.8`, doc: fromLSystem({ heading: 90, angle: 90, axiom: "F+F+F+F", rules: { F: "F+f-FF+F+FF+Ff+FF-f+FF-F-FF-Ff-FFF", f: "ffffff" }, n: DEEP }, thin) },
      { name: "Koch sequence a", source: `${ABOP}, fig. 1.9a`, doc: fromLSystem({ heading: 90, angle: 90, axiom: "F-F-F-F", rules: { F: "FF-F-F-F-F-F+F" }, n: DEEP }, thin) },
      { name: "Koch sequence b", source: `${ABOP}, fig. 1.9b`, doc: fromLSystem({ heading: 90, angle: 90, axiom: "F-F-F-F", rules: { F: "FF-F-F-F-FF" }, n: DEEP }, thin) },
      { name: "Koch sequence c", source: `${ABOP}, fig. 1.9c`, doc: fromLSystem({ heading: 90, angle: 90, axiom: "F-F-F-F", rules: { F: "FF-F+F-F-FF" }, n: 3 }, thin) },
      { name: "Koch sequence d", source: `${ABOP}, fig. 1.9d`, doc: fromLSystem({ heading: 90, angle: 90, axiom: "F-F-F-F", rules: { F: "FF-F--F-F" }, n: DEEP }, thin) },
      { name: "Koch sequence e", source: `${ABOP}, fig. 1.9e`, doc: fromLSystem({ heading: 90, angle: 90, axiom: "F-F-F-F", rules: { F: "F-FF--F-F" }, n: 5 }, thin) },
      { name: "Koch sequence f", source: `${ABOP}, fig. 1.9f`, doc: fromLSystem({ heading: 90, angle: 90, axiom: "F-F-F-F", rules: { F: "F-F+F-F-F" }, n: DEEP }, thin) },
      { name: "Pentadendrite", source: "McWorter", doc: fromLSystem({ angle: 72, axiom: "F", rules: { F: "F+F-F--F+F+F" }, n: DEEP }, thin) },
      { name: "Pentigree", source: "McWorter", doc: fromLSystem({ angle: 36, axiom: "F++F++F++F++F", rules: { F: "+F++F----F--F++F++F-" }, n: DEEP }, thin) },
    ],
  },
  {
    title: "Dragons",
    presets: [
      { name: "Heighway dragon", source: `${ABOP}, fig. 1.10a`, doc: fromLSystem({ heading: 90, angle: 90, axiom: "L", rules: { L: "L+R+", R: "-L-R" }, n: DEEP }, thin) },
      { name: "Twindragon", source: "Davis and Knuth, 1970", doc: fromLSystem({ angle: 90, axiom: "L++L", rules: { L: "L+R+", R: "-L-R" }, n: DEEP }, thin) },
      { name: "Lévy C curve", source: "Lévy, 1938", doc: fromLSystem({ angle: 45, axiom: "F", rules: { F: "+F--F+" }, n: DEEP }, thin) },
      { name: "Lévy tapestry", source: "Lévy, 1938", doc: fromLSystem({ angle: 45, axiom: "F++F++F++F", rules: { F: "+F--F+" }, n: DEEP }, thin) },
      { name: "Terdragon", source: "Davis and Knuth, 1970", doc: fromLSystem({ angle: 120, axiom: "F", rules: { F: "F+F-F" }, n: DEEP }, thin) },
      { name: "Fudgeflake", source: "Davis and Knuth, 1970", doc: fromLSystem({ angle: 120, axiom: "F+F+F", rules: { F: "F+F-F" }, n: DEEP }, thin) },
      {
        name: "Golden dragon",
        source: "Mandelbrot; segments in the ratio (1/φ)^(1/φ)",
        doc: {
          ...base,
          ...thin,
          depth: DEEP,
          start: across,
          rules: [
            line(),
            rule(
              1,
              [[golden * Math.cos(goldenAngle), -golden * Math.sin(goldenAngle)]],
              [
                [0, 2, 1],
                [1, 2, 1],
              ],
            ),
          ],
        },
      },
    ],
  },
  {
    title: "Space-filling",
    presets: [
      { name: "Peano curve", source: "Peano, 1890", doc: fromLSystem({ angle: 90, axiom: "F", rules: { F: "F+F-F-F-F+F+F+F-F" }, n: 3 }, thin) },
      { name: "Gosper curve", source: `${ABOP}, fig. 1.11a`, doc: fromLSystem({ heading: 90, angle: 60, axiom: "L", rules: { L: "L+R++R-L--LL-R+", R: "-L+RR++R+L--L-R" }, n: 4 }, thin) },
      {
        name: "E-curve",
        source: `${ABOP}, fig. 1.11b`,
        doc: fromLSystem({ heading: 90, angle: 90, axiom: "-R", rules: { L: "LL-R-R+L+L-R-RL+R+LLR-L+R+LL+R-LR-R-L+L+RR-", R: "+LL-R-R+L+LR+L-RR-L-R+RLL-R-LR+L+R-R-L+L+RR" }, n: 2 }, thin),
      },
      { name: "Sierpinski arrowhead", source: `${ABOP}, fig. 1.10b`, doc: fromLSystem({ angle: 60, axiom: "R", rules: { L: "R+L+R", R: "L-R-L" }, n: DEEP }, thin) },
      { name: "Sierpinski triangle", source: "Sierpinski, 1915", doc: fromLSystem({ angle: 120, axiom: "F-G-G", rules: { F: "F-G+F+G-F", G: "GG" }, n: DEEP }, thin) },
    ],
  },
  {
    title: "Plants and trees",
    presets: [
      { name: "Plant a", source: `${ABOP}, fig. 1.24a`, doc: fromLSystem({ angle: 25.7, axiom: "F", heading: 90, rules: { F: "F[+F]F[-F]F" }, n: DEEP }, scaled) },
      { name: "Plant b", source: `${ABOP}, fig. 1.24b`, doc: fromLSystem({ angle: 20, axiom: "F", heading: 90, rules: { F: "F[+F]F[-F][F]" }, n: DEEP }, scaled) },
      { name: "Plant c", source: `${ABOP}, fig. 1.24c`, doc: fromLSystem({ angle: 22.5, axiom: "F", heading: 90, rules: { F: "FF-[-F+F+F]+[+F-F-F]" }, n: 4 }, scaled) },
      { name: "Plant d", source: `${ABOP}, fig. 1.24d`, doc: fromLSystem({ angle: 20, axiom: "X", heading: 90, rules: { F: "FF", X: "F[+X]F[-X]+X" }, nodes: ["X"], n: DEEP }, scaled) },
      { name: "Plant e", source: `${ABOP}, fig. 1.24e`, doc: fromLSystem({ angle: 25.7, axiom: "X", heading: 90, rules: { F: "FF", X: "F[+X][-X]FX" }, nodes: ["X"], n: DEEP }, scaled) },
      { name: "Plant f", source: `${ABOP}, fig. 1.24f`, doc: fromLSystem({ angle: 22.5, axiom: "X", heading: 90, rules: { F: "FF", X: "F-[[X]+X]+F[+FX]-X" }, nodes: ["X"], n: DEEP }, scaled) },
      {
        name: "Pythagoras tree",
        source: "Bosman, 1942",
        doc: {
          ...base,
          ...thin,
          depth: DEEP,
          start: across,
          rules: [
            line(),
            rule(
              1,
              [
                [1, -1],
                [0, -1],
                [0.5, -1.5],
              ],
              [
                [0, 1, 0],
                [1, 2, 0],
                [3, 0, 0],
                [3, 4, 1],
                [4, 2, 1],
              ],
            ),
          ],
        },
      },
      {
        name: "H-tree",
        source: "Mandelbrot",
        doc: {
          ...base,
          ...thin,
          depth: DEEP,
          start: { nodes: nodes([[0, 0], [-0.5, 0], [0.5, 0]]), links: links([[0, 1, 1], [0, 2, 1]]) },
          rules: [
            line(),
            rule(
              1,
              [
                [1, -Math.SQRT1_2],
                [1, Math.SQRT1_2],
              ],
              [
                [0, 1, 0],
                [1, 2, 1],
                [1, 3, 1],
              ],
            ),
          ],
        },
      },
    ],
  },
  {
    title: "From the iterseg book",
    presets: [
      {
        name: "Spiral",
        source: "iterseg book: simple spirals",
        doc: { ...base, depth: 40, start: across, rules: [line(), rule(1, [[1.8, 0.5]], [[0, 1, 0], [1, 2, 1]])] },
      },
      {
        name: "Zigzag",
        source: "iterseg book: two rules that call each other",
        doc: {
          ...base,
          depth: 40,
          start: upright,
          rules: [line(), rule(1, [[1.25, 1.13]], [[0, 1, 0], [1, 2, 2]]), rule(2, [[1.59, -0.6]], [[0, 1, 0], [1, 2, 1]])],
        },
      },
      {
        name: "120° tree",
        source: "iterseg book: a geometric tree",
        doc: { ...base, depth: DEEP, start: upright, rules: [line(), rule(1, [[1.31, -0.537], [1.31, 0.537]], [[0, 1, 0], [1, 2, 1], [1, 3, 1]])] },
      },
      {
        name: "Two trees",
        source: "iterseg book: a tree with two rules",
        doc: {
          ...base,
          depth: DEEP,
          start: upright,
          rules: [
            line(),
            rule(1, [[1.865, -0.508], [1.286, 0.492]], [[0, 1, 0], [1, 2, 2], [1, 3, 2]]),
            rule(2, [[1.222, -0.389], [1.444, 0], [1.222, 0.389]], [[0, 1, 0], [1, 2, 1], [1, 3, 1], [1, 4, 1]]),
          ],
        },
      },
      {
        name: "Random tree",
        source: "iterseg book: randomness",
        doc: { ...base, seed: 4, depth: DEEP, start: upright, rules: [line(), rule(1, [[1.395, -0.395, 0.18], [1.593, 0.299, 0.18]], [[0, 1, 0], [1, 2, 1], [1, 3, 1]])] },
      },
      {
        // A draws the dragon but is hidden; B has no links, so its squares vanish at every level but the last.
        name: "Squares",
        source: "iterseg book: the singleton and decorator patterns",
        doc: {
          ...base,
          ...thin,
          depth: 9,
          start: across,
          rules: [
            line(),
            rule(1, [[0.5, -0.5], [0.5, -0.25], [0.75, 0], [0.5, 0.25], [0.25, 0]], [[0, 2, 1], [1, 2, 1], [3, 4, 2], [4, 5, 2], [5, 6, 2], [6, 3, 2]], true),
            rule(2, [], []),
          ],
        },
      },
      {
        name: "Ray dragon",
        source: "iterseg book: case study, two rays",
        doc: { ...base, ...thin, depth: DEEP, start: across, rules: [line(), rule(1, [[0.5, -0.5], [0.5, 0.5]], [[0, 2, 1], [1, 3, 1]])] },
      },
    ],
  },
];

export const PRESETS: Preset[] = SECTIONS.flatMap((s) => s.presets);
