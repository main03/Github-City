import * as THREE from 'three';

export interface Season {
  /** building walls from a quiet day to a busy one */
  quiet: THREE.Color;
  busy: THREE.Color;
  grass: THREE.Color;
  leaves: THREE.Color;
}

const season = (quiet: string, busy: string, grass: string, leaves: string): Season => ({
  quiet: new THREE.Color(quiet),
  busy: new THREE.Color(busy),
  grass: new THREE.Color(grass),
  leaves: new THREE.Color(leaves),
});

// Northern hemisphere, centred on mid-January, April, July and October.
const SEASONS = [
  season('#c4d9ef', '#3b78bd', '#e2ecf2', '#f3f8fa'),
  season('#f6c6d0', '#d24b82', '#a6cc7c', '#f28fb8'),
  season('#c3e2a6', '#1c9160', '#7abd5b', '#3c9a4b'),
  season('#f8cd8c', '#d95324', '#d6ae4d', '#ea7524'),
];

/** Colours for a date, blending smoothly from one season into the next. */
export function seasonAt(date: string): Season {
  const [, month, day] = date.split('-').map(Number);
  const position = ((month - 1 + (day - 15) / 30.5 + 12) % 12) / 3;
  const index = Math.floor(position);
  const t = THREE.MathUtils.smoothstep(position - index, 0.2, 0.8);
  const a = SEASONS[index % 4];
  const b = SEASONS[(index + 1) % 4];
  const mix = (key: keyof Season) => a[key].clone().lerp(b[key], t);
  return { quiet: mix('quiet'), busy: mix('busy'), grass: mix('grass'), leaves: mix('leaves') };
}
