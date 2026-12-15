import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  Fog,
  Frustum,
  HemisphereLight,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshLambertMaterial,
  LineBasicMaterial,
  LineSegments,
  PerspectiveCamera,
  Plane,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { SurfaceShading } from "./shading";
import { surfaceMesh } from "./surface";
import type { DetailView } from "./detail";
import type { Box, Built } from "./engine";
import type { Look } from "./model";

export type Axis = "x" | "y" | "z";
export type View = { target: [number, number, number]; position: [number, number, number] };

/** The grid step in world units: a rule's ends are 1 apart, so it lands on halves, thirds, quarters and sixths. */
export const STEP = 1 / 12;

const AXES: Record<Axis, [number, number, number]> = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };

/** Unit boxes from x = 0 to 1, which each segment's frame stretches: around the x axis, or beside it. */
const CENTERED = new BoxGeometry(1, 1, 1).translate(0.5, 0, 0);
const CORNER = new BoxGeometry(1, 1, 1).translate(0.5, 0.5, 0.5);
const BOX_MATERIAL = new MeshLambertMaterial({ side: DoubleSide, fog: true });

/**
 * One box per segment: its frame is the segment, its up direction scaled by `height` (turned over
 * for a mirrored segment), and the third side scaled by `depth`, all as long as the segment. A box
 * is never thinner than `thinnest`, so the smallest segments still show.
 */
export function boxMesh(built: Built, palette: Color[], look: Look, thinnest: number): InstancedMesh {
  const count = built.segments;
  const mesh = new InstancedMesh(look.place === "corner" ? CORNER : CENTERED, BOX_MATERIAL, count);
  mesh.frustumCulled = false;
  const m = new Matrix4();
  const e = m.elements;
  const p = built.positions;
  const u = built.ups;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const x1 = p[i * 6], y1 = p[i * 6 + 1], z1 = p[i * 6 + 2];
    const dx = p[i * 6 + 3] - x1, dy = p[i * 6 + 4] - y1, dz = p[i * 6 + 5] - z1;
    const length = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (!length) { mesh.setMatrixAt(i, m.makeScale(0, 0, 0)); continue; }
    const ux = u[i * 3], uy = u[i * 3 + 1], uz = u[i * 3 + 2];
    // Across the segment, in world units; the side vector below is as long as the segment.
    const h = (look.height > 0 ? Math.max(look.height * length, thinnest) : 0) * built.flips[i];
    // A flat strip still needs a little depth, or its faces have no direction to be lit from.
    const depth = (look.depth > 0 ? Math.max(look.depth * length, thinnest) : length * 0.002) / length;
    // The side is the segment's direction crossed with up, as long as the segment.
    const sx = dy * uz - dz * uy, sy = dz * ux - dx * uz, sz = dx * uy - dy * ux;
    e[0] = dx; e[1] = dy; e[2] = dz; e[3] = 0;
    e[4] = ux * h; e[5] = uy * h; e[6] = uz * h; e[7] = 0;
    e[8] = sx * depth; e[9] = sy * depth; e[10] = sz * depth; e[11] = 0;
    e[12] = x1; e[13] = y1; e[14] = z1; e[15] = 1;
    mesh.setMatrixAt(i, m);
    const c = palette[built.rules[i * 2]] ?? palette[0];
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  mesh.instanceColor = new InstancedBufferAttribute(colors, 3);
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

/** The box around what a drawing shows: its segments, and the boxes drawn along them. */
export function visualBox(built: Built, look: Look, thinnest: number): Box | null {
  if (!built.box || look.kind === "line") return built.box;
  const min: [number, number, number] = [...built.box.min];
  const max: [number, number, number] = [...built.box.max];
  const p = built.positions;
  const u = built.ups;
  const low = look.place === "corner" ? 0 : -0.5;
  for (let i = 0; i < built.segments; i++) {
    const x1 = p[i * 6], y1 = p[i * 6 + 1], z1 = p[i * 6 + 2];
    const dx = p[i * 6 + 3] - x1, dy = p[i * 6 + 4] - y1, dz = p[i * 6 + 5] - z1;
    const length = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (length === 0) continue;
    const ux = u[i * 3], uy = u[i * 3 + 1], uz = u[i * 3 + 2];
    const h = Math.max(look.height * length, look.height > 0 ? thinnest : 0) * built.flips[i];
    const d = Math.max(look.depth * length, look.depth > 0 ? thinnest : 0) / length;
    const sx = (dy * uz - dz * uy) * d, sy = (dz * ux - dx * uz) * d, sz = (dx * uy - dy * ux) * d;
    for (let k = 0; k < 8; k++) {
      const a = k & 1, b = ((k >> 1) & 1) + low, c = ((k >> 2) & 1) + low;
      const x = x1 + a * dx + b * ux * h + c * sx;
      const y = y1 + a * dy + b * uy * h + c * sy;
      const z = z1 + a * dz + b * uz * h + c * sz;
      if (x < min[0]) min[0] = x;
      if (y < min[1]) min[1] = y;
      if (z < min[2]) min[2] = z;
      if (x > max[0]) max[0] = x;
      if (y > max[1]) max[1] = y;
      if (z > max[2]) max[2] = z;
    }
  }
  return { min, max };
}

/** Lines for a drawing, two points per segment, each in its rule's colour. */
function lineGeometry(built: Built, palette: Color[]): BufferGeometry {
  const geometry = new BufferGeometry();
  const points = built.segments * 2;
  geometry.setAttribute("position", new BufferAttribute(built.positions.subarray(0, points * 3), 3));
  const rgb = new Uint8Array(points * 3);
  for (let i = 0; i < points; i++) {
    const c = palette[built.rules[i]] ?? palette[0];
    rgb[i * 3] = Math.round(c.r * 255);
    rgb[i * 3 + 1] = Math.round(c.g * 255);
    rgb[i * 3 + 2] = Math.round(c.b * 255);
  }
  geometry.setAttribute("color", new BufferAttribute(rgb, 3, true));
  return geometry;
}

/** The lights of every 3D picture: soft light from above, and one at the camera. */
function light(scene: Scene, camera: PerspectiveCamera) {
  scene.add(new HemisphereLight(0xffffff, 0x8a8a8a, 1.6));
  const headlight = new DirectionalLight(0xffffff, 1.4);
  headlight.position.set(0.3, -0.6, -1);
  camera.add(headlight);
  scene.add(camera);
}

/**
 * Small pictures for the panels, all drawn by one WebGL context off screen and copied out, so
 * they look like the main view without a context each.
 */
class ThumbRenderer {
  private canvas = document.createElement("canvas");
  private renderer = new WebGLRenderer({ canvas: this.canvas, antialias: true, preserveDrawingBuffer: true });
  private camera = new PerspectiveCamera(35, 1, 0.001, 1000);
  private scene = new Scene();

  constructor() {
    this.camera.up.set(0, -1, 0);
    light(this.scene, this.camera);
  }

  draw(target: HTMLCanvasElement, built: Built, colors: string[], look: Look, thinnest: number, background: string) {
    const ctx = target.getContext("2d");
    if (!ctx) return;
    const palette = colors.map((c) => new Color(c));
    this.renderer.setSize(target.width, target.height, false);
    this.scene.background = new Color(background);
    const object =
      look.kind === "surface" ? surfaceMesh(built, palette, look, 0.7 / target.height, 1) :
      look.kind === "box" && built.segments > 0
        ? boxMesh(built, palette, look, thinnest)
        : new LineSegments(lineGeometry(built, palette), new LineBasicMaterial({ vertexColors: true }));
    object.frustumCulled = false;
    this.scene.add(object);
    const box = visualBox(built, look, thinnest);
    const min = box?.min ?? [-1, -1, -1];
    const max = box?.max ?? [1, 1, 1];
    const center = new Vector3((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
    const radius = Math.max(1e-6, new Vector3(max[0] - min[0], max[1] - min[1], max[2] - min[2]).length() / 2);
    this.camera.aspect = target.width / Math.max(1, target.height);
    const fov = (this.camera.fov * Math.PI) / 180;
    const distance = Math.max(radius / Math.sin(fov / 2), radius / Math.sin(Math.atan(Math.tan(fov / 2) * this.camera.aspect))) * 1.05;
    const flat = box ? max[2] - min[2] < 0.02 * Math.max(max[0] - min[0], max[1] - min[1]) : true;
    const dir = flat ? new Vector3(0, 0, -1) : new Vector3(0.45, -0.38, -0.81).normalize();
    this.camera.position.copy(center).addScaledVector(dir, distance);
    this.camera.near = distance / 1000;
    this.camera.far = distance * 100;
    this.camera.lookAt(center);
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
    ctx.drawImage(this.canvas, 0, 0, target.width, target.height);
    this.scene.remove(object);
    if (object instanceof InstancedMesh) object.dispose();
    else { object.geometry.dispose(); object.material.dispose(); }
  }
}

let thumbs: ThumbRenderer | null = null;
export const thumbRenderer = () => (thumbs ??= new ThumbRenderer());

/** The three.js side of the page: the camera, its controls, and the drawing as one set of lines. */
export class Viewport {
  readonly renderer: WebGLRenderer;
  readonly camera = new PerspectiveCamera(35, 1, 0.001, 1000);
  readonly controls: OrbitControls;
  private scene = new Scene();
  private lines: LineSegments;
  private material = new LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85, fog: true });
  private grid: LineSegments;
  private gridMaterial = new LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.1, fog: false, depthWrite: false });
  private majorMaterial = new LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, fog: false, depthWrite: false });
  private major: LineSegments;
  private axes: LineSegments;
  private boxes: InstancedMesh | null = null;
  private shading?: SurfaceShading;
  private useShading = false;
  private surface: ReturnType<typeof surfaceMesh> | null = null;
  private radius = 1;
  onCamera: () => void = () => {};
  private frame = 0;
  /** Called after every camera change, so the page can move what it draws over the canvas. */
  onChange: () => void = () => {};

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    // The 2D version's y points down the screen, so up is -y here too: a tree grows towards -y.
    this.camera.up.set(0, -1, 0);
    this.camera.position.set(0, 0, -4);
    this.controls = new OrbitControls(this.camera, canvas);
    canvas.addEventListener("dblclick", this.focusAt);
    this.controls.zoomToCursor = true;
    this.controls.screenSpacePanning = true;
    this.controls.addEventListener("change", () => { this.changed(); this.onCamera(); });

    this.lines = new LineSegments(new BufferGeometry(), this.material);
    this.lines.frustumCulled = false;
    this.scene.add(this.lines);
    this.grid = new LineSegments(new BufferGeometry(), this.gridMaterial);
    this.major = new LineSegments(new BufferGeometry(), this.majorMaterial);
    this.grid.renderOrder = -1;
    this.major.renderOrder = -1;
    this.scene.add(this.grid, this.major);

    const axes = new BufferGeometry();
    axes.setAttribute("position", new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1]), 3));
    axes.setAttribute("color", new BufferAttribute(new Float32Array([0.85, 0.2, 0.2, 0.85, 0.2, 0.2, 0.2, 0.65, 0.2, 0.2, 0.65, 0.2, 0.2, 0.35, 0.9, 0.2, 0.35, 0.9]), 3));
    this.axes = new LineSegments(axes, new LineBasicMaterial({ vertexColors: true, fog: false, transparent: true, opacity: 0.8 }));
    this.scene.add(this.axes);

    light(this.scene, this.camera);
  }

  resize(width: number, height: number) {
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
    this.changed();
    this.onCamera();
  }

  setBackground(color: string) {
    if (this.scene.background instanceof Color && this.scene.background.getStyle() === new Color(color).getStyle()) return;
    this.scene.background = new Color(color);
    this.scene.fog = new Fog(color, 1, 2);
    // The grid is a faint version of the opposite of the background.
    const dark = new Color(color).getHSL({ h: 0, s: 0, l: 0 }).l < 0.5;
    this.gridMaterial.color.set(dark ? 0xffffff : 0x000000);
    this.majorMaterial.color.set(dark ? 0xffffff : 0x000000);
    this.gridMaterial.opacity = dark ? 0.08 : 0.1;
    this.majorMaterial.opacity = dark ? 0.22 : 0.28;
    this.changed();
  }

  setOpacity(opacity: number) {
    if (this.material.opacity === opacity) return;
    this.material.opacity = opacity;
    this.changed();
  }

  private focusAt = (event: MouseEvent) => {
    if (!this.useShading || !this.shading || this.frame || this.controls.autoRotate) return;
    const rect = this.canvas.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    const y = 1 - (event.clientY - rect.top) / rect.height;
    const depth = this.shading.depthAt(this.renderer, x, y);
    if (depth <= 0 || depth >= 1) return;
    const hit = new Vector3(x * 2 - 1, y * 2 - 1, depth * 2 - 1).unproject(this.camera);
    const direction = this.camera.getWorldDirection(new Vector3());
    const distance = hit.clone().sub(this.camera.position).dot(direction);
    this.controls.target.copy(hit);
    this.camera.position.copy(hit).addScaledVector(direction, -distance / 2.5);
    this.controls.update();
  };

  detailView(): DetailView {
    const c = this.camera;
    c.updateMatrixWorld();
    const clip = new Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    const f = new Frustum().setFromProjectionMatrix(clip);
    const e = c.matrixWorldInverse.elements;
    return {
      planes: f.planes.map(p => [...p.normal.toArray(), p.constant]),
      depth: [-e[2], -e[6], -e[10], -e[14]],
      focalPixels: Math.max(1, this.canvas.clientHeight) * c.projectionMatrix.elements[5] / 2,
      minPixels: 4,
    };
  }

  private clearSurface() {
    if (!this.surface) return;
    this.scene.remove(this.surface);
    this.surface.geometry.dispose();
    this.surface.material.dispose();
    this.surface = null;
  }

  /**
   * Puts a drawing on screen, each segment in the colour of its rule, as a line or a box. A box is
   * never thinner than `thinnest`, so the smallest segments still show.
   */
  setDrawing(built: Built, colors: string[], look: Look, thinnest = 0) {
    const palette = colors.map((c) => new Color(c));
    this.setBoxes(look.kind === "box" ? built : null, palette, look, thinnest);
    this.lines.visible = look.kind === "line";
    this.lines.geometry.dispose();
    this.lines.geometry = this.lines.visible ? lineGeometry(built, palette) : new BufferGeometry();
    this.clearSurface();
    this.useShading = look.kind === "surface" && built.limited !== undefined;
    if (look.kind !== "surface") {
      this.shading?.dispose();
      this.shading = undefined;
    }
    if (look.kind === "surface" && built.segments) {
      const slope = 1.45 / Math.max(1, this.detailView().focalPixels);
      this.surface = surfaceMesh(built, palette, look, slope, this.material.opacity);
      this.scene.add(this.surface);
    }
    this.changed();
  }

  private setBoxes(built: Built | null, palette: Color[], look: Look, thinnest: number) {
    if (this.boxes) {
      this.scene.remove(this.boxes);
      this.boxes.dispose();
      this.boxes = null;
    }
    if (!built || built.segments === 0) return;
    this.boxes = boxMesh(built, palette, look, thinnest);
    this.scene.add(this.boxes);
  }

  /** Shows the axes from the origin, a rule's own frame, or hides them. */
  setAxes(shown: boolean) {
    if (this.axes.visible === shown) return;
    this.axes.visible = shown;
    this.changed();
  }

  /** A grid on the plane square to `axis`, through `at`, reaching `extent` around it; null hides it. */
  setGrid(axis: Axis | null, at: [number, number, number] = [0, 0, 0], extent = 2) {
    this.grid.visible = axis !== null;
    this.major.visible = axis !== null;
    if (!axis) return this.changed();
    const [u, v] = axis === "x" ? [1, 2] : axis === "y" ? [0, 2] : [0, 1];
    const minor: number[] = [];
    const major: number[] = [];
    const n = Math.ceil(extent / STEP);
    const corner = (a: number, b: number) => {
      const p = [...at];
      p[u] = Math.round(at[u] / STEP) * STEP + a;
      p[v] = Math.round(at[v] / STEP) * STEP + b;
      return p;
    };
    for (let i = -n; i <= n; i++) {
      const target = i % 12 === 0 ? major : minor;
      const k = i * STEP;
      target.push(...corner(k, -n * STEP), ...corner(k, n * STEP), ...corner(-n * STEP, k), ...corner(n * STEP, k));
    }
    const set = (lines: LineSegments, list: number[]) => {
      const g = new BufferGeometry();
      g.setAttribute("position", new BufferAttribute(new Float32Array(list), 3));
      lines.geometry.dispose();
      lines.geometry = g;
    };
    set(this.grid, minor);
    set(this.major, major);
    this.changed();
  }

  /** Points the camera at a box from its current side, near enough to show all of it. */
  fit(box: Box | null, snug?: { result: Built; look: Look }) {
    const min = box?.min ?? [-1, -1, -1];
    const max = box?.max ?? [1, 1, 1];
    const center = new Vector3((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
    const radius = Math.max(1e-6, new Vector3(max[0] - min[0], max[1] - min[1], max[2] - min[2]).length() / 2);
    const fov = (this.camera.fov * Math.PI) / 180;
    const fitHeight = radius / Math.sin(fov / 2);
    const fitWidth = radius / Math.sin(Math.atan(Math.tan(fov / 2) * this.camera.aspect));
    // Room around it, and for the toolbar over the top of the canvas.
    let distance = Math.max(fitHeight, fitWidth) * 1.25;
    const direction = this.camera.position.clone().sub(this.controls.target);
    if (direction.lengthSq() === 0) direction.set(0, 0, -1);
    direction.normalize();
    if (snug?.result.segments) {
      // A sphere around a long, thin drawing leaves too much empty space. Fit both
      // endpoints of each stroke to the view, allowing for the rounded caps.
      const { result, look } = snug;
      const right = new Vector3().crossVectors(this.camera.up, direction).normalize();
      const up = new Vector3().crossVectors(direction, right);
      const scaleY = 1.4 / Math.tan(fov / 2);
      const scaleX = 1.18 / (this.camera.aspect * Math.tan(fov / 2));
      const a = new Vector3(), b = new Vector3();
      const padding = Math.hypot(look.height, look.depth) / 2;
      distance = 1e-6;
      for (let i = 0; i < result.segments; i++) {
        a.fromArray(result.positions, 6*i).sub(center);
        b.fromArray(result.positions, 6*i+3).sub(center);
        const r = padding * a.distanceTo(b);
        for (const p of [a,b]) {
          const x = (Math.abs(p.dot(right)) + r) * scaleX;
          const y = (Math.abs(p.dot(up)) + r) * scaleY;
          distance = Math.max(distance, p.dot(direction) + r + Math.max(x, y));
        }
      }
    }
    this.controls.target.copy(center);
    this.camera.position.copy(center).addScaledVector(direction, distance);
    this.radius = radius;
    this.camera.near = distance / 1000;
    this.camera.far = distance * 100;
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.changed();
  }

  /** Looks along an axis at the current target, from the side the camera is on. */
  lookAlong(axis: Axis) {
    const target = this.controls.target;
    const distance = this.camera.position.distanceTo(target);
    const offset = new Vector3(...AXES[axis]);
    // Front looks at the 2D view, with x to the right and y down. Top looks down from above (-y)
    // with x to the right; side looks from +x.
    if (axis === "z") offset.multiplyScalar(-1);
    if (axis === "y") offset.set(0, -1, -1e-4).normalize();
    this.camera.position.copy(target).addScaledVector(offset, distance);
    this.controls.update();
    this.changed();
  }

  view(): View {
    const t = this.controls.target;
    const p = this.camera.position;
    return { target: [t.x, t.y, t.z], position: [p.x, p.y, p.z] };
  }

  setView(view: View) {
    this.controls.target.set(...view.target);
    this.camera.position.set(...view.position);
    const distance = this.camera.position.distanceTo(this.controls.target);
    this.camera.near = distance / 1000;
    this.camera.far = distance * 100;
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.changed();
  }

  /** The axis the camera looks along most, and how squarely: 1 is straight along it. */
  facing(): { axis: Axis; alignment: number } {
    const d = new Vector3();
    this.camera.getWorldDirection(d);
    const list: [Axis, number][] = [["x", Math.abs(d.x)], ["y", Math.abs(d.y)], ["z", Math.abs(d.z)]];
    list.sort((a, b) => b[1] - a[1]);
    return { axis: list[0][0], alignment: list[0][1] };
  }

  /** Where a world point lands on the canvas, in CSS pixels, and whether it is in front of the camera. */
  project(x: number, y: number, z: number): { x: number; y: number; visible: boolean } {
    const v = new Vector3(x, y, z).project(this.camera);
    const rect = this.canvas.getBoundingClientRect();
    return { x: ((v.x + 1) / 2) * rect.width, y: ((1 - v.y) / 2) * rect.height, visible: v.z < 1 && v.z > -1 };
  }

  /**
   * The world point under a canvas pixel on a plane through `through`: square to an axis when
   * the camera looks almost along it, so the point moves on the grid; otherwise square to the view.
   */
  unproject(px: number, py: number, through: [number, number, number]): { point: [number, number, number]; axis: Axis | null } | null {
    const rect = this.canvas.getBoundingClientRect();
    const ray = new Raycaster();
    ray.setFromCamera(new Vector2((px / rect.width) * 2 - 1, 1 - (py / rect.height) * 2), this.camera);
    const { axis, alignment } = this.facing();
    const aligned = alignment > 0.97;
    const normal = new Vector3();
    if (aligned) normal.set(...AXES[axis]);
    else this.camera.getWorldDirection(normal);
    const plane = new Plane().setFromNormalAndCoplanarPoint(normal, new Vector3(...through));
    const hit = new Vector3();
    if (!ray.ray.intersectPlane(plane, hit)) return null;
    return { point: [hit.x, hit.y, hit.z], axis: aligned ? axis : null };
  }

  changed() {
    // Fog fades the far side of the drawing, which shows its depth without lighting.
    if (this.surface) {
      const distance = this.camera.position.distanceTo(this.controls.target);
      this.camera.near = Math.max(1e-8, distance / 1000);
      this.camera.far = Math.max(distance * 5, this.radius * 5);
      this.camera.updateProjectionMatrix();
    }
    const fog = this.scene.fog;
    if (fog instanceof Fog) {
      const distance = this.camera.position.distanceTo(this.controls.target);
      fog.near = Math.max(0, distance - this.radius);
      fog.far = distance + this.radius * 3;
    }
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      if (this.useShading) {
        this.shading ??= new SurfaceShading();
        this.shading.draw(this.renderer, this.scene, this.camera);
      } else this.renderer.render(this.scene, this.camera);
      this.onChange();
    });
  }

  private spin = 0;

  /** Turns the view slowly around the drawing until it is stopped, or the view is dragged. */
  setSpin(on: boolean) {
    this.controls.autoRotate = on;
    this.controls.autoRotateSpeed = 1.5;
    cancelAnimationFrame(this.spin);
    this.spin = 0;
    if (!on) return;
    const tick = () => {
      this.controls.update();
      this.spin = requestAnimationFrame(tick);
    };
    this.spin = requestAnimationFrame(tick);
  }

  dispose() {
    cancelAnimationFrame(this.spin);
    cancelAnimationFrame(this.frame);
    this.shading?.dispose();
    this.clearSurface();
    this.canvas.removeEventListener("dblclick", this.focusAt);
    this.controls.dispose();
    this.renderer.dispose();
  }
}
