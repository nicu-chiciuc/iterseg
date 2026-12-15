export type Shape = {
  name: string;
  formula: number;
  scale: number;
  gap: number;
  turn: number;
  tilt: number;
  depth: number;
  yaw: number;
  pitch: number;
  palette: number;
};
export const presets: Shape[] = [
  {
    name: "Jerusalem",
    formula: 0,
    scale: 2,
    gap: (Math.SQRT2 - 1) ** 2,
    turn: 0,
    tilt: 0,
    depth: 8,
    yaw: 31,
    pitch: 24,
    palette: 0,
  },
  {
    name: "Mandelbox",
    formula: 3,
    scale: 2,
    gap: 0.5,
    turn: 0,
    tilt: 0,
    depth: 11,
    yaw: 27,
    pitch: 22,
    palette: 1,
  },
  {
    name: "Spindle",
    formula: 2,
    scale: 2.12,
    gap: 0.8,
    turn: 1,
    tilt: 9,
    depth: 6,
    yaw: 20,
    pitch: 10,
    palette: 2,
  },
  {
    name: "Coral",
    formula: 1,
    scale: 2.95,
    gap: 0.35,
    turn: 18,
    tilt: 38,
    depth: 6,
    yaw: 20,
    pitch: 12,
    palette: 3,
  },
];
export const palettes = [
  ["Porcelain", "#fff9e9", "#a0bfd8"],
  ["Saffron", "#fff2c2", "#ed793b"],
  ["Ice", "#e8fcff", "#609cff"],
  ["Patina", "#fff6cc", "#3ac7a4"],
];
export const defaults = (index: number) => ({
  ...presets[index],
  index,
  zoom: [1, 1, 1.28, 1.32][index],
  x: 0,
  y: 0,
  light: [1.12, 1.4, 1.45, 1.18][index],
});
export type Settings = ReturnType<typeof defaults>;
export const parameters = {
  depth: [1, 14, 1],
  scale: [1.55, 3, 0.005],
  gap: [0, 1.25, 0.001],
  turn: [-90, 90, 0.1],
  tilt: [-90, 90, 0.1],
  light: [0.45, 1.8, 0.01],
  palette: [0, palettes.length - 1, 1],
  zoom: [0.4, 1024, 0],
  x: [-4, 4, 0],
  y: [-4, 4, 0],
  yaw: [-180, 180, 0],
  pitch: [-89.5, 89.5, 0],
};
export type Param = keyof typeof parameters;
export function limits(key: Param, s: Settings) {
  if (key === "gap" && s.formula === 3) return [0.15, 1, 0.001];
  return key === "gap" && s.formula === 0 ? [0.04, 0.32, 0.001] : parameters[key];
}
export function read(search: string) {
  const params = new URLSearchParams(search);
  const index = presets.findIndex((p) => p.name.toLowerCase() === params.get("shape"));
  const s = defaults(Math.max(0, index));
  for (const key of Object.keys(parameters) as Param[]) {
    const value = Number(params.get(key));
    const [min, max, step] = limits(key, s);
    if (params.has(key) && value >= min && value <= max && (step !== 1 || Number.isInteger(value))) s[key] = value;
  }
  return s;
}
export function encode(s: Settings) {
  const initial = defaults(s.index);
  const query = new URLSearchParams({ shape: s.name.toLowerCase() });
  for (const key of Object.keys(parameters) as Param[])
    if (s[key] !== initial[key]) query.set(key, String(s[key]));
  return "?" + query;
}
export function magnify(s: Settings, factor: number, px: number, py: number) {
  const next = Math.max(0.4, Math.min(1024, s.zoom * factor));
  s.x += px * (1 / s.zoom - 1 / next);
  s.y += py * (1 / s.zoom - 1 / next);
  s.zoom = next;
}
