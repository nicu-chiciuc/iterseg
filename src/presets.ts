import { anchors, type Doc, type Link, type Node, type Rule } from "./model";

type N = [x: number, y: number, wobble?: number];
type L = [from: number, to: number, rule: number, mirror?: boolean];

const nodes = (list: N[]): Node[] => list.map(([x, y, wobble = 0]) => ({ x, y, wobble }));
const links = (list: L[]): Link[] => list.map(([from, to, rule, mirror = false]) => ({ from, to, rule, mirror }));

/** A rule: its own nodes come after the two anchors, (0, 0) and (1, 0), which are nodes 0 and 1. */
const rule = (color: string, own: N[], list: L[]): Rule => ({
  color,
  hidden: false,
  nodes: [...anchors(), ...nodes(own)],
  links: links(list),
});

const line = (color: string): Rule => ({ color, hidden: false, nodes: anchors(), links: [] });

const base = { seed: 1, detail: 2, opacity: 0.85, width: "thin" as const, background: "dark" as const };

const h = Math.sqrt(3);

export type Preset = { name: string; doc: Doc };

export const PRESETS: Preset[] = [
  {
    name: "Snowflake",
    doc: {
      ...base,
      depth: 6,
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
        line("#e8e6e3"),
        rule(
          "#4cc9f0",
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
    name: "Dragon",
    doc: {
      ...base,
      depth: 14,
      start: { nodes: nodes([[-0.5, 0], [0.5, 0]]), links: links([[0, 1, 1]]) },
      rules: [
        line("#e8e6e3"),
        rule(
          "#f72585",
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
      start: { nodes: nodes([[-0.5, 0.25], [0.5, 0.25]]), links: links([[0, 1, 1]]) },
      rules: [
        line("#e8e6e3"),
        rule(
          "#ffd166",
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
      start: { nodes: nodes([[-0.5, 0.4], [0.5, 0.4]]), links: links([[0, 1, 1]]) },
      rules: [
        line("#e8e6e3"),
        rule(
          "#b5e48c",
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
    name: "Tree",
    doc: {
      ...base,
      seed: 3,
      depth: 10,
      opacity: 0.8,
      width: "scaled",
      start: { nodes: nodes([[0, 0.5], [0, -0.5]]), links: links([[0, 1, 1]]) },
      rules: [
        line("#b08968"),
        rule(
          "#80ed99",
          [
            [0.3, 0],
            [0.3 + 0.62 * Math.cos(-0.55), 0.62 * Math.sin(-0.55), 0.05],
            [0.3 + 0.6 * Math.cos(0.5), 0.6 * Math.sin(0.5), 0.05],
            [0.3 + 0.45 * Math.cos(0.05), 0.45 * Math.sin(0.05), 0.05],
          ],
          [
            [0, 2, 0],
            [2, 3, 1],
            [2, 4, 1],
            [2, 5, 1],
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
      opacity: 0.9,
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
        line("#e8e6e3"),
        rule(
          "#2ec4b6",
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
  {
    name: "Two rules",
    doc: {
      ...base,
      depth: 7,
      start: {
        nodes: nodes([
          [-0.5, 0.5 / h],
          [0.5, 0.5 / h],
          [0, -1 / h],
        ]),
        links: links([
          [0, 2, 1],
          [2, 1, 1],
          [1, 0, 2],
        ]),
      },
      rules: [
        line("#e8e6e3"),
        rule(
          "#4cc9f0",
          [
            [1 / 3, 0],
            [0.5, -h / 6],
            [2 / 3, 0],
          ],
          [
            [0, 2, 1],
            [2, 3, 2],
            [3, 4, 2],
            [4, 1, 1],
          ],
        ),
        rule(
          "#f72585",
          [[0.5, -0.35]],
          [
            [0, 2, 1],
            [2, 1, 2, true],
          ],
        ),
      ],
    },
  },
];
