import "./style.css";
import { defaults, encode, limits, magnify, palettes, presets, read, type Param } from "./model";
import { createRenderer, span } from "./renderer";

const button = (id: string) => document.querySelector<HTMLButtonElement>("#" + id)!;
const canvas = document.querySelector("canvas")!;
const s = read(location.search);
let draw: ReturnType<typeof createRenderer>;
function showError(message: string) {
  const error = document.querySelector<HTMLElement>("#error")!;
  error.hidden = false;
  error.textContent = message;
}
try {
  draw = createRenderer(canvas);
} catch (e) {
  showError(String(e));
  throw e;
}
canvas.addEventListener("webglcontextlost", (e) => {
  e.preventDefault();
  showError("Graphics paused. Reload to restart the renderer.");
});
const fit = button("fit");
const shapes = presets.map((preset, i) => {
  const b = document.createElement("button");
  b.textContent = preset.name;
  b.style.setProperty("--preview", "url(/lab/" + preset.name.toLowerCase() + ".webp)");
  b.onclick = () => {
    Object.assign(s, defaults(i));
    controls();
    update();
  };
  document.querySelector("#shapes")!.append(b);
  return b;
});
const colors = palettes.map(([name, a, b], i) => {
  const el = document.createElement("button");
  el.style.background = "linear-gradient(135deg," + a + "," + b + ")";
  el.title = name;
  el.setAttribute("aria-label", name);
  el.onclick = () => {
    s.palette = i;
    update();
  };
  document.querySelector("#colors")!.append(el);
  return el;
});
function slider(key: Param, title: string, parent: string, unit = "") {
  const label = document.createElement("label");
  const output = document.createElement("output");
  const input = document.createElement("input");
  const [min, max, step] = limits(key, s);
  input.type = "range";
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  input.setAttribute("aria-label", title);
  input.value = String(s[key]);
  const refresh = () => {
    output.textContent = String(+s[key].toFixed(3)) + unit;
    input.style.setProperty("--at", (100 * (s[key] - min)) / (max - min) + "%");
  };
  input.oninput = () => {
    s[key] = input.valueAsNumber;
    refresh();
    update();
  };
  refresh();
  label.append(title, output, input);
  document.querySelector(parent)!.append(label);
}
function controls() {
  document.querySelector("#title")!.textContent = s.formula === 0 ? "Jerusalem cube" : s.name;
  button("edit").hidden = s.formula !== 0;
  document.querySelector("#sliders")!.replaceChildren();
  document.querySelector("#lighting")!.replaceChildren();
  slider("depth", "Iterations", "#sliders");
  if (s.formula === 0) slider("gap", "Opening", "#sliders");
  else {
    slider("scale", "Scale", "#sliders");
    slider("gap", s.formula === 3 ? "Inner radius" : "Offset", "#sliders");
    slider("turn", "Turn", "#sliders", "°");
    slider("tilt", "Twist", "#sliders", "°");
  }
  slider("light", "Exposure", "#lighting");
}
let saveTimer = 0;
function update() {
  s.x = Math.max(-4, Math.min(4, s.x));
  s.y = Math.max(-4, Math.min(4, s.y));
  draw(s);
  fit.textContent = Number((s.zoom / defaults(s.index).zoom).toPrecision(3)) + "×";
  shapes.forEach((el, i) => el.setAttribute("aria-pressed", String(i === s.index)));
  colors.forEach((el, i) => el.setAttribute("aria-pressed", String(i === s.palette)));
  document.querySelector("#finish")!.textContent = palettes[s.palette][0];
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => history.replaceState(null, "", encode(s)), 160);
}
function resetView() {
  const { yaw, pitch } = presets[s.index];
  Object.assign(s, { x: 0, y: 0, zoom: defaults(s.index).zoom, yaw, pitch });
  update();
}
function zoom(factor: number, x = canvas.clientWidth / 2, y = canvas.clientHeight / 2) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  magnify(s, factor, (x - w / 2) * span(w, h), (h / 2 - y) * span(w, h));
  update();
}
function pan(dx: number, dy: number) {
  const scale = span(canvas.clientWidth, canvas.clientHeight) / s.zoom;
  s.x -= dx * scale;
  s.y += dy * scale;
}
canvas.oncontextmenu = (e) => e.preventDefault();
canvas.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    const delta = e.deltaY * (e.deltaMode === 1 ? 16 : 1) * (e.ctrlKey ? 5 : 1);
    zoom(Math.exp(Math.max(-1, Math.min(1, -delta * 0.0016))), e.offsetX, e.offsetY);
  },
  { passive: false },
);
canvas.ondblclick = (e) => zoom(2, e.offsetX, e.offsetY);
const pointers = new Map<number, PointerEvent>();
canvas.onpointerdown = (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, e);
};
canvas.onlostpointercapture = canvas.onpointercancel = canvas.onpointerup = (e) => pointers.delete(e.pointerId);
canvas.onpointermove = (e) => {
  const old = pointers.get(e.pointerId);
  if (!old) return;
  pointers.set(e.pointerId, e);
  const dx = e.clientX - old.clientX,
    dy = e.clientY - old.clientY;
  if (pointers.size === 2) {
    const other = [...pointers.values()].find((p) => p.pointerId !== e.pointerId)!;
    const distance = (p: PointerEvent) =>
      Math.max(2, Math.hypot(p.clientX - other.clientX, p.clientY - other.clientY));
    pan(dx / 2, dy / 2);
    zoom(distance(e) / distance(old), (e.offsetX + other.offsetX) / 2, (e.offsetY + other.offsetY) / 2);
    return;
  }
  if (e.shiftKey || e.buttons !== 1) pan(dx, dy);
  else {
    s.yaw = ((((s.yaw - dx * 0.34) % 360) + 540) % 360) - 180;
    s.pitch = Math.max(-89.5, Math.min(89.5, s.pitch + dy * 0.34));
  }
  update();
};
button("reset").onclick = () => {
  Object.assign(s, defaults(s.index));
  controls();
  update();
};
fit.onclick = resetView;
button("plus").onclick = () => zoom(2);
button("minus").onclick = () => zoom(0.5);
button("hide").onclick = () => document.body.classList.toggle("focus");
button("edit").onclick = async () => {
  const { gap, depth, palette } = s;
  const [{ jerusalem }, { encodeDoc3 }] = await Promise.all([
    import("../three/presets"),
    import("../three/share"),
  ]);
  const doc = jerusalem(gap);
  doc.depth = depth;
  doc.background = "dark";
  doc.rules[1] = { ...doc.rules[1], color: palettes[palette][1] };
  location.assign("/3d/?" + encodeDoc3(doc));
};
button("save").onclick = () => {
  const link = document.createElement("a");
  link.download = s.name + ".png";
  link.href = canvas.toDataURL();
  link.click();
};
button("share").onclick = async () => {
  const url = new URL(encode(s), location.href).href;
  try {
    await navigator.clipboard.writeText(url);
    button("share").textContent = "Copied";
    window.setTimeout(() => (button("share").textContent = "Copy link"), 1400);
  } catch {
    window.prompt("Copy this link", url);
  }
};
controls();
update();
new ResizeObserver(update).observe(canvas);
