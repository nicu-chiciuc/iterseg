import { test } from "node:test";
import { deepStrictEqual, equal, ok } from "node:assert/strict";
import { defaults, encode, magnify, presets, read } from "../src/lab/model";
import { jerusalem } from "../src/three/presets";
import { build } from "../src/three/engine";

test("shader links retain camera and parameters and reject malformed settings", () => {
  for (let i = 0; i < presets.length; i++) {
    const s = { ...defaults(i), x: -0.25, y: 0.31, zoom: 76.5, pitch: -42, depth: 9, palette: 2 };
    deepStrictEqual(read(encode(s)), s);
  }
  deepStrictEqual(read("?depth=1.1&zoom=Infinity&palette=-1&gap=.6&shape=unknown"), defaults(0));
});

test("cursor zoom keeps the same point fixed even when the zoom limit is reached", () => {
  const s = defaults(0);
  const u = -0.4,
    v = 0.8;
  for (const f of [2, 6, 0.4, 5000, 0.000001]) {
    magnify(s, f, u, v);
    ok(Math.abs(s.x + u / s.zoom - u) < 1e-10);
    ok(Math.abs(s.y + v / s.zoom - v) < 1e-10);
  }
});

test("the free-form rule and the shader's empty channels are complements", () => {
  for (const gap of [0.04, defaults(0).gap, 0.21, 0.32]) {
    const doc = jerusalem(gap);
    const { positions: p, segments } = build({ ...doc, depth: 1 }, "start", 20);
    equal(segments, 20);
    // Split at every boundary of a corner cube or an edge cube. One interior
    // sample covers each entire region because both constructions are axis aligned.
    const edges = [-1, 2 * gap - 1, -gap, gap, 1 - 2 * gap, 1];
    const mid = edges.slice(1).map((b, i) => (edges[i] + b) / 2);
    for (const x of mid)
      for (const y of mid)
        for (const z of mid) {
          const q = [x, y, z].map(Math.abs).sort((a, b) => a - b);
          const channel = q[0] < gap && q[1] < 1 - 2 * gap;
          let count = 0;
          for (let i = 0; i < segments * 6; i += 6) {
            const size = p[i + 3] - p[i];
            if ([x, y, z].every((v, j) => (v + 1) / 2 > p[i + j] && (v + 1) / 2 < p[i + j] + size)) count++;
          }
          equal(count, channel ? 0 : 1);
        }
  }
});
