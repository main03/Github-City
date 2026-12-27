import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { seededRandom } from './data';
import { shared, SKY_GLSL, SUN } from './shading';

/** Objects on this layer are not reflected in the water: the ground, and things too small or too far to matter. */
export const GROUND_LAYER = 1;

export class Stage {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(40, 1, 1, 2000);
  readonly renderer: THREE.WebGLRenderer;
  readonly controls: OrbitControls;
  private readonly mirror = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  private readonly mirrorCamera = new THREE.PerspectiveCamera();
  private pixelRatio = Math.min(window.devicePixelRatio, 2);
  private frames = 0;
  private frameTime = 0;
  private slowStretches = 0;

  constructor(readonly canvas: HTMLCanvasElement) {
    // No tone mapping: the flat graph should show GitHub's exact greens.
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.camera.layers.enable(GROUND_LAYER);
    shared.uMirror.value = this.mirror.texture;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false; // only redrawn while buildings move

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.minDistance = 8;
    this.controls.maxDistance = 330;
    this.controls.maxPolarAngle = 1.5;
    this.controls.screenSpacePanning = false;

    this.scene.add(createSky(), createStars(), new THREE.HemisphereLight('#93a6ee', '#5a4060', 1.7), createSun());

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  private resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(w, h, false);
    this.mirror.setSize(Math.round(w * this.pixelRatio * 0.4), Math.round(h * this.pixelRatio * 0.4));
  }

  render(): void {
    // Thin the haze as the camera pulls back, so a far-off phone view stays clear.
    const dist = this.camera.position.distanceTo(this.controls.target);
    shared.uFogDensity.value = Math.min(0.0017, 0.155 / dist);
    if (shared.uDay.value > 0) this.renderMirror();
    this.renderer.render(this.scene, this.camera);
  }

  /** Draws the city as seen from below the water line, for the harbour and wet streets to reflect. */
  private renderMirror(): void {
    const { camera, mirrorCamera } = this;
    camera.updateMatrixWorld();
    const ahead = camera.getWorldDirection(new THREE.Vector3()).add(camera.position);
    mirrorCamera.position.copy(camera.position).setY(-camera.position.y);
    mirrorCamera.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    mirrorCamera.up.y *= -1;
    mirrorCamera.lookAt(ahead.setY(-ahead.y));
    mirrorCamera.updateMatrixWorld();
    mirrorCamera.projectionMatrix.copy(camera.projectionMatrix);
    mirrorCamera.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    shared.uMirrorMatrix.value
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(mirrorCamera.projectionMatrix)
      .multiply(mirrorCamera.matrixWorldInverse);
    shared.uMirror.value = null; // never sample the texture being drawn
    this.renderer.setRenderTarget(this.mirror);
    this.renderer.clear();
    this.renderer.render(this.scene, mirrorCamera);
    this.renderer.setRenderTarget(null);
    shared.uMirror.value = this.mirror.texture;
  }

  /** Lowers the resolution one step after two slow stretches (under ~45 fps) in a row. */
  adaptQuality(dt: number): void {
    if (dt > 0.5) return; // tab was in the background
    this.frames++;
    this.frameTime += dt;
    if (this.frames < 60) return;
    const average = this.frameTime / this.frames;
    this.frames = this.frameTime = 0;
    this.slowStretches = average > 1 / 45 ? this.slowStretches + 1 : 0;
    if (this.slowStretches >= 2 && this.pixelRatio > 0.75) {
      this.slowStretches = 0;
      this.pixelRatio = Math.max(0.75, this.pixelRatio * 0.8);
      this.resize();
    }
  }
}

function createSun(): THREE.DirectionalLight {
  const sun = new THREE.DirectionalLight('#e6a58c', 1.9);
  sun.position.copy(SUN);
  sun.castShadow = true;
  sun.shadow.mapSize.set(3072, 3072);
  sun.shadow.radius = 2;
  sun.shadow.normalBias = 0.05;
  Object.assign(sun.shadow.camera, { left: -36, right: 36, top: 38, bottom: -38, near: 1, far: 150 });
  return sun;
}

function createStars(): THREE.Points {
  const random = seededRandom(7);
  const positions: number[] = [];
  const colors: number[] = [];
  for (let i = 0; i < 1500; i++) {
    const y = 0.12 + 0.88 * random();
    const angle = random() * Math.PI * 2;
    const r = Math.sqrt(1 - y * y);
    positions.push(Math.cos(angle) * r * 1000, y * 1000, Math.sin(angle) * r * 1000);
    const light = (0.12 + 0.6 * random() ** 3) * Math.min(1, y * 3);
    colors.push(light * 0.9, light * 0.93, light);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const stars = new THREE.Points(
    geometry,
    new THREE.PointsMaterial({
      size: 1.8, sizeAttenuation: false, vertexColors: true, depthWrite: false, blending: THREE.AdditiveBlending, transparent: true,
    }),
  );
  stars.layers.set(GROUND_LAYER);
  return stars;
}

function createSky(): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { ...shared, uFlat: { value: new THREE.Color('#0d1117') } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uFlat;
      uniform float uDay;
      varying vec3 vDir;
      ${SKY_GLSL}
      void main() {
        vec3 dir = normalize(vDir);
        vec3 color = skyColor(vec3(dir.x, max(dir.y, 0.0), dir.z));
        // tiny dither, otherwise the dark gradient shows bands
        float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
        gl_FragColor = vec4(mix(uFlat, color + (n - 0.5) * 0.004, uDay), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1200, 32, 24), material);
  sky.renderOrder = 2; // after everything solid, so hidden sky costs nothing
  return sky;
}
