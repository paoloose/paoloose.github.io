// Browser side of the live data: refresh what the build rendered, quietly.
// Every helper resolves to null on any failure so callers can just leave the page as it is.
import { rest, fn } from './supa';

export const TZ = 'America/Lima';

// Same rule as the build: an empty kv means the database isn't seeded yet,
// so the static content is better than whatever the tables say.
let kvMemo: Promise<Record<string, any> | null> | undefined;
export function kv(): Promise<Record<string, any> | null> {
  return (kvMemo ??= rest<{ key: string; value: unknown }[]>('kv?select=key,value')
    .then((rows) => (rows.length ? Object.fromEntries(rows.map((r) => [r.key, r.value])) : null))
    .catch(() => null));
}

/** GET a PostgREST path, but only once the database is known to be seeded. */
export async function fresh<T>(path: string): Promise<T | null> {
  if (!(await kv())) return null;
  try { return await rest<T>(path); } catch { return null; }
}

/** Call a public edge function action; null on failure (or before the backend is seeded). */
export async function act<T = Record<string, unknown>>(action: string, body: Record<string, unknown> = {}): Promise<T | null> {
  if (!(await kv())) return null;
  try { return await fn<T>('public', action, body); } catch { return null; }
}

/** Marks a [data-live] block as loading until `p` settles (theme.css shows a skeleton instead of its empty message). */
export function track<T>(root: Element | null, p: Promise<T>): Promise<T> {
  root?.setAttribute('aria-busy', 'true');
  return p.finally(() => { root?.removeAttribute('aria-busy'); root?.setAttribute('data-settled', ''); });
}

export const store = {
  get(area: 'local' | 'session', key: string): string | null {
    try { return (area === 'local' ? localStorage : sessionStorage).getItem(key); } catch { return null; }
  },
  set(area: 'local' | 'session', key: string, value: string) {
    try { (area === 'local' ? localStorage : sessionStorage).setItem(key, value); } catch {}
  },
};

export const fmtNum = (n: number) => n.toLocaleString('en-US');
