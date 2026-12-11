import fragment from "./field.glsl?raw";
import { palettes, type Settings } from "./model";

const vertex = `#version 300 es
void main(){
  vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);
  gl_Position=vec4(p,0.,1.);
}`;
const samples = [
  [0, 0],
  [-0.33, 0.33],
  [0.33, -0.33],
  [-0.33, -0.33],
  [0.33, 0.33],
  [0, -0.33],
  [0, 0.33],
  [-0.33, 0],
  [0.33, 0],
];
const rad = Math.PI / 180;
export const span = (w: number, h: number) => 3.94 / Math.min(w, h);

/** Each frame is a complete image. Additional samples only antialias it.
 * Changing any input replaces the history immediately, including mid-gesture. */
export function createRenderer(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl2", {
    antialias: false,
    depth: false,
    alpha: false,
    preserveDrawingBuffer: true,
  });
  if (!gl) throw Error("This experiment needs WebGL 2. Try a browser with hardware acceleration enabled.");
  const program = gl.createProgram()!;
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw Error(gl.getShaderInfoLog(shader) ?? "Shader error");
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw Error(gl.getProgramInfoLog(program) ?? "Shader link error");
  gl.useProgram(program);
  const uniforms: Record<string, WebGLUniformLocation> = {};
  for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
    const name = gl.getActiveUniform(program, i)!.name;
    uniforms[name] = gl.getUniformLocation(program, name)!;
  }
  const buffers = [0, 1].map(() => ({ texture: gl.createTexture()!, frame: gl.createFramebuffer()! }));
  let index = 0,
    frame = 0;
  const paint = (s: Settings) => {
    const w = canvas.width,
      h = canvas.height;
    const a = s.yaw * rad,
      b = s.pitch * rad;
    const sin = Math.sin,
      cos = Math.cos;
    gl.uniform3f(uniforms.rightAxis, cos(a), 0, -sin(a));
    gl.uniform3f(uniforms.upAxis, -sin(a) * sin(b), cos(b), -cos(a) * sin(b));
    gl.uniform3f(uniforms.forwardAxis, -sin(a) * cos(b) || 1e-10, -sin(b) || 1e-10, -cos(a) * cos(b) || 1e-10);
    gl.uniform1f(uniforms.pixel, span(w, h) / s.zoom);
    gl.uniform2f(uniforms.pan, s.x, s.y);
    gl.uniform2f(uniforms.resolution, w, h);
    gl.uniform1i(uniforms.iterations, s.depth);
    gl.uniform1i(uniforms.formula, s.formula);
    gl.uniform1f(uniforms.scale, s.scale);
    gl.uniform1f(uniforms.gap, s.gap);
    gl.uniform1f(uniforms.turn, s.turn * rad);
    gl.uniform1f(uniforms.tilt, s.tilt * rad);
    gl.uniform1f(uniforms.exposure, s.light);
    for (const [i, key] of ["base", "accent"].entries()) {
      const hex = palettes[s.palette][i + 1];
      gl.uniform3fv(
        uniforms[key],
        [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255),
      );
    }
    gl.uniform1i(uniforms.sampleIndex, index);
    gl.uniform2fv(uniforms.jitter, samples[index]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffers[index % 2].frame);
    gl.bindTexture(gl.TEXTURE_2D, buffers[1 - (index % 2)].texture);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    canvas.dataset.samples = String(++index);
    if (index < samples.length) frame = requestAnimationFrame(() => paint(s));
    else frame = 0;
  };
  return (s: Settings) => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => paint(s));
    index = 0;
    const ratio = Math.min(devicePixelRatio, 2, Math.sqrt(2_500_000 / (canvas.clientWidth * canvas.clientHeight)));
    const w = Math.max(1, Math.round(canvas.clientWidth * ratio)),
      h = Math.max(1, Math.round(canvas.clientHeight * ratio));
    if (canvas.width === w && canvas.height === h && canvas.dataset.ready) return;
    canvas.width = w;
    canvas.height = h;
    canvas.dataset.ready = "true";
    gl.viewport(0, 0, w, h);
    for (const { frame, texture } of buffers) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    }
  };
}
