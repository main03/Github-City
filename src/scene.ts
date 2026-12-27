import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { shared } from './shading';

export class Stage {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(40, 1, 1, 2000);
  readonly renderer: THREE.WebGLRenderer;
  readonly controls: OrbitControls;
  private pixelRatio = Math.min(window.devicePixelRatio, 2);
  private frames = 0;
  private frameTime = 0;
  private slowStretches = 0;

  constructor(readonly canvas: HTMLCanvasElement) {
    // No tone mapping: the flat graph should show GitHub's exact greens.
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false; // only redrawn while buildings move

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.minDistance = 8;
    this.controls.maxDistance = 330;
    this.controls.maxPolarAngle = 1.5;
    this.controls.screenSpacePanning = false;

    this.scene.add(createSky(), new THREE.HemisphereLight('#e4edf2', '#a59c8c', 1.75), createSun());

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
  }

  render(): void {
    // Thin the haze as the camera pulls back, so a far-off phone view stays clear.
    const dist = this.camera.position.distanceTo(this.controls.target);
    shared.uFogDensity.value = Math.min(0.0032, 0.29 / dist);
    this.renderer.render(this.scene, this.camera);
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
  const sun = new THREE.DirectionalLight('#ffe9cf', 2.1);
  sun.position.set(-34, 52, 40);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 2048);
  sun.shadow.radius = 2.5;
  sun.shadow.normalBias = 0.05;
  Object.assign(sun.shadow.camera, { left: -52, right: 52, top: 34, bottom: -34, near: 1, far: 150 });
  return sun;
}

function createSky(): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { ...shared, uFlat: { value: new THREE.Color('#0d1117') }, uTop: { value: new THREE.Color('#5f7f93') } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uFogColor;
      uniform vec3 uFlat;
      uniform vec3 uTop;
      uniform float uDay;
      varying vec3 vDir;
      void main() {
        float y = max(normalize(vDir).y, 0.0);
        vec3 color = mix(uFogColor, uTop, 1.0 - exp(-y * 3.0));
        gl_FragColor = vec4(mix(uFlat, color, uDay), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1200, 32, 24), material);
  sky.renderOrder = -2;
  return sky;
}
