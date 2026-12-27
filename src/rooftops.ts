import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GROUND_LAYER } from './scene';
import { matte } from './shading';

export interface Rooftop {
  kind: 'spire' | 'tank';
  building: number;
  size: number;
  /** offset from the roof's centre */
  dx: number;
  dz: number;
}

/** New York rooftops: spires on the tallest towers, wooden water tanks on the low ones. */
export class Rooftops {
  readonly group = new THREE.Group();
  private readonly spires: THREE.InstancedMesh;
  private readonly tanks: THREE.InstancedMesh;

  constructor(private readonly items: Rooftop[]) {
    const count = (kind: Rooftop['kind']) => items.filter((item) => item.kind === kind).length;
    const spire = mergeGeometries([
      new THREE.CylinderGeometry(0.12, 0.2, 0.5, 8).translate(0, 0.25, 0),
      new THREE.CylinderGeometry(0.06, 0.1, 0.5, 8).translate(0, 0.72, 0),
      new THREE.CylinderGeometry(0.006, 0.04, 1.6, 6).translate(0, 1.7, 0),
    ])!;
    const legs = [-0.09, 0.09].flatMap((x) =>
      [-0.09, 0.09].map((z) => new THREE.CylinderGeometry(0.012, 0.012, 0.16, 4).translate(x, 0.08, z)),
    );
    const tank = mergeGeometries([
      new THREE.CylinderGeometry(0.15, 0.15, 0.26, 12).translate(0, 0.28, 0),
      new THREE.ConeGeometry(0.17, 0.13, 12).translate(0, 0.475, 0),
      ...legs,
    ])!;
    const steel = matte({ key: 'steel', fragment: STEEL });
    steel.color.set('#8d93a6');
    const wood = matte({ key: 'plain' });
    wood.color.set('#6b4a38');
    this.spires = new THREE.InstancedMesh(spire, steel, count('spire'));
    this.tanks = new THREE.InstancedMesh(tank, wood, count('tank'));
    for (const mesh of [this.spires, this.tanks]) {
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.layers.set(GROUND_LAYER);
      this.group.add(mesh);
    }
  }

  place(roofOf: (building: number) => { x: number; y: number; z: number; rise: number }): void {
    const matrix = new THREE.Matrix4();
    const next = { spire: 0, tank: 0 };
    for (const { kind, building, size, dx, dz } of this.items) {
      const { x, y, z, rise } = roofOf(building);
      const s = Math.max(0.0001, size * rise);
      matrix.makeScale(s, s, s).setPosition(x + dx, y, z + dz);
      (kind === 'spire' ? this.spires : this.tanks).setMatrixAt(next[kind]++, matrix);
    }
    this.spires.instanceMatrix.needsUpdate = this.tanks.instanceMatrix.needsUpdate = true;
  }
}

const STEEL = /* glsl */ `
  vec3 steelView = normalize(vWorld - cameraPosition);
  vec3 steelNormal = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  glowColor = skyColor(reflect(steelView, steelNormal)) * 0.5;
`;
