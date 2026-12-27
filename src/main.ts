import '@fontsource-variable/martian-mono';
import './style.css';
import * as THREE from 'three';
import { loadActivity, sampleActivity, type Activity } from './activity';
import { City } from './city';
import { cleanUsername, loadCity, LoadError, plural, sampleCity, type CityData } from './data';
import { Intro } from './intro';
import { Stage } from './scene';
import { shared } from './shading';
import { describe, Ui } from './ui';

const canvas = document.getElementById('city') as HTMLCanvasElement;
const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

let paused = false;
const ui = new Ui({
  build: (input) => void build(cleanUsername(input), true),
  replay: () => city && intro?.play(city),
  fly: () => intro?.fly(),
  togglePause: () => (paused = !paused),
  share,
  save,
});

let stage: Stage | null = null;
let intro: Intro | null = null;
try {
  stage = new Stage(canvas);
  intro = new Intro(stage, () => motionQuery.matches, (progress) => {
    if (!city || !current) return;
    const { count, date } = city.tally(progress);
    const done = progress === 1;
    // the finished number is GitHub's own total
    ui.showTally(done ? current.stats.total : count, done || !current.user ? null : date, describe(current.user));
  });
} catch (err) {
  console.error(err);
  ui.setStatus('This browser could not start WebGL, which the 3D city needs.', true);
}

let city: City | null = null;
let current: CityData | null = null;
let request = new AbortController();

function showActivity(activity: Activity): void {
  ui.showActivity(activity);
  city?.addActivity(activity);
}

function show(data: CityData): void {
  current = data;
  ui.showCity(data);
  ui.showActivity(null);
  if (!stage || !intro) return;
  city?.dispose();
  city = new City(data.days, data.user ? `@${data.user}` : 'Sample city', data.stats.busiest);
  stage.scene.add(city.group);
  intro.play(city);
  if (!data.user) showActivity(sampleActivity(data.days.map((day) => day.date)));
}

async function build(user: string, updateUrl: boolean): Promise<void> {
  request.abort();
  request = new AbortController();
  const { signal } = request;

  if (!user) {
    ui.setLoading(null);
    ui.setStatus('');
    if (updateUrl) history.pushState(null, '', location.pathname);
    show(sampleCity());
    return;
  }

  ui.setInput(user);
  ui.setLoading(user);
  const extras = /^[a-z\d_-]+$/i.test(user) ? loadActivity(user, signal) : null;
  try {
    const data = await loadCity(user, signal);
    if (signal.aborted) return;
    ui.setLoading(null);
    ui.setStatus(data.stats.total ? '' : `${user} has no public contributions in the last year, so the whole island is parkland.`);
    if (updateUrl) history.pushState(null, '', `?user=${encodeURIComponent(user)}`);
    show(data);
    const activity = await extras; // the city starts rising without waiting for this
    if (activity && !signal.aborted) showActivity(activity);
  } catch (err) {
    if (signal.aborted) return;
    ui.setLoading(null);
    if (!(err instanceof LoadError)) console.error(err);
    ui.setStatus(err instanceof LoadError ? err.message : 'Something went wrong while building the city.', true);
    if (!current) show(sampleCity());
  }
}

async function share(): Promise<void> {
  if (!current?.user) return;
  const url = `${location.origin}${location.pathname}?user=${encodeURIComponent(current.user)}`;
  try {
    await navigator.clipboard.writeText(url);
    ui.flashShare('Link copied');
  } catch {
    window.prompt('Copy this link:', url);
  }
}

/** Saves the current view with a small caption, without the controls. */
function save(): void {
  if (!stage || !current) return;
  stage.render(); // the drawing buffer is only readable right after a render
  const image = document.createElement('canvas');
  image.width = canvas.width;
  image.height = canvas.height;
  const ctx = image.getContext('2d')!;
  ctx.drawImage(canvas, 0, 0);
  const unit = Math.max(12, Math.min(image.width, image.height * 1.6) / 60);
  const name = current.user ? `@${current.user}` : 'Sample data';
  ctx.fillStyle = '#e6edf3';
  ctx.font = `700 ${unit * 1.3}px 'Martian Mono Variable', monospace`;
  ctx.fillText(name, unit * 1.6, image.height - unit * 3.2);
  ctx.fillStyle = '#e6edf3';
  ctx.font = `400 ${unit * 0.8}px 'Martian Mono Variable', monospace`;
  ctx.fillText(`${plural(current.stats.total, 'contribution')} in a year`, unit * 1.6, image.height - unit * 1.6);
  image.toBlob((blob) => {
    if (!blob) return ui.setStatus("Couldn't save the image.", true);
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `github-city-${current?.user ?? 'sample'}.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  }, 'image/png');
}

// --- hover and tap

let pointer: { x: number; y: number } | null = null;
let press = { x: 0, y: 0 };
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse') pointer = e.buttons ? null : { x: e.clientX, y: e.clientY };
  else if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) pointer = null;
});
canvas.addEventListener('pointerdown', (e) => (press = { x: e.clientX, y: e.clientY }));
canvas.addEventListener('pointerup', (e) => {
  const tapped = Math.hypot(e.clientX - press.x, e.clientY - press.y) <= 8;
  if (tapped || e.pointerType === 'mouse') pointer = { x: e.clientX, y: e.clientY };
});
canvas.addEventListener('pointerleave', (e) => {
  if (e.pointerType === 'mouse') pointer = null;
});

const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
function updateHover(): void {
  if (!stage || !city) return;
  if (!pointer) {
    city.clearHover();
    ui.showTooltip(null);
    return;
  }
  ndc.set((pointer.x / window.innerWidth) * 2 - 1, 1 - (pointer.y / window.innerHeight) * 2);
  raycaster.setFromCamera(ndc, stage.camera);
  ui.showTooltip(city.pick(raycaster.ray), pointer.x, pointer.y);
}

// --- main loop

let last = performance.now();
function frame(now: number): void {
  const elapsed = Math.max(0, (now - last) / 1000);
  last = now;
  // Capped, so a slow first frame or a background tab never skips part of the intro.
  const dt = paused ? 0 : Math.min(elapsed, 0.1);
  if (!motionQuery.matches) shared.uTime.value += dt;
  intro!.update(dt);
  city?.animate(shared.uTime.value, dt, stage!.controls.getAzimuthalAngle());
  updateHover();
  stage!.render();
  stage!.adaptQuality(elapsed);
}

const userFromUrl = () => cleanUsername(new URLSearchParams(location.search).get('user') ?? '');
window.addEventListener('popstate', () => {
  const user = userFromUrl();
  ui.setInput(user);
  void build(user, false);
});

// The ground labels are drawn to a canvas, so the font has to be ready first.
await Promise.race([
  document.fonts.load("700 20px 'Martian Mono Variable'"),
  new Promise((resolve) => setTimeout(resolve, 1500)),
]).catch(() => {});
void build(userFromUrl(), false);
stage?.renderer.setAnimationLoop(frame);
