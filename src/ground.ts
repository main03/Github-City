import * as THREE from 'three';
import { CELL } from './city';
import type { Day } from './data';
import { seasonAt } from './seasons';
import { GROUND_LAYER } from './scene';
import { matte } from './shading';

const FONT = "'Martian Mono Variable', ui-monospace, monospace";

/** Streets on an island whose grass follows the seasons, with calm water around it. */
export function createIsland(days: Day[], slots: { week: number }[], weeks: number): THREE.Mesh {
  // One texel of grass colour per week, blurred by linear filtering.
  const texels = new Uint8Array(weeks * 4);
  days.forEach((day, i) => {
    const { r, g, b } = seasonAt(day.date).grass;
    texels.set([r * 62, g * 66, b * 70, 255], slots[i].week * 4);
  });
  const grass = new THREE.DataTexture(texels, weeks, 1);
  grass.magFilter = grass.minFilter = THREE.LinearFilter;
  grass.needsUpdate = true;

  const material = matte({
    key: 'island',
    uniforms: {
      uGrass: { value: grass },
      uCells: { value: new THREE.Vector2(weeks, 7) },
      uGraph: { value: new THREE.Color('#0d1117') },
      uStreet: { value: new THREE.Color('#23242c') },
      uSand: { value: new THREE.Color('#4f4c52') },
      uShallow: { value: new THREE.Color('#1d4a5c') },
      uDeep: { value: new THREE.Color('#0a1d30') },
    },
    vertexPars: 'varying vec2 vGround;',
    vertex: 'vGround = position.xz;',
    fragmentPars: /* glsl */ `
      uniform sampler2D uGrass;
      uniform vec2 uCells;
      uniform sampler2D uMirror;
      uniform mat4 uMirrorMatrix;
      uniform vec3 uGraph, uStreet, uSand, uShallow, uDeep;
      varying vec2 vGround;
      vec3 mirrored(vec2 shift) {
        vec4 p = uMirrorMatrix * vec4(vGround.x + shift.x, 0.0, vGround.y + shift.y, 1.0);
        return texture2D(uMirror, p.xy / p.w).rgb;
      }`,
    fragment: /* glsl */ `
      flatColor = uGraph;
      vec2 cell = vGround / ${CELL.toFixed(2)} + uCells * 0.5;
      vec2 past = max(max(-cell, cell - uCells), 0.0);
      float town = 1.0 - smoothstep(0.16, 0.2, length(past));
      vec3 land = texture2D(uGrass, vec2(clamp(cell.x / uCells.x, 0.0, 1.0), 0.5)).rgb;

      // distance from the coast: a rounded rectangle with a gently uneven edge
      vec2 q = abs(vGround) - (uCells * ${(CELL / 2).toFixed(2)} + vec2(-1.0, -0.5));
      float coast = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 6.0;
      coast += 0.55 * sin(vGround.x * 0.31 + 1.0) + 0.4 * sin(vGround.x * 0.73 + vGround.y * 0.5)
             + 0.45 * sin(vGround.y * 0.6 + 2.0);
      float w = max(fwidth(coast), 1e-4);
      float swell = 0.18 * sin(uTime * 0.5 + vGround.x * 0.2);
      vec3 water = mix(uShallow, uDeep, smoothstep(0.8, 9.0, coast));
      // slow, broad ripples; they fade out before they get finer than a pixel
      vec2 rip = vGround * 0.55 + vec2(uTime * 0.12, uTime * 0.07);
      float ripple = sin(rip.x + 1.6 * sin(rip.y * 0.8)) * sin(rip.y * 1.3 + 1.2 * sin(rip.x * 0.6));
      water *= 1.0 + 0.09 * ripple * (1.0 - smoothstep(0.15, 0.6, w));
      water = mix(water, uShallow * 1.35, 0.7 * (1.0 - smoothstep(0.0, 0.25 + w, abs(coast - 1.35 - swell))));
      vec3 color = mix(uSand, water, smoothstep(0.7 - w, 0.7 + w, coast + swell * 0.4));
      color = mix(land, color, smoothstep(-0.3 - w, -0.3 + w, coast));
      diffuseColor.rgb = mix(color, uStreet, town);

      // the harbour mirrors the skyline, stretched and broken up by slow ripples
      vec3 look = normalize(vWorld - cameraPosition);
      float sea = smoothstep(0.7 - w, 0.7 + w, coast);
      float grazing = pow(1.0 - abs(look.y), 3.0);
      vec2 away = normalize(look.xz);
      vec2 wave = vec2(sin(vGround.y * 2.1 + uTime * 0.6 + sin(vGround.x * 0.7)), sin(vGround.x * 1.7 - uTime * 0.5 + sin(vGround.y * 0.9)));
      float calm = 1.0 - smoothstep(0.1, 0.8, w);
      vec2 bend = wave * 0.16 * calm + away * ripple * 0.5 * calm;
      vec3 image = (mirrored(bend) + mirrored(bend * 1.6 + away * 0.5) + mirrored(bend * 0.5 - away * 0.5)) / 3.0;
      glowColor = image * sea * (0.42 + 0.5 * grazing);

      // wet streets: a faint mirror and pools of light under the street lamps
      glowColor += mirrored(wave * 0.02) * town * (0.16 + 0.35 * grazing);
      vec2 corner = 0.5 - abs(fract(cell) - 0.5);
      glowColor += vec3(1.0, 0.6, 0.32) * 0.09 * town * exp(-dot(corner, corner) * 55.0);`,
  });
  const island = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400).rotateX(-Math.PI / 2), material);
  island.receiveShadow = true;
  island.renderOrder = 1; // after the buildings, so covered ground is skipped
  island.layers.set(GROUND_LAYER);
  material.addEventListener('dispose', () => grass.dispose());
  return island;
}

/** Month and weekday labels like the contribution graph, plus the name, painted on the ground. */
export function createLabels(
  days: Day[],
  slots: { week: number; x: number }[],
  weeks: number,
  title: string,
): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
  const width = weeks * CELL + 10;
  const depth = 7 * CELL + 9;
  const canvas = document.createElement('canvas');
  const scale = 4096 / width;
  canvas.width = 4096;
  canvas.height = Math.round(depth * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.translate(width / 2, depth / 2);
  ctx.textBaseline = 'middle';

  ctx.fillStyle = '#a4abb3';
  ctx.font = `500 0.95px ${FONT}`;
  const top = -3.5 * CELL - 1.1;
  const months: { date: string; week: number; x: number }[] = [];
  days.forEach((day, i) => {
    if (i === 0 || day.date.slice(0, 7) !== days[i - 1].date.slice(0, 7)) months.push({ date: day.date, ...slots[i] });
  });
  months.forEach(({ date, week, x }, i) => {
    if ((months[i + 1]?.week ?? weeks) - week < 2) return; // too short to fit its label
    ctx.fillText(new Date(date).toLocaleDateString('en', { month: 'short', timeZone: 'UTC' }), x - 0.6, top);
  });
  ctx.textAlign = 'right';
  ['Mon', 'Wed', 'Fri'].forEach((name, i) => {
    ctx.fillText(name, (-weeks * CELL) / 2 - 0.6, (i * 2 - 2) * CELL);
  });

  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 1.7px ${FONT}`;
  ctx.fillText(title, (-weeks * CELL) / 2 + 0.2, 3.5 * CELL + 2.1);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const labels = new THREE.Mesh(
    new THREE.PlaneGeometry(width, depth).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, opacity: 0.9 }),
  );
  labels.layers.set(GROUND_LAYER);
  labels.position.y = 0.02;
  return labels;
}
