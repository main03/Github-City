const API = 'https://github-contributions-api.jogruber.de/v4';
const TIMEOUT_MS = 15_000;
const DAY_MS = 86_400_000;

export type Level = 0 | 1 | 2 | 3 | 4;

export interface Day {
  /** YYYY-MM-DD */
  date: string;
  count: number;
  level: Level;
}

export interface Stats {
  total: number;
  busiest: Day | null;
  longestStreak: number;
}

export interface CityData {
  /** null means generated sample data */
  user: string | null;
  days: Day[];
  stats: Stats;
}

export type LoadErrorKind = 'invalid' | 'not-found' | 'rate-limit' | 'network' | 'service';

export class LoadError extends Error {
  constructor(readonly kind: LoadErrorKind, message: string) {
    super(message);
  }
}

/** Accepts "name", "@name" or a github.com profile URL. */
export function cleanUsername(input: string): string {
  return input
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '')
    .replace(/^@/, '')
    .replace(/[/?#].*$/, '');
}

export async function loadCity(user: string, signal: AbortSignal): Promise<CityData> {
  if (!/^[a-z\d][a-z\d_-]{0,38}$/i.test(user)) {
    throw new LoadError('invalid', "That isn't a valid GitHub username. Use letters, numbers and hyphens.");
  }

  let res: Response;
  let body: unknown;
  try {
    res = await fetch(`${API}/${encodeURIComponent(user)}?y=last`, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
    });
    body = res.ok ? await res.json() : null;
  } catch (err) {
    if (signal.aborted) throw err;
    if (err instanceof SyntaxError) throw serviceError();
    throw new LoadError('network', "Couldn't reach the contributions service. Check your connection and try again.");
  }

  if (res.status === 404) throw new LoadError('not-found', `No GitHub user called "${user}". Check the spelling.`);
  if (res.status === 429) throw new LoadError('rate-limit', 'Too many requests. Wait a few seconds and try again.');
  if (!res.ok) throw serviceError();

  const days = parseDays(body);
  const stats = computeStats(days);
  // Prefer GitHub's own headline number: it can differ slightly from the sum of the days.
  const reported = (body as { total?: { lastYear?: unknown } }).total?.lastYear;
  if (typeof reported === 'number') stats.total = reported;
  return { user, days, stats };
}

function serviceError(): LoadError {
  return new LoadError('service', 'The contributions service is having trouble. Try again in a minute.');
}

function parseDays(body: unknown): Day[] {
  const list = (body as { contributions?: unknown } | null)?.contributions;
  if (!Array.isArray(list)) throw serviceError();
  const days = list.filter(isDay).sort((a, b) => a.date.localeCompare(b.date));
  if (days.length === 0) throw serviceError();
  return days;
}

function isDay(value: unknown): value is Day {
  const d = value as Partial<Day> | null;
  return (
    typeof d?.date === 'string' && /^\d{4}-\d\d-\d\d$/.test(d.date) &&
    typeof d.count === 'number' && d.count >= 0 &&
    typeof d.level === 'number' && [0, 1, 2, 3, 4].includes(d.level)
  );
}

export function computeStats(days: Day[]): Stats {
  let total = 0;
  let busiest: Day | null = null;
  let streak = 0;
  let longestStreak = 0;
  for (const day of days) {
    total += day.count;
    streak = day.count > 0 ? streak + 1 : 0;
    longestStreak = Math.max(longestStreak, streak);
    if (day.count > (busiest?.count ?? 0)) busiest = day;
  }
  return { total, busiest, longestStreak };
}

/** Invented but plausible year: busy weekdays, quiet weekends, a holiday and two crunches. */
export function sampleCity(): CityData {
  const random = seededRandom(20);
  const today = Math.floor(Date.now() / DAY_MS);
  const days: Day[] = [];
  for (let i = 0; i < 365; i++) {
    const time = (today - 364 + i) * DAY_MS;
    const weekday = new Date(time).getUTCDay();
    const weekend = weekday === 0 || weekday === 6;
    const onHoliday = i > 205 && i < 219;
    const crunch = Math.exp(-(((i - 120) / 16) ** 2)) + 1.3 * Math.exp(-(((i - 300) / 20) ** 2));
    const season = 0.75 + 0.35 * Math.sin(i / 23) + crunch * 1.5;
    const works = random() < (onHoliday ? 0.05 : weekend ? 0.38 : 0.88);
    let count = works ? Math.ceil(-Math.log(1 - random()) * 4.5 * season * (weekend ? 0.55 : 1)) : 0;
    if (i === 304) count = 47;
    const level = (count === 0 ? 0 : count < 4 ? 1 : count < 9 ? 2 : count < 16 ? 3 : 4) as Level;
    days.push({ date: new Date(time).toISOString().slice(0, 10), count, level });
  }
  return { user: null, days, stats: computeStats(days) };
}

export function seededRandom(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function formatDate(date: string, withWeekday = false): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(withWeekday && { weekday: 'short' }),
  });
}

export function plural(n: number, word: string): string {
  return `${n.toLocaleString('en')} ${word}${n === 1 ? '' : 's'}`;
}
