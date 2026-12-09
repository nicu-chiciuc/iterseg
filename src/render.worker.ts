import { CanvasPainter, Expansion } from "./engine";
import type { FromWorker, RenderRequest, ToWorker } from "./messages";
import { BACKGROUNDS, type Camera, type Doc, type Focus } from "./model";

// The worker draws in its own animation frames: a slice of the drawing, then the picture on screen.
// Between frames the browser hands it the page's messages, so a new view is never kept waiting
// behind the drawing, and only the newest one of a frame is drawn.

/** A finished drawing: its segments on a clear canvas, and the view it was drawn for. */
type Picture = { canvas: OffscreenCanvas; camera: Camera; pixelRatio: number; focus: Focus; background: Doc["background"] };

type Job = {
  request: RenderRequest;
  /** Whether the canvas shows what this job would show now; then a frame need not draw it again. */
  shown: boolean;
  expansion: Expansion;
  painter: CanvasPainter;
  started: number;
  reported: number;
};

/** How long each frame draws while the view changes, leaving the rest of the frame to the browser. */
const BUDGET_MS = 10;
/** Once the view has been still for a moment, frames draw longer and the picture finishes sooner. */
const IDLE_BUDGET_MS = 40;
const IDLE_AFTER_MS = 250;
const STEP = 2000;
const STROKE_BATCH = 4000;
/** A drawing stops here and says so, so a rule that never gets smaller cannot run forever. */
const LIMIT = 10_000_000;
/** A drawing that takes longer than this shows while it draws, over the last picture faded. */
const REVEAL_MS = 150;

let front: OffscreenCanvas | null = null;
let back = new OffscreenCanvas(1, 1);
let last: Picture | null = null;
let job: Job | null = null;
let pending: RenderRequest | null = null;
let scheduled = false;
/** When the last view or drawing change arrived. */
let requested = 0;
const touch = ctx2d(new OffscreenCanvas(1, 1));

const nextFrame: (callback: () => void) => void =
  typeof requestAnimationFrame === "function" ? (f) => requestAnimationFrame(f) : (f) => setTimeout(f, 0);

function ctx2d(canvas: OffscreenCanvas): OffscreenCanvasRenderingContext2D {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No 2D context in the render worker.");
  return ctx;
}

function schedule() {
  if (scheduled) return;
  scheduled = true;
  nextFrame(frame);
}

function begin(request: RenderRequest) {
  if (!front) return;
  const w = Math.max(1, Math.round(request.width * request.pixelRatio));
  const h = Math.max(1, Math.round(request.height * request.pixelRatio));
  if (front.width !== w || front.height !== h) {
    front.width = w;
    front.height = h;
  }
  if (back.width !== w || back.height !== h) {
    back.width = w;
    back.height = h;
  } else {
    ctx2d(back).clearRect(0, 0, w, h);
  }
  const expansion = new Expansion(request.doc, request.focus, {
    width: w,
    height: h,
    camera: { ...request.camera, scale: request.camera.scale * request.pixelRatio },
    detail: request.doc.detail * request.pixelRatio * (request.draft ? 3 : 1),
    cull: true,
  });
  job = { request, shown: false, expansion, painter: new CanvasPainter(ctx2d(back), request.doc, request.pixelRatio), started: performance.now(), reported: 0 };
  requested = performance.now();
}

/** Draws the last picture moved and scaled to the view a request asks for. */
function drawLast(ctx: OffscreenCanvasRenderingContext2D, request: RenderRequest, w: number, h: number, alpha: number) {
  if (!last || last.focus !== request.focus) return false;
  const kOld = last.camera.scale * last.pixelRatio;
  const kNew = request.camera.scale * request.pixelRatio;
  const a = kNew / kOld;
  const bx = (-(last.canvas.width / 2) / kOld + last.camera.x - request.camera.x) * kNew + w / 2;
  const by = (-(last.canvas.height / 2) / kOld + last.camera.y - request.camera.y) * kNew + h / 2;
  // Only the part of the old picture that lands on the canvas: zoomed far in, the whole of it
  // would be many times the canvas's size.
  const sx = Math.max(0, -bx / a);
  const sy = Math.max(0, -by / a);
  const sw = Math.min(last.canvas.width, (w - bx) / a) - sx;
  const sh = Math.min(last.canvas.height, (h - by) / a) - sy;
  if (sw <= 0 || sh <= 0) return true;
  ctx.globalAlpha = alpha;
  ctx.drawImage(last.canvas, sx, sy, sw, sh, bx + sx * a, by + sy * a, sw * a, sh * a);
  ctx.globalAlpha = 1;
  return true;
}

function compose(current: Job, done: boolean) {
  if (!front) return;
  if (current.shown && !done && performance.now() - current.started < REVEAL_MS) return;
  const ctx = ctx2d(front);
  const { width: w, height: h } = front;
  ctx.globalAlpha = 1;
  ctx.fillStyle = BACKGROUNDS[current.request.doc.background];
  ctx.fillRect(0, 0, w, h);
  if (!done) {
    const revealed = performance.now() - current.started >= REVEAL_MS;
    const shown = drawLast(ctx, current.request, w, h, revealed ? 0.35 : 1);
    if (shown && !revealed) {
      // Until the new drawing shows, the canvas only changes when the view does.
      current.shown = true;
      return;
    }
  }
  ctx.drawImage(back, 0, 0);
}

function frame() {
  scheduled = false;
  if (pending) {
    begin(pending);
    pending = null;
  }
  const current = job;
  if (!current) return;
  const idle = performance.now() - requested > IDLE_AFTER_MS;
  const until = performance.now() + (idle ? IDLE_BUDGET_MS : BUDGET_MS);
  let finished = false;
  while (!finished && performance.now() < until) {
    finished = current.expansion.step(STEP, current.painter.sink);
    // Stroking takes time too, so it happens in small batches inside the frame's budget. A canvas
    // only records strokes and paints them when it is read; copying one pixel makes it paint now,
    // instead of all at once in the frame that shows the finished drawing.
    if (current.painter.pending >= STROKE_BATCH) {
      current.painter.flush();
      touch.drawImage(back, 0, 0, 1, 1, 0, 0, 1, 1);
    }
  }
  const capped = !finished && current.expansion.segments >= LIMIT;
  current.painter.flush();
  const now = performance.now();
  if (finished || capped) {
    compose(current, true);
    const done = back;
    back = last && last.canvas.width === done.width && last.canvas.height === done.height ? last.canvas : new OffscreenCanvas(done.width, done.height);
    const { camera, pixelRatio, focus } = current.request;
    last = { canvas: done, camera, pixelRatio, focus, background: current.request.doc.background };
    job = null;
    post({ type: "done", id: current.request.id, segments: current.expansion.segments, ms: now - current.started, capped });
    return;
  }
  compose(current, false);
  if (now - current.reported > 100) {
    current.reported = now;
    post({ type: "progress", id: current.request.id, segments: current.expansion.segments });
  }
  schedule();
}

function post(message: FromWorker) {
  postMessage(message);
}

/** The last picture on its background, as a PNG. */
async function exportPng(): Promise<Blob | null> {
  if (!last) return null;
  const canvas = new OffscreenCanvas(last.canvas.width, last.canvas.height);
  const ctx = ctx2d(canvas);
  ctx.fillStyle = BACKGROUNDS[last.background];
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(last.canvas, 0, 0);
  return canvas.convertToBlob({ type: "image/png" });
}

onmessage = async (event: MessageEvent<ToWorker>) => {
  const message = event.data;
  if (message.type === "init") {
    front = message.canvas;
  } else if (message.type === "render") {
    // Only the newest request of a frame is drawn.
    pending = message;
    schedule();
  } else if (message.type === "export") {
    const blob = await exportPng();
    if (blob) post({ type: "exported", id: message.id, blob });
  }
};
