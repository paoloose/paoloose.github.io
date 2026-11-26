// Projects come from the GitHub API at build time, curated by data/projects.config.json.
// If the API is unreachable (offline, rate limit), data/repos.cache.json is used instead.
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import config from '../../data/projects.config.json';

export interface Project {
  id: string;          // "maridbel" or "fisirc/elenadb"
  name: string;
  owner: string;
  url: string;
  homepage: string | null;
  blurb: string;
  language: string | null;
  languages: string[]; // all languages GitHub detected, biggest first (cached in data/languages.cache.json)
  stars: number;
  pushed: string;      // YYYY-MM-DD
  created: string;
  category: string;
  pinned: boolean;
  badge?: string;
}

interface RawRepo {
  name: string; full_name: string; owner: { login: string }; html_url: string; homepage: string | null;
  description: string | null; language: string | null; stargazers_count: number; pushed_at: string; created_at: string; fork: boolean;
}
type Cfg = typeof config & { overrides: Record<string, { blurb?: string; name?: string; badge?: string }> };
const cfg = config as Cfg;
const CACHE = new URL('data/repos.cache.json', pathToFileURL(process.cwd() + '/'));
const LANG_CACHE = new URL('data/languages.cache.json', pathToFileURL(process.cwd() + '/'));
type LangCache = Record<string, { pushed: string; langs: string[] }>;

/** Languages per repo. Only re-fetched when a repo was pushed since the last build, and never more than the API budget allows. */
async function fetchLanguages(repos: RawRepo[]): Promise<LangCache> {
  let cache: LangCache = {};
  try { cache = JSON.parse(await readFile(LANG_CACHE, 'utf8')); } catch {}
  const stale = repos.filter((r) => cache[r.full_name]?.pushed !== r.pushed_at);
  let budget = stale.length;
  try {
    const rl = await gh<{ resources: { core: { remaining: number } } }>('/rate_limit');
    budget = Math.min(stale.length, Math.max(0, rl.resources.core.remaining - 5));
  } catch { budget = 0; }
  let changed = false;
  await Promise.all(stale.slice(0, budget).map(async (r) => {
    try {
      const langs = await gh<Record<string, number>>(`/repos/${r.full_name}/languages`);
      cache[r.full_name] = { pushed: r.pushed_at, langs: Object.entries(langs).sort((a, b) => b[1] - a[1]).map(([l]) => l) };
      changed = true;
    } catch {}
  }));
  if (stale.length > budget) console.warn(`[projects] ${stale.length - budget} repos still need languages (rate limit). set GH_TOKEN to fetch them all.`);
  if (changed) {
    const sorted = Object.fromEntries(Object.entries(cache).sort(([a], [b]) => a.localeCompare(b)));
    await writeFile(LANG_CACHE, JSON.stringify(sorted, null, 2) + '\n').catch(() => {});
  }
  return cache;
}

async function gh<T>(path: string): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/vnd.github+json', 'User-Agent': 'paoloose-site' };
  const token = process.env.GH_TOKEN || import.meta.env.GH_TOKEN;
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`https://api.github.com${path}`, { headers, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`GitHub ${res.status} for ${path}`);
  return res.json() as Promise<T>;
}

async function fetchRaw(): Promise<RawRepo[]> {
  try {
    const own = await gh<RawRepo[]>(`/users/${cfg.user}/repos?per_page=100&sort=pushed`);
    const extra = await Promise.all(cfg.extra.map((full) => gh<RawRepo>(`/repos/${full}`)));
    const all = [...own, ...extra];
    await writeFile(CACHE, JSON.stringify(all.map(slim), null, 2) + '\n').catch(() => {});
    return all;
  } catch (err) {
    console.warn(`[projects] using data/repos.cache.json (${(err as Error).message})`);
    return JSON.parse(await readFile(CACHE, 'utf8'));
  }
}

const slim = (r: RawRepo): RawRepo => ({
  name: r.name, full_name: r.full_name, owner: { login: r.owner.login }, html_url: r.html_url, homepage: r.homepage,
  description: r.description, language: r.language, stargazers_count: r.stargazers_count,
  pushed_at: r.pushed_at, created_at: r.created_at, fork: r.fork,
});

const idOf = (r: RawRepo) => (r.owner.login.toLowerCase() === cfg.user.toLowerCase() ? r.name : r.full_name);

let memo: Promise<Project[]> | undefined;

/** All curated projects, pinned first (in config order), then most recently pushed. */
export function getProjects(): Promise<Project[]> {
  return (memo ??= (async () => {
    const raw = (await fetchRaw())
      .filter((r) => cfg.include_forks || !r.fork)
      .filter((r) => !cfg.exclude.includes(idOf(r)));
    const langs = await fetchLanguages(raw);
    const categoryOf = new Map<string, string>();
    for (const [cat, ids] of Object.entries(cfg.categories)) for (const id of ids) categoryOf.set(id, cat);
    const projects = raw
      .map((r): Project => {
        const id = idOf(r);
        const o = cfg.overrides[id] ?? {};
        return {
          id, name: o.name ?? r.name, owner: r.owner.login, url: r.html_url, homepage: r.homepage || null,
          blurb: o.blurb ?? r.description ?? '', language: r.language,
          languages: langs[r.full_name]?.langs ?? (r.language ? [r.language] : []), stars: r.stargazers_count,
          pushed: r.pushed_at.slice(0, 10), created: r.created_at.slice(0, 10),
          category: categoryOf.get(id) ?? cfg.default_category, pinned: cfg.pinned.includes(id),
          ...(o.badge ? { badge: o.badge } : {}),
        };
      });
    const pinRank = (p: Project) => (p.pinned ? cfg.pinned.indexOf(p.id) : Infinity);
    return projects.sort((a, b) => pinRank(a) - pinRank(b) || b.pushed.localeCompare(a.pushed));
  })());
}

export const getPinned = async () => (await getProjects()).filter((p) => p.pinned);
export const getCategories = async () => {
  const groups = new Map<string, Project[]>();
  for (const p of await getProjects()) groups.set(p.category, [...(groups.get(p.category) ?? []), p]);
  return groups;
};
