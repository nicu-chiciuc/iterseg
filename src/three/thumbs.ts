import { build } from "./engine";
import { BACKGROUNDS, type Doc3, type Focus } from "./model";

// Thumbnails are drawn on a 2D canvas from one fixed side, a little from above and to the right,
// so they need no WebGL context each.
const YAW = (-35 * Math.PI) / 180;
const PITCH = (20 * Math.PI) / 180;

function view(x: number, y: number, z: number): [number, number] {
  const cy = Math.cos(YAW), sy = Math.sin(YAW);
  const x1 = x * cy + z * sy;
  const z1 = -x * sy + z * cy;
  const cp = Math.cos(PITCH), sp = Math.sin(PITCH);
  const y1 = y * cp - z1 * sp;
  return [x1, y1];
}

export function drawThumb3(canvas: HTMLCanvasElement, doc: Doc3, focus: Focus) {
  const ratio = window.devicePixelRatio || 1;
  const cssWidth = canvas.clientWidth || 72;
  const cssHeight = canvas.clientHeight || 48;
  const width = Math.round(cssWidth * ratio);
  const height = Math.round(cssHeight * ratio);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.globalAlpha = 1;
  ctx.fillStyle = BACKGROUNDS[doc.background];
  ctx.fillRect(0, 0, width, height);
  const built = build(doc, focus, 12_000);
  if (built.segments === 0) return;
  const p = built.positions;
  const flat = new Float32Array(built.segments * 4);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < built.segments * 2; i++) {
    const [x, y] = view(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
    flat[i * 2] = x;
    flat[i * 2 + 1] = y;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const margin = 4 * ratio;
  const k = Math.min((width - margin * 2) / Math.max(maxX - minX, 1e-6), (height - margin * 2) / Math.max(maxY - minY, 1e-6));
  const ox = width / 2 - ((minX + maxX) / 2) * k;
  const oy = height / 2 - ((minY + maxY) / 2) * k;
  ctx.globalAlpha = Math.max(doc.opacity, 0.9);
  ctx.lineWidth = ratio;
  let current = -1;
  ctx.beginPath();
  for (let i = 0; i < built.segments; i++) {
    const rule = built.rules[i * 2];
    if (rule !== current) {
      if (current >= 0) ctx.stroke();
      ctx.beginPath();
      ctx.strokeStyle = doc.rules[rule]?.color ?? "#000";
      current = rule;
    }
    ctx.moveTo(flat[i * 4] * k + ox, flat[i * 4 + 1] * k + oy);
    ctx.lineTo(flat[i * 4 + 2] * k + ox, flat[i * 4 + 3] * k + oy);
  }
  ctx.stroke();
}
