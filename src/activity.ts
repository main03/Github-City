const API = 'https://api.github.com';
const YEAR_MS = 365 * 86_400_000;

export interface MergedPull {
  title: string;
  repo: string;
  /** YYYY-MM-DD */
  date: string;
}

export interface Repo {
  name: string;
  language: string | null;
}

/** Extra public details. Each part is null when GitHub didn't answer (its limit is 10 searches a minute). */
export interface Activity {
  pulls: { total: number; recent: MergedPull[] } | null;
  repos: Repo[] | null;
}

interface PullItem {
  title: string;
  repository_url: string;
  created_at: string;
  pull_request?: { merged_at?: string | null };
}

interface RepoItem {
  name: string;
  language: string | null;
  fork: boolean;
  pushed_at: string;
}

export async function loadActivity(user: string, signal: AbortSignal): Promise<Activity> {
  const since = new Date(Date.now() - YEAR_MS).toISOString().slice(0, 10);
  const get = async <T>(path: string): Promise<T | null> => {
    try {
      const res = await fetch(API + path, { signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]) });
      return res.ok ? ((await res.json()) as T) : null;
    } catch {
      return null; // these details are a bonus, the city works without them
    }
  };
  const name = encodeURIComponent(user);
  // Commit search is left out: it matches unverified author emails, so its totals can be wildly wrong.
  const [pulls, repos] = await Promise.all([
    get<{ total_count: number; items: PullItem[] }>(
      `/search/issues?q=author:${name}+type:pr+is:merged+merged:>=${since}&per_page=40`,
    ),
    get<RepoItem[]>(`/users/${name}/repos?sort=pushed&per_page=100`),
  ]);
  return {
    pulls: pulls && {
      total: pulls.total_count,
      recent: pulls.items.map((item) => ({
        title: item.title,
        repo: item.repository_url.split('/').slice(-2).join('/'),
        date: (item.pull_request?.merged_at ?? item.created_at).slice(0, 10),
      })),
    },
    repos: repos && repos.filter((repo) => !repo.fork && repo.pushed_at >= since),
  };
}

export function sampleActivity(dates: string[]): Activity {
  const recent = Array.from({ length: 14 }, (_, i) => ({
    title: `Sample pull request ${i + 1}`,
    repo: 'sample/project',
    date: dates[Math.floor(((i + 0.5) / 14) * dates.length)],
  }));
  const languages = ['TypeScript', 'Python', 'Go', 'Rust', 'CSS'];
  return {
    pulls: { total: recent.length, recent },
    repos: languages.map((language, i) => ({ name: `sample-repo-${i + 1}`, language })),
  };
}
