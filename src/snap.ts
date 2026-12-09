import type { Camera } from "./model";

export type Snap = "grid" | "polar" | "off";

type Point = { x: number; y: number };

/** The grid step in world units. A rule's ends are 1 apart, so it lands on halves, thirds, quarters and sixths. */
export const STEP = 1 / 12;

/** Near the centre a polar snap takes only these angles, as in 2014. */
const NEAR_ANGLES = [0, 30, 45, 60, 90, 120, 135, 150, 180, 210, 225, 240, 270, 300, 315, 330, 360];
const NEAR = 5;
const MIDDLE = 20;

export function snapPoint(snap: Snap, p: Point, center: Point): Point {
  if (snap === "grid") return { x: Math.round(p.x / STEP) * STEP, y: Math.round(p.y / STEP) * STEP };
  if (snap === "off") return p;
  const dx = p.x - center.x;
  const dy = p.y - center.y;
  const radius = Math.round(Math.hypot(dx, dy) / STEP) * STEP;
  let degrees = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (degrees < 0) degrees += 360;
  if (radius < NEAR * STEP) {
    degrees = NEAR_ANGLES.reduce((best, a) => (Math.abs(a - degrees) < Math.abs(best - degrees) ? a : best));
  } else if (radius < MIDDLE * STEP) {
    degrees = Math.round(degrees / 5) * 5;
  } else {
    degrees = Math.round(degrees);
  }
  const angle = (degrees * Math.PI) / 180;
  return { x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) };
}

/** The grid as two SVG paths, in screen pixels: thin lines, and every fifth line. */
export function gridPaths(
  snap: Snap,
  camera: Camera,
  width: number,
  height: number,
  center: Point,
): { minor: string; major: string } {
  const toScreen = (x: number, y: number) => [
    (x - camera.x) * camera.scale + width / 2,
    (y - camera.y) * camera.scale + height / 2,
  ];
  let step = STEP;
  let every = 5;
  while (step * camera.scale < 10) {
    step *= 2;
    every = Math.max(1, Math.round(every / 2));
  }
  const minor: string[] = [];
  const major: string[] = [];
  const f = (n: number) => n.toFixed(1);

  if (snap === "grid") {
    const left = camera.x - width / 2 / camera.scale;
    const top = camera.y - height / 2 / camera.scale;
    const right = camera.x + width / 2 / camera.scale;
    const bottom = camera.y + height / 2 / camera.scale;
    for (let i = Math.ceil(left / step); i * step <= right; i++) {
      const [sx] = toScreen(i * step, 0);
      (Math.abs(i * step - Math.round(i * step)) < 1e-9 ? major : minor).push(`M${f(sx)} 0V${height}`);
    }
    for (let i = Math.ceil(top / step); i * step <= bottom; i++) {
      const [, sy] = toScreen(0, i * step);
      (Math.abs(i * step - Math.round(i * step)) < 1e-9 ? major : minor).push(`M0 ${f(sy)}H${width}`);
    }
  } else if (snap === "polar") {
    const [cx, cy] = toScreen(center.x, center.y);
    const reach = Math.max(Math.hypot(cx, cy), Math.hypot(width - cx, cy), Math.hypot(cx, height - cy), Math.hypot(width - cx, height - cy));
    const ring = step * camera.scale;
    for (let i = 1; i * ring <= reach && i < 400; i++) {
      const r = i * ring;
      (i % every === 0 ? major : minor).push(`M${f(cx - r)} ${f(cy)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0`);
    }
    const spoke = (degrees: number, from: number, target: string[]) => {
      const a = (degrees * Math.PI) / 180;
      const c = Math.cos(a);
      const s = Math.sin(a);
      target.push(`M${f(cx + c * from)} ${f(cy + s * from)}L${f(cx + c * reach)} ${f(cy + s * reach)}`);
    };
    for (const a of NEAR_ANGLES.slice(0, -1)) spoke(a, 0, major);
    const middle = NEAR * STEP * camera.scale;
    const far = MIDDLE * STEP * camera.scale;
    // Spokes only where they are far enough apart to see.
    for (let a = 0; a < 360; a += 5) if (!NEAR_ANGLES.includes(a)) spoke(a, Math.max(middle, 6 / (Math.PI / 36)), minor);
    for (let a = 0; a < 360; a++) if (a % 5 !== 0) spoke(a, Math.max(far, 6 / (Math.PI / 180)), minor);
  }
  return { minor: minor.join(""), major: major.join("") };
}
