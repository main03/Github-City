import * as THREE from 'three';
import { CELL } from './city';
import { seededRandom } from './data';
import { GROUND_LAYER } from './scene';
import { shared, SKY_GLSL } from './shading';

const CARS = 150;
const LANE = 0.09;

/** Cars drive on the right along every street; all movement happens in the vertex shader. */
export function createTraffic(weeks: number): THREE.Mesh {
  const random = seededRandom(99);
  const cars = new Float32Array(CARS * 4);
  for (let i = 0; i < CARS; i++) {
    const alongX = random() < 0.62;
    const lines = alongX ? 7 : weeks;
    const street = (Math.floor(random() * (lines + 1)) - lines / 2) * CELL;
    const direction = random() < 0.5 ? 1 : -1;
    const lane = street + LANE * direction * (alongX ? 1 : -1);
    cars.set([alongX ? 0 : 1, lane, random(), direction * (0.35 + random() * 0.4)], i * 4);
  }

  const box = new THREE.BoxGeometry(0.3, 0.12, 0.13).translate(0, 0.08, 0);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = box.index;
  geometry.setAttribute('position', box.getAttribute('position'));
  geometry.setAttribute('aCar', new THREE.InstancedBufferAttribute(cars, 4));
  geometry.instanceCount = CARS;

  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...shared, uLength: { value: new THREE.Vector2((weeks + 0.4) * CELL, 7.4 * CELL) } },
    vertexShader: /* glsl */ `
      attribute vec4 aCar; // axis, lane position, phase, signed speed
      uniform float uTime;
      uniform float uDay;
      uniform vec2 uLength;
      varying float vAlong;
      varying float vTop;
      varying float vPaint;
      varying vec3 vToPoint;
      void main() {
        vTop = step(0.1, position.y);
        vPaint = fract(aCar.z * 7.0);
        float len = aCar.x < 0.5 ? uLength.x : uLength.y;
        float at = mod(aCar.z * len + aCar.w * uTime, len) - len * 0.5;
        float ends = smoothstep(0.0, 0.8, len * 0.5 - abs(at)); // shrink in and out at the city limits
        vec3 p = position * ends * uDay;
        vAlong = position.x / 0.15;
        p.xz *= sign(aCar.w);
        vec3 world = aCar.x < 0.5 ? vec3(at + p.x, p.y, aCar.y + p.z) : vec3(aCar.y + p.z, p.y, at + p.x);
        vec4 view = modelViewMatrix * vec4(world, 1.0);
        vToPoint = world - cameraPosition;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */ `
      varying float vAlong;
      varying float vTop;
      varying float vPaint;
      varying vec3 vToPoint;
      ${SKY_GLSL}
      void main() {
        vec3 color = vPaint < 0.6 ? vec3(0.85, 0.50, 0.03) : vPaint < 0.8 ? vec3(0.10, 0.10, 0.13) : vec3(0.42, 0.42, 0.46);
        if (abs(vAlong - 0.1) < 0.45) color = mix(color, vec3(0.06, 0.09, 0.11), 0.55); // windscreen and cabin
        color *= 0.45 + 0.3 * vTop;
        color = mix(color, vec3(1.0, 0.86, 0.62), smoothstep(0.82, 0.92, vAlong));
        color = mix(color, vec3(0.8, 0.07, 0.04), smoothstep(-0.84, -0.94, vAlong));
        gl_FragColor = vec4(applyFog(color, vToPoint), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.layers.set(GROUND_LAYER);
  return mesh;
}
