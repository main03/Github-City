import * as THREE from 'three';
import type { City } from './city';
import type { Stage } from './scene';
import { shared } from './shading';

const HOLD = 1; // seconds on the flat graph
const RISE = 5; // seconds for the camera move and the rising weeks
const IDLE_BEFORE_ORBIT = 5;
const ORBIT_SPEED = 0.35;
const FLIGHT = 13;
const OVERVIEW_TILT = 1.33; // low enough to see the horizon behind the skyline

const smooth = THREE.MathUtils.smootherstep;

/** Runs the flat graph → city reveal, then the slow orbit. */
export class Intro {
  private city: City | null = null;
  private time = 0;
  private finished = true;
  private cameraIsOurs = false;
  private idle = 0;
  private dragging = false;

  private flight: { time: number; positions: THREE.CatmullRomCurve3; targets: THREE.CatmullRomCurve3 } | null = null;

  constructor(
    private readonly stage: Stage,
    private readonly reducedMotion: () => boolean,
    private readonly onProgress: (progress: number) => void,
  ) {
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
      this.flight = null;
      this.idle = 0;
    };
    canvas.addEventListener('pointerdown', takeOver);
    canvas.addEventListener('wheel', takeOver, { passive: true });
  }

  play(city: City): void {
    this.city = city;
    this.flight = null;
    city.stopConfetti();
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
      if (this.finished && !this.reducedMotion()) this.city.celebrate();
    }
    if (this.flight) {
      this.advanceFlight(dt);
      return;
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

  private cityDistance(): number {
    return 88 * Math.max(1, Math.min(1.9, 1.25 / this.stage.camera.aspect));
  }

  /** Swoops down, flies along the city from the first month to the last, then returns to the overview. */
  fly(): void {
    if (!this.city || !this.finished || this.reducedMotion()) return;
    const { camera, controls } = this.stage;
    const end = this.city.width / 2;
    const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const home = v(0, 5, 0);
    const overview = new THREE.Vector3().setFromSphericalCoords(this.cityDistance(), OVERVIEW_TILT, -0.62).add(home);
    this.flight = {
      time: 0,
      positions: new THREE.CatmullRomCurve3([
        camera.position.clone(),
        v(-end - 13, 11, 21),
        v(-end * 0.55, 5, 14),
        v(-end * 0.05, 4.5, 13.5),
        v(end * 0.5, 6.5, 14.5),
        v(end + 6, 14, 23),
        v(end * 0.55, 27, 62),
        overview,
      ]),
      targets: new THREE.CatmullRomCurve3([
        controls.target.clone(),
        v(-end + 7, 3, 0),
        v(-end * 0.55 + 15, 4, 0),
        v(-end * 0.05 + 15, 4.5, 0),
        v(end * 0.5 + 12, 6, 0),
        v(end - 9, 6, 0),
        v(6, 3, 0),
        home,
      ]),
    };
    controls.autoRotate = false;
  }

  private advanceFlight(dt: number): void {
    const { camera, controls } = this.stage;
    const flight = this.flight!;
    flight.time = Math.min(FLIGHT, flight.time + dt);
    const t = flight.time / FLIGHT;
    const eased = THREE.MathUtils.lerp(t, smooth(t, 0, 1), 0.4);
    flight.positions.getPoint(eased, camera.position);
    flight.targets.getPoint(eased, controls.target);
    camera.lookAt(controls.target);
    if (t === 1) {
      this.flight = null;
      this.idle = IDLE_BEFORE_ORBIT; // straight back into the slow orbit
    }
  }

  private apply(progress: number): void {
    const { camera, controls } = this.stage;
    const city = this.city!;
    city.setRise(progress);
    this.onProgress(progress);
    shared.uDay.value = smooth(progress, 0, 0.9);
    city.tintLabels(shared.uDay.value);
    this.stage.renderer.shadowMap.needsUpdate = true;
    if (!this.cameraIsOurs) return;

    const t = smooth(progress, 0, 1);
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const fitWidth = (city.width / 2 + 5) / (tanHalf * camera.aspect);
    const flatDistance = Math.max(fitWidth, 24 / tanHalf);
    const cityDistance = this.cityDistance();

    controls.target.set(0, 5 * t, 0);
    camera.position
      .setFromSphericalCoords(
        THREE.MathUtils.lerp(flatDistance, cityDistance, t),
        THREE.MathUtils.lerp(0.0001, OVERVIEW_TILT, t),
        -0.62 * t, // the orbit continues in the same direction
      )
      .add(controls.target);
    camera.lookAt(controls.target);
  }
}
