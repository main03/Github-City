import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seededRandom } from './data';
import { GROUND_LAYER } from './scene';
import { matte } from './shading';

/** A few soft clouds drifting around the island, clear of the city itself. */
export class Clouds {
  readonly group = new THREE.Group();
  private readonly items: { mesh: THREE.Mesh; angle: number; radius: number; height: number }[] = [];

  constructor(cityWidth: number) {
    const random = seededRandom(31);
    for (let i = 0; i < 9; i++) {
      const puffs = Array.from({ length: 5 }, (_, k) => {
        const size = 1.6 + random() * 1.5 - Math.abs(k - 2) * 0.35;
        return new THREE.IcosahedronGeometry(size, 3).scale(1.25, 0.72, 1).translate((k - 2) * 2, size * 0.35, (random() - 0.5) * 1.6);
      });
      const mesh = new THREE.Mesh(mergeGeometries(puffs)!, matte({ key: 'plain' }));
      (mesh.material as THREE.MeshLambertMaterial).color.set('#8f94b8');
      puffs.forEach((puff) => puff.dispose());
      this.items.push({
        mesh,
        angle: ((i + random() * 0.6) / 9) * Math.PI * 2,
        radius: cityWidth / 2 + 26 + random() * 34,
        height: 9 + random() * 9,
      });
      mesh.layers.set(GROUND_LAYER); // keep them out of the water's mirror image
      this.group.add(mesh);
    }
  }

  setRise(progress: number): void {
    const size = THREE.MathUtils.smootherstep(progress, 0.25, 0.9);
    this.group.visible = size > 0;
    for (const { mesh } of this.items) mesh.scale.setScalar(Math.max(0.0001, size));
  }

  animate(time: number): void {
    for (const { mesh, angle, radius, height } of this.items) {
      const a = angle + time * 0.004;
      mesh.position.set(Math.cos(a) * radius, height, Math.sin(a) * radius * 0.72);
    }
  }
}
