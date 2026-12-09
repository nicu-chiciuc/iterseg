import { CanvasPainter, Expansion } from "./engine";
import type { FromWorker, RenderRequest, ToWorker } from "./messages";
import { BACKGROUNDS, type Camera, type Focus } from "./model";

type Picture = { canvas: OffscreenCanvas; camera: Camera; width: number; height: number; pixelRatio: number; focus: Focus };

const SLICE_MS = 12;
const STEP = 4000;
/** A drawing stops here and says so, so a rule that never gets smaller cannot run forever. */
const LIMIT = 10_000_000;

let front: OffscreenCanvas | null = null;
let back = new OffscreenCanvas(1, 1);
let last: Picture | null = null;
/** Whether the visible canvas shows `last` as it is, not a part of an unfinished drawing. */
let frontIsLast = false;
let job: { request: RenderRequest; expansion: Expansion; painter: CanvasPainter; started: number; reported: number; progressive: boolean } | null = null;

const yielder = new MessageChannel();
yielder.port1.onmessage = run;

function ctx2d(canvas: OffscreenCanvas): OffscreenCanvasRenderingContext2D {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No 2D context in the render worker.");
  return ctx;
}

/** Shows the last finished picture moved to a new camera, until the new one is done. */
function showLast(request: RenderRequest, w: number, h: number): boolean {
  if (!front || !last || last.focus !== request.focus) return false;
  const ctx = ctx2d(front);
  const kOld = last.camera.scale * last.pixelRatio;
  const kNew = request.camera.scale * request.pixelRatio;
  const a = kNew / kOld;
  const bx = (-(last.width / 2) / kOld + last.camera.x - request.camera.x) * kNew + w / 2;
  const by = (-(last.height / 2) / kOld + last.camera.y - request.camera.y) * kNew + h / 2;
  ctx.globalAlpha = 1;
  ctx.fillStyle = BACKGROUNDS[request.doc.background];
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(last.canvas, bx, by, last.width * a, last.height * a);
  frontIsLast = true;
  return true;
}

function start(request: RenderRequest) {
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
  }
  const moved =
    !last ||
    last.camera.x !== request.camera.x ||
    last.camera.y !== request.camera.y ||
    last.camera.scale !== request.camera.scale ||
    last.width !== w ||
    last.height !== h;
  const shown = moved || !frontIsLast ? showLast(request, w, h) : last?.focus === request.focus;
  const painter = new CanvasPainter(ctx2d(back), request.doc, request.pixelRatio);
  painter.clear(w, h);
  const expansion = new Expansion(request.doc, request.focus, {
    width: w,
    height: h,
    camera: { ...request.camera, scale: request.camera.scale * request.pixelRatio },
    detail: request.doc.detail * request.pixelRatio * (request.draft ? 3 : 1),
    cull: true,
  });
  job = { request, expansion, painter, started: performance.now(), reported: 0, progressive: !shown };
  yielder.port2.postMessage(null);
}

function present(complete: boolean) {
  frontIsLast = complete;
  if (front) {
    const ctx = ctx2d(front);
    ctx.globalAlpha = 1;
    ctx.drawImage(back, 0, 0);
  }
}

function run() {
  const current = job;
  if (!current) return;
  const until = performance.now() + SLICE_MS;
  let finished = false;
  while (!finished && performance.now() < until) finished = current.expansion.step(STEP, current.painter.sink);
  const capped = !finished && current.expansion.segments >= LIMIT;
  if (capped) finished = true;
  current.painter.flush();
  const now = performance.now();
  if (finished) {
    present(true);
    const done = back;
    back = last && last.canvas.width === done.width && last.canvas.height === done.height ? last.canvas : new OffscreenCanvas(done.width, done.height);
    const { camera, pixelRatio, focus } = current.request;
    last = { canvas: done, camera, width: done.width, height: done.height, pixelRatio, focus };
    job = null;
    post({ type: "done", id: current.request.id, segments: current.expansion.segments, ms: now - current.started, capped });
    return;
  }
  if (current.progressive) present(false);
  if (now - current.reported > 100) {
    current.reported = now;
    post({ type: "progress", id: current.request.id, segments: current.expansion.segments });
  }
  yielder.port2.postMessage(null);
}

function post(message: FromWorker) {
  postMessage(message);
}

onmessage = async (event: MessageEvent<ToWorker>) => {
  const message = event.data;
  if (message.type === "init") {
    front = message.canvas;
  } else if (message.type === "render") {
    start(message);
  } else if (message.type === "export") {
    const source = last?.canvas ?? front;
    if (!source) return;
    const blob = await source.convertToBlob({ type: "image/png" });
    post({ type: "exported", id: message.id, blob });
  }
};
