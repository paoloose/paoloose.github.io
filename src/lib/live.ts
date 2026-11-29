// Build-time access to the live data in Supabase (contract: docs/LIVE.md).
// Same idea as projects.ts: fetch at build, keep a committed JSON cache in /data,
// and fall back to it when Supabase is down or not seeded yet. Caches are only
// rewritten when their content actually changes, so local builds don't dirty git.
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { rest, type Post, type Note, type Photo, type GuestEntry, type NowPlaying, type Pet, type GallerySettings } from './supa';

export type { Post, Note, Photo, GuestEntry, NowPlaying, Pet };
export interface Kv { now_playing: NowPlaying; pet: Pet; gallery: GallerySettings }

const file = (name: string) => new URL(`data/${name}`, pathToFileURL(process.cwd() + '/'));
const TIMEOUT = 8000;
const get = <T>(path: string) => rest<T>(path, { signal: AbortSignal.timeout(TIMEOUT) });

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
let seededMemo: Promise<boolean> | undefined;
const seeded = () => (seededMemo ??= get<{ key: string }[]>('kv?select=key&limit=1')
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

const memo = <T>(f: () => Promise<T>) => { let p: Promise<T> | undefined; return () => (p ??= f()); };

/** Published posts, newest first, with content_html. */
export const getPosts = memo(() => live<Post[]>(
  'posts?select=*&published=eq.true&order=published_at.desc.nullslast,created_at.desc', 'posts.cache.json', [],
));

export const getPost = async (slug: string) => (await getPosts()).find((p) => p.slug === slug);

/** Published notes (microblog), newest first. */
export const getNotes = memo(() => live<Note[]>(
  'notes?select=*&published=eq.true&order=created_at.desc', 'notes.cache.json', [],
));

/** Published photos: sort ascending, then newest first. */
export const getGallery = memo(() => live<Photo[]>(
  'gallery?select=*&published=eq.true&order=sort.asc,created_at.desc', 'gallery.cache.json', [],
));

/** Approved guestbook entries, newest first. */
export const getGuestbook = memo(() => live<GuestEntry[]>(
  'guestbook_public?select=*&order=created_at.desc', 'guestbook.cache.json', [],
));

const KV_DEFAULT: Kv = { now_playing: { title: '', artist: '', url: '' }, pet: { name: 'Tortu', last_fed: '' }, gallery: { show_dates: false } };
const getKv = memo(() => live<Kv>('kv?select=key,value', 'kv.cache.json', KV_DEFAULT, (rows: { key: string; value: any }[]) => {
  const kv = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return { now_playing: { ...KV_DEFAULT.now_playing, ...kv.now_playing }, pet: { ...KV_DEFAULT.pet, ...kv.pet }, gallery: { ...KV_DEFAULT.gallery, ...kv.gallery } };
}));

export const getNowPlaying = async () => (await getKv()).now_playing;
export const getPet = async () => (await getKv()).pet;
export const getGallerySettings = async () => (await getKv()).gallery;

/** Counters at build time ({ visits, pokes, feeds, 'like:<slug>' }). Not cached: they are only a first paint. */
export const getCounters = memo(async (): Promise<Record<string, number>> => {
  if (!(await seeded())) return {};
  try {
    const rows = await get<{ key: string; value: number }[]>('counters?select=key,value');
    return Object.fromEntries(rows.map((r) => [r.key, Number(r.value)]));
  } catch { return {}; }
});
