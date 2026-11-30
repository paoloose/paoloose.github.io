// Projects come from the GitHub API at build time and are curated by the caller
// (src/components/Projects.astro). If the API is unreachable (offline, rate limit),
// data/repos.cache.json is used instead; languages are cached in data/languages.cache.json.
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export interface Project {
  id: string;          // "maridbel", or "fisirc/elenadb" for other owners
  name: string;
  owner: string;
  scope?: string | undefined; // shown before the name: the owner, for repos of other owners
  url: string;
  homepage: string | null;
  blurb: string;
  languages: string[]; // biggest first
  stars: number;
  created: string;     // YYYY-MM-DD
  pushed: string;
  pinned: boolean;
  badge?: string | undefined;
  icon?: string | undefined; // /projects/<icon>.png
}

export interface Curation {
  user: string;
  extra: string[];     // repos of other owners, "owner/name"
  exclude: string[];
  forks: string[];     // forks of mine worth showing (forks are hidden otherwise)
  pinned: string[];    // in this order, before everything else
  hideLanguages: string[];
  overrides: Record<string, { name?: string; blurb?: string; badge?: string; icon?: string; homepage?: string; url?: string }>;
}

interface RawRepo {
  name: string; full_name: string; owner: { login: string }; html_url: string; homepage: string | null;
  description: string | null; language: string | null; stargazers_count: number; pushed_at: string; created_at: string; fork: boolean;
}
type LangCache = Record<string, { pushed: string; langs: string[] }>;

const cacheFile = (name: string) => new URL(`data/${name}.cache.json`, pathToFileURL(process.cwd() + '/'));
const readJson = async <T>(name: string, fallback: T): Promise<T> => {
  try { return JSON.parse(await readFile(cacheFile(name), 'utf8')); } catch { return fallback; }
};
const writeJson = (name: string, v: unknown) => writeFile(cacheFile(name), JSON.stringify(v, null, 2) + '\n').catch(() => {});

async function gh<T>(path: string): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/vnd.github+json', 'User-Agent': 'paoloose-site' };
  const token = process.env.GH_TOKEN || import.meta.env.GH_TOKEN;
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`https://api.github.com${path}`, { headers, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`GitHub ${res.status} for ${path}`);
  return res.json() as Promise<T>;
}

const slim = (r: RawRepo): RawRepo => ({
  name: r.name, full_name: r.full_name, owner: { login: r.owner.login }, html_url: r.html_url, homepage: r.homepage,
  description: r.description, language: r.language, stargazers_count: r.stargazers_count,
  pushed_at: r.pushed_at, created_at: r.created_at, fork: r.fork,
});

async function fetchRepos(user: string, extra: string[]): Promise<RawRepo[]> {
  const cached = await readJson<RawRepo[]>('repos', []);
  const fromCache = (full: string) => cached.find((r) => r.full_name.toLowerCase() === full.toLowerCase());
  let own: RawRepo[];
  try {
    own = await gh<RawRepo[]>(`/users/${user}/repos?per_page=100&sort=pushed`);
  } catch (err) {
    console.warn(`[projects] using data/repos.cache.json (${(err as Error).message})`);
    return cached;
  }
  // a repo of another owner that can't be fetched right now keeps its cached copy
  const more = await Promise.all(extra.map((full) => gh<RawRepo>(`/repos/${full}`).catch(() => fromCache(full))));
  const all = [...own, ...more.filter((r): r is RawRepo => !!r)].map(slim);
  await writeJson('repos', all);
  return all;
}

/** Languages per repo, re-fetched only for repos pushed since the last build and within the API budget. */
async function fetchLanguages(repos: RawRepo[]): Promise<LangCache> {
  const cache = await readJson<LangCache>('languages', {});
  const stale = repos.filter((r) => cache[r.full_name]?.pushed !== r.pushed_at);
  if (!stale.length) return cache;
  let budget = 0;
  try { budget = Math.min(stale.length, Math.max(0, (await gh<{ resources: { core: { remaining: number } } }>('/rate_limit')).resources.core.remaining - 5)); } catch {}
  let changed = false;
  await Promise.all(stale.slice(0, budget).map(async (r) => {
    try {
      const langs = await gh<Record<string, number>>(`/repos/${r.full_name}/languages`);
      cache[r.full_name] = { pushed: r.pushed_at, langs: Object.entries(langs).sort((a, b) => b[1] - a[1]).map(([l]) => l) };
      changed = true;
    } catch {}
  }));
  if (stale.length > budget) console.warn(`[projects] ${stale.length - budget} repos still need languages (rate limit). Set GH_TOKEN to fetch them all.`);
  if (changed) await writeJson('languages', Object.fromEntries(Object.entries(cache).sort(([a], [b]) => a.localeCompare(b))));
  return cache;
}

// the network part is shared by every caller; only a change to the curation refetches it
let raw: { key: string; p: Promise<{ repos: RawRepo[]; langs: LangCache }> } | undefined;
function fetchAll(c: Curation) {
  const key = JSON.stringify([c.user, c.extra, c.exclude, c.forks]);
  if (raw?.key !== key) raw = { key, p: (async () => {
    const repos = (await fetchRepos(c.user, c.extra)).filter((r) => (!r.fork || c.forks.includes(idOf(c, r))) && !c.exclude.includes(idOf(c, r)));
    return { repos, langs: await fetchLanguages(repos) };
  })() };
  return raw.p;
}

const idOf = (c: Curation, r: RawRepo) => (r.owner.login.toLowerCase() === c.user.toLowerCase() ? r.name : r.full_name);

/** Curated projects: pinned first (in the curation's order), then the most recently pushed. */
export async function getProjects(c: Curation): Promise<Project[]> {
  const { repos, langs } = await fetchAll(c);
  const hidden = new Set(c.hideLanguages);
  const rank = (p: Project) => (p.pinned ? c.pinned.indexOf(p.id) : Infinity);
  return repos
    .map((r): Project => {
      const id = idOf(c, r);
      const o = c.overrides[id] ?? {};
      return {
        id, name: o.name ?? r.name, owner: r.owner.login, url: o.url ?? r.html_url,
        // a link of its own (an org page, say) names the project by itself
        scope: r.owner.login.toLowerCase() !== c.user.toLowerCase() && !o.url ? r.owner.login : undefined, homepage: o.homepage ?? (r.homepage || null),
        blurb: o.blurb ?? r.description ?? '',
        languages: (langs[r.full_name]?.langs ?? (r.language ? [r.language] : [])).filter((l) => !hidden.has(l)),
        stars: r.stargazers_count, created: r.created_at.slice(0, 10), pushed: r.pushed_at.slice(0, 10),
        pinned: c.pinned.includes(id), badge: o.badge, icon: o.icon,
      };
    })
    .sort((a, b) => rank(a) - rank(b) || b.pushed.localeCompare(a.pushed));
}
