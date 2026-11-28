// Admin session + calls to the `admin` edge function (docs/LIVE.md).
import { fn, SUPA_KEY } from '../supa';

const KEY = 'admin:session';
export interface Session { token: string; expires_at: string }

const store = {
  get(): Session | null {
    try { const s = JSON.parse(sessionStorage.getItem(KEY) ?? 'null'); return s?.token ? s : null; } catch { return null; }
  },
  set(s: Session | null) {
    try { s ? sessionStorage.setItem(KEY, JSON.stringify(s)) : sessionStorage.removeItem(KEY); } catch { /* private mode */ }
  },
};

export function session(): Session | null {
  const s = store.get();
  if (s && Date.parse(s.expires_at) <= Date.now()) { store.set(null); return null; }
  return s;
}

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

/** Called when the server says the token is no longer valid. */
let unauthorized: (msg: string) => void = () => {};
export const onUnauthorized = (f: (msg: string) => void) => { unauthorized = f; };

function explain(e: unknown): ApiError {
  const status = (e as { status?: number }).status ?? 0;
  const msg = (e as Error).message ?? String(e);
  if (status === 429) return new ApiError('Too many attempts. Wait a few minutes and try again.', 429);
  if (status === 404 && /not found/i.test(msg) && /function/i.test(msg)) return new ApiError('The admin function is not deployed yet.', 404);
  if (!status) return new ApiError('Could not reach the server. Check your connection.', 0);
  return new ApiError(msg || `Request failed (${status})`, status);
}

export async function call<T = Record<string, unknown>>(action: string, body: Record<string, unknown> = {}): Promise<T> {
  const s = session();
  if (!s) { unauthorized('Your session ended. Log in again.'); throw new ApiError('Not logged in', 401); }
  try {
    return await fn<T>('admin', action, body, s.token);
  } catch (e) {
    const err = explain(e);
    if (err.status === 401) { store.set(null); unauthorized('Your session ended. Log in again.'); }
    throw err;
  }
}

export async function login(password: string): Promise<Session> {
  try {
    const r = await fn<Session>('admin', 'login', { password });
    store.set(r);
    return r;
  } catch (e) {
    const err = explain(e);
    if (err.status === 401 || err.status === 403) throw new ApiError('That password is not right.', err.status);
    throw err;
  }
}

export async function me(): Promise<boolean> {
  const s = session();
  if (!s) return false;
  try {
    const r = await fn<{ ok: boolean; expires_at: string }>('admin', 'me', {}, s.token);
    store.set({ token: s.token, expires_at: r.expires_at ?? s.expires_at });
    return true;
  } catch (e) {
    const err = explain(e);
    if (err.status === 401) { store.set(null); return false; }
    throw err;
  }
}

export async function logout() {
  const s = session();
  store.set(null);
  if (s) await fn('admin', 'logout', {}, s.token).catch(() => {});
}

interface Upload { path: string; signedUrl: string; token: string; publicUrl: string }

/** Ask for a signed upload URL, PUT the file there, return where it lives. */
export async function upload(bucket: 'gallery' | 'media', file: Blob, filename: string): Promise<Upload> {
  const type = file.type || 'application/octet-stream';
  const u = await call<Upload>('upload', { bucket, filename, contentType: type });
  const res = await fetch(u.signedUrl, {
    method: 'PUT',
    headers: { 'content-type': type, 'cache-control': 'max-age=31536000', apikey: SUPA_KEY },
    body: file,
  });
  if (!res.ok) throw new ApiError(`Upload failed (${res.status}): ${(await res.text().catch(() => '')).slice(0, 160)}`, res.status);
  return u;
}
