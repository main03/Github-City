import * as THREE from 'three';
import { seededRandom, type Day } from './data';
import { seasonAt } from './seasons';
import { GROUND_LAYER } from './scene';
import { matte } from './shading';

export interface Parks {
  group: THREE.Group;
  /** Scales each tree with the rise of its week. */
  grow(risen: (week: number) => number): void;
}

/** Days without contributions are parks: a few trees in the colours of the season. */
export function createParks(slots: { day: Day; week: number; x: number; z: number }[]): Parks {
  const random = seededRandom(42);
  const trees = slots
    .filter((slot) => slot.day.count === 0)
    .flatMap(({ day, week, x, z }) => {
      const leaves = seasonAt(day.date).leaves;
      const turn = random() * Math.PI * 2;
      return Array.from({ length: 3 + Math.floor(random() * 2) }, (_, i) => ({
        week,
        x: x + Math.cos(turn + i * 1.75) * 0.36,
        z: z + Math.sin(turn + i * 1.75) * 0.36,
        size: 0.75 + random() * 0.5,
        color: leaves.clone().multiplyScalar(0.88 + random() * 0.2),
      }));
    });

  const crowns = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(0.27, 2).scale(1, 1.2, 1).translate(0, 0.62, 0),
    matte({ key: 'plain' }),
    trees.length,
  );
  const trunks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.035, 0.05, 0.45, 6).translate(0, 0.22, 0),
    matte({ key: 'plain' }),
    trees.length,
  );
  const bark = new THREE.Color('#7d6552');
  trees.forEach((tree, i) => {
    crowns.setColorAt(i, tree.color);
    trunks.setColorAt(i, bark);
  });
  const group = new THREE.Group();
  for (const mesh of [crowns, trunks]) {
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.layers.set(GROUND_LAYER);
    group.add(mesh);
  }

  const matrix = new THREE.Matrix4();
  return {
    group,
    grow(risen) {
      trees.forEach((tree, i) => {
        const size = Math.max(0.0001, tree.size * risen(tree.week));
        matrix.makeScale(size, size, size).setPosition(tree.x, 0.04, tree.z);
        crowns.setMatrixAt(i, matrix);
        trunks.setMatrixAt(i, matrix);
      });
      crowns.instanceMatrix.needsUpdate = trunks.instanceMatrix.needsUpdate = true;
    },
  };
}
