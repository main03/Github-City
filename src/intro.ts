import * as THREE from 'three';
import type { City } from './city';
import type { Stage } from './scene';
import { shared } from './shading';

const HOLD = 1; // seconds on the flat graph
const RISE = 4; // seconds for the camera move and the rising weeks
const IDLE_BEFORE_ORBIT = 5;
const ORBIT_SPEED = 0.35;

const smooth = THREE.MathUtils.smootherstep;

/** Runs the flat graph → city reveal, then the slow orbit. */
export class Intro {
  private city: City | null = null;
  private time = 0;
  private finished = true;
  private cameraIsOurs = false;
  private idle = 0;
  private dragging = false;

  constructor(private readonly stage: Stage, private readonly reducedMotion: () => boolean) {
    const { controls, canvas } = stage;
    controls.addEventListener('start', () => {
      this.dragging = true;
      controls.autoRotate = false;
    });
    controls.addEventListener('end', () => {
      this.dragging = false;
      this.idle = 0;
    });
    // Touching the scene hands the camera over at once; the buildings keep rising.
    const takeOver = () => {
      this.cameraIsOurs = false;
      this.idle = 0;
    };
    canvas.addEventListener('pointerdown', takeOver);
    canvas.addEventListener('wheel', takeOver, { passive: true });
  }

  play(city: City): void {
    this.city = city;
    this.time = 0;
    this.finished = false;
    this.cameraIsOurs = true;
    this.idle = IDLE_BEFORE_ORBIT;
    this.stage.controls.autoRotate = false;
    this.apply(0);
  }

  update(dt: number): void {
    const { controls } = this.stage;
    if (this.city && !this.finished) {
      this.time += dt;
      let progress = THREE.MathUtils.clamp((this.time - HOLD) / RISE, 0, 1);
      if (this.reducedMotion()) progress = this.time > HOLD ? 1 : 0; // a cut instead of a flight
      this.apply(progress);
      this.finished = progress === 1;
    }
    if (this.finished) {
      this.cameraIsOurs = false;
      if (!this.dragging) this.idle += dt;
      controls.autoRotate = !this.reducedMotion() && !this.dragging && this.idle > IDLE_BEFORE_ORBIT;
      const ramp = smooth(this.idle, IDLE_BEFORE_ORBIT, IDLE_BEFORE_ORBIT + 2);
      controls.autoRotateSpeed = ORBIT_SPEED * ramp;
    }
    if (!this.cameraIsOurs) {
      const limit = (this.city?.width ?? 0) / 2;
      controls.target.x = THREE.MathUtils.clamp(controls.target.x, -limit, limit);
      controls.target.z = THREE.MathUtils.clamp(controls.target.z, -10, 10);
      controls.update(dt);
    }
  }

  private apply(progress: number): void {
    const { camera, controls } = this.stage;
    const city = this.city!;
    city.setRise(progress);
    shared.uDay.value = smooth(progress, 0, 0.55);
    city.tintLabels(shared.uDay.value);
    this.stage.renderer.shadowMap.needsUpdate = true;
    if (!this.cameraIsOurs) return;

    const t = smooth(progress, 0, 1);
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const fitWidth = (city.width / 2 + 5) / (tanHalf * camera.aspect);
    const flatDistance = Math.max(fitWidth, 24 / tanHalf);
    const cityDistance = 88 * Math.max(1, Math.min(1.9, 1.25 / camera.aspect));

    controls.target.set(0, 2 * t, 0);
    camera.position
      .setFromSphericalCoords(
        THREE.MathUtils.lerp(flatDistance, cityDistance, t),
        THREE.MathUtils.lerp(0.0001, 1.12, t),
        -0.62 * t, // the orbit continues in the same direction
      )
      .add(controls.target);
    camera.lookAt(controls.target);
  }
}
