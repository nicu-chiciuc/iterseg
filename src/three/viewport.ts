import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  Fog,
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
import type { Box, Built } from "./engine";
import type { Look } from "./model";

export type Axis = "x" | "y" | "z";
export type View = { target: [number, number, number]; position: [number, number, number] };

/** The grid step in world units: a rule's ends are 1 apart, so it lands on halves, thirds, quarters and sixths. */
export const STEP = 1 / 12;

const AXES: Record<Axis, [number, number, number]> = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };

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
  /** A unit box from x = 0 to 1, centred on the x axis, which each segment's frame stretches. */
  private boxGeometry = new BoxGeometry(1, 1, 1).translate(0.5, 0, 0);
  private boxMaterial = new MeshLambertMaterial({ side: DoubleSide, fog: true });
  private boxes: InstancedMesh | null = null;
  private radius = 1;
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
    this.controls.zoomToCursor = true;
    this.controls.screenSpacePanning = true;
    this.controls.addEventListener("change", () => this.changed());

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

    // Soft light from above, and a light at the camera, so faces read from every side.
    this.scene.add(new HemisphereLight(0xffffff, 0x8a8a8a, 1.6));
    const headlight = new DirectionalLight(0xffffff, 1.4);
    headlight.position.set(0.3, -0.6, -1);
    this.camera.add(headlight);
    this.scene.add(this.camera);
  }

  resize(width: number, height: number) {
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
    this.changed();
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

  /**
   * Puts a drawing on screen, each segment in the colour of its rule, as a line or a box. A box is
   * never thinner than `thinnest`, so the smallest segments still show.
   */
  setDrawing(built: Built, colors: string[], look: Look, thinnest = 0) {
    const palette = colors.map((c) => new Color(c));
    this.setBoxes(look.kind === "box" ? built : null, palette, look, thinnest);
    this.lines.visible = look.kind === "line";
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
    this.lines.geometry.dispose();
    this.lines.geometry = geometry;
    this.changed();
  }

  /**
   * One box per segment: its frame is the segment, its up direction scaled by `height`, and the
   * third side scaled by `depth`, all as long as the segment.
   */
  private setBoxes(built: Built | null, palette: Color[], look: Look, thinnest: number) {
    if (this.boxes) {
      this.scene.remove(this.boxes);
      this.boxes.dispose();
      this.boxes = null;
    }
    if (!built || built.segments === 0) return;
    const count = built.segments;
    const mesh = new InstancedMesh(this.boxGeometry, this.boxMaterial, count);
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
      const ux = u[i * 3], uy = u[i * 3 + 1], uz = u[i * 3 + 2];
      // Across the segment, in world units; the side vector below is as long as the segment.
      const h = look.height > 0 ? Math.max(look.height * length, thinnest) : 0;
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
    this.boxes = mesh;
    this.scene.add(mesh);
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
  fit(box: Box | null) {
    const min = box?.min ?? [-1, -1, -1];
    const max = box?.max ?? [1, 1, 1];
    const center = new Vector3((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
    const radius = Math.max(1e-6, new Vector3(max[0] - min[0], max[1] - min[1], max[2] - min[2]).length() / 2);
    const fov = (this.camera.fov * Math.PI) / 180;
    const fitHeight = radius / Math.sin(fov / 2);
    const fitWidth = radius / Math.sin(Math.atan(Math.tan(fov / 2) * this.camera.aspect));
    // Room around it, and for the toolbar over the top of the canvas.
    const distance = Math.max(fitHeight, fitWidth) * 1.25;
    const direction = this.camera.position.clone().sub(this.controls.target);
    if (direction.lengthSq() === 0) direction.set(0, 0, -1);
    direction.normalize();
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
    const fog = this.scene.fog;
    if (fog instanceof Fog) {
      const distance = this.camera.position.distanceTo(this.controls.target);
      fog.near = Math.max(0, distance - this.radius);
      fog.far = distance + this.radius * 3;
    }
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.renderer.render(this.scene, this.camera);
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
    this.controls.dispose();
    this.renderer.dispose();
  }
}
