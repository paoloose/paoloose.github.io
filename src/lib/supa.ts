// Tiny, dependency-free Supabase helpers shared by build time (Node) and the browser.
// Contract: docs/LIVE.md. The publishable key is public by design; RLS keeps tables read-only.

export const SUPA_URL = 'https://oqfrpwwqyaczawlbmdbj.supabase.co';
export const SUPA_KEY = 'sb_publishable_rXaONL0gDErPMHFxClc8Og_ObWaWw0D';

export interface Post {
  id: string; slug: string; title: string; summary: string; content_html?: string;
  cover_url: string | null; tags: string[]; published: boolean;
  published_at: string | null; created_at: string; updated_at: string;
}
export interface Note { id: string; body_html: string; created_at: string; published: boolean }
export interface Photo {
  id: string; url: string; storage_path: string | null; width: number; height: number;
  alt: string; caption: string; taken_on: string; sort: number; published: boolean; created_at: string;
  palette?: string[]; // #rrggbb, most common first
}
export interface GallerySettings { show_dates: boolean }
export interface GuestEntry { id: string; name: string; website: string | null; message: string; created_at: string }
export interface NowPlaying { title: string; artist: string; url: string }
export interface Pet { name: string; last_fed: string }

/** GET a PostgREST path, e.g. rest('posts?select=slug,title&published=eq.true'). */
export async function rest<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${SUPA_URL}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: SUPA_KEY, Accept: 'application/json', ...(init?.headers ?? {}) },
  });
  if (!res.ok) throw new Error(`supabase ${res.status}: ${await res.text()}`);
  return res.json() as Promise<T>;
}

/** Call an edge function action. */
export async function fn<T = Record<string, unknown>>(
  name: 'public' | 'admin', action: string, body: Record<string, unknown> = {}, token?: string,
): Promise<T> {
  const res = await fetch(`${SUPA_URL}/functions/v1/${name}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json', apikey: SUPA_KEY,
      ...(token ? { 'x-admin-token': token } : {}),
    },
    body: JSON.stringify({ action, ...body }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error((data as { error?: string }).error ?? `HTTP ${res.status}`), { status: res.status });
  return data as T;
}

export const publicUrl = (bucket: string, path: string) => `${SUPA_URL}/storage/v1/object/public/${bucket}/${path}`;

export const hunger = (pet: Pet, now = Date.now()): 'full' | 'ok' | 'hungry' => {
  const h = (now - Date.parse(pet.last_fed)) / 36e5;
  return h < 6 ? 'full' : h < 24 ? 'ok' : 'hungry';
};
