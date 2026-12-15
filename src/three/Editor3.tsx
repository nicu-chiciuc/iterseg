import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { linkUp, linkUpInRule } from "./engine";
import { ANCHORS, LINE, shapeOf, withShape, type Doc3, type Focus, type Node3, type Shape3 } from "./model";
import { STEP, type Viewport } from "./viewport";

export type Mode = "move" | "point" | "link";
export type Selection = { kind: "node" | "link"; index: number } | null;
export type Snap = "grid" | "off";

type Props = {
  viewport: Viewport;
  /** Changes whenever the camera moves, so the points follow it. */
  version: number;
  doc: Doc3;
  focus: Focus;
  mode: Mode;
  snap: Snap;
  selection: Selection;
  linkRule: number;
  onSelect: (selection: Selection) => void;
  onLive: (doc: Doc3) => void;
  onEnd: () => void;
  onCommit: (doc: Doc3) => void;
  /** Where a point being dragged is, or null when none is, so the grid can go through it. */
  onDragAt: (at: [number, number, number] | null) => void;
};

const NODE_RADIUS = 6;
const HIT = 18;

type Drag =
  | { kind: "node"; index: number; pointer: number; moved: boolean; offset: [number, number, number]; through: [number, number, number] }
  | { kind: "link"; from: number; pointer: number }
  | { kind: "size"; side: "height" | "depth"; pointer: number; moved: boolean };

const SIDES: ("height" | "depth")[] = ["height", "depth"];

/**
 * The way a handle of the Line's box moves, in its own frame, and how far along it the handle is
 * per unit of size: a centred box grows both ways, so its face moves half as far; a corner box
 * grows from the segment out along +y and +z.
 */
const handleAxis = (side: "height" | "depth", look: Doc3["look"]): { axis: [number, number, number]; per: number } => {
  const corner = look.place === "corner";
  if (side === "height") return { axis: corner ? [0, 1, 0] : [0, -1, 0], per: corner ? 1 : 0.5 };
  return { axis: corner ? [0, 0, 1] : [0, 0, -1], per: corner ? 1 : 0.5 };
};
const handleAt = (side: "height" | "depth", look: Doc3["look"]): [number, number, number] => {
  const { axis, per } = handleAxis(side, look);
  const size = side === "height" ? look.height : look.depth;
  return [0.5 + axis[0] * size * per, axis[1] * size * per, axis[2] * size * per];
};

const snapTo = (v: number) => Math.round(v / STEP) * STEP;

/**
 * The points and links of the focused shape, drawn over the 3D canvas. Only they take the pointer;
 * everywhere else it goes to the canvas, which turns, pans and zooms the view.
 */
export function Editor3(props: Props) {
  let svg!: SVGSVGElement;
  let drag: Drag | null = null;
  const [ghost, setGhost] = createSignal<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  /** In link mode, a point tapped once waits for a second tap on the point the link goes to. */
  const [waiting, setWaiting] = createSignal<{ focus: Focus; index: number } | null>(null);
  const shape = createMemo(() => shapeOf(props.doc, props.focus));
  const isRule = () => props.focus !== "start";
  /** The Line is drawn as it is: its ends stay, and only its box can change. */
  const isLine = () => props.focus === LINE;
  const isAnchor = (i: number) => isRule() && i < ANCHORS;
  const source = () => {
    const w = waiting();
    return props.mode === "link" && w && w.focus === props.focus && w.index < shape().nodes.length ? w.index : null;
  };
  const update = (next: Shape3) => withShape(props.doc, props.focus, next);

  const local = (event: PointerEvent) => {
    const rect = svg.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const project = (n: { x: number; y: number; z: number }) => {
    void props.version;
    return props.viewport.project(n.x, n.y, n.z);
  };

  const snapPoint = (p: [number, number, number], axis: "x" | "y" | "z" | null): [number, number, number] => {
    if (props.snap === "off") return p;
    // Looking along an axis, the point stays on its plane and lands on the grid's crossings there.
    const keep = axis === "x" ? 0 : axis === "y" ? 1 : axis === "z" ? 2 : -1;
    const [x, y, z] = p;
    return [keep === 0 ? x : snapTo(x), keep === 1 ? y : snapTo(y), keep === 2 ? z : snapTo(z)];
  };

  const addLink = (from: number, to: number) => {
    const current = shape();
    if (to < 0 || to === from || current.links.some((l) => l.from === from && l.to === to)) return false;
    const links = [...current.links, { from, to, rule: props.linkRule, mirror: false, twist: 0 }];
    props.onCommit(update({ ...current, links }));
    props.onSelect({ kind: "link", index: links.length - 1 });
    return true;
  };

  const nodeAt = (x: number, y: number): number => {
    let best = -1;
    let bestDistance = HIT;
    shape().nodes.forEach((n, i) => {
      const s = project(n);
      const d = Math.hypot(s.x - x, s.y - y);
      if (s.visible && d < bestDistance) {
        best = i;
        bestDistance = d;
      }
    });
    return best;
  };

  function onNodeDown(event: PointerEvent, index: number) {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    event.stopPropagation();
    if (isLine()) return;
    props.onSelect({ kind: "node", index });
    const p = local(event);
    const n = shape().nodes[index];
    if (props.mode === "link") {
      const from = source();
      if (from !== null && from !== index) {
        setWaiting(null);
        addLink(from, index);
        return;
      }
      drag = { kind: "link", from: index, pointer: event.pointerId };
      const s = project(n);
      setGhost({ x1: s.x, y1: s.y, x2: p.x, y2: p.y });
    } else {
      const through: [number, number, number] = [n.x, n.y, n.z];
      const hit = props.viewport.unproject(p.x, p.y, through);
      const offset: [number, number, number] = hit ? [n.x - hit.point[0], n.y - hit.point[1], n.z - hit.point[2]] : [0, 0, 0];
      drag = { kind: "node", index, pointer: event.pointerId, moved: false, offset, through };
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  function onSizeDown(event: PointerEvent, side: "height" | "depth") {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    event.stopPropagation();
    drag = { kind: "size", side, pointer: event.pointerId, moved: false };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  function onMove(event: PointerEvent) {
    if (!drag || drag.pointer !== event.pointerId) return;
    const p = local(event);
    if (drag.kind === "size") {
      // The handle moves along its own axis only: the pointer's position is measured along the
      // axis as it looks on screen.
      const look = props.doc.look;
      const origin = project({ x: 0.5, y: 0, z: 0 });
      const { axis, per } = handleAxis(drag.side, look);
      const unitEnd = project({ x: 0.5 + axis[0], y: axis[1], z: axis[2] });
      const ax = unitEnd.x - origin.x;
      const ay = unitEnd.y - origin.y;
      const perUnit = ax * ax + ay * ay;
      if (perUnit < 4) return;
      const along = ((p.x - origin.x) * ax + (p.y - origin.y) * ay) / perUnit;
      const size = Math.min(1, Math.max(0, Math.round((along / per) * 100) / 100));
      drag.moved = true;
      props.onLive({ ...props.doc, look: { ...look, [drag.side]: size } });
      return;
    }
    if (drag.kind === "link") {
      const g = ghost();
      if (g) setGhost({ ...g, x2: p.x, y2: p.y });
      return;
    }
    const hit = props.viewport.unproject(p.x, p.y, drag.through);
    if (!hit) return;
    const raw: [number, number, number] = [hit.point[0] + drag.offset[0], hit.point[1] + drag.offset[1], hit.point[2] + drag.offset[2]];
    const [x, y, z] = snapPoint(raw, hit.axis);
    const current = shape();
    const index = drag.index;
    const other = isAnchor(index) ? current.nodes[1 - index] : null;
    // A rule's start and end never meet: the rule would have no direction.
    if (other && Math.hypot(x - other.x, y - other.y, z - other.z) < 1e-9) return;
    const before = current.nodes[index];
    if (before.x === x && before.y === y && before.z === z) return;
    drag.moved = true;
    props.onDragAt([x, y, z]);
    props.onLive(update({ ...current, nodes: current.nodes.map((n, i) => (i === index ? { ...n, x, y, z } : n)) }));
  }

  function onUp(event: PointerEvent) {
    if (!drag || drag.pointer !== event.pointerId) return;
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
    const finished = drag;
    drag = null;
    if (finished.kind === "size") {
      if (finished.moved) props.onEnd();
    } else if (finished.kind === "node") {
      props.onDragAt(null);
      if (finished.moved) props.onEnd();
    } else {
      setGhost(null);
      const p = local(event);
      const to = nodeAt(p.x, p.y);
      if (to === finished.from) setWaiting({ focus: props.focus, index: finished.from });
      else addLink(finished.from, to);
    }
  }

  function onLinkDown(event: PointerEvent, index: number) {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    event.stopPropagation();
    if (props.mode === "point") {
      // A point in the middle of the link, which splits it in two with the same rule.
      const current = shape();
      const link = current.links[index];
      const a = current.nodes[link.from];
      const b = current.nodes[link.to];
      const mid: [number, number, number] = [(a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2];
      const at = snapPoint(mid, null);
      const node = current.nodes.length;
      const links = current.links.flatMap((l, i) => (i === index ? [{ ...l, to: node }, { ...l, from: node }] : [l]));
      props.onCommit(update({ nodes: [...current.nodes, { x: at[0], y: at[1], z: at[2], wobble: 0 }], links }));
      props.onSelect({ kind: "node", index: node });
      return;
    }
    props.onSelect({ kind: "link", index });
  }

  // A tap on the canvas, not a turn of the view: in point mode it adds a point there.
  onSettled(() => {
    const canvas = props.viewport.renderer.domElement;
    let down: { x: number; y: number; id: number } | null = null;
    const onDown = (e: PointerEvent) => {
      down = { x: e.clientX, y: e.clientY, id: e.pointerId };
    };
    const onTap = (e: PointerEvent) => {
      const d = down;
      down = null;
      if (!d || d.id !== e.pointerId || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) return;
      if (props.mode !== "point" || isLine()) {
        setWaiting(null);
        props.onSelect(null);
        return;
      }
      const rect = canvas.getBoundingClientRect();
      const sel = props.selection;
      const current = shape();
      const near = sel?.kind === "node" ? current.nodes[sel.index] : undefined;
      const through: [number, number, number] = near ? [near.x, near.y, near.z] : [0, 0, 0];
      const hit = props.viewport.unproject(e.clientX - rect.left, e.clientY - rect.top, through);
      if (!hit) return;
      const [x, y, z] = snapPoint(hit.point, hit.axis);
      props.onCommit(update({ ...current, nodes: [...current.nodes, { x, y, z, wobble: 0 }] }));
      props.onSelect({ kind: "node", index: current.nodes.length });
    };
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointerup", onTap);
    return () => {
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onTap);
    };
  });

  const nodes = createMemo(() =>
    shape().nodes.map((n: Node3, index) => {
      const s = project(n);
      // The wobble ball's size on screen, measured across the view at the point's depth.
      let ring = 0;
      if (isRule() && n.wobble > 0) {
        const right = props.viewport.camera.matrixWorld.elements;
        const edge = project({ x: n.x + right[0] * n.wobble, y: n.y + right[1] * n.wobble, z: n.z + right[2] * n.wobble });
        ring = Math.hypot(edge.x - s.x, edge.y - s.y);
      }
      return { ...s, ring, anchor: isAnchor(index), index };
    }),
  );

  const links = createMemo(() => {
    const { nodes: list, links } = shape();
    return links.map((l) => {
      const a = list[l.from];
      const b = list[l.to];
      const pa = project(a);
      const pb = project(b);
      // A tick from the middle towards the link's up side, which mirror and twist turn.
      const up = isRule() ? linkUpInRule(list, l) : linkUp(a, b, l);
      const side = l.mirror ? -1 : 1;
      const size = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) * 0.12;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 };
      const pm = project(mid);
      const tip = project({ x: mid.x + up[0] * size * side, y: mid.y + up[1] * size * side, z: mid.z + up[2] * size * side });
      return { a: pa, b: pb, m: pm, tip, visible: pa.visible && pb.visible, color: props.doc.rules[l.rule]?.color ?? "#888" };
    });
  });

  // In a drawing of boxes, each link shows the box its rule will fill: the frame it hands on. On a
  // rule, every link and the rule's own input box; on the start shape, only the picked link.
  const frames = createMemo(() => {
    const look = props.doc.look;
    if (look.kind === "line" || isLine()) return [];
    const { nodes: list, links } = shape();
    const low = look.place === "corner" ? 0 : -0.5;
    const outline = (a: Node3, x: [number, number, number], up: [number, number, number], flip: number) => {
      const size = Math.hypot(x[0], x[1], x[2]);
      if (size === 0) return "";
      const h = look.height * size * flip;
      const d = look.depth;
      const side = [x[1] * up[2] - x[2] * up[1], x[2] * up[0] - x[0] * up[2], x[0] * up[1] - x[1] * up[0]];
      const corner = (i: number, j: number, k: number) =>
        project({
          x: a.x + i * x[0] + (j + low) * up[0] * h + (k + low) * side[0] * d,
          y: a.y + i * x[1] + (j + low) * up[1] * h + (k + low) * side[1] * d,
          z: a.z + i * x[2] + (j + low) * up[2] * h + (k + low) * side[2] * d,
        });
      const c = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => corner(n & 1, (n >> 1) & 1, (n >> 2) & 1));
      const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
      return edges.map(([p, q]) => `M${c[p].x.toFixed(1)} ${c[p].y.toFixed(1)}L${c[q].x.toFixed(1)} ${c[q].y.toFixed(1)}`).join("");
    };
    const sel = props.selection;
    const out = links.flatMap((l, i) => {
      if (!isRule() && !(sel?.kind === "link" && sel.index === i)) return [];
      const a = list[l.from];
      const b = list[l.to];
      const up = isRule() ? linkUpInRule(list, l) : linkUp(a, b, l);
      return [{ d: outline(a, [b.x - a.x, b.y - a.y, b.z - a.z], up, l.mirror ? -1 : 1), color: props.doc.rules[l.rule]?.color ?? "#888", own: false }];
    });
    if (isRule()) {
      const [s, e] = list;
      const x: [number, number, number] = [e.x - s.x, e.y - s.y, e.z - s.z];
      const size = Math.hypot(x[0], x[1], x[2]);
      // The rule's own box: its frame's up is the start's default, as the drawing has it.
      const up: [number, number, number] = size === 0 ? [0, 1, 0] : (() => {
        const side: [number, number, number] = [-x[1], x[0], 0];
        const l = Math.hypot(side[0], side[1]);
        return l > 1e-9 ? [side[0] / l, side[1] / l, 0] : [0, 1, 0];
      })();
      out.push({ d: outline(s, x, up, 1), color: "var(--fg)", own: true });
    }
    return out;
  });

  const handles = createMemo(() => {
    if (!isLine() || props.doc.look.kind === "line") return [];
    const look = props.doc.look;
    return SIDES.map((side) => {
      const [x, y, z] = handleAt(side, look);
      return { side, at: project({ x, y, z }), base: project({ x: 0.5, y: 0, z: 0 }) };
    });
  });

  const baseline = createMemo(() => {
    if (!isRule()) return null;
    const [start, end] = shape().nodes;
    return { a: project(start), b: project(end) };
  });

  // The wheel over a point or a link still zooms the view.
  const onWheel = (event: WheelEvent) => {
    event.preventDefault();
    props.viewport.renderer.domElement.dispatchEvent(new WheelEvent("wheel", event));
  };

  return (
    <svg
      ref={(el) => {
        svg = el;
        el.addEventListener("wheel", onWheel, { passive: false });
      }}
      class="editor3"
      data-mode={props.mode}
      data-focus={isRule() ? "rule" : "start"}
    >
      <For each={frames()}>{(f) => <path class={["frame", { own: f.own }]} d={f.d} style={{ "--link": f.color }} />}</For>
      <Show when={baseline()}>
        {(line) => <line class="baseline3" x1={line().a.x} y1={line().a.y} x2={line().b.x} y2={line().b.y} />}
      </Show>
      <For each={links()} keyed={false}>
        {(l, index) => (
          <Show when={l().visible}>
            <g
              class={["link", { selected: props.selection?.kind === "link" && props.selection.index === index }]}
              data-link={index}
              style={{ "--link": l().color }}
              onPointerDown={(e) => onLinkDown(e, index)}
            >
              <line class="hit" x1={l().a.x} y1={l().a.y} x2={l().b.x} y2={l().b.y} />
              <line class="stroke" x1={l().a.x} y1={l().a.y} x2={l().b.x} y2={l().b.y} />
              <line class="tick" x1={l().m.x} y1={l().m.y} x2={l().tip.x} y2={l().tip.y} />
            </g>
          </Show>
        )}
      </For>
      <For each={handles()}>
        {(h) => (
          <g class="size-handle" onPointerDown={(e) => onSizeDown(e, h.side)}>
            <line class="size-stem" x1={h.base.x} y1={h.base.y} x2={h.at.x} y2={h.at.y} />
            <circle class="hit" cx={h.at.x} cy={h.at.y} r={HIT} />
            <circle class="dot" cx={h.at.x} cy={h.at.y} r={6} />
            <text x={h.at.x + 12} y={h.at.y + 4}>
              {h.side === "height" ? "Height" : "Thickness"}
            </text>
          </g>
        )}
      </For>
      <Show when={ghost()}>{(g) => <line class="ghost" x1={g().x1} y1={g().y1} x2={g().x2} y2={g().y2} />}</Show>
      <For each={nodes()} keyed={false}>
        {(n, index) => (
          <Show when={n().visible}>
            <g
              class={[
                "node",
                {
                  anchor: n().anchor,
                  start: n().anchor && index === 0,
                  end: n().anchor && index === 1,
                  source: source() === index,
                  selected: props.selection?.kind === "node" && props.selection.index === index,
                },
              ]}
              data-node={index}
              onPointerDown={(e) => onNodeDown(e, index)}
            >
              <Show when={n().ring > 0}>
                <circle class="wobble" cx={n().x} cy={n().y} r={n().ring} />
              </Show>
              <circle class="hit" cx={n().x} cy={n().y} r={HIT} />
              <Show when={n().anchor} fallback={<circle class="dot" cx={n().x} cy={n().y} r={NODE_RADIUS} />}>
                <rect class="dot" x={n().x - NODE_RADIUS} y={n().y - NODE_RADIUS} width={NODE_RADIUS * 2} height={NODE_RADIUS * 2} />
              </Show>
            </g>
          </Show>
        )}
      </For>
    </svg>
  );
}
