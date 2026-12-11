import { deepStrictEqual, equal, ok } from "node:assert/strict";
import { test } from "node:test";
import type { DetailView } from "../src/three/detail";
import { build, type Built } from "../src/three/engine";
import { PRESETS3 } from "../src/three/presets";
import { decodeDoc3, encodeDoc3 } from "../src/three/share";

const full: DetailView = { planes: [], depth: [0, 0, 1, 5], focalPixels: 1000, minPixels: 0 };
const preset = (name: string) => PRESETS3.find((p) => p.name === name)!.doc;

// Expansion order is intentionally different. Compare full frames, including handedness.
function frames(b: Built) {
  return Array.from({ length: b.segments }, (_, i) =>
    [...b.positions.subarray(i * 6, i * 6 + 6), ...b.ups.subarray(i * 3, i * 3 + 3), b.flips[i], b.rules[i * 2]].join(
      ",",
    ),
  ).sort();
}

test("adaptive and fixed expansion agree on every preset, including seeded wobble", () => {
  for (const { name, doc } of PRESETS3) {
    const shallow = { ...doc, depth: 3 };
    const expected = build(shallow, "start", 20_000);
    const actual = build(shallow, "start", 20_000, 0, full);
    deepStrictEqual(frames(actual), frames(expected), name);
  }
});

test("zoom reveals deeper detail while work stays bounded", () => {
  const doc = preset("Turned dragon");
  const wide = build(doc, "start", 10000, 0, { ...full, minPixels: 5, focalPixels: 300 });
  const close = build(doc, "start", 10000, 0, { ...full, minPixels: 5, focalPixels: 3000 });
  ok(close.depth > wide.depth);
  ok(close.segments > wide.segments && close.segments <= 10000);
  equal(close.limited, true);
  const tiny = build(preset("Jerusalem cube"), "start", 25, 0, full);
  equal(tiny.segments, 20);
  equal(tiny.depth, 1);
});

test("culling preserves descendants extending beyond their parent's endpoints", () => {
  const doc = { ...preset("Windblown tree"), depth: 5 };
  const all = build(doc, "start", 5000);
  const visible = build(doc, "start", 5000, 0, { ...full, planes: [[1, 0, 0, -0.2]] });
  ok(visible.segments < all.segments);
  const hits = frames(all).filter((row) => {
    const numbers = row.split(",").map(Number);
    return Math.max(numbers[0], numbers[3]) >= 0.2;
  });
  ok(hits.length > 0);
  const kept = new Set(frames(visible));
  ok(hits.every((row) => kept.has(row)));
  equal(build(doc, "start", 5000, 0, { ...full, planes: [[1, 0, 0, -100]] }).segments, 0);
});

test("surface links keep the transforms of deep details and old box links still load", () => {
  for (const { doc } of PRESETS3) {
    const text = encodeDoc3(doc);
    const decoded = decodeDoc3(new URLSearchParams(text));
    equal(encodeDoc3(decoded), text);
    if (doc.look.kind === "surface") deepStrictEqual(decoded, JSON.parse(JSON.stringify(doc)));
  }
});
