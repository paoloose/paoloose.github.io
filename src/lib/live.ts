// Build-time access to the live data in Supabase (contract: docs/LIVE.md).
// Each source is fetched once per build and written to a committed JSON cache in /data, which is
// what the build falls back to when Supabase is down. Caches are only rewritten when they change,
// so local builds don't dirty git. In dev, answers are reused for a few seconds only, so edits
// made in /admin show up on the next reload.
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { rest, type Post, type Note, type Photo, type GuestEntry, type NowPlaying, type Pet, type GallerySettings } from './supa';
import { query, type Source, type Sources } from './sources';

export type { Post, Note, Photo, GuestEntry, NowPlaying, Pet };
export interface Kv { now_playing: NowPlaying; pet: Pet; gallery: GallerySettings }

const TTL = import.meta.env.DEV ? 10_000 : Infinity;
const file = (name: string) => new URL(`data/${name}.cache.json`, pathToFileURL(process.cwd() + '/'));
const get = <T>(path: string) => rest<T>(path, { signal: AbortSignal.timeout(8000) });

/** f(), remembered for TTL (forever in a build). */
function memo<T>(f: () => Promise<T>) {
  let p: Promise<T> | undefined, at = 0;
  return () => {
    if (!p || Date.now() - at > TTL) { p = f(); at = Date.now(); }
    return p;
  };
}

async function readCache<T>(name: string, fallback: T): Promise<T> {
  try { return JSON.parse(await readFile(file(name), 'utf8')) as T; } catch { return fallback; }
}
async function writeCache(name: string, value: unknown) {
  const next = JSON.stringify(value, null, 2) + '\n';
  const prev = await readFile(file(name), 'utf8').catch(() => '');
  if (prev !== next) await writeFile(file(name), next).catch(() => {});
}

// kv always holds now_playing and pet once the database is seeded, so an empty kv
// means "nothing there yet": keep using the committed caches instead of rendering blanks.
const seeded = memo(() => get<{ key: string }[]>('kv?select=key&limit=1')
  .then((rows) => {
    if (!rows.length) console.warn('[live] Supabase is not seeded yet, using data/*.cache.json');
    return rows.length > 0;
  })
  .catch((err) => { console.warn(`[live] Supabase unreachable (${(err as Error).message}), using data/*.cache.json`); return false; }));

/** Fetch `path`; on success refresh the cache, otherwise read it. */
async function live<T>(path: string, cache: string, fallback: T, shape: (raw: any) => T = (x) => x): Promise<T> {
  if (await seeded()) {
    try {
      const value = shape(await get<unknown>(path));
      await writeCache(cache, value);
      return value;
    } catch (err) {
      console.warn(`[live] ${cache}: ${(err as Error).message}`);
    }
  }
  return readCache(cache, fallback);
}

const loaders = {} as { [S in Source]: () => Promise<Sources[S][]> };
for (const s of ['posts', 'notes', 'gallery', 'guestbook'] as const) {
  (loaders as Record<Source, () => Promise<unknown[]>>)[s] = memo(() => live(query(s, 'build'), s, []));
}

/** Every published row of a source, in display order. */
export const load = <S extends Source>(s: S): Promise<Sources[S][]> => loaders[s]();

const KV_DEFAULT: Kv = { now_playing: { title: '', artist: '', url: '' }, pet: { name: 'Tortu', last_fed: '' }, gallery: { show_dates: false } };
/** The public kv keys, each filled in with its defaults. */
export const getKv = memo(() => live<Kv>('kv?select=key,value', 'kv', KV_DEFAULT, (rows: { key: string; value: any }[]) => {
  const kv = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return {
    now_playing: { ...KV_DEFAULT.now_playing, ...kv.now_playing },
    pet: { ...KV_DEFAULT.pet, ...kv.pet },
    gallery: { ...KV_DEFAULT.gallery, ...kv.gallery },
  };
}));

/** Counters at build time ({ visits, pokes, feeds, 'like:<slug>' }). Not cached: they are only a first paint. */
export const getCounters = memo(async (): Promise<Record<string, number>> => {
  if (!(await seeded())) return {};
  try {
    const rows = await get<{ key: string; value: number }[]>('counters?select=key,value');
    return Object.fromEntries(rows.map((r) => [r.key, Number(r.value)]));
  } catch { return {}; }
});
