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
  season('#c3ced8', '#5f7f9d', '#cbd5d6', '#e2e9ea'),
  season('#e6cdca', '#bb7a8e', '#a8bb8a', '#dfa3b2'),
  season('#c6d3b4', '#568a69', '#8aa870', '#5b8a58'),
  season('#e6cba2', '#b96b43', '#b3a36c', '#c9773f'),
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
