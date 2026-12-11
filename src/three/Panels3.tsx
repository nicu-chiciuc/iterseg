import { Button } from "@ui-sdk/solid/button";
import { Toggle } from "@ui-sdk/solid/toggle";
import { createEffect, For, Show } from "solid-js";
import { Icon } from "../icons";
import { Choice, Range, Swatch } from "../Panels";
import { BUDGETS, LINE, MAX_DEPTH, ruleName, type Doc3, type Focus } from "./model";
import { SECTIONS3, type Preset3 } from "./presets";
import { SURFACE_BUDGET } from "./sizes";
import { drawThumb3 } from "./thumbs";

export function Thumb3(props: { doc: Doc3; focus: Focus }) {
  let canvas!: HTMLCanvasElement;
  createEffect(
    () => ({ doc: props.doc, focus: props.focus }),
    ({ doc, focus }) => {
      const id = requestAnimationFrame(() => drawThumb3(canvas, doc, focus));
      return () => cancelAnimationFrame(id);
    },
  );
  return <canvas ref={canvas} class="thumb" aria-hidden="true" />;
}

export type Rules3Props = {
  doc: Doc3;
  thumbs: Doc3;
  focus: Focus;
  onFocus: (focus: Focus) => void;
  onAddRule: () => void;
  onRemoveRule: (index: number) => void;
  onToggleRule: (index: number) => void;
  onColor: (index: number, color: string) => void;
  onColorCommit: () => void;
  onPreset: (preset: Preset3) => void;
};

export function RulesPanel3(props: Rules3Props) {
  return (
    <div class="panel-body">
      <section class="section">
        <ul class="rules">
          <li class="rule-row">
            <button type="button" class="rule" aria-pressed={props.focus === "start" ? "true" : "false"} onClick={() => props.onFocus("start")}>
              <Thumb3 doc={props.thumbs} focus="start" />
              <span class="rule-name">Start</span>
            </button>
          </li>
          <For each={props.doc.rules} keyed={false}>
            {(rule, index) => (
              <li class="rule-row">
                <Show
                  when={index !== LINE}
                  fallback={
                    <button
                      type="button"
                      class="rule"
                      aria-label="Line"
                      aria-pressed={props.focus === LINE ? "true" : "false"}
                      onClick={() => props.onFocus(LINE)}
                    >
                      <Thumb3 doc={props.thumbs} focus={LINE} />
                      <span class="rule-name">Line</span>
                    </button>
                  }
                >
                  <button
                    type="button"
                    class="rule"
                    aria-label={`Rule ${ruleName(index)}`}
                    aria-pressed={props.focus === index ? "true" : "false"}
                    onClick={() => props.onFocus(index)}
                  >
                    <Thumb3 doc={props.thumbs} focus={index} />
                    <span class="rule-name">{ruleName(index)}</span>
                  </button>
                </Show>
                <div class="rule-tools">
                  <Swatch
                    color={rule().color}
                    label={`${ruleName(index)} colour`}
                    onChange={(color) => props.onColor(index, color)}
                    onCommit={() => props.onColorCommit()}
                  />
                  <Toggle class="icon-button" aria-label={`Hide ${ruleName(index)}`} pressed={rule().hidden} onPressedChange={() => props.onToggleRule(index)}>
                    <Icon name={rule().hidden ? "eyeOff" : "eye"} />
                  </Toggle>
                  <Show when={index !== LINE}>
                    <Button class="icon-button" aria-label={`Delete ${ruleName(index)}`} onClick={() => props.onRemoveRule(index)}>
                      <Icon name="trash" />
                    </Button>
                  </Show>
                </div>
              </li>
            )}
          </For>
        </ul>
        <Button class="wide" onClick={() => props.onAddRule()}>
          <Icon name="plus" /> Add rule
        </Button>
      </section>
      <For each={SECTIONS3}>
        {(section) => (
          <section class="section">
            <h2 class="section-title">{section.title}</h2>
            <div class="presets">
              <For each={section.presets}>
                {(preset) => (
                  <button type="button" class="preset" title={preset.source || undefined} onClick={() => props.onPreset(preset)}>
                    <Thumb3 doc={preset.doc} focus="start" />
                    <span>{preset.name}</span>
                  </button>
                )}
              </For>
            </div>
          </section>
        )}
      </For>
    </div>
  );
}

export type Settings3Props = {
  doc: Doc3;
  status: string;
  spinning: boolean;
  onSpin: (spinning: boolean) => void;
  onLive: (doc: Doc3) => void;
  onEnd: () => void;
  onCommit: (doc: Doc3) => void;
  onCopyLink: () => void;
  onDownload: () => void;
  copied: boolean;
};

const budgetLabel = (n: number) => (n >= 1_000_000 ? `${n / 1_000_000}M` : `${n / 1000}k`);

export function SettingsPanel3(props: Settings3Props) {
  const set = (patch: Partial<Doc3>) => props.onLive({ ...props.doc, ...patch });
  return (
    <div class="panel-body">
      <section class="section">
        <Range
          label="Depth"
          value={props.doc.depth}
          min={0}
          max={MAX_DEPTH}
          step={1}
          shown={String(props.doc.depth)}
          onChange={(depth) => set({ depth: Math.round(depth) })}
          onCommit={props.onEnd}
        />
        <Choice
          label={props.doc.look.kind === "surface" ? "Detail limit" : "Segments"}
          value={String(props.doc.look.kind === "surface" ? Math.min(props.doc.budget, BUDGETS[1]) : props.doc.budget)}
          options={(props.doc.look.kind === "surface" ? BUDGETS.slice(0, 2) : BUDGETS).map((b) => ({
            value: String(b),
            label: budgetLabel(props.doc.look.kind === "surface" ? Math.min(b, SURFACE_BUDGET) : b),
          }))}
          onChange={(v) => props.onCommit({ ...props.doc, budget: Number(v) })}
        />
        <Range
          label="Opacity"
          value={props.doc.opacity}
          min={0.05}
          max={1}
          step={0.05}
          shown={`${Math.round(props.doc.opacity * 100)}%`}
          onChange={(opacity) => set({ opacity })}
          onCommit={props.onEnd}
        />
        <Choice
          label="Draw segments as"
          value={props.doc.look.kind}
          options={[
            { value: "line", label: "Lines" },
            { value: "box", label: "Boxes" },
            { value: "surface", label: "Surface" },
          ]}
          onChange={(kind) => props.onCommit({ ...props.doc, look: { ...props.doc.look, kind } })}
        />
        <Show when={props.doc.look.kind === "surface"}>
          <Range
            label="Roundness"
            value={props.doc.look.roundness ?? 1}
            min={0}
            max={1}
            step={0.01}
            shown={Math.round((props.doc.look.roundness ?? 1) * 100) + "%"}
            onChange={(roundness) => set({ look: { ...props.doc.look, roundness } })}
            onCommit={props.onEnd}
          />
          <p class="status surface-hint">Zoom in for finer detail.{!props.spinning && " Double-click a surface to zoom to that spot."}</p>
        </Show>
        <Show when={props.doc.look.kind !== "line"}>
          <Choice
            label="Position"
            value={props.doc.look.place}
            options={[
              { value: "center", label: "Centred" },
              { value: "corner", label: "Corner" },
            ]}
            onChange={(place) => props.onCommit({ ...props.doc, look: { ...props.doc.look, place } })}
          />
          <Range
            label="Height"
            value={props.doc.look.height}
            min={0}
            max={1}
            step={0.01}
            shown={`${Math.round(props.doc.look.height * 100)}% of length`}
            onChange={(height) => set({ look: { ...props.doc.look, height } })}
            onCommit={props.onEnd}
          />
          <Range
            label="Thickness"
            value={props.doc.look.depth}
            min={0}
            max={1}
            step={0.01}
            shown={`${Math.round(props.doc.look.depth * 100)}% of length`}
            onChange={(depth) => set({ look: { ...props.doc.look, depth } })}
            onCommit={props.onEnd}
          />
        </Show>
        <Choice
          label="Background"
          value={props.doc.background}
          options={[
            { value: "dark", label: "Dark" },
            { value: "light", label: "Light" },
          ]}
          onChange={(background) => props.onCommit({ ...props.doc, background })}
        />
        <Choice
          label="Spin"
          value={props.spinning ? "on" : "off"}
          options={[
            { value: "off", label: "Still" },
            { value: "on", label: "Spinning" },
          ]}
          onChange={(v) => props.onSpin(v === "on")}
        />
        <Show when={props.doc.rules.some((r) => r.nodes.some((n) => n.wobble > 0))}>
          <div class="range">
            <div class="range-head">
              <span>Seed</span>
              <span class="range-value">{props.doc.seed}</span>
            </div>
            <Button class="wide" onClick={() => props.onCommit({ ...props.doc, seed: Math.floor(Math.random() * 1_000_000) })}>
              <Icon name="shuffle" /> New seed
            </Button>
          </div>
        </Show>
      </section>
      <section class="section">
        <div class="actions">
          <Button onClick={() => props.onCopyLink()}>
            <Icon name="link" /> {props.copied ? "Copied" : "Copy link"}
          </Button>
          <Button onClick={() => props.onDownload()}>
            <Icon name="download" /> PNG
          </Button>
        </div>
        <p class="status">{props.status}</p>
      </section>
    </div>
  );
}
