import { Button } from "@ui-sdk/solid/button";
import { Drawer, DrawerContent, DrawerHandle, DrawerTitle, type SnapPoint } from "@ui-sdk/solid/drawer";
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@ui-sdk/solid/segmented-control";
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from "@ui-sdk/solid/slider";
import { Toggle } from "@ui-sdk/solid/toggle";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { Editor, type Mode, type Selection } from "./Editor";
import { fit, measure } from "./engine";
import { Icon, type IconName } from "./icons";
import {
  ANCHORS,
  LINE,
  MAX_WOBBLE,
  newRule,
  removeNode,
  removeRule,
  ruleName,
  shapeOf,
  span,
  withShape,
  type Camera,
  type Doc,
  type Focus,
} from "./model";
import { Attribution, RulesPanel, SettingsPanel } from "./Panels";
import { PRESETS, type Preset } from "./presets";
import { Renderer, type RenderStatus } from "./renderer";
import { decodeDoc, decodeView, encodeDoc, encodeView, hasDoc } from "./share";
import type { Snap } from "./snap";

const PANEL = 272;
const TOOLBAR = 60;
const SHEET_PEEK = 112;
const NARROW = "(max-width: 760px)";

const focusKey = (focus: Focus) => String(focus);

const GRID_KEY = "iterseg.grid";
function readGridAlways(): boolean {
  try {
    return localStorage.getItem(GRID_KEY) === "always";
  } catch {
    return false;
  }
}

export function App() {
  let canvas!: HTMLCanvasElement;

  const [doc, setDoc] = createSignal<Doc>(PRESETS[0].doc);
  const [ready, setReady] = createSignal(false);
  const [past, setPast] = createSignal<Doc[]>([]);
  const [future, setFuture] = createSignal<Doc[]>([]);
  const [dragging, setDragging] = createSignal(false);
  const [focus, setFocus] = createSignal<Focus>("start");
  const [camera, setCamera] = createSignal<Camera>({ x: 0, y: 0, scale: 300 });
  // While a pan, zoom or pinch goes on, drawings are coarse, so each one finishes within a frame;
  // the full drawing follows once the view has been still for a moment.
  const [gesturing, setGesturing] = createSignal(false);
  let gestureEnd: ReturnType<typeof setTimeout> | undefined;
  const moveCamera = (next: Camera) => {
    setCamera(next);
    setGesturing(true);
    clearTimeout(gestureEnd);
    gestureEnd = setTimeout(() => setGesturing(false), 100);
  };
  const [size, setSize] = createSignal({ width: window.innerWidth, height: window.innerHeight });
  const [narrow, setNarrow] = createSignal(window.matchMedia(NARROW).matches);
  const [leftOpen, setLeftOpen] = createSignal(true);
  const [rightOpen, setRightOpen] = createSignal(true);
  const [sheetTab, setSheetTab] = createSignal<"rules" | "settings">("rules");
  const PEEK: SnapPoint = `${SHEET_PEEK}px`;
  const [sheetSnap, setSheetSnap] = createSignal<SnapPoint>(PEEK);
  const [mode, setMode] = createSignal<Mode>("move");
  const [snap, setSnap] = createSignal<Snap>("grid");
  // A viewer's own preference, so it lives in this browser, not in the link.
  const [gridAlways, setGridAlways] = createSignal(readGridAlways());
  const changeGridAlways = (always: boolean) => {
    setGridAlways(always);
    try {
      localStorage.setItem(GRID_KEY, always ? "always" : "moving");
    } catch {
      // Storage can be off; the choice then lasts until the page closes.
    }
  };
  const [selection, setSelection] = createSignal<Selection>(null);
  const [status, setStatus] = createSignal<RenderStatus>({ busy: false, segments: 0, ms: 0, capped: false });
  const [renderer, setRenderer] = createSignal<Renderer | null>(null);
  const [notice, setNotice] = createSignal<string | null>(null);
  const [copied, setCopied] = createSignal(false);

  const cameras = new Map<string, Camera>();
  let dragBase: Doc | null = null;

  // History: every change is one step; a drag or a slider move is one step when it ends.
  const commit = (next: Doc) => {
    end();
    setPast([...past(), doc()].slice(-200));
    setFuture([]);
    setDoc(next);
  };
  const live = (next: Doc) => {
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
  const restore = (next: Doc) => {
    const f = focus();
    if (f !== "start" && f >= next.rules.length) changeFocus("start", next);
    setSelection(null);
    setDoc(next);
  };
  const undo = () => {
    const p = past();
    const previous = p.at(-1);
    if (!previous) return;
    setPast(p.slice(0, -1));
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

  const area = () => {
    const { width, height } = size();
    if (narrow()) return { x: 0, y: TOOLBAR, width, height: Math.max(80, height - TOOLBAR - SHEET_PEEK) };
    const left = leftOpen() ? PANEL : 0;
    const right = rightOpen() ? PANEL : 0;
    return { x: left, y: TOOLBAR, width: Math.max(80, width - left - right), height: Math.max(80, height - TOOLBAR - 72) };
  };

  const fitTo = (f: Focus, d: Doc = doc()) => {
    const box = measure(d, f);
    return box ? fit(box, size(), area()) : camera();
  };

  function changeFocus(next: Focus, d: Doc = doc()) {
    cameras.set(focusKey(focus()), camera());
    setSelection(null);
    setFocus(next);
    setCamera(cameras.get(focusKey(next)) ?? fitTo(next, d));
    setMode("move");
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

  // Start: read the link, or open the first preset.
  onSettled(() => {
    const r = new Renderer(canvas, setStatus);
    setRenderer(r);
    const params = new URLSearchParams(window.location.search);
    const view = params.get("v");
    let opened = PRESETS[0].doc;
    if (hasDoc(params)) {
      try {
        opened = decodeDoc(params);
      } catch (error) {
        setNotice(`This link could not be opened. ${error instanceof Error ? error.message : ""}`);
      }
    }
    setDoc(opened);
    const v = view ? decodeView(view) : null;
    if (view && !v) setNotice("The view in this link could not be read.");
    if (v) {
      const { width, height } = size();
      setCamera({ x: v.x, y: v.y, scale: Math.min(width, height) / v.span });
    } else {
      setCamera(fitTo("start", opened));
    }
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
      r.dispose();
    };
  });

  createEffect(
    () => ({
      r: renderer(),
      ready: ready(),
      doc: doc(),
      focus: focus(),
      camera: camera(),
      size: size(),
      draft: dragging() || gesturing(),
    }),
    ({ r, ready, doc, focus, camera, size, draft }) => {
      if (!r || !ready) return;
      r.render({ doc, focus, camera, width: size.width, height: size.height, pixelRatio: window.devicePixelRatio || 1, draft });
    },
  );

  // Keep the link in the address bar.
  const shareUrl = (d: Doc) => {
    const start = focus() === "start" ? camera() : cameras.get("start");
    const { width, height } = size();
    const view = start ? `&v=${encodeView({ x: start.x, y: start.y, span: Math.min(width, height) / start.scale })}` : "";
    return `${window.location.pathname}?${encodeDoc(d)}${view}`;
  };
  createEffect(
    () => ({ ready: ready(), doc: doc(), dragging: dragging(), camera: camera() }),
    ({ ready, doc, dragging }) => {
      if (!ready || dragging) return;
      const id = setTimeout(() => {
        window.history.replaceState(null, "", shareUrl(doc));
      }, 400);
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

  const download = async () => {
    const r = renderer();
    if (!r) return;
    const blob = await r.exportPng();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "iterseg.png";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  // Changes to the focused shape.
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

  const loadPreset = (preset: Preset) => {
    commit(preset.doc);
    cameras.clear();
    setSelection(null);
    setFocus("start");
    setCamera(fitTo("start", preset.doc));
  };

  const addRule = () => {
    const d = doc();
    // On a tall canvas a new rule stands upright, which suits trees and leaves room on each side.
    const { width, height } = area();
    const next = { ...d, rules: [...d.rules, newRule(d, height > width)] };
    commit(next);
    changeFocus(next.rules.length - 1, next);
  };

  const removeRuleAt = (index: number) => {
    const f = focus();
    const next = removeRule(doc(), index);
    commit(next);
    cameras.clear();
    if (f === index) changeFocus("start", next);
    else if (f !== "start" && f > index) setFocus(f - 1);
  };

  const setRuleColor = (index: number, color: string) =>
    live({ ...doc(), rules: doc().rules.map((r, i) => (i === index ? { ...r, color } : r)) });
  const toggleRule = (index: number) =>
    commit({ ...doc(), rules: doc().rules.map((r, i) => (i === index ? { ...r, hidden: !r.hidden } : r)) });

  const wobbly = () => doc().rules.some((r) => r.nodes.some((n) => n.wobble > 0));
  const newSeed = () => commit({ ...doc(), seed: Math.floor(Math.random() * 1_000_000) });

  const statusText = createMemo(() => {
    const s = status();
    const count = s.segments.toLocaleString("en");
    if (s.busy) return `Drawing, ${count} segments`;
    if (s.capped) return `Stopped at ${count} segments. Lower the depth or raise the smallest segment.`;
    return `${count} segments in ${Math.round(s.ms)} ms`;
  });

  const rulesPanel = () => (
    <RulesPanel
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
    <SettingsPanel
      doc={doc()}
      status={statusText()}
      onLive={live}
      onEnd={end}
      onCommit={commit}
      onCopyLink={copyLink}
      onDownload={download}
      copied={copied()}
      gridAlways={gridAlways()}
      onGridAlways={changeGridAlways}
    />
  );

  const tool = (name: IconName, label: string, action: () => void, disabled = () => false) => (
    <Button class="icon-button" aria-label={label} title={label} disabled={disabled()} onClick={action}>
      <Icon name={name} />
    </Button>
  );

  return (
    <div class={["app", { narrow: narrow() }]} data-bg={doc().background}>
      <canvas ref={canvas} class="stage" style={{ width: `${size().width}px`, height: `${size().height}px` }} />
      <Show when={ready()}>
        <Editor
          doc={doc()}
          focus={focus()}
          camera={camera()}
          width={size().width}
          height={size().height}
          mode={mode()}
          snap={snap()}
          gridAlways={gridAlways()}
          selection={selection()}
          linkRule={linkRule()}
          onSelect={setSelection}
          onCamera={moveCamera}
          onLive={live}
          onEnd={end}
          onCommit={commit}
        />
      </Show>
      <div class={["progress", { busy: status().busy }]} />

      <header
        class="toolbar"
        style={{ left: `${narrow() ? 0 : area().x}px`, width: `${narrow() ? size().width : area().width}px` }}
      >
        <Show when={!narrow()}>
          <Toggle class="icon-button" aria-label="Rules panel" title="Rules panel" pressed={leftOpen()} onPressedChange={setLeftOpen}>
            <Icon name="panelLeft" />
          </Toggle>
        </Show>
        <div class="toolbar-group">
          <SegmentedControl aria-label="Tool" value={mode()} onValueChange={(v) => v && setMode(v === "point" ? "point" : v === "link" ? "link" : "move")}>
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
          <SegmentedControl aria-label="Snap" value={snap()} onValueChange={(v) => v && setSnap(v === "polar" ? "polar" : v === "off" ? "off" : "grid")}>
            <SegmentedControlIndicator />
            <SegmentedControlItem value="grid" aria-label="Square grid" title="Square grid">
              <Icon name="grid" />
            </SegmentedControlItem>
            <SegmentedControlItem value="polar" aria-label="Polar grid" title="Polar grid">
              <Icon name="polar" />
            </SegmentedControlItem>
            <SegmentedControlItem value="off" aria-label="No grid" title="No grid">
              <Icon name="free" />
            </SegmentedControlItem>
          </SegmentedControl>
          {tool("undo", "Undo", undo, () => past().length === 0)}
          {tool("redo", "Redo", redo, () => future().length === 0)}
          {tool("fit", "Fit", () => setCamera(fitTo(focus())))}
          <Show when={wobbly() && !narrow()}>{tool("shuffle", "New seed", newSeed)}</Show>
        </div>
        <Show when={!narrow()}>
          <Toggle class="icon-button" aria-label="Settings panel" title="Settings panel" pressed={rightOpen()} onPressedChange={setRightOpen}>
            <Icon name="panelRight" />
          </Toggle>
        </Show>
      </header>

      <Show when={wobbly() && narrow()}>
        <Button class="icon-button seed-float" aria-label="New seed" title="New seed" style={{ bottom: `${SHEET_PEEK + 8}px` }} onClick={newSeed}>
          <Icon name="shuffle" />
        </Button>
      </Show>

      <Show when={focusedRule()}>
        {(index) => (
          <div class="focus-tag" style={{ left: `${narrow() ? 8 : area().x + 12}px`, top: `${TOOLBAR + 4}px` }}>
            <span class="line-mark" style={{ "--swatch": doc().rules[index()]?.color }} />
            Rule {ruleName(index())}
            <button type="button" class="focus-back" onClick={() => changeFocus("start")}>
              Back to start
            </button>
          </div>
        )}
      </Show>

      <SelectionBar
        doc={doc()}
        focus={focus()}
        selection={selection()}
        style={
          narrow()
            ? { left: "8px", right: "8px", top: `${TOOLBAR + (focusedRule() ? 48 : 4)}px` }
            : { left: `${area().x + area().width / 2}px`, bottom: "16px", transform: "translateX(-50%)" }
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
          <Drawer
            open
            dismissible={false}
            modal={false}
            snapPoints={[PEEK, 0.55, 0.9]}
            snapPoint={sheetSnap()}
            onSnapPointChange={(point) => setSheetSnap(point)}
            modalAbove={0.9}
          >
            <DrawerContent class="sheet">
              <DrawerHandle class="sheet-handle" aria-label="Resize" />
              <DrawerTitle class="visually-hidden">Panels</DrawerTitle>
              <SegmentedControl
                class="sheet-tabs"
                aria-label="Panel"
                value={sheetTab()}
                onValueChange={(v) => {
                  if (!v) return;
                  setSheetTab(v === "settings" ? "settings" : "rules");
                  // A tab pressed while the sheet only peeks opens it.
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
                <Attribution />
              </div>
            </DrawerContent>
          </Drawer>
        }
      >
        <Show when={leftOpen()}>
          <aside class="panel left" aria-label="Rules">
            <div class="panel-head">
              <span class="brand">iterseg</span>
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
            <Attribution />
          </aside>
        </Show>
      </Show>
    </div>
  );
}

function SelectionBar(props: {
  doc: Doc;
  focus: Focus;
  selection: Selection;
  style: Record<string, string>;
  onCommit: (doc: Doc) => void;
  onLive: (doc: Doc) => void;
  onEnd: () => void;
  onDelete: () => void;
  onOpenRule: (index: number) => void;
}) {
  const shape = () => shapeOf(props.doc, props.focus);
  const link = () => (props.selection?.kind === "link" ? shape().links[props.selection.index] : undefined);
  const node = () => {
    const sel = props.selection;
    if (sel?.kind !== "node") return undefined;
    // A rule's start has nothing to change here; its end can only wobble.
    if (props.focus !== "start" && sel.index === 0) return undefined;
    return shape().nodes[sel.index];
  };
  const anchor = () => props.focus !== "start" && props.selection?.kind === "node" && props.selection.index < ANCHORS;
  const editLink = (patch: (l: NonNullable<ReturnType<typeof link>>) => Partial<NonNullable<ReturnType<typeof link>>>) => {
    const sel = props.selection;
    if (sel?.kind !== "link") return;
    const s = shape();
    props.onCommit(withShape(props.doc, props.focus, { ...s, links: s.links.map((l, i) => (i === sel.index ? { ...l, ...patch(l) } : l)) }));
  };
  const setWobble = (wobble: number) => {
    const sel = props.selection;
    if (sel?.kind !== "node") return;
    const s = shape();
    props.onLive(withShape(props.doc, props.focus, { ...s, nodes: s.nodes.map((n, i) => (i === sel.index ? { ...n, wobble } : n)) }));
  };

  return (
    <Show when={link() || node()}>
      <div class="selection-bar" style={props.style}>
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
              <Show when={l().rule !== LINE && l().rule !== props.focus}>
                <Button onClick={() => props.onOpenRule(l().rule)}>Edit {ruleName(l().rule)}</Button>
              </Show>
            </>
          )}
        </Show>
        <Show when={node() && props.focus !== "start" ? node() : undefined}>
          {(n) => (
            <div class="wobble-field">
              <span>Wobble</span>
              <Slider value={n().wobble} min={0} max={MAX_WOBBLE * span(shape().nodes)} step={0.01} onValueChange={(v) => setWobble(typeof v === "number" ? v : v[0])} onValueCommit={() => props.onEnd()}>
                <SliderControl>
                  <SliderTrack>
                    <SliderIndicator />
                    <SliderThumb aria-label="Wobble" />
                  </SliderTrack>
                </SliderControl>
              </Slider>
            </div>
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
