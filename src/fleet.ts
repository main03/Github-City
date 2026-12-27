import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Activity, MergedPull, Repo } from './activity';
import { formatDate, seededRandom } from './data';
import { seasonAt } from './seasons';
import { matte } from './shading';

const MAX_BALLOONS = 6;
const BALLOON_COLORS = ['#b8484c', '#c08a3a', '#2f7893', '#a8507a', '#3f8258', '#6a52a0'];

export interface Label {
  title: string;
  detail: string;
}

/** Merged pull requests sail around the island; active repositories float above it as balloons. */
export class Fleet {
  readonly group = new THREE.Group();
  private readonly boats: { pull: MergedPull; week: number; angle: number; lane: number; speed: number }[];
  private readonly balloons: { repo: Repo; mesh: THREE.Mesh; base: THREE.Vector3; phase: number }[];
  private readonly hulls: THREE.InstancedMesh;
  private readonly sails: THREE.InstancedMesh;
  private readonly spots: THREE.Vector3[];
  private risen: (week: number) => number = () => 0;
  private lift = 0;

  constructor(activity: Activity, private readonly cityWidth: number, weekOf: (date: string) => number) {
    const random = seededRandom(5);
    const pulls = activity.pulls?.recent ?? [];
    this.boats = pulls.map((pull, i) => ({
      pull,
      week: weekOf(pull.date),
      angle: ((i + 0.6 * random()) / pulls.length) * Math.PI * 2,
      lane: 4 + random() * 8,
      speed: 0.011 + random() * 0.007,
    }));
    this.spots = this.boats.map(() => new THREE.Vector3());

    this.hulls = new THREE.InstancedMesh(hullGeometry(), matte({ key: 'plain' }), pulls.length);
    this.sails = new THREE.InstancedMesh(sailGeometry(), matte({ key: 'sail', fragment: 'glowColor = diffuseColor.rgb * 0.16;' }), pulls.length);
    const wood = new THREE.Color('#c9bfb2');
    this.boats.forEach(({ pull }, i) => {
      this.hulls.setColorAt(i, wood);
      this.sails.setColorAt(i, seasonAt(pull.date).busy.lerp(new THREE.Color('#ffffff'), 0.15));
    });
    (this.sails.material as THREE.Material).side = THREE.DoubleSide;
    this.hulls.frustumCulled = this.sails.frustumCulled = false;
    this.group.add(this.hulls, this.sails);

    this.balloons = (activity.repos ?? []).slice(0, MAX_BALLOONS).map((repo, i, all) => {
      const mesh = new THREE.Mesh(balloonGeometry(BALLOON_COLORS[i]), matte({ key: 'balloon', fragment: 'glowColor = diffuseColor.rgb * 0.12; // lit from inside by the burner' }));
      (mesh.material as THREE.MeshLambertMaterial).vertexColors = true;
      const x = ((i + 0.5) / all.length - 0.5) * cityWidth * 0.95;
      const base = new THREE.Vector3(x, 15 + random() * 5, (i % 2 ? 1 : -1) * (9 + random() * 4));
      this.group.add(mesh);
      return { repo, mesh, base, phase: random() * 6 };
    });
  }

  setRise(progress: number, risen: (week: number) => number): void {
    this.risen = risen;
    this.lift = THREE.MathUtils.smootherstep(progress, 0.55, 1);
  }

  animate(time: number): void {
    const matrix = new THREE.Matrix4();
    const turn = new THREE.Quaternion();
    const tilt = new THREE.Euler();
    const scale = new THREE.Vector3();
    this.boats.forEach((boat, i) => {
      const angle = boat.angle + time * boat.speed;
      const a = this.cityWidth / 2 + 8 + boat.lane;
      const b = 12.5 + boat.lane;
      const spot = this.spots[i].set(Math.cos(angle) * a, 0.05 + 0.05 * Math.sin(time * 1.3 + i), Math.sin(angle) * b);
      const heading = Math.atan2(-Math.cos(angle) * b, -Math.sin(angle) * a);
      tilt.set(0.05 * Math.sin(time * 0.9 + i * 2), heading, 0, 'YXZ');
      const size = Math.max(0.0001, 1.25 * this.risen(boat.week));
      matrix.compose(spot, turn.setFromEuler(tilt), scale.setScalar(size));
      this.hulls.setMatrixAt(i, matrix);
      this.sails.setMatrixAt(i, matrix);
    });
    this.hulls.instanceMatrix.needsUpdate = this.sails.instanceMatrix.needsUpdate = true;

    for (const { mesh, base, phase } of this.balloons) {
      mesh.visible = this.lift > 0;
      mesh.scale.setScalar(Math.max(0.0001, Math.min(1, this.lift * 1.6)));
      mesh.position.set(
        base.x + 1.6 * Math.sin(time * 0.11 + phase),
        base.y * (0.15 + 0.85 * this.lift) + 0.5 * Math.sin(time * 0.45 + phase),
        base.z + 1.2 * Math.cos(time * 0.09 + phase),
      );
    }
  }

  pick(ray: THREE.Ray): { label: Label; distance: number } | null {
    let best: { label: Label; distance: number } | null = null;
    const test = (center: THREE.Vector3, radius: number, label: () => Label) => {
      if (ray.distanceToPoint(center) > radius) return;
      const distance = center.distanceTo(ray.origin);
      if (!best || distance < best.distance) best = { label: label(), distance };
    };
    const center = new THREE.Vector3();
    this.boats.forEach(({ pull }, i) => {
      center.copy(this.spots[i]).setY(1.2);
      test(center, 1.5, () => ({ title: pull.title, detail: `Merged into ${pull.repo}, ${formatDate(pull.date)}` }));
    });
    if (this.lift > 0.5) {
      for (const { mesh, repo } of this.balloons) {
        test(mesh.position, 2, () => ({ title: repo.name, detail: repo.language ? `Repository, ${repo.language}` : 'Repository' }));
      }
    }
    return best;
  }
}

/** Boat pointing along +x, about 2.4 units long. */
function hullGeometry(): THREE.BufferGeometry {
  const hull = new THREE.BoxGeometry(2.4, 0.45, 0.8, 6, 1, 1).translate(0, 0.2, 0);
  const position = hull.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const taper = Math.max(0.04, 1 - Math.max(0, x / 1.2) ** 2) * (position.getY(i) < 0.1 ? 0.6 : 1);
    position.setZ(i, position.getZ(i) * taper);
  }
  hull.computeVertexNormals();
  return mergeGeometries([hull, new THREE.CylinderGeometry(0.035, 0.045, 2.7, 6).translate(0.15, 1.6, 0)])!;
}

function sailGeometry(): THREE.BufferGeometry {
  const triangle = (points: [number, number][]) => new THREE.ShapeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y))));
  return mergeGeometries([
    triangle([[0.07, 0.65], [0.07, 2.85], [-1.15, 0.65]]),
    triangle([[0.25, 0.65], [1.1, 0.65], [0.25, 2.4]]),
  ])!;
}

/** Striped envelope with a small basket; the origin is the envelope's centre. */
function balloonGeometry(color: string): THREE.BufferGeometry {
  const main = new THREE.Color(color);
  const stripe = new THREE.Color('#cfc4b4');
  const paint = (geometry: THREE.BufferGeometry, pick: (face: number) => THREE.Color) => {
    const flat = geometry.toNonIndexed();
    const count = flat.getAttribute('position').count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) pick(Math.floor(i / 3)).toArray(colors, i * 3);
    flat.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return flat;
  };
  const envelope = new THREE.SphereGeometry(1.6, 24, 16);
  const position = envelope.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    const pinch = y < 0 ? 1 - 0.55 * (y / 1.6) ** 2 : 1;
    position.setXYZ(i, position.getX(i) * pinch, y < 0 ? y * 1.3 : y, position.getZ(i) * pinch);
  }
  envelope.computeVertexNormals();
  const painted = paint(envelope, () => main);
  const xyz = painted.getAttribute('position');
  const colors = painted.getAttribute('color');
  for (let i = 0; i < xyz.count; i += 3) {
    const x = (xyz.getX(i) + xyz.getX(i + 1) + xyz.getX(i + 2)) / 3;
    const z = (xyz.getZ(i) + xyz.getZ(i + 1) + xyz.getZ(i + 2)) / 3;
    const gore = Math.floor(((Math.atan2(z, x) + Math.PI) / (Math.PI * 2)) * 12);
    if (gore % 2) for (let k = 0; k < 3; k++) colors.setXYZ(i + k, stripe.r, stripe.g, stripe.b);
  }
  const basket = paint(new THREE.BoxGeometry(0.55, 0.42, 0.55).translate(0, -3, 0), () => new THREE.Color('#8a6a4c'));
  const ropes = [-0.22, 0.22].flatMap((x) =>
    [-0.22, 0.22].map((z) => paint(new THREE.CylinderGeometry(0.02, 0.02, 0.95, 4).translate(x, -2.4, z), () => new THREE.Color('#6d5a48'))),
  );
  return mergeGeometries([painted, basket, ...ropes])!;
}
