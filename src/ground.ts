import * as THREE from 'three';
import { CELL } from './city';
import type { Day } from './data';
import { seasonAt } from './seasons';
import { matte } from './shading';

const FONT = "'Martian Mono Variable', ui-monospace, monospace";

/** Streets on an island whose grass follows the seasons, with calm water around it. */
export function createIsland(days: Day[], slots: { week: number }[], weeks: number): THREE.Mesh {
  // One texel of grass colour per week, blurred by linear filtering.
  const texels = new Uint8Array(weeks * 4);
  days.forEach((day, i) => {
    const { r, g, b } = seasonAt(day.date).grass;
    texels.set([r * 255, g * 255, b * 255, 255], slots[i].week * 4);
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
      uStreet: { value: new THREE.Color('#a9aaa3') },
      uSand: { value: new THREE.Color('#d3c4a3') },
      uShallow: { value: new THREE.Color('#86aeb0') },
      uDeep: { value: new THREE.Color('#5a8292') },
    },
    vertexPars: 'varying vec2 vGround;',
    vertex: 'vGround = position.xz;',
    fragmentPars: /* glsl */ `
      uniform sampler2D uGrass;
      uniform vec2 uCells;
      uniform vec3 uGraph, uStreet, uSand, uShallow, uDeep;
      varying vec2 vGround;`,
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
      vec3 water = mix(uShallow, uDeep, smoothstep(0.8, 8.0, coast));
      water = mix(water, uShallow * 1.12, 0.6 * (1.0 - smoothstep(0.0, 0.25 + w, abs(coast - 1.35 - swell))));
      vec3 color = mix(uSand, water, smoothstep(0.7 - w, 0.7 + w, coast + swell * 0.4));
      color = mix(land, color, smoothstep(-0.3 - w, -0.3 + w, coast));
      diffuseColor.rgb = mix(color, uStreet, town);`,
  });
  const island = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400).rotateX(-Math.PI / 2), material);
  island.receiveShadow = true;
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
  labels.position.y = 0.02;
  return labels;
}
