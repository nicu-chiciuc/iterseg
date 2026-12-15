import {
  DepthTexture,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type PerspectiveCamera,
  type WebGLRenderer,
} from "three";

// Sample opposing pairs in the depth image. A sloping plane has one higher and
// one lower neighbour. A recess sees more nearby surfaces towards the camera.
const fragmentShader = `
#include <packing>
uniform sampler2D image, depths;
uniform vec2 pick;
uniform vec2 pixel;
uniform float nearPlane, farPlane, focal;
varying vec2 tex;

float viewZ(vec2 at) {
  float d = texture2D(depths, at).x;
  return nearPlane / (1. - d * (1. - nearPlane / farPlane));
}
float horizon(vec2 offset, float z, float radius) {
  float dz = z - viewZ(tex + offset);
  return dz / sqrt(dz * dz + radius * radius) * (1. - smoothstep(z * .25, z * .8, abs(dz)));
}
void main() {
  if (pick.x >= 0.) {
    gl_FragColor = packDepthToRGBA(texture2D(depths, pick).x);
    return;
  }
  vec3 color = texture2D(image, tex).rgb;
  float z = viewZ(tex);
  if (z < farPlane * .99) {
    float occlusion = 0.;
    vec2 dir = vec2(.94, .342);
    for (int i = 0; i < 12; i++) {
      float r = 2. + float(i * i) * .42;
      vec2 offset = dir * pixel * r;
      float slope = horizon(offset, z, r * z / focal) + horizon(-offset, z, r * z / focal);
      occlusion += max(0., slope - .16);
      dir = mat2(.362, .932, -.932, .362) * dir;
    }
    color *= exp(-.19 * occlusion);
  }
  gl_FragColor = vec4(color, 1.);
  #include <colorspace_fragment>
}`;

/** Only allocate the extra attachments for a settled surface. */
export class SurfaceShading {
  private target = new WebGLRenderTarget(1, 1, { depthTexture: new DepthTexture(1, 1), samples: 4 });
  private sample = new WebGLRenderTarget(1, 1, { depthBuffer: false });
  private screen = new Scene();
  private camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private material = new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      image: { value: this.target.texture },
      depths: { value: this.target.depthTexture },
      pick: { value: new Vector2(-1, -1) },
      pixel: { value: new Vector2() },
      nearPlane: { value: 0 },
      farPlane: { value: 0 },
      focal: { value: 0 },
    },
    vertexShader: `varying vec2 tex;
      void main() { tex = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
    fragmentShader,
  });
  private quad = new Mesh(new PlaneGeometry(2, 2), this.material);

  constructor() {
    this.screen.add(this.quad);
  }

  draw(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera) {
    const { width, height } = renderer.domElement;
    const uniforms = this.material.uniforms;
    this.target.samples = width * height > 2_000_000 ? 0 : 4;
    this.target.setSize(width, height);
    uniforms.pixel.value.set(1 / width, 1 / height);
    uniforms.nearPlane.value = camera.near;
    uniforms.farPlane.value = camera.far;
    uniforms.focal.value = (height * camera.projectionMatrix.elements[5]) / 2;
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(this.screen, this.camera);
  }

  /** A single pixel read on double-click gives the actual surface under the cursor,
   * including the rounded ends. Reading depth directly isn't portable in WebGL. */
  depthAt(renderer: WebGLRenderer, x: number, y: number) {
    const rgba = new Uint8Array(4);
    const pick = this.material.uniforms.pick.value;
    pick.set(x, y);
    renderer.setRenderTarget(this.sample);
    renderer.render(this.screen, this.camera);
    renderer.readRenderTargetPixels(this.sample, 0, 0, 1, 1, rgba);
    renderer.setRenderTarget(null);
    pick.set(-1, -1);
    return (rgba[0] + (rgba[1] + (rgba[2] + rgba[3] / 255) / 256) / 256) / 256;
  }

  dispose() {
    this.sample.dispose();
    this.target.dispose();
    this.quad.geometry.dispose();
    this.material.dispose();
  }
}
