import {
  BackSide,
  BoxGeometry,
  Color,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
} from "three";
import type { Built } from "./engine";
import type { Look } from "./model";

// A tight proxy restricts each distance query to one segment. Only the far face is
// rasterised, so a ray still works when its origin is inside the proxy.
const vertexShader = `
attribute vec3 startPoint, endPoint, axisUp, tint;
attribute float handedness;
uniform vec2 crossSection;
uniform float rounding, pixelSlope, corner;
varying vec3 vLocal, vEye, vHalf, vTint;
varying mat3 vBasis;
varying float vRadius;

void main() {
  vec3 a = (modelViewMatrix * vec4(startPoint, 1.)).xyz;
  vec3 delta = mat3(modelViewMatrix) * (endPoint - startPoint);
  float len = length(delta);
  vec3 dir = delta / max(len, 1e-12);
  vec3 up = mat3(modelViewMatrix) * axisUp;
  vBasis = mat3(dir, up, cross(dir, up));
  vec3 mid = a + delta * .5;
  vec2 section = crossSection * len;
  mid += corner * .5 * (up * handedness * section.x + vBasis[2] * section.y);
  // A minimum width in pixels keeps distant threads legible without inflating close-ups.
  vec2 width = max(section, vec2(max(1e-9, -mid.z * pixelSlope)));
  vHalf = .5 * vec3(len, width);
  vRadius = rounding * min(vHalf.x, min(vHalf.y, vHalf.z));
  // End caps meet at a shared node. Corner boxes must stay inside the input frame.
  vHalf.x += (1. - corner) * vRadius;
  vLocal = position * vHalf;
  vEye = -mid * vBasis;
  vTint = tint;
  gl_Position = projectionMatrix * vec4(mid + vBasis * vLocal, 1.);
}`;

const fragmentShader = `
uniform mat4 projectionMatrix;
uniform float alpha;
varying vec3 vLocal, vEye, vHalf, vTint;
varying mat3 vBasis;
varying float vRadius;
#include <fog_pars_fragment>

void main() {
  vec3 ray = normalize(vLocal - vEye);
  // Measure from the exit point backwards. Subtracting the eye from a distant
  // millimetre-wide surface twice would lose much of its precision.
  vec3 exitToEntry = (vHalf + vLocal * sign(ray)) / max(abs(ray), vec3(1e-8));
  float remaining = max(0., min(length(vLocal - vEye), min(exitToEntry.x, min(exitToEntry.y, exitToEntry.z))));
  vec3 p = vLocal - ray * remaining;
  float eps = max(1e-10, min(vHalf.x, min(vHalf.y, vHalf.z)) * .001);
  vec3 inner = vHalf - vRadius;
  vec3 q = vec3(0.);
  for (int i = 0; i < 20; i++) {
    q = abs(p) - inner;
    float distance = length(max(q, 0.)) + min(max(q.x, max(q.y, q.z)), 0.) - vRadius;
    if (abs(distance) < eps) break;
    remaining -= abs(distance);
    if (remaining < 0. || i == 19) discard;
    p += ray * abs(distance);
  }
  vec3 n = max(q, 0.);
  if (dot(n,n) < eps*eps) {
    n = q.x >= max(q.y,q.z) ? vec3(1,0,0) : q.y >= q.z ? vec3(0,1,0) : vec3(0,0,1);
  }
  vec3 normal = normalize(vBasis * (n * sign(p)));
  vec3 view = vBasis * (p - vEye);
  vec4 clip = projectionMatrix * vec4(view, 1.);
  if (clip.w <= 0. || abs(clip.z) > clip.w) discard;
  gl_FragDepth = .5 + .5 * clip.z / clip.w;

  vec3 eye = normalize(-view);
  normal = faceforward(normal, -eye, normal);
  vec3 light = normalize(vec3(-.5,.8,.6));
  float diffuse = max(0., dot(normal, light));
  float rim = pow(1. - max(0., dot(normal, eye)), 3.);
  float gloss = pow(max(0., dot(normal, normalize(light + eye))), 36.);
  vec3 color = vTint * (.29 + .13 * normal.y + .88 * diffuse)
             + vec3(.24 * gloss) + vec3(.10,.14,.19) * rim;
  gl_FragColor = vec4(color, alpha);
  #include <colorspace_fragment>
  #ifdef USE_FOG
    float fade = smoothstep(fogNear, fogFar, -view.z);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fade * .65);
  #endif
}`;

export function surfaceMesh(built: Built, palette: Color[], look: Look, pixelSlope: number, opacity: number) {
  const geometry = new InstancedBufferGeometry();
  const proxy = new BoxGeometry(2, 2, 2);
  geometry.setIndex(proxy.index);
  geometry.setAttribute("position", proxy.attributes.position);
  const count = (geometry.instanceCount = built.segments);
  const starts = new Float32Array(count * 3);
  const ends = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 3; k++) {
      starts[i * 3 + k] = built.positions[i * 6 + k];
      ends[i * 3 + k] = built.positions[i * 6 + 3 + k];
    }
    (palette[built.rules[i * 2]] ?? palette[0]).toArray(colors, i * 3);
  }
  geometry.setAttribute("startPoint", new InstancedBufferAttribute(starts, 3));
  geometry.setAttribute("endPoint", new InstancedBufferAttribute(ends, 3));
  geometry.setAttribute("axisUp", new InstancedBufferAttribute(built.ups.subarray(0, count * 3), 3));
  geometry.setAttribute("handedness", new InstancedBufferAttribute(built.flips.subarray(0, count), 1));
  geometry.setAttribute("tint", new InstancedBufferAttribute(colors, 3));
  const material = new ShaderMaterial({
    vertexShader,
    fragmentShader,
    side: BackSide,
    fog: true,
    transparent: opacity < 1,
    uniforms: {
      ...UniformsUtils.clone(UniformsLib.fog),
      crossSection: { value: [look.height, look.depth] },
      corner: { value: look.place === "corner" ? 1 : 0 },
      rounding: { value: look.roundness ?? 1 },
      pixelSlope: { value: pixelSlope },
      alpha: { value: opacity },
    },
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}
