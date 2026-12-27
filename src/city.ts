import * as THREE from 'three';
import { formatDate, plural, seededRandom, type Day } from './data';
import { createIsland, createLabels } from './ground';
import { createParks, type Parks } from './parks';
import { Rooftops, type Rooftop } from './rooftops';
import { seasonAt } from './seasons';
import { matte } from './shading';
import type { Activity } from './activity';
import { Clouds } from './clouds';
import { Confetti } from './confetti';
import { Fleet, type Label } from './fleet';
import { createTraffic } from './traffic';

export const CELL = 1.6; // one day plus the street beside it
const FOOTPRINT = 1.22;
const FLAT = 0.05; // height of an empty lot, and of every tile before it rises
const MIN_HEIGHT = 0.7;
const MAX_HEIGHT = 10;
const WEEK_RISE = 0.24; // share of the rise that a single week takes

// GitHub's dark theme squares, shown while the city is flat. The two brightest are toned down a little.
const TILE = ['#161b22', '#0e4429', '#006d32', '#26a641', '#39d353'].map((c, i) => new THREE.Color(c).multiplyScalar(i < 3 ? 1 : 0.72));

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
  private readonly confetti = new Confetti();
  private readonly firstDay: number;
  private readonly offset: number;
  private readonly rooftops: Rooftops;
  private readonly clouds: Clouds;
  private fleet: Fleet | null = null;
  private progress = 0;

  constructor(days: Day[], title: string, busiest: Day | null) {
    const dayNumber = (d: Day) => Date.parse(d.date) / 86_400_000;
    const first = dayNumber(days[0]);
    const offset = new Date(days[0].date).getUTCDay();
    this.weeks = Math.floor((dayNumber(days[days.length - 1]) - first + offset) / 7) + 1;
    this.width = this.weeks * CELL;
    this.firstDay = first;
    this.offset = offset;

    const heightOf = heightScale(days);
    const random = seededRandom(days.length + 11);
    const rooftops: Rooftop[] = [];
    this.buildings = days.map((day, i) => {
      const slot = dayNumber(day) - first + offset;
      const week = Math.floor(slot / 7);
      const height = heightOf(day.count);
      if (height > 5.5) {
        // a stepped skyscraper
        const a = 0.42 + random() * 0.14;
        const b = 0.74 + random() * 0.12;
        this.parts.push(
          { building: i, from: 0, to: a, width: 0.98, top: false },
          { building: i, from: a, to: b, width: 0.7 + random() * 0.1, top: true },
          { building: i, from: b, to: 1, width: 0.42 + random() * 0.14, top: true },
        );
        if (height > 7.5 && random() < 0.55) {
          rooftops.push({ kind: 'spire', building: i, size: 0.55 + random() * 0.35, dx: 0, dz: 0 });
        }
      } else if (height > 3 && random() < 0.7) {
        const split = 0.58 + random() * 0.24;
        this.parts.push(
          { building: i, from: 0, to: split, width: 0.96, top: false },
          { building: i, from: split, to: 1, width: 0.6 + random() * 0.16, top: true },
        );
      } else {
        this.parts.push({ building: i, from: 0, to: 1, width: day.count ? 0.78 + random() * 0.2 : 1, top: false });
        if (day.count && random() < 0.4) {
          rooftops.push({ kind: 'tank', building: i, size: 0.8 + random() * 0.4, dx: (random() - 0.5) * 0.4, dz: (random() - 0.5) * 0.4 });
        }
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
    this.clouds = new Clouds(this.width);
    this.rooftops = new Rooftops(rooftops.filter((item) => this.buildings[item.building].day !== busiest || item.kind !== 'spire'));
    this.group.add(
      this.mesh,
      createIsland(days, this.buildings, this.weeks),
      this.labels,
      this.parks.group,
      createTraffic(this.weeks),
      this.confetti.mesh,
      this.clouds.group,
      this.rooftops.group,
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
    // neighbours differ a little, so a street of quiet days isn't one flat colour
    const tint = this.buildings.map(() => random() * 0.26);
    const info = new Float32Array(n * 4);
    const tile = new Float32Array(n * 3);
    const wall = new Float32Array(n * 3);
    this.parts.forEach((part, i) => {
      const { level, date } = this.buildings[part.building].day;
      const season = seasonAt(date);
      info.set([random() * 100, part.top ? 1 : 0, part.building, level / 4], i * 4);
      TILE[level].toArray(tile, i * 3);
      const paint = level ? season.quiet.lerp(season.busy, Math.min(1, (level - 1) / 3 + tint[part.building])) : season.grass;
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

  private readonly risen = (week: number): number => {
    const start = (week / Math.max(1, this.weeks - 1)) * (1 - WEEK_RISE);
    const t = THREE.MathUtils.clamp((this.progress - start) / WEEK_RISE, 0, 1) - 1;
    return 1 + 2.1 * t ** 3 + 1.1 * t ** 2; // ease out with a slight overshoot
  };

  /** Adds boats and balloons; may arrive after the city has started rising. */
  addActivity(activity: Activity): void {
    const weekOf = (date: string) =>
      THREE.MathUtils.clamp(
        Math.floor((Date.parse(date) / 86_400_000 - this.firstDay + this.offset) / 7), 0, this.weeks - 1,
      );
    this.fleet = new Fleet(activity, this.width, weekOf);
    this.fleet.setRise(this.progress, this.risen);
    this.group.add(this.fleet.group);
  }

  /** Contributions counted so far while rising, and the day the wave has reached. */
  tally(progress: number): { count: number; date: string } {
    const reached = Math.min(this.weeks, Math.floor(progress * this.weeks) + 1);
    const counted = this.buildings.filter((b) => b.week < reached);
    return { count: counted.reduce((sum, b) => sum + b.day.count, 0), date: counted[counted.length - 1].day.date };
  }

  celebrate(): void {
    if (this.flag) this.confetti.burst(this.flag.group.position.clone().add(new THREE.Vector3(0, 2, 0)));
  }

  stopConfetti(): void {
    this.confetti.stop();
  }

  /** progress 0..1 raises the city week by week. */
  setRise(progress: number): void {
    this.progress = progress;
    const risen = this.risen;
    this.fleet?.setRise(progress, risen);
    this.clouds.setRise(progress);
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
    this.rooftops.place((index) => {
      const b = this.buildings[index];
      return { x: b.x, y: b.now.height, z: b.z, rise: Math.min(1, risen(b.week)) };
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    this.rise.needsUpdate = true;
  }

  /** The painted labels are light on the dark graph and dark on the daylight island. */
  tintLabels(day: number): void {
    this.labels.material.color.set('#e6edf3').lerp(new THREE.Color('#cfc9e6'), day);
  }

  animate(time: number, dt: number, viewAngle: number): void {
    this.fleet?.animate(time);
    this.clouds.animate(time);
    this.confetti.update(dt);
    this.flag?.wave(time, viewAngle);
  }

  /** What the ray points at: a boat, a balloon or a day. */
  pick(ray: THREE.Ray): Label | null {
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
    const other = this.fleet?.pick(ray);
    if (other && other.distance ** 2 < bestDistance) {
      this.hover.value = -1;
      return other.label;
    }
    this.hover.value = best;
    if (best < 0) return null;
    const { count, date } = this.buildings[best].day;
    return { title: count ? plural(count, 'contribution') : 'No contributions', detail: formatDate(date, true) };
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
      new THREE.MeshBasicMaterial({ color: '#e23d3d', side: THREE.DoubleSide }),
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
  if (vFace.y < -0.5) discard; // undersides would show up in the water's mirror image
  bool onX = abs(vFace.x) > 0.5;
  bool isRoof = vFace.y > 0.5;
  bool built = vInfo.w > 0.0;
  float along = onX ? vPos.z : vPos.x;
  float width = onX ? vSize.z : vSize.x;
  vec3 look = normalize(vWorld - cameraPosition);

  // three kinds of facade: glass curtain wall, stone with tall windows, glass in horizontal bands
  float kind = fract(vInfo.x * 0.37);
  bool curtain = kind < 0.5 || vInfo.w > 0.9;
  bool stone = !curtain && kind < 0.82;
  vec2 size = curtain ? vec2(0.2, 0.32) : stone ? vec2(0.2, 0.36) : vec2(0.3, 0.3);
  vec2 low = curtain ? vec2(0.06, 0.07) : stone ? vec2(0.27, 0.16) : vec2(0.02, 0.3);
  vec2 high = 1.0 - (curtain ? low : stone ? vec2(0.27, 0.12) : vec2(0.02, 0.08));

  vec2 grid = vec2((along / width + 0.5) * floor(width / size.x), (vSize.y - vPos.y - 0.06) / size.y);
  vec2 cellId = floor(grid);
  vec2 f = fract(grid);
  vec2 w = max(fwidth(grid), 1e-4);
  vec2 edge = smoothstep(low - w, low + w, f) * (1.0 - smoothstep(high - w, high + w, f));
  vec2 share = high - low;
  float blur = smoothstep(0.2, 0.55, max(w.x, w.y)); // too small to see: use the average
  float pane = mix(edge.x * edge.y, share.x * share.y, blur);
  if (vPos.y > vSize.y - 0.06) pane = 0.0;

  float side = vInfo.x + dot(vFace, vec3(3.0, 0.0, 7.0));
  float r = paneHash(vec3(cellId, side));
  float r2 = paneHash(vec3(cellId.yx + 13.0, side));

  // every pane hangs at a very slightly different angle, so each reflects a different bit of sky
  vec3 tilt = (vec3(r, r2, fract(r * 7.0 + r2)) - 0.5) * 0.14 * (1.0 - blur);
  vec3 bounce = reflect(look, normalize(vFace + tilt));
  float fresnel = 0.34 + 0.66 * pow(1.0 - abs(dot(look, vFace)), 3.0);
  vec3 sheen = skyColor(bounce) * mix(vec3(0.85, 1.0, 1.2), vWall * 1.7, 0.4) * fresnel;
  sheen *= 1.25 + 1.0 * smoothstep(1.0, 9.0, vHeight); // upper floors catch the open sky
  sheen += vec3(0.8, 0.5, 0.36) * 0.35 * pow(max(dot(bounce, uSun), 0.0), 40.0);

  float litShare = 0.15 + 0.12 * vInfo.w;
  float lit = mix(step(r, litShare), litShare, blur);
  vec3 lamp = mix(vec3(1.0, 0.60, 0.27), vec3(0.95, 0.82, 0.62), step(0.7, r2)) * (0.24 + 0.32 * r2);

  vec3 frame = stone ? mix(vec3(0.30, 0.25, 0.22), vWall, 0.45) * 0.62 : mix(vec3(0.05, 0.065, 0.10), vWall, 0.14) * 0.7;
  vec3 glass = mix(vec3(0.010, 0.016, 0.032), vWall * 0.16, 0.6);
  vec3 wall = mix(frame, glass, pane);
  float base = 0.45 + 0.55 * smoothstep(0.0, 2.2, vHeight); // darker down in the street canyons
  wall *= base;
  vec3 wallGlow = pane * mix(sheen * base, lamp, lit * 0.85);
  wallGlow += (1.0 - pane) * (stone ? 0.0 : 0.25) * sheen * base;
  wallGlow += vec3(1.0, 0.52, 0.22) * 0.09 * exp(-vHeight * 2.6); // street light

  // the roof starts out as the contribution square itself
  vec2 halfSize = vSize.xz * 0.5;
  float corner = length(max(abs(vPos.xz) - (halfSize - 0.2), 0.0)) - 0.2;
  float aa = max(fwidth(corner), 1e-4);
  float outside = smoothstep(-aa, aa, corner) * (1.0 - vRise) * (1.0 - vInfo.y);
  float rim = smoothstep(0.08, 0.05, min(halfSize.x - abs(vPos.x), halfSize.y - abs(vPos.z)));
  vec3 roof = built ? mix(vec3(0.07, 0.07, 0.09), vWall * 0.55, 0.3 + 0.5 * rim) : vWall * 0.5;

  flatColor = isRoof ? mix(vTile, uGraph, outside) : vTile * 0.6;
  // weeks that have not risen yet keep their graph colour
  float ready = smoothstep(0.0, 0.5, vRise);
  diffuseColor.rgb = mix(flatColor, isRoof ? roof : wall, ready);
  if (built && !isRoof) glowColor = wallGlow * ready;
  glowColor += flatColor * 0.25 * (1.0 - ready);
  if (abs(vInfo.z - uHover) < 0.5) {
    glowColor += vec3(0.30, 0.22, 0.13);
    flatColor = mix(flatColor, vec3(1.0), 0.25);
  }
`;
