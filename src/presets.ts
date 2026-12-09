import { anchors, PALETTE, type Doc, type Link, type Node, type Rule } from "./model";

type N = [x: number, y: number, wobble?: number];
type L = [from: number, to: number, rule: number, mirror?: boolean];

const nodes = (list: N[]): Node[] => list.map(([x, y, wobble = 0]) => ({ x, y, wobble }));
const links = (list: L[]): Link[] => list.map(([from, to, rule, mirror = false]) => ({ from, to, rule, mirror }));

/** A rule: its own nodes come after the two anchors, (0, 0) and (1, 0), which are nodes 0 and 1. */
const rule = (index: number, own: N[], list: L[], hidden = false): Rule => ({
  color: PALETTE[index],
  hidden,
  nodes: [...anchors(), ...nodes(own)],
  links: links(list),
});

const line = (): Rule => ({ color: PALETTE[0], hidden: false, nodes: anchors(), links: [] });

const base = { seed: 1, detail: 1, opacity: 0.8, width: "scaled" as const, background: "light" as const };

/** One segment of rule A, from bottom to top. */
const upright = { nodes: nodes([[0, 0.5], [0, -0.5]]), links: links([[0, 1, 1]]) };
/** One segment of rule A, from left to right. */
const across = { nodes: nodes([[-0.5, 0], [0.5, 0]]), links: links([[0, 1, 1]]) };

const h = Math.sqrt(3);

export type Preset = { name: string; doc: Doc };

// The ones marked "book" are rebuilt from the setups in github.com/nicu-chiciuc/iterseg-book.
export const PRESETS: Preset[] = [
  {
    name: "Snowflake",
    doc: {
      ...base,
      depth: 6,
      width: "thin",
      start: {
        nodes: nodes([
          [0, -1 / h],
          [0.5, 0.5 / h],
          [-0.5, 0.5 / h],
        ]),
        links: links([
          [0, 1, 1],
          [1, 2, 1],
          [2, 0, 1],
        ]),
      },
      rules: [
        line(),
        rule(
          1,
          [
            [1 / 3, 0],
            [0.5, -h / 6],
            [2 / 3, 0],
          ],
          [
            [0, 2, 1],
            [2, 3, 1],
            [3, 4, 1],
            [4, 1, 1],
          ],
        ),
      ],
    },
  },
  {
    // book: simple spirals
    name: "Spiral",
    doc: {
      ...base,
      depth: 40,
      start: across,
      rules: [
        line(),
        rule(
          1,
          [[1.8, 0.5]],
          [
            [0, 1, 0],
            [1, 2, 1],
          ],
        ),
      ],
    },
  },
  {
    // book: more interesting spirals, two rules that call each other
    name: "Zigzag",
    doc: {
      ...base,
      depth: 40,
      start: upright,
      rules: [
        line(),
        rule(
          1,
          [[1.25, 1.13]],
          [
            [0, 1, 0],
            [1, 2, 2],
          ],
        ),
        rule(
          2,
          [[1.59, -0.6]],
          [
            [0, 1, 0],
            [1, 2, 1],
          ],
        ),
      ],
    },
  },
  {
    // book: a geometric tree, branches 120 degrees apart
    name: "Tree",
    doc: {
      ...base,
      depth: 12,
      start: upright,
      rules: [
        line(),
        rule(
          1,
          [
            [1.31, -0.537],
            [1.31, 0.537],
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
  {
    // book: a tree with two rules, two branches then three
    name: "Two trees",
    doc: {
      ...base,
      depth: 9,
      start: upright,
      rules: [
        line(),
        rule(
          1,
          [
            [1.865, -0.508],
            [1.286, 0.492],
          ],
          [
            [0, 1, 0],
            [1, 2, 2],
            [1, 3, 2],
          ],
        ),
        rule(
          2,
          [
            [1.222, -0.389],
            [1.444, 0],
            [1.222, 0.389],
          ],
          [
            [0, 1, 0],
            [1, 2, 1],
            [1, 3, 1],
            [1, 4, 1],
          ],
        ),
      ],
    },
  },
  {
    // book: randomness, a tree whose branch ends wobble
    name: "Random tree",
    doc: {
      ...base,
      seed: 4,
      depth: 10,
      start: upright,
      rules: [
        line(),
        rule(
          1,
          [
            [1.395, -0.395, 0.18],
            [1.593, 0.299, 0.18],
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
  {
    // book: randomness, a straight spiral whose next step wobbles
    name: "Random path",
    doc: {
      ...base,
      seed: 2,
      depth: 30,
      start: across,
      rules: [
        line(),
        rule(
          1,
          [[1.865, 0, 0.47]],
          [
            [0, 1, 0],
            [1, 2, 1],
          ],
        ),
      ],
    },
  },
  {
    // book: the singleton and decorator patterns. A draws the dragon but is hidden; B has no links,
    // so its squares vanish at every level but the last.
    name: "Squares",
    doc: {
      ...base,
      depth: 9,
      width: "thin",
      start: across,
      rules: [
        line(),
        rule(
          1,
          [
            [0.5, -0.5],
            [0.5, -0.25],
            [0.75, 0],
            [0.5, 0.25],
            [0.25, 0],
          ],
          [
            [0, 2, 1],
            [1, 2, 1],
            [3, 4, 2],
            [4, 5, 2],
            [5, 6, 2],
            [6, 3, 2],
          ],
          true,
        ),
        rule(2, [], []),
      ],
    },
  },
  {
    // book: case study, the ray dragon. Neither ray touches the ends.
    name: "Ray dragon",
    doc: {
      ...base,
      depth: 14,
      width: "thin",
      start: across,
      rules: [
        line(),
        rule(
          1,
          [
            [0.5, -0.5],
            [0.5, 0.5],
          ],
          [
            [0, 2, 1],
            [1, 3, 1],
          ],
        ),
      ],
    },
  },
  {
    // book: unconnected figures, a triangle that touches neither end
    name: "Unconnected",
    doc: {
      ...base,
      depth: 7,
      width: "thin",
      start: upright,
      rules: [
        line(),
        rule(
          1,
          [
            [0.208, -0.122],
            [0.561, 0.324],
            [0.667, -0.214],
          ],
          [
            [2, 3, 1],
            [2, 4, 1],
            [4, 3, 1],
          ],
        ),
      ],
    },
  },
  {
    name: "Dragon",
    doc: {
      ...base,
      depth: 14,
      width: "thin",
      start: across,
      rules: [
        line(),
        rule(
          2,
          [[0.5, -0.5]],
          [
            [0, 2, 1],
            [1, 2, 1],
          ],
        ),
      ],
    },
  },
  {
    name: "Lévy C",
    doc: {
      ...base,
      depth: 14,
      width: "thin",
      start: { nodes: nodes([[-0.5, 0.25], [0.5, 0.25]]), links: links([[0, 1, 1]]) },
      rules: [
        line(),
        rule(
          1,
          [[0.5, -0.5]],
          [
            [0, 2, 1],
            [2, 1, 1],
          ],
        ),
      ],
    },
  },
  {
    name: "Arrowhead",
    doc: {
      ...base,
      depth: 8,
      width: "thin",
      start: { nodes: nodes([[-0.5, 0.4], [0.5, 0.4]]), links: links([[0, 1, 1]]) },
      rules: [
        line(),
        rule(
          1,
          [
            [0.25, -h / 4],
            [0.75, -h / 4],
          ],
          [
            [0, 2, 1, true],
            [2, 3, 1],
            [3, 1, 1, true],
          ],
        ),
      ],
    },
  },
  {
    name: "Island",
    doc: {
      ...base,
      seed: 7,
      depth: 8,
      width: "thin",
      start: {
        nodes: nodes([
          [-0.5, -0.5],
          [0.5, -0.5],
          [0.5, 0.5],
          [-0.5, 0.5],
        ]),
        links: links([
          [0, 1, 1],
          [1, 2, 1],
          [2, 3, 1],
          [3, 0, 1],
        ]),
      },
      rules: [
        line(),
        rule(
          2,
          [
            [1 / 3, 0, 0.18],
            [0.5, -0.08, 0.24],
            [2 / 3, 0, 0.18],
          ],
          [
            [0, 2, 1],
            [2, 3, 1],
            [3, 4, 1],
            [4, 1, 1],
          ],
        ),
      ],
    },
  },
];
