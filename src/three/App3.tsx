import { Button } from "@ui-sdk/solid/button";
import { Drawer, DrawerContent, DrawerHandle, DrawerTitle, type SnapPoint } from "@ui-sdk/solid/drawer";
import { NumberInput, NumberInputControl, NumberInputDecrement, NumberInputGroup, NumberInputIncrement, NumberInputScrubArea } from "@ui-sdk/solid/number-input";
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@ui-sdk/solid/segmented-control";
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from "@ui-sdk/solid/slider";
import { Toggle } from "@ui-sdk/solid/toggle";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { Icon, type IconName } from "../icons";
import { Attribution } from "../Panels";
import { Editor3, type Mode, type Selection, type Snap } from "./Editor3";
import type { Drawing, Request } from "./detail.worker";
import { build, extent, type Built } from "./engine";
import {
  ANCHORS,
  BACKGROUNDS,
  LINE,
  MAX_WOBBLE,
  newRule,
  removeNode,
  removeRule,
  ruleName,
  shapeOf,
  span,
  withShape,
  type Doc3,
  type Focus,
  type Node3,
} from "./model";
import { RulesPanel3, SettingsPanel3 } from "./Panels3";
import { PRESETS3, type Preset3 } from "./presets";
import { decodeDoc3, decodeView, encodeDoc3, encodeView, hasDoc3 } from "./share";
import { BOX_THINNEST, budgetOf, smallestOf } from "./sizes";
import { Viewport, visualBox, type Axis, type View } from "./viewport";

const PANEL = 272;
const TOOLBAR = 60;
const SHEET_PEEK = 112;
const NARROW = "(max-width: 760px)";
/** While a point or a slider moves, drawings stop at this many segments, so each takes a few milliseconds. */
const DRAFT = 100_000;

const focusKey = (focus: Focus) => String(focus);

/** Looking straight along an axis: front shows the 2D view, x to the right and y down. */
const VIEWS: { axis: Axis; label: string }[] = [
  { axis: "z", label: "Front" },
  { axis: "y", label: "Top" },
  { axis: "x", label: "Side" },
];

export function App3() {
  let canvas!: HTMLCanvasElement;

  const [doc, setDoc] = createSignal<Doc3>(PRESETS3[0].doc);
  const [ready, setReady] = createSignal(false);
  const [past, setPast] = createSignal<Doc3[]>([]);
  const [future, setFuture] = createSignal<Doc3[]>([]);
  const [dragging, setDragging] = createSignal(false);
  const [focus, setFocus] = createSignal<Focus>("start");
  const [size, setSize] = createSignal({ width: window.innerWidth, height: window.innerHeight });
  const [narrow, setNarrow] = createSignal(window.matchMedia(NARROW).matches);
  const [leftOpen, setLeftOpen] = createSignal(true);
  const [rightOpen, setRightOpen] = createSignal(true);
  const [sheetTab, setSheetTab] = createSignal<"rules" | "settings">("rules");
  const PEEK: SnapPoint = `${SHEET_PEEK}px`;
  const [sheetSnap, setSheetSnap] = createSignal<SnapPoint>(PEEK);
  const [mode, setMode] = createSignal<Mode>("move");
  const [snap, setSnap] = createSignal<Snap>("grid");
  const [selection, setSelection] = createSignal<Selection>(null);
  const [viewport, setViewport] = createSignal<Viewport | null>(null);
  /** Counts camera changes, so what is drawn over the canvas follows the view. */
  const [version, setVersion] = createSignal(0);
  const [built, setBuilt] = createSignal<{ result: Built; ms: number; doc: Doc3 } | null>(null);
  const [dragAt, setDragAt] = createSignal<[number, number, number] | null>(null);
  const [spinning, setSpinning] = createSignal(false);
  const [notice, setNotice] = createSignal<string | null>(null);
  const [copied, setCopied] = createSignal(false);

  const views = new Map<string, View>();
  let dragBase: Doc3 | null = null;

  const commit = (next: Doc3) => {
    end();
    setPast([...past(), doc()].slice(-200));
    setFuture([]);
    setDoc(next);
  };
  const live = (next: Doc3) => {
    if (!dragBase) dragBase = doc();
    setDragging(true);
    setDoc(next);
  };
  function end() {
    if (dragBase) {
      setPast([...past(), dragBase].slice(-200));
      setFuture([]);
      dragBase = null;
    }
    setDragging(false);
  }
  const restore = (next: Doc3) => {
    const f = focus();
    if (f !== "start" && f >= next.rules.length) changeFocus("start", next);
    setSelection(null);
    setDoc(next);
  };
  const undo = () => {
    const previous = past().at(-1);
    if (!previous) return;
    setPast(past().slice(0, -1));
    setFuture([doc(), ...future()]);
    restore(previous);
  };
  const redo = () => {
    const [next, ...rest] = future();
    if (!next) return;
    setFuture(rest);
    setPast([...past(), doc()]);
    restore(next);
  };

  /** The part of the window the canvas covers: between the panels, or above the phone sheet. */
  const area = () => {
    const { width, height } = size();
    if (narrow()) return { x: 0, y: 0, width, height: Math.max(80, height - SHEET_PEEK) };
    const left = leftOpen() ? PANEL : 0;
    const right = rightOpen() ? PANEL : 0;
    return { x: left, y: 0, width: Math.max(80, width - left - right), height };
  };

  /** Fits the camera to what the focus draws; a drawing with depth is seen a little from the side. */
  // The viewport is passed in at the start: a signal set in the same moment still reads as before.
  const fitTo = (f: Focus, d: Doc3 = doc(), turn = false, v: Viewport | null = viewport()) => {
    if (!v) return;
    const result = build(d, f, 20_000, smallestOf(d, f) * 2);
    const box = visualBox(result, d.look, extent(d, f) * BOX_THINNEST);
    if (turn) {
      // The Line is always seen from the side, so both handles of its box can be dragged.
      const deep =
        f === LINE || (box ? box.max[2] - box.min[2] > 0.02 * Math.max(box.max[0] - box.min[0], box.max[1] - box.min[1]) : false);
      const t = v.controls.target;
      // Front on for a flat drawing; otherwise from the front left, a little from above.
      const dir: [number, number, number] = deep ? [0.45, -0.38, -0.81] : [0, 0, -1];
      v.camera.position.set(t.x + dir[0], t.y + dir[1], t.z + dir[2]);
    }
    const snug = d.look.kind === "surface" && d.look.place === "center" && f === "start";
    v.fit(box, snug ? { result, look: d.look } : undefined);
  };

  function changeFocus(next: Focus, d: Doc3 = doc()) {
    const v = viewport();
    if (v) views.set(focusKey(focus()), v.view());
    setSelection(null);
    setFocus(next);
    setMode("move");
    const saved = views.get(focusKey(next));
    if (v && saved) v.setView(saved);
    else fitTo(next, d, true);
  }

  const focusedRule = () => {
    const f = focus();
    return f === "start" ? undefined : f;
  };

  const linkRule = () => {
    const f = focus();
    if (f !== "start") return f;
    return doc().rules.length > 1 ? 1 : LINE;
  };

  onSettled(() => {
    const v = new Viewport(canvas);
    v.onChange = () => setVersion((n) => n + 1);
    // Turning the view by hand stops the spin.
    v.controls.addEventListener("start", () => setSpinning(false));
    setViewport(v);
    const params = new URLSearchParams(window.location.search);
    let opened = PRESETS3[0].doc;
    if (hasDoc3(params)) {
      try {
        opened = decodeDoc3(params);
      } catch (error) {
        setNotice(`This link could not be opened. ${error instanceof Error ? error.message : ""}`);
      }
    }
    setDoc(opened);
    const a = area();
    v.resize(a.width, a.height);
    const viewText = params.get("v");
    const shared = viewText ? decodeView(viewText) : null;
    if (viewText && !shared) setNotice("The view in this link could not be read.");
    fitTo("start", opened, true, v);
    if (shared) v.setView(shared);
    setReady(true);

    const onResize = () => setSize({ width: window.innerWidth, height: window.innerHeight });
    const media = window.matchMedia(NARROW);
    const onMedia = () => setNarrow(media.matches);
    window.addEventListener("resize", onResize);
    media.addEventListener("change", onMedia);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("resize", onResize);
      media.removeEventListener("change", onMedia);
      window.removeEventListener("keydown", onKey);
      v.dispose();
    };
  });

  createEffect(
    () => ({ v: viewport(), a: area() }),
    ({ v, a }) => {
      v?.resize(a.width, a.height);
    },
  );

  createEffect(
    () => ({ v: viewport(), spinning: spinning() }),
    ({ v, spinning }) => {
      v?.setSpin(spinning);
    },
  );

  // Reuse a complete drawing while moving. Fall back to the preview if the previous
  // view culled branches. Refine only the latest camera and document after settling.
  let worker: Worker | undefined;
  let revision = 0;
  onSettled(() => () => worker?.terminate());
  createEffect(
    () => ({ v: viewport(), ready: ready(), doc: doc(), focus: focus(), draft: dragging() }),
    ({ v, ready, doc, focus, draft }) => {
      if (!v || !ready) return;
      const t = performance.now();
      const budget = budgetOf(doc);
      const surface = doc.look.kind === "surface";
      const limit = surface ? Math.min(20_000, budget) : draft ? Math.min(DRAFT, budget) : budget;
      const preview = build(doc, focus, limit, smallestOf(doc, focus));
      const elapsed = performance.now() - t;
      const colors = doc.rules.map((r) => r.color);
      const draw = (result: Built, ms: number) => {
        v.setDrawing(result, colors, doc.look, extent(doc, focus) * BOX_THINNEST);
        setBuilt({ result, ms, doc });
      };
      v.setBackground(BACKGROUNDS[doc.background]);
      v.setOpacity(doc.opacity);
      draw(preview, elapsed);
      if (!surface || draft) return;
      const refiner = worker ??= new Worker(new URL("./detail.worker.ts", import.meta.url), { type: "module" });
      let timer = 0;
      let cropped = false;
      refiner.onmessage = ({ data }: MessageEvent<Drawing>) => {
        if (data.id !== revision) return;
        cropped = !!data.result.culled;
        draw(data.result, data.ms);
      };
      refiner.onerror = () => setNotice("Fine detail is unavailable. Showing the full drawing at preview quality.");
      const schedule = () => {
        const id = ++revision;
        if (cropped) {
          draw(preview, elapsed);
          cropped = false;
        }
        clearTimeout(timer);
        timer = window.setTimeout(() => {
          refiner.postMessage({ doc, focus, budget, view: v.detailView(), id } satisfies Request);
        }, 130);
      };
      v.onCamera = schedule;
      schedule();
      return () => {
        revision++;
        v.onCamera = () => {};
        clearTimeout(timer);
        refiner.onmessage = null;
      };
    },
  );

  // The grid shows while editing: on a rule, while adding points, and while a point moves. It lies
  // on the plane the camera faces most, through the point that moves.
  createEffect(
    () => ({ v: viewport(), version: version(), focus: focus(), mode: mode(), snap: snap(), at: dragAt() }),
    ({ v, focus, mode, snap, at }) => {
      if (!v) return;
      const editing = focus !== "start" || mode !== "move" || at !== null;
      v.setAxes(focus !== "start");
      const axis = editing && snap === "grid" ? v.facing().axis : null;
      const key = `${axis}:${at?.join(",") ?? ""}`;
      if (key === gridKey) return;
      gridKey = key;
      v.setGrid(axis, at ?? [0, 0, 0], 2);
    },
  );
  let gridKey = "";

  // Keep the link in the address bar.
  const shareUrl = (d: Doc3) => {
    const v = viewport();
    const start = focus() === "start" ? v?.view() : views.get("start");
    return `${window.location.pathname}?${encodeDoc3(d)}${start ? `&v=${encodeView(start)}` : ""}`;
  };
  createEffect(
    () => ({ ready: ready(), doc: doc(), dragging: dragging(), version: version() }),
    ({ ready, doc, dragging }) => {
      if (!ready || dragging) return;
      const id = setTimeout(() => window.history.replaceState(null, "", shareUrl(doc)), 400);
      return () => clearTimeout(id);
    },
  );

  const copyLink = async () => {
    const url = new URL(shareUrl(doc()), window.location.href).href;
    window.history.replaceState(null, "", url);
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const download = () => {
    const v = viewport();
    if (!v) return;
    v.renderer.domElement.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "iterseg-3d.png";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }, "image/png");
  };

  const shape = () => shapeOf(doc(), focus());
  const updateShape = (fn: (s: ReturnType<typeof shape>) => ReturnType<typeof shape>) => commit(withShape(doc(), focus(), fn(shape())));

  const deleteSelection = () => {
    const sel = selection();
    if (!sel) return;
    if (sel.kind === "node") {
      if (focus() !== "start" && sel.index < ANCHORS) return;
      updateShape((s) => removeNode(s, sel.index));
    } else {
      updateShape((s) => ({ ...s, links: s.links.filter((_, i) => i !== sel.index) }));
    }
    setSelection(null);
  };

  function onKey(event: KeyboardEvent) {
    const target = event.target;
    if (target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))) return;
    const mod = event.metaKey || event.ctrlKey;
    if (mod && event.key.toLowerCase() === "z") {
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
    } else if (mod && event.key.toLowerCase() === "y") {
      event.preventDefault();
      redo();
    } else if (event.key === "Delete" || event.key === "Backspace") {
      if (selection()) {
        event.preventDefault();
        deleteSelection();
      }
    } else if (event.key === "Escape") {
      setSelection(null);
    }
  }

  const loadPreset = (preset: Preset3) => {
    commit(preset.doc);
    views.clear();
    setSelection(null);
    setFocus("start");
    fitTo("start", preset.doc, true);
  };

  const addRule = () => {
    const d = doc();
    const { width, height } = area();
    const next = { ...d, rules: [...d.rules, newRule(d, height > width)] };
    commit(next);
    changeFocus(next.rules.length - 1, next);
  };

  const removeRuleAt = (index: number) => {
    const f = focus();
    const next = removeRule(doc(), index);
    commit(next);
    views.clear();
    if (f === index) changeFocus("start", next);
    else if (f !== "start" && f > index) setFocus(f - 1);
  };

  const setRuleColor = (index: number, color: string) => live({ ...doc(), rules: doc().rules.map((r, i) => (i === index ? { ...r, color } : r)) });
  const toggleRule = (index: number) => commit({ ...doc(), rules: doc().rules.map((r, i) => (i === index ? { ...r, hidden: !r.hidden } : r)) });

  const wobbly = () => doc().rules.some((r) => r.nodes.some((n) => n.wobble > 0));
  const newSeed = () => commit({ ...doc(), seed: Math.floor(Math.random() * 1_000_000) });

  const statusText = createMemo(() => {
    const b = built();
    if (!b) return "";
    const count = b.result.segments.toLocaleString("en");
    if (b.doc.look.kind === "surface") {
      const detail = b.result.limited === undefined ? "Preview" : "Max depth " + b.result.depth + " of " + b.doc.depth;
      return detail + " · " + count + " pieces" + (b.result.limited ? " · detail limit" : "");
    }
    const limit = budgetOf(b.doc) < b.doc.budget ? "the box limit" : "the segment limit";
    const shallower = b.result.depth < b.doc.depth ? `, depth ${b.result.depth} of ${b.doc.depth} to stay under ${limit}` : "";
    return `${count} segments in ${Math.round(b.ms)} ms${shallower}`;
  });

  const rulesPanel = () => (
    <RulesPanel3
      doc={doc()}
      thumbs={dragging() ? (dragBase ?? doc()) : doc()}
      focus={focus()}
      onFocus={(f) => changeFocus(f)}
      onAddRule={addRule}
      onRemoveRule={removeRuleAt}
      onToggleRule={toggleRule}
      onColor={setRuleColor}
      onColorCommit={end}
      onPreset={loadPreset}
    />
  );
  const settingsPanel = () => (
    <SettingsPanel3
      doc={doc()}
      status={statusText()}
      spinning={spinning()}
      onSpin={setSpinning}
      onLive={live}
      onEnd={end}
      onCommit={commit}
      onCopyLink={copyLink}
      onDownload={download}
      copied={copied()}
    />
  );

  const tool = (name: IconName, label: string, action: () => void, disabled = () => false) => (
    <Button class="icon-button" aria-label={label} title={label} disabled={disabled()} onClick={action}>
      <Icon name={name} />
    </Button>
  );

  const toolbarBox = () => (narrow() ? { left: "0px", width: `${size().width}px` } : { left: `${area().x}px`, width: `${area().width}px` });

  return (
    <div class={["app", "app3", { narrow: narrow() }]} data-bg={doc().background}>
      <canvas
        ref={canvas}
        class="stage3"
        style={{ left: `${area().x}px`, top: `${area().y}px`, width: `${area().width}px`, height: `${area().height}px` }}
      />
      <Show when={viewport()}>
        {(v) => (
          <div class="editor3-frame" style={{ left: `${area().x}px`, top: `${area().y}px`, width: `${area().width}px`, height: `${area().height}px` }}>
            <Editor3
              viewport={v()}
              version={version()}
              doc={doc()}
              focus={focus()}
              mode={mode()}
              snap={snap()}
              selection={selection()}
              linkRule={linkRule()}
              onSelect={setSelection}
              onLive={live}
              onEnd={end}
              onCommit={commit}
              onDragAt={setDragAt}
            />
          </div>
        )}
      </Show>

      <header class="toolbar" style={toolbarBox()}>
        <Show when={!narrow()}>
          <Toggle class="icon-button" aria-label="Rules panel" title="Rules panel" pressed={leftOpen()} onPressedChange={setLeftOpen}>
            <Icon name="panelLeft" />
          </Toggle>
        </Show>
        <div class="toolbar-group">
          <SegmentedControl aria-label="Tool" value={mode()} onValueChange={(m) => m && setMode(m === "point" ? "point" : m === "link" ? "link" : "move")}>
            <SegmentedControlIndicator />
            <SegmentedControlItem value="move" aria-label="Move" title="Move">
              <Icon name="move" />
            </SegmentedControlItem>
            <SegmentedControlItem value="point" aria-label="Add point" title="Add point">
              <Icon name="point" />
            </SegmentedControlItem>
            <SegmentedControlItem value="link" aria-label="Add link" title="Add link">
              <Icon name="arrow" />
            </SegmentedControlItem>
          </SegmentedControl>
          <Toggle class="icon-button" aria-label="Snap to grid" title="Snap to grid" pressed={snap() === "grid"} onPressedChange={(on) => setSnap(on ? "grid" : "off")}>
            <Icon name="grid" />
          </Toggle>
          {tool("undo", "Undo", undo, () => past().length === 0)}
          {tool("redo", "Redo", redo, () => future().length === 0)}
          {tool("fit", "Fit", () => fitTo(focus()))}
          <Show when={wobbly() && !narrow()}>{tool("shuffle", "New seed", newSeed)}</Show>
        </div>
        <Show when={!narrow()}>
          <Toggle class="icon-button" aria-label="Settings panel" title="Settings panel" pressed={rightOpen()} onPressedChange={setRightOpen}>
            <Icon name="panelRight" />
          </Toggle>
        </Show>
      </header>

      <div class="views" style={
          narrow()
            ? { right: "8px", bottom: `${SHEET_PEEK + 8}px` }
            : { right: `${size().width - area().x - area().width + 12}px`, top: `${TOOLBAR + 4}px` }
        }>
        <span class="views-label">View</span>
        <For each={VIEWS}>
          {(view) => (
            <Button class="view-button" onClick={() => viewport()?.lookAlong(view.axis)}>
              {view.label}
            </Button>
          )}
        </For>
      </div>

      <Show when={wobbly() && narrow()}>
        <Button class="icon-button seed-float" aria-label="New seed" title="New seed" style={{ bottom: `${SHEET_PEEK + 56}px` }} onClick={newSeed}>
          <Icon name="shuffle" />
        </Button>
      </Show>

      <Show when={focusedRule() !== undefined ? { index: focusedRule() ?? LINE } : undefined}>
        {(tag) => (
          <div class="focus-tag" style={{ left: `${narrow() ? 8 : area().x + 12}px`, top: `${TOOLBAR + 4}px` }}>
            <span class="line-mark" style={{ "--swatch": doc().rules[tag().index]?.color }} />
            {tag().index === LINE ? "Line" : `Rule ${ruleName(tag().index)}`}
            <button type="button" class="focus-back" onClick={() => changeFocus("start")}>
              Back to start
            </button>
          </div>
        )}
      </Show>

      <SelectionBar3
        doc={doc()}
        focus={focus()}
        selection={selection()}
        style={
          narrow()
            ? { left: "8px", right: "8px", top: `${TOOLBAR + (focusedRule() !== undefined ? 48 : 4)}px` }
            : { left: `${area().x + 12}px`, bottom: "16px" }
        }
        onCommit={commit}
        onLive={live}
        onEnd={end}
        onDelete={deleteSelection}
        onOpenRule={(index) => changeFocus(index)}
      />

      <Show when={notice()}>
        {(text) => (
          <div class="notice" role="alert">
            <span>{text()}</span>
            <Button class="icon-button" aria-label="Dismiss" onClick={() => setNotice(null)}>
              <Icon name="close" />
            </Button>
          </div>
        )}
      </Show>

      <Show
        when={!narrow()}
        fallback={
          <Drawer open dismissible={false} modal={false} snapPoints={[PEEK, 0.55, 0.9]} snapPoint={sheetSnap()} onSnapPointChange={(p) => setSheetSnap(p)} modalAbove={0.9}>
            <DrawerContent class="sheet">
              <DrawerHandle class="sheet-handle" aria-label="Resize" />
              <DrawerTitle class="visually-hidden">Panels</DrawerTitle>
              <SegmentedControl
                class="sheet-tabs"
                aria-label="Panel"
                value={sheetTab()}
                onValueChange={(t) => {
                  if (!t) return;
                  setSheetTab(t === "settings" ? "settings" : "rules");
                  if (sheetSnap() === PEEK) setSheetSnap(0.55);
                }}
              >
                <SegmentedControlIndicator />
                <SegmentedControlItem value="rules">Rules</SegmentedControlItem>
                <SegmentedControlItem value="settings">Settings</SegmentedControlItem>
              </SegmentedControl>
              <div class="sheet-scroll">
                <Show when={sheetTab() === "rules"} fallback={settingsPanel()}>
                  {rulesPanel()}
                </Show>
                <Attribution other={[{ href: "/", label: "2D version" }, { href: "/lab/", label: "Shader lab" }]} />
              </div>
            </DrawerContent>
          </Drawer>
        }
      >
        <Show when={leftOpen()}>
          <aside class="panel left" aria-label="Rules">
            <div class="panel-head">
              <span class="brand">iterseg 3D</span>
            </div>
            {rulesPanel()}
          </aside>
        </Show>
        <Show when={rightOpen()}>
          <aside class="panel right" aria-label="Settings">
            <div class="panel-head">
              <span class="panel-title">Settings</span>
            </div>
            {settingsPanel()}
            <Attribution other={[{ href: "/", label: "2D version" }, { href: "/lab/", label: "Shader lab" }]} />
          </aside>
        </Show>
      </Show>
    </div>
  );
}

function Coordinate(props: { label: string; value: number; onLive: (v: number) => void; onEnd: () => void }) {
  return (
    <NumberInput
      class="coordinate"
      value={props.value}
      step={1 / 12}
      largeStep={1}
      format={{ maximumFractionDigits: 4 }}
      onValueChange={(v) => v !== null && Number.isFinite(v) && props.onLive(v)}
      onValueCommit={() => props.onEnd()}
    >
      <NumberInputScrubArea class="coordinate-label">{props.label}</NumberInputScrubArea>
      <NumberInputGroup class="coordinate-group">
        <NumberInputDecrement class="coordinate-step" aria-label={`Lower ${props.label}`} />
        <NumberInputControl class="coordinate-input" aria-label={props.label} />
        <NumberInputIncrement class="coordinate-step" aria-label={`Raise ${props.label}`} />
      </NumberInputGroup>
    </NumberInput>
  );
}

function SelectionBar3(props: {
  doc: Doc3;
  focus: Focus;
  selection: Selection;
  style: Record<string, string>;
  onCommit: (doc: Doc3) => void;
  onLive: (doc: Doc3) => void;
  onEnd: () => void;
  onDelete: () => void;
  onOpenRule: (index: number) => void;
}) {
  const shape = () => shapeOf(props.doc, props.focus);
  const link = () => (props.selection?.kind === "link" ? shape().links[props.selection.index] : undefined);
  const node = () => (props.selection?.kind === "node" ? shape().nodes[props.selection.index] : undefined);
  const isRule = () => props.focus !== "start";
  const anchor = () => isRule() && props.selection?.kind === "node" && props.selection.index < ANCHORS;
  const editLink = (patch: (l: NonNullable<ReturnType<typeof link>>) => Partial<NonNullable<ReturnType<typeof link>>>, liveOnly = false) => {
    const sel = props.selection;
    if (sel?.kind !== "link") return;
    const s = shape();
    const next = withShape(props.doc, props.focus, { ...s, links: s.links.map((l, i) => (i === sel.index ? { ...l, ...patch(l) } : l)) });
    if (liveOnly) props.onLive(next);
    else props.onCommit(next);
  };
  const editNode = (patch: Partial<Node3>) => {
    const sel = props.selection;
    if (sel?.kind !== "node") return;
    const s = shape();
    const nodes = s.nodes.map((n, i) => (i === sel.index ? { ...n, ...patch } : n));
    // A rule's start and end never meet.
    if (isRule() && sel.index < ANCHORS && span(nodes) === 0) return;
    props.onLive(withShape(props.doc, props.focus, { ...s, nodes }));
  };

  return (
    <Show when={link() || node()}>
      <div class="selection-bar selection-bar3" style={props.style}>
        <Show when={link()}>
          {(l) => (
            <>
              <div class="rule-picks" role="group" aria-label="Replace with">
                <For each={props.doc.rules} keyed={false}>
                  {(rule, index) => (
                    <button
                      type="button"
                      class="rule-pick"
                      aria-pressed={l().rule === index ? "true" : "false"}
                      title={ruleName(index)}
                      onClick={() => editLink(() => ({ rule: index }))}
                    >
                      <span class="line-mark" style={{ "--swatch": rule().color }} />
                      {ruleName(index)}
                    </button>
                  )}
                </For>
              </div>
              <Toggle class="icon-button" aria-label="Mirror" title="Mirror" pressed={l().mirror} onPressedChange={() => editLink((x) => ({ mirror: !x.mirror }))}>
                <Icon name="mirror" />
              </Toggle>
              <Button class="icon-button" aria-label="Reverse" title="Reverse" onClick={() => editLink((x) => ({ from: x.to, to: x.from }))}>
                <Icon name="reverse" />
              </Button>
              <NumberInput
                class="coordinate"
                value={l().twist}
                step={15}
                largeStep={90}
                min={-360}
                max={360}
                format={{ maximumFractionDigits: 1 }}
                onValueChange={(v) => v !== null && Number.isFinite(v) && editLink(() => ({ twist: v }), true)}
                onValueCommit={() => props.onEnd()}
              >
                <NumberInputScrubArea class="coordinate-label">Twist</NumberInputScrubArea>
                <NumberInputGroup class="coordinate-group">
                  <NumberInputDecrement class="coordinate-step" aria-label="Twist less" />
                  <NumberInputControl class="coordinate-input" aria-label="Twist in degrees" />
                  <NumberInputIncrement class="coordinate-step" aria-label="Twist more" />
                </NumberInputGroup>
              </NumberInput>
              <Show when={l().rule !== LINE && l().rule !== props.focus}>
                <Button onClick={() => props.onOpenRule(l().rule)}>Edit {ruleName(l().rule)}</Button>
              </Show>
            </>
          )}
        </Show>
        <Show when={node()}>
          {(n) => (
            <>
              <Coordinate label="X" value={n().x} onLive={(x) => editNode({ x })} onEnd={props.onEnd} />
              <Coordinate label="Y" value={n().y} onLive={(y) => editNode({ y })} onEnd={props.onEnd} />
              <Coordinate label="Z" value={n().z} onLive={(z) => editNode({ z })} onEnd={props.onEnd} />
              <Show when={isRule() && props.selection?.index !== 0}>
                <div class="wobble-field">
                  <span>Wobble</span>
                  <Slider
                    value={n().wobble}
                    min={0}
                    max={MAX_WOBBLE * span(shape().nodes)}
                    step={0.01}
                    onValueChange={(v) => editNode({ wobble: typeof v === "number" ? v : v[0] })}
                    onValueCommit={() => props.onEnd()}
                  >
                    <SliderControl>
                      <SliderTrack>
                        <SliderIndicator />
                        <SliderThumb aria-label="Wobble" />
                      </SliderTrack>
                    </SliderControl>
                  </Slider>
                </div>
              </Show>
            </>
          )}
        </Show>
        <Show when={!anchor()}>
          <Button class="icon-button" aria-label="Delete" title="Delete" onClick={() => props.onDelete()}>
            <Icon name="trash" />
          </Button>
        </Show>
      </div>
    </Show>
  );
}
