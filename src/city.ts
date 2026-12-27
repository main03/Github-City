import * as THREE from 'three';
import { seededRandom, type Day } from './data';
import { createIsland, createLabels } from './ground';
import { createParks, type Parks } from './parks';
import { seasonAt } from './seasons';
import { matte } from './shading';
import { createTraffic } from './traffic';

export const CELL = 1.6; // one day plus the street beside it
const FOOTPRINT = 1.22;
const FLAT = 0.05; // height of an empty lot, and of every tile before it rises
const MIN_HEIGHT = 0.7;
const MAX_HEIGHT = 10;
const WEEK_RISE = 0.24; // share of the rise that a single week takes

// GitHub's dark theme squares, shown while the city is flat.
const TILE = ['#161b22', '#0e4429', '#006d32', '#26a641', '#39d353'].map((c) => new THREE.Color(c));

interface Building {
  day: Day;
  week: number;
  x: number;
  z: number;
  height: number;
  /** current state, updated while rising */
  now: { height: number; width: number };
}

/** A box: either the whole building, its lower part, or its set-back top. */
interface Part {
  building: number;
  from: number;
  to: number;
  width: number;
  top: boolean;
}

/**
 * Height relative to a typical busy day (95th percentile) rather than the maximum,
 * so one huge day is still the tallest but doesn't flatten everything else.
 */
export function heightScale(days: Day[]): (count: number) => number {
  const active = days.map((d) => d.count).filter((c) => c > 0).sort((a, b) => a - b);
  const typical = Math.max(5, active[Math.floor((active.length - 1) * 0.95)] ?? 0);
  return (count) => {
    if (count === 0) return FLAT;
    const base = Math.min(1, count / typical) ** 0.75;
    const extra = count > typical ? 0.45 * (1 - typical / count) : 0;
    return MIN_HEIGHT + (MAX_HEIGHT - MIN_HEIGHT) * (base + extra);
  };
}

export class City {
  readonly group = new THREE.Group();
  readonly width: number;
  private readonly weeks: number;
  private readonly buildings: Building[];
  private readonly parts: Part[] = [];
  private readonly mesh: THREE.InstancedMesh;
  private readonly rise: THREE.InstancedBufferAttribute;
  private readonly hover = { value: -1 };
  private readonly parks: Parks;
  private readonly labels: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly flag: Flag | null = null;
  private readonly flagIndex: number;

  constructor(days: Day[], title: string, busiest: Day | null) {
    const dayNumber = (d: Day) => Date.parse(d.date) / 86_400_000;
    const first = dayNumber(days[0]);
    const offset = new Date(days[0].date).getUTCDay();
    this.weeks = Math.floor((dayNumber(days[days.length - 1]) - first + offset) / 7) + 1;
    this.width = this.weeks * CELL;

    const heightOf = heightScale(days);
    const random = seededRandom(days.length + 11);
    this.buildings = days.map((day, i) => {
      const slot = dayNumber(day) - first + offset;
      const week = Math.floor(slot / 7);
      const height = heightOf(day.count);
      if (height > 3 && random() < 0.7) {
        const split = 0.58 + random() * 0.24;
        this.parts.push(
          { building: i, from: 0, to: split, width: 0.96, top: false },
          { building: i, from: split, to: 1, width: 0.6 + random() * 0.16, top: true },
        );
      } else {
        this.parts.push({ building: i, from: 0, to: 1, width: day.count ? 0.78 + random() * 0.2 : 1, top: false });
      }
      return {
        day,
        week,
        x: (week + 0.5 - this.weeks / 2) * CELL,
        z: ((slot % 7) - 3) * CELL,
        height,
        now: { height: FLAT, width: FOOTPRINT },
      };
    });

    this.mesh = this.createMesh(random);
    this.rise = this.mesh.geometry.getAttribute('aRise') as THREE.InstancedBufferAttribute;
    this.labels = createLabels(days, this.buildings, this.weeks, title);
    this.parks = createParks(this.buildings);
    this.group.add(
      this.mesh,
      createIsland(days, this.buildings, this.weeks),
      this.labels,
      this.parks.group,
      createTraffic(this.weeks),
    );

    this.flagIndex = busiest ? days.indexOf(busiest) : -1;
    if (busiest) {
      this.flag = new Flag();
      this.group.add(this.flag.group);
    }
    this.setRise(0);
  }

  private createMesh(random: () => number): THREE.InstancedMesh {
    const n = this.parts.length;
    const info = new Float32Array(n * 4);
    const tile = new Float32Array(n * 3);
    const wall = new Float32Array(n * 3);
    this.parts.forEach((part, i) => {
      const { level, date } = this.buildings[part.building].day;
      const season = seasonAt(date);
      info.set([random() * 100, part.top ? 1 : 0, part.building, level / 4], i * 4);
      TILE[level].toArray(tile, i * 3);
      const paint = level ? season.quiet.lerp(season.busy, (level - 1) / 3) : season.grass;
      paint.toArray(wall, i * 3);
    });
    const geometry = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    geometry.setAttribute('aInfo', new THREE.InstancedBufferAttribute(info, 4));
    geometry.setAttribute('aTile', new THREE.InstancedBufferAttribute(tile, 3));
    geometry.setAttribute('aWall', new THREE.InstancedBufferAttribute(wall, 3));
    geometry.setAttribute('aRise', new THREE.InstancedBufferAttribute(new Float32Array(n), 1));

    const material = matte({
      key: 'building',
      uniforms: { uHover: this.hover, uGraph: { value: new THREE.Color('#0d1117') } },
      vertexPars: BUILDING_VERTEX_PARS,
      vertex: BUILDING_VERTEX,
      fragmentPars: BUILDING_FRAGMENT_PARS,
      fragment: BUILDING_FRAGMENT,
    });
    const mesh = new THREE.InstancedMesh(geometry, material, n);
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }

  /** progress 0..1 raises the city week by week. */
  setRise(progress: number): void {
    const risen = (week: number) => {
      const start = (week / Math.max(1, this.weeks - 1)) * (1 - WEEK_RISE);
      const t = THREE.MathUtils.clamp((progress - start) / WEEK_RISE, 0, 1) - 1;
      return 1 + 2.1 * t ** 3 + 1.1 * t ** 2; // ease out with a slight overshoot
    };
    const matrix = new THREE.Matrix4();
    this.parts.forEach((part, i) => {
      const b = this.buildings[part.building];
      const r = risen(b.week);
      const total = FLAT + (b.height - FLAT) * r; // empty lots stay flat and turn to grass
      // set-back tops start at zero width so they don't cover the rounded flat tile
      const start = part.top ? 0 : 1;
      const width = Math.max(0.001, FOOTPRINT * THREE.MathUtils.lerp(start, part.width, Math.min(1, r)));
      if (!part.top) b.now = { height: total, width };
      matrix.makeScale(width, Math.max(0.001, total * (part.to - part.from)), width);
      matrix.setPosition(b.x, total * part.from, b.z);
      this.mesh.setMatrixAt(i, matrix);
      this.rise.setX(i, Math.min(1, r));
      if (part.building === this.flagIndex) this.flag?.place(b.x, total, b.z, r);
    });
    this.parks.grow(risen);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.rise.needsUpdate = true;
  }

  /** The painted labels are light on the dark graph and dark on the daylight island. */
  tintLabels(day: number): void {
    this.labels.material.color.set('#e6edf3').lerp(new THREE.Color('#33433f'), day);
  }

  animate(time: number, viewAngle: number): void {
    this.flag?.wave(time, viewAngle);
  }

  /** Nearest day under the ray; empty lots count too. */
  pick(ray: THREE.Ray): Day | null {
    const box = new THREE.Box3();
    const hit = new THREE.Vector3();
    let best = -1;
    let bestDistance = Infinity;
    this.buildings.forEach((b, i) => {
      const half = b.now.width / 2;
      box.min.set(b.x - half, 0, b.z - half);
      box.max.set(b.x + half, b.now.height, b.z + half);
      if (!ray.intersectBox(box, hit)) return;
      const distance = hit.distanceToSquared(ray.origin);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = i;
      }
    });
    this.hover.value = best;
    return best < 0 ? null : this.buildings[best].day;
  }

  clearHover(): void {
    this.hover.value = -1;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((object) => {
      if (object instanceof THREE.InstancedMesh) object.dispose();
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose();
        const material = object.material as THREE.Material & {
          map?: THREE.Texture | null;
        };
        material.map?.dispose();
        material.dispose();
      }
    });
  }
}

/** Marks the busiest day's tower. */
class Flag {
  readonly group = new THREE.Group();
  private readonly cloth: THREE.Mesh;

  constructor() {
    const mast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.05, 3.2, 8).translate(0, 1.6, 0),
      new THREE.MeshBasicMaterial({ color: '#f1ece2' }),
    );
    const shape = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(2.4, 0.65), new THREE.Vector2(0, 1.3)]);
    this.cloth = new THREE.Mesh(
      new THREE.ShapeGeometry(shape).translate(0, 1.9, 0),
      new THREE.MeshBasicMaterial({ color: '#c9543f', side: THREE.DoubleSide }),
    );
    this.group.add(mast, this.cloth);
  }

  place(x: number, y: number, z: number, rise: number): void {
    this.group.visible = rise > 0.3;
    this.group.position.set(x, y, z);
    this.group.scale.setScalar(Math.max(0.001, rise));
  }

  /** Sways gently, always broad side to the camera so it stays visible. */
  wave(time: number, viewAngle: number): void {
    this.cloth.rotation.y = viewAngle + 0.3 + 0.22 * Math.sin(time * 0.9);
  }
}

const BUILDING_VERTEX_PARS = /* glsl */ `
  attribute vec4 aInfo; // seed, is set-back top, building index, level 0..1
  attribute vec3 aTile;
  attribute vec3 aWall;
  attribute float aRise;
  varying vec3 vPos;
  varying vec3 vFace;
  varying vec3 vSize;
  varying vec3 vTile;
  varying vec3 vWall;
  varying float vRise;
  varying float vHeight;
  flat varying vec4 vInfo;
`;

const BUILDING_VERTEX = /* glsl */ `
  vSize = vec3(instanceMatrix[0][0], instanceMatrix[1][1], instanceMatrix[2][2]);
  vPos = position * vSize;
  vFace = normal;
  vTile = aTile;
  vWall = aWall;
  vRise = aRise;
  vInfo = aInfo;
  vHeight = (instanceMatrix * vec4(position, 1.0)).y;
`;

const BUILDING_FRAGMENT_PARS = /* glsl */ `
  uniform float uHover;
  uniform vec3 uGraph;
  varying vec3 vPos;
  varying vec3 vFace;
  varying vec3 vSize;
  varying vec3 vTile;
  varying vec3 vWall;
  varying float vRise;
  varying float vHeight;
  flat varying vec4 vInfo;
  float paneHash(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }
`;

const BUILDING_FRAGMENT = /* glsl */ `
  bool onX = abs(vFace.x) > 0.5;
  bool isRoof = vFace.y > 0.5;
  float along = onX ? vPos.z : vPos.x;
  float width = onX ? vSize.z : vSize.x;

  // windows: soft, only a little darker than the wall, a few warm ones
  vec2 grid = vec2((along / width + 0.5) * floor(width / 0.25), vPos.y / 0.4);
  vec2 f = fract(grid);
  vec2 w = max(fwidth(grid), 1e-4);
  vec2 edge = smoothstep(vec2(0.24, 0.26) - w, vec2(0.24, 0.26) + w, f)
            * (1.0 - smoothstep(vec2(0.76, 0.74) - w, vec2(0.76, 0.74) + w, f));
  float r = paneHash(vec3(floor(grid), vInfo.x + dot(vFace, vec3(3.0, 0.0, 7.0))));
  vec3 glass = r < 0.14 ? vec3(0.93, 0.80, 0.55) : vWall * 0.66;
  float blur = smoothstep(0.35, 0.9, max(w.x, w.y)); // too small to see: use the average
  float pane = mix(edge.x * edge.y, 0.25, blur);
  vec3 wall = mix(vWall, mix(glass, vWall * 0.7, blur), pane * step(0.01, vInfo.w));
  wall *= 0.8 + 0.2 * smoothstep(0.0, 1.4, vHeight); // softer light near the street

  // the roof starts out as the contribution square itself
  vec2 halfSize = vSize.xz * 0.5;
  float corner = length(max(abs(vPos.xz) - (halfSize - 0.2), 0.0)) - 0.2;
  float aa = max(fwidth(corner), 1e-4);
  float outside = smoothstep(-aa, aa, corner) * (1.0 - vRise) * (1.0 - vInfo.y);
  float rim = smoothstep(0.09, 0.05, min(halfSize.x - abs(vPos.x), halfSize.y - abs(vPos.z)));
  vec3 roof = vInfo.w > 0.0 ? mix(vWall, vec3(0.85), 0.16 + 0.22 * rim) : vWall;

  flatColor = isRoof ? mix(vTile, uGraph, outside) : vTile * 0.6;
  // weeks that have not risen yet keep their graph colour
  diffuseColor.rgb = mix(flatColor, isRoof ? roof : wall, smoothstep(0.0, 0.5, vRise));
  if (abs(vInfo.z - uHover) < 0.5) {
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.93, 0.78), 0.5);
    flatColor = mix(flatColor, vec3(1.0), 0.25);
  }
`;
