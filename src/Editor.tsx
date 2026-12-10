import { createMemo, createSignal, For, Show } from "solid-js";
import { ANCHORS, MAX_WOBBLE, shapeOf, span, withShape, type Camera, type Doc, type Focus, type Shape } from "./model";
import { gridPaths, snapPoint, type Snap } from "./snap";

export type Mode = "move" | "point" | "link";
export type Selection = { kind: "node" | "link"; index: number } | null;

type Props = {
  doc: Doc;
  focus: Focus;
  camera: Camera;
  width: number;
  height: number;
  mode: Mode;
  snap: Snap;
  /** Whether the grid shows all the time, or only while a point moves or points are added. */
  gridAlways: boolean;
  selection: Selection;
  /** The rule a new link gets. */
  linkRule: number;
  onSelect: (selection: Selection) => void;
  onCamera: (camera: Camera) => void;
  /** A change during a drag; the drag goes into the history as one step at onEnd. */
  onLive: (doc: Doc) => void;
  onEnd: () => void;
  onCommit: (doc: Doc) => void;
};

const NODE_RADIUS = 7;
const HIT = 18;
/** How far from a selected rule point its wobble handle sits when it has no wobble. */
const HANDLE = 22;

type Drag =
  | { kind: "node"; index: number; pointer: number; moved: boolean; center: { x: number; y: number } }
  | { kind: "link"; from: number; pointer: number }
  | { kind: "wobble"; index: number; pointer: number; moved: boolean }
  | { kind: "pan"; pointer: number; x: number; y: number; camera: Camera; moved: boolean }
  | { kind: "pinch" };

/** The points and links of the focused shape, drawn over the canvas, and every gesture on the canvas. */
export function Editor(props: Props) {
  let svg!: SVGSVGElement;
  let drag: Drag | null = null;
  const pointers = new Map<number, { x: number; y: number }>();
  let pinch: { distance: number; cx: number; cy: number; camera: Camera } | null = null;
  /** The snap centre of the point being dragged, or null when none is. */
  const [moving, setMoving] = createSignal<{ x: number; y: number } | null>(null);
  /** In link mode, a point tapped once waits for a second tap on the point the link goes to. */
  const [waiting, setWaiting] = createSignal<{ focus: Focus; index: number } | null>(null);
  const source = () => {
    const w = waiting();
    return props.mode === "link" && w && w.focus === props.focus && w.index < shape().nodes.length ? w.index : null;
  };
  const [ghost, setGhost] = createSignal<{ x1: number; y1: number; x2: number; y2: number } | null>(null);

  const shape = createMemo(() => shapeOf(props.doc, props.focus));
  const isRule = () => props.focus !== "start";
  const isAnchor = (i: number) => isRule() && i < ANCHORS;

  const toScreen = (x: number, y: number) => ({
    x: (x - props.camera.x) * props.camera.scale + props.width / 2,
    y: (y - props.camera.y) * props.camera.scale + props.height / 2,
  });
  const toWorld = (x: number, y: number) => ({
    x: (x - props.width / 2) / props.camera.scale + props.camera.x,
    y: (y - props.height / 2) / props.camera.scale + props.camera.y,
  });
  // The polar grid turns around the point touched last, as in 2014: touch the centre, then drag another point.
  const [touched, setTouched] = createSignal<{ focus: Focus; index: number } | null>(null);
  const pivot = createMemo(() => {
    const t = touched();
    const nodes = shape().nodes;
    const index = t && t.focus === props.focus && t.index < nodes.length ? t.index : isRule() ? 1 : 0;
    return nodes[index] ?? { x: 0, y: 0 };
  });
  const snapped = (p: { x: number; y: number }, center: { x: number; y: number } = pivot()) => snapPoint(props.snap, p, center);

  const local = (event: PointerEvent | WheelEvent) => {
    const rect = svg.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const nodeAt = (x: number, y: number): number => {
    let best = -1;
    let bestDistance = HIT;
    shape().nodes.forEach((n, i) => {
      const s = toScreen(n.x, n.y);
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < bestDistance) {
        best = i;
        bestDistance = d;
      }
    });
    return best;
  };

  const update = (next: Shape) => withShape(props.doc, props.focus, next);

  /** Adds a link unless it exists; returns whether it did. */
  const addLink = (from: number, to: number) => {
    const current = shape();
    if (to < 0 || to === from || current.links.some((l) => l.from === from && l.to === to)) return false;
    const links = [...current.links, { from, to, rule: props.linkRule, mirror: false }];
    props.onCommit(update({ ...current, links }));
    props.onSelect({ kind: "link", index: links.length - 1 });
    return true;
  };

  /** Puts a point on a link where it was pressed; the two halves keep the link's rule and mirror. */
  const split = (index: number, x: number, y: number) => {
    const current = shape();
    const link = current.links[index];
    const a = current.nodes[link.from];
    const b = current.nodes[link.to];
    const w = toWorld(x, y);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.min(0.95, Math.max(0.05, ((w.x - a.x) * dx + (w.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    const at = snapped({ x: a.x + dx * t, y: a.y + dy * t });
    const node = current.nodes.length;
    const links = current.links.flatMap((l, i) =>
      i === index ? [{ ...l, to: node }, { ...l, from: node }] : [l],
    );
    props.onCommit(update({ nodes: [...current.nodes, { x: at.x, y: at.y, wobble: 0 }], links }));
    props.onSelect({ kind: "node", index: node });
  };

  function onPointerDown(event: PointerEvent) {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    svg.setPointerCapture(event.pointerId);
    const p = local(event);
    pointers.set(event.pointerId, p);

    if (pointers.size === 2) {
      // A second finger turns any gesture into a pinch.
      if (drag?.kind === "node" && drag.moved) props.onEnd();
      setMoving(null);
      setGhost(null);
      const [a, b] = [...pointers.values()];
      pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, camera: props.camera };
      drag = { kind: "pinch" };
      return;
    }
    if (pointers.size > 2) return;

    const handle = event.target instanceof Element ? event.target.closest("[data-wobble]") : null;
    if (handle) {
      drag = { kind: "wobble", index: Number(handle.getAttribute("data-wobble")), pointer: event.pointerId, moved: false };
      return;
    }

    const target = event.target instanceof Element ? event.target.closest("[data-node],[data-link]") : null;
    const nodeIndex = target?.getAttribute("data-node");
    const linkIndex = target?.getAttribute("data-link");

    if (nodeIndex != null) {
      const index = Number(nodeIndex);
      props.onSelect({ kind: "node", index });
      if (props.mode === "link") {
        const from = source();
        if (from !== null && from !== index) {
          setWaiting(null);
          addLink(from, index);
          return;
        }
        drag = { kind: "link", from: index, pointer: event.pointerId };
        const s = toScreen(shape().nodes[index].x, shape().nodes[index].y);
        setGhost({ x1: s.x, y1: s.y, x2: p.x, y2: p.y });
      } else {
        // The centre is fixed when the drag starts, so a point never snaps around itself.
        drag = { kind: "node", index, pointer: event.pointerId, moved: false, center: { ...pivot() } };
      }
      return;
    }
    if (linkIndex != null) {
      if (props.mode === "point") split(Number(linkIndex), p.x, p.y);
      else props.onSelect({ kind: "link", index: Number(linkIndex) });
      return;
    }
    setWaiting(null);
    drag = { kind: "pan", pointer: event.pointerId, x: p.x, y: p.y, camera: props.camera, moved: false };
  }

  function onPointerMove(event: PointerEvent) {
    if (!pointers.has(event.pointerId)) return;
    const p = local(event);
    pointers.set(event.pointerId, p);

    if (drag?.kind === "pinch" && pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      const cx = (a.x + b.x) / 2;
      const cy = (a.y + b.y) / 2;
      const scale = pinch.camera.scale * (distance / Math.max(pinch.distance, 1));
      // Keep the world point under the pinch's first centre under its current centre.
      const wx = (pinch.cx - props.width / 2) / pinch.camera.scale + pinch.camera.x;
      const wy = (pinch.cy - props.height / 2) / pinch.camera.scale + pinch.camera.y;
      props.onCamera({ scale, x: wx - (cx - props.width / 2) / scale, y: wy - (cy - props.height / 2) / scale });
      return;
    }
    if (!drag || drag.kind === "pinch" || drag.pointer !== event.pointerId) return;

    if (drag.kind === "node") {
      drag.moved = true;
      setMoving(drag.center);
      const w = snapped(toWorld(p.x, p.y), drag.center);
      const current = shape();
      const index = drag.index;
      // A rule's start and end never meet: the rule would have no direction.
      const other = isAnchor(index) ? current.nodes[1 - index] : null;
      if (other && Math.hypot(w.x - other.x, w.y - other.y) < 1e-9) return;
      const nodes = current.nodes.map((n, i) => (i === index ? { ...n, x: w.x, y: w.y } : n));
      props.onLive(update({ ...current, nodes }));
    } else if (drag.kind === "wobble") {
      drag.moved = true;
      const current = shape();
      const index = drag.index;
      const n = current.nodes[index];
      const w = toWorld(p.x, p.y);
      // Close to the point means no wobble, so it can be dragged back to nothing.
      const distance = Math.hypot(w.x - n.x, w.y - n.y);
      const wobble = distance * props.camera.scale < HANDLE ? 0 : Math.min(MAX_WOBBLE * span(current.nodes), Math.round(distance * 100) / 100);
      props.onLive(update({ ...current, nodes: current.nodes.map((m, i) => (i === index ? { ...m, wobble } : m)) }));
    } else if (drag.kind === "link") {
      const g = ghost();
      if (g) setGhost({ ...g, x2: p.x, y2: p.y });
    } else if (drag.kind === "pan") {
      if (!drag.moved && Math.hypot(p.x - drag.x, p.y - drag.y) < 4) return;
      drag.moved = true;
      const scale = drag.camera.scale;
      props.onCamera({ scale, x: drag.camera.x - (p.x - drag.x) / scale, y: drag.camera.y - (p.y - drag.y) / scale });
    }
  }

  function onPointerUp(event: PointerEvent) {
    if (!pointers.has(event.pointerId)) return;
    const p = local(event);
    pointers.delete(event.pointerId);
    if (drag?.kind === "pinch") {
      if (pointers.size === 0) {
        drag = null;
        pinch = null;
      }
      return;
    }
    if (!drag || drag.pointer !== event.pointerId) return;
    const finished = drag;
    drag = null;

    if (finished.kind === "wobble") {
      if (finished.moved) props.onEnd();
    } else if (finished.kind === "node") {
      setMoving(null);
      setTouched({ focus: props.focus, index: finished.index });
      if (finished.moved) props.onEnd();
    } else if (finished.kind === "link") {
      setGhost(null);
      const to = nodeAt(p.x, p.y);
      // Released on the same point: a tap, so the next tapped point gets the link.
      if (to === finished.from) setWaiting({ focus: props.focus, index: finished.from });
      else addLink(finished.from, to);
    } else if (finished.kind === "pan" && !finished.moved) {
      if (props.mode === "point") {
        const w = snapped(toWorld(p.x, p.y));
        const current = shape();
        props.onCommit(update({ ...current, nodes: [...current.nodes, { x: w.x, y: w.y, wobble: 0 }] }));
        props.onSelect({ kind: "node", index: current.nodes.length });
      } else {
        props.onSelect(null);
      }
    }
  }

  function onWheel(event: WheelEvent) {
    event.preventDefault();
    const p = local(event);
    const factor = Math.exp(-event.deltaY * (event.deltaMode === 1 ? 0.05 : 0.002));
    const c = props.camera;
    const w = toWorld(p.x, p.y);
    const scale = Math.min(Math.max(c.scale * factor, 1e-3), 1e9);
    props.onCamera({ scale, x: w.x - (p.x - props.width / 2) / scale, y: w.y - (p.y - props.height / 2) / scale });
  }

  // The grid shows only while it matters: while a point moves, or while points are being added.
  const grid = createMemo(() =>
    props.snap !== "off" && (props.gridAlways || moving() || props.mode === "point")
      ? gridPaths(props.snap, props.camera, props.width, props.height, moving() ?? pivot())
      : null,
  );

  const links = createMemo(() => {
    const { nodes, links } = shape();
    return links.map((l) => {
      const a = toScreen(nodes[l.from].x, nodes[l.from].y);
      const b = toScreen(nodes[l.to].x, nodes[l.to].y);
      const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const ux = (b.x - a.x) / length;
      const uy = (b.y - a.y) / length;
      // The barb sits on the side where the rule's own points above the line end up.
      const side = l.mirror ? -1 : 1;
      const nx = uy * side;
      const ny = -ux * side;
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const size = Math.min(9, length / 4);
      const barb = [
        [mx + ux * size, my + uy * size],
        [mx - ux * size + nx * size * 1.1, my - uy * size + ny * size * 1.1],
        [mx - ux * size, my - uy * size],
      ]
        .map((pt) => pt.join(","))
        .join(" ");
      return { a, b, barb, color: props.doc.rules[l.rule].color };
    });
  });

  const nodes = createMemo(() =>
    shape().nodes.map((n, index) => ({
      ...toScreen(n.x, n.y),
      anchor: isAnchor(index),
      ring: isRule() && n.wobble > 0 ? n.wobble * props.camera.scale : 0,
    })),
  );

  // The wobble of the selected point in a rule: a handle on the edge of its disc, dragged like 2014's
  // Ctrl-drag. The start cannot wobble: it is where the segment the rule replaces begins.
  const wobbleHandle = createMemo(() => {
    const sel = props.selection;
    if (!isRule() || sel?.kind !== "node" || sel.index === 0) return null;
    const n = shape().nodes[sel.index];
    if (!n) return null;
    const s = toScreen(n.x, n.y);
    const r = Math.max(n.wobble * props.camera.scale, HANDLE);
    return { index: sel.index, x: s.x + r, y: s.y };
  });

  // The segment a rule replaces, from its start (green) to its end (red), with an arrow halfway.
  const baseline = createMemo(() => {
    if (!isRule()) return null;
    const [start, end] = shape().nodes;
    const a = toScreen(start.x, start.y);
    const b = toScreen(end.x, end.y);
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const ux = (b.x - a.x) / length;
    const uy = (b.y - a.y) / length;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const size = Math.min(8, length / 6);
    const chevron = `M${mx - ux * size + uy * size} ${my - uy * size - ux * size}L${mx} ${my}L${mx - ux * size - uy * size} ${my - uy * size + ux * size}`;
    return { a, b, chevron };
  });

  return (
    <svg
      ref={(el) => {
        svg = el;
        el.addEventListener("wheel", onWheel, { passive: false });
      }}
      class="editor"
      data-mode={props.mode}
      data-drawer-no-drag=""
      width={props.width}
      height={props.height}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <Show when={grid()}>
        {(g) => (
          <g class="grid">
            <path d={g().minor} />
            <path class="major" d={g().major} />
          </g>
        )}
      </Show>
      <Show when={baseline()}>
        {(line) => (
          <g class="baseline">
            <line x1={line().a.x} y1={line().a.y} x2={line().b.x} y2={line().b.y} />
            <path d={line().chevron} />
          </g>
        )}
      </Show>
      <For each={links()} keyed={false}>
        {(l, index) => (
          <g
            class={["link", { selected: props.selection?.kind === "link" && props.selection.index === index }]}
            data-link={index}
            style={{ "--link": l().color }}
          >
            <line class="hit" x1={l().a.x} y1={l().a.y} x2={l().b.x} y2={l().b.y} />
            <line class="stroke" x1={l().a.x} y1={l().a.y} x2={l().b.x} y2={l().b.y} />
            <polygon class="barb" points={l().barb} />
          </g>
        )}
      </For>
      <Show when={ghost()}>{(g) => <line class="ghost" x1={g().x1} y1={g().y1} x2={g().x2} y2={g().y2} />}</Show>
      <For each={nodes()} keyed={false}>
        {(n, index) => (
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
          >
            <Show when={n().ring > 0}>
              <circle class="wobble" cx={n().x} cy={n().y} r={n().ring} />
            </Show>
            <circle class="hit" cx={n().x} cy={n().y} r={HIT} />
            <Show when={n().anchor} fallback={<circle class="dot" cx={n().x} cy={n().y} r={NODE_RADIUS} />}>
              <rect class="dot" x={n().x - NODE_RADIUS} y={n().y - NODE_RADIUS} width={NODE_RADIUS * 2} height={NODE_RADIUS * 2} />
            </Show>
          </g>
        )}
      </For>
      <Show when={wobbleHandle()}>
        {(h) => (
          <g class="wobble-handle" data-wobble={h().index}>
            <circle class="hit" cx={h().x} cy={h().y} r={HIT} />
            <circle class="dot" cx={h().x} cy={h().y} r={5} />
          </g>
        )}
      </Show>
    </svg>
  );
}

