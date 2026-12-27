import * as THREE from 'three';
import { seededRandom } from './data';
import { shared } from './shading';

const PIECES = 170;
const LIFE = 6;
const COLORS = ['#b86d8d', '#4f8f63', '#c08c45', '#b04a50', '#4c7fa8', '#b8a994'];

/** One soft burst of paper from the busiest tower when the city is complete. */
export class Confetti {
  readonly mesh: THREE.Mesh;
  private readonly age = { value: LIFE };

  constructor() {
    const random = seededRandom(77);
    const velocity = new Float32Array(PIECES * 3);
    const color = new Float32Array(PIECES * 3);
    const spin = new Float32Array(PIECES);
    for (let i = 0; i < PIECES; i++) {
      const angle = random() * Math.PI * 2;
      const out = 13 * Math.sqrt(random());
      velocity.set([Math.cos(angle) * out, 9 + random() * 15, Math.sin(angle) * out], i * 3);
      new THREE.Color(COLORS[i % COLORS.length]).toArray(color, i * 3);
      spin[i] = 2 + random() * 5;
    }
    const plane = new THREE.PlaneGeometry(0.42, 0.28);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = plane.index;
    geometry.setAttribute('position', plane.getAttribute('position'));
    geometry.setAttribute('aVelocity', new THREE.InstancedBufferAttribute(velocity, 3));
    geometry.setAttribute('aColor', new THREE.InstancedBufferAttribute(color, 3));
    geometry.setAttribute('aSpin', new THREE.InstancedBufferAttribute(spin, 1));
    geometry.instanceCount = PIECES;
    const material = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { ...shared, uAge: this.age },
      vertexShader: /* glsl */ `
        attribute vec3 aVelocity;
        attribute vec3 aColor;
        attribute float aSpin;
        uniform float uAge;
        varying vec3 vColor;
        void main() {
          // air drag slows the burst, then the paper drifts down
          float drag = (1.0 - exp(-1.7 * uAge)) / 1.7;
          vec3 center = aVelocity * drag + vec3(sin(uAge * aSpin * 0.6) * 0.5, -1.9 * (uAge - drag), 0.0);
          float a = uAge * aSpin;
          float b = uAge * aSpin * 0.7 + aSpin;
          vec3 p = position * smoothstep(0.0, 0.15, uAge) * (1.0 - smoothstep(${(LIFE - 1.8).toFixed(1)}, ${LIFE.toFixed(1)}, uAge));
          p.yz = mat2(cos(a), sin(a), -sin(a), cos(a)) * p.yz;
          p.xz = mat2(cos(b), sin(b), -sin(b), cos(b)) * p.xz;
          vColor = aColor * (0.86 + 0.14 * cos(a));
          vec4 view = modelViewMatrix * vec4(center + p, 1.0);
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        void main() {
          gl_FragColor = vec4(vColor, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  burst(from: THREE.Vector3): void {
    this.mesh.position.copy(from);
    this.age.value = 0;
  }

  stop(): void {
    this.age.value = LIFE;
    this.mesh.visible = false;
  }

  update(dt: number): void {
    this.age.value = Math.min(LIFE, this.age.value + dt);
    this.mesh.visible = this.age.value < LIFE;
  }
}
