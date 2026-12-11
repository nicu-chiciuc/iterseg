import { Button } from "@ui-sdk/solid/button";
import {
  ColorPicker,
  ColorPickerArea,
  ColorPickerAreaThumb,
  ColorPickerInput,
  ColorPickerSlider,
  ColorPickerSliderThumb,
} from "@ui-sdk/solid/color-picker";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/solid/popover";
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@ui-sdk/solid/segmented-control";
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from "@ui-sdk/solid/slider";
import { Toggle } from "@ui-sdk/solid/toggle";
import { createEffect, For, Show } from "solid-js";
import { Icon } from "./icons";
import { LINE, MAX_DEPTH, ruleName, type Doc, type Focus } from "./model";
import { SECTIONS, type Preset } from "./presets";
import { drawThumb } from "./thumbs";

export function Thumb(props: { doc: Doc; focus: Focus }) {
  let canvas!: HTMLCanvasElement;
  createEffect(
    () => ({ doc: props.doc, focus: props.focus }),
    ({ doc, focus }) => {
      const id = requestAnimationFrame(() => drawThumb(canvas, doc, focus));
      return () => cancelAnimationFrame(id);
    },
  );
  // The button around it names it.
  return <canvas ref={canvas} class="thumb" aria-hidden="true" />;
}

export function Swatch(props: { color: string; label: string; onChange: (color: string) => void; onCommit: () => void }) {
  return (
    <Popover>
      <PopoverTrigger class="swatch" aria-label={props.label} style={{ "--swatch": props.color }} />
      <PopoverContent class="color-popover">
        <ColorPicker
          aria-label={props.label}
          value={props.color}
          format="hex"
          onValueChange={(value) => props.onChange(value)}
          onValueCommit={() => props.onCommit()}
        >
          <ColorPickerArea>
            <ColorPickerAreaThumb />
          </ColorPickerArea>
          <ColorPickerSlider channel="hue">
            <ColorPickerSliderThumb />
          </ColorPickerSlider>
          <ColorPickerInput aria-label="Hex" />
        </ColorPicker>
      </PopoverContent>
    </Popover>
  );
}

export type RulesProps = {
  doc: Doc;
  thumbs: Doc;
  focus: Focus;
  onFocus: (focus: Focus) => void;
  onAddRule: () => void;
  onRemoveRule: (index: number) => void;
  onToggleRule: (index: number) => void;
  onColor: (index: number, color: string) => void;
  onColorCommit: () => void;
  onPreset: (preset: Preset) => void;
};

export function RulesPanel(props: RulesProps) {
  return (
    <div class="panel-body">
      <section class="section">
        <ul class="rules">
          <li class="rule-row">
            <button
              type="button"
              class="rule"
              aria-pressed={props.focus === "start" ? "true" : "false"}
              onClick={() => props.onFocus("start")}
            >
              <Thumb doc={props.thumbs} focus="start" />
              <span class="rule-name">Start</span>
            </button>
          </li>
          <For each={props.doc.rules} keyed={false}>
            {(rule, index) => (
              <li class="rule-row" data-line={index === LINE ? "" : undefined}>
                <Show
                  when={index !== LINE}
                  fallback={
                    <div class="rule rule-static">
                      <span class="line-mark" style={{ "--swatch": rule().color }} />
                      <span class="rule-name">Line</span>
                    </div>
                  }
                >
                  <button
                    type="button"
                    class="rule"
                    aria-label={`Rule ${ruleName(index)}`}
                    aria-pressed={props.focus === index ? "true" : "false"}
                    onClick={() => props.onFocus(index)}
                  >
                    <Thumb doc={props.thumbs} focus={index} />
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
                  <Toggle
                    class="icon-button"
                    aria-label={`Hide ${ruleName(index)}`}
                    pressed={rule().hidden}
                    onPressedChange={() => props.onToggleRule(index)}
                  >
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
      <For each={SECTIONS}>
        {(section) => (
          <section class="section">
            <h2 class="section-title">{section.title}</h2>
            <div class="presets">
              <For each={section.presets}>
                {(preset) => (
                  <button type="button" class="preset" title={preset.source} onClick={() => props.onPreset(preset)}>
                    <Thumb doc={preset.doc} focus="start" />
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

export function Range(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  shown: string;
  /** For a slider whose position is not its value: from the value to the position, and back. */
  scale?: { position: (value: number) => number; value: (position: number) => number };
  onChange: (value: number) => void;
  onCommit: () => void;
}) {
  const position = (value: number) => (props.scale ? props.scale.position(value) : value);
  const value = (position: number) => (props.scale ? props.scale.value(position) : position);
  return (
    <div class="range">
      <div class="range-head">
        <span>{props.label}</span>
        <span class="range-value">{props.shown}</span>
      </div>
      <Slider
        value={position(props.value)}
        min={position(props.min)}
        max={position(props.max)}
        step={props.step}
        format={(p) => String(value(p))}
        onValueChange={(p) => props.onChange(value(typeof p === "number" ? p : p[0]))}
        onValueCommit={() => props.onCommit()}
      >
        <SliderControl>
          <SliderTrack>
            <SliderIndicator />
            <SliderThumb aria-label={props.label} />
          </SliderTrack>
        </SliderControl>
      </Slider>
    </div>
  );
}

export function Choice<T extends string>(props: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div class="range">
      <div class="range-head">
        <span>{props.label}</span>
      </div>
      <SegmentedControl
        aria-label={props.label}
        value={props.value}
        onValueChange={(value) => {
          const picked = props.options.find((o) => o.value === value);
          if (picked) props.onChange(picked.value);
        }}
      >
        <SegmentedControlIndicator />
        <For each={props.options}>{(o) => <SegmentedControlItem value={o.value}>{o.label}</SegmentedControlItem>}</For>
      </SegmentedControl>
    </div>
  );
}

export type SettingsProps = {
  doc: Doc;
  status: string;
  onLive: (doc: Doc) => void;
  onEnd: () => void;
  onCommit: (doc: Doc) => void;
  onCopyLink: () => void;
  onDownload: () => void;
  copied: boolean;
  gridAlways: boolean;
  onGridAlways: (always: boolean) => void;
};

export function SettingsPanel(props: SettingsProps) {
  const set = (patch: Partial<Doc>) => props.onLive({ ...props.doc, ...patch });
  return (
    <div class="panel-body">
      <section class="section">
        <Range
          label="Depth"
          value={props.doc.depth}
          min={0}
          max={MAX_DEPTH}
          step={0.002}
          // Most drawings want a depth under 20, so the first third of the slider covers that.
          scale={{ position: (d) => Math.sqrt(d / MAX_DEPTH), value: (p) => Math.round(MAX_DEPTH * p * p) }}
          shown={String(props.doc.depth)}
          onChange={(depth) => set({ depth })}
          onCommit={props.onEnd}
        />
        <Range
          label="Smallest segment"
          value={props.doc.detail}
          min={0.5}
          max={12}
          step={0.5}
          shown={`${props.doc.detail} px`}
          onChange={(detail) => set({ detail })}
          onCommit={props.onEnd}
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
          label="Lines"
          value={props.doc.width}
          options={[
            { value: "thin", label: "Thin" },
            { value: "scaled", label: "Scaled" },
          ]}
          onChange={(width) => props.onCommit({ ...props.doc, width })}
        />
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
          label="Grid"
          value={props.gridAlways ? "always" : "moving"}
          options={[
            { value: "moving", label: "While editing" },
            { value: "always", label: "Always" },
          ]}
          onChange={(v) => props.onGridAlways(v === "always")}
        />
        <Show when={props.doc.rules.some((r) => r.nodes.some((n) => n.wobble > 0))}>
          <div class="range">
            <div class="range-head">
              <span>Seed</span>
              <span class="range-value">{props.doc.seed}</span>
            </div>
            <Button
              class="wide"
              onClick={() => props.onCommit({ ...props.doc, seed: Math.floor(Math.random() * 1_000_000) })}
            >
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

/** The footer; `other` links to the other versions of the editor. */
export function Attribution(props: { other?: { href: string; label: string }[] }) {
  return (
    <footer class="panel-foot">
      <a class="samebase-attribution" href="https://samebase.com" target="_blank" rel="noopener noreferrer">
        <span>
          Managed with{" "}
          <strong>
            <svg viewBox="0 0 60 60" width="0.75em" height="0.75em" shape-rendering="crispEdges" aria-hidden="true">
              <path d="M0 0h60v60H0z M20 20h20v20H20z" fill="currentColor" fill-rule="evenodd" />
            </svg>
            Samebase
          </strong>
        </span>
      </a>
      <span class="other-links">
        <For each={props.other ?? [{ href: "/3d/", label: "3D" }, { href: "/2014/", label: "2014 version" }]}>
          {(link) => (
            <a class="old-link" href={link.href}>
              {link.label}
            </a>
          )}
        </For>
      </span>
    </footer>
  );
}
