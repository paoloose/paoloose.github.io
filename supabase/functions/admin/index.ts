// `admin` edge function: master password, sessions and every content write. Contract: docs/LIVE.md.
// Deployed with verify_jwt false; authenticates with its own session tokens (x-admin-token).
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';

const SUPA_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const db = createClient(SUPA_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

const MAX_BODY = 1536 * 1024; // posts.save carries content_html up to ~1 MB
const SESSION_DAYS = 7;

// --- shared http helpers (kept in sync with ../public/index.ts) --------------------

const ALLOW_HEADERS = 'content-type, apikey, x-admin-token, authorization, x-client-info';
const allowedOrigin = (o: string | null) =>
  !!o && (o === 'https://paoloose.site' || /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(o));

function cors(req: Request): Record<string, string> {
  const o = req.headers.get('origin');
  const h: Record<string, string> = { Vary: 'Origin' };
  if (allowedOrigin(o)) {
    h['Access-Control-Allow-Origin'] = o!;
    h['Access-Control-Allow-Methods'] = 'POST, OPTIONS';
    h['Access-Control-Allow-Headers'] = ALLOW_HEADERS;
    h['Access-Control-Max-Age'] = '86400';
  }
  return h;
}

class HttpError extends Error {
  constructor(public status: number, message: string, public extra: Record<string, unknown> = {}) { super(message); }
}

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (s: string) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));

let saltP: Promise<string> | null = null;
const salt = () => (saltP ??= sha256('paoloose-live-ip-salt:v1:' + (Deno.env.get('IP_SALT') || SERVICE_KEY)));

function clientIp(req: Request) {
  const cf = req.headers.get('cf-connecting-ip')?.trim();
  if (cf) return cf;
  const xff = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return xff || 'unknown';
}
const ipHash = async (req: Request) => sha256((await salt()) + clientIp(req));

async function readBody(req: Request, max: number): Promise<Record<string, unknown>> {
  // Always drain the body: answering before it is read leaves the client hanging.
  const buf = await req.arrayBuffer();
  if (buf.byteLength > max) throw new HttpError(413, 'body too large');
  const text = new TextDecoder().decode(buf);
  if (!text) return {};
  let v: unknown;
  try { v = JSON.parse(text); } catch { throw new HttpError(400, 'invalid json'); }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new HttpError(400, 'body must be an object');
  return v as Record<string, unknown>;
}

function serve(handler: (req: Request, body: Record<string, unknown>) => Promise<unknown>, maxBody: number) {
  Deno.serve(async (req) => {
    const h = cors(req);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    const json = (data: unknown, status = 200) =>
      new Response(JSON.stringify(data), { status, headers: { ...h, 'Content-Type': 'application/json' } });
    try {
      if (req.method !== 'POST') throw new HttpError(405, 'use POST');
      return json(await handler(req, await readBody(req, maxBody)));
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message, ...e.extra }, e.status);
      console.error(e);
      return json({ error: 'internal error' }, 500);
    }
  });
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(fn, args);
  if (error) { console.error(fn, error.message); throw new HttpError(500, 'database error'); }
  return data as T;
}

function check<T>(r: { data: T; error: { message: string; code?: string } | null }): T {
  if (r.error) { console.error(r.error.message); throw new HttpError(500, 'database error'); }
  return r.data;
}

function timingSafeEqual(a: string, b: string) {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

// --- validation ------------------------------------------------------------------

const bad = (m: string) => new HttpError(400, m);
const has = (o: Record<string, unknown>, k: string) => Object.prototype.hasOwnProperty.call(o, k) && o[k] !== undefined;

function text(v: unknown, field: string, max: number): string {
  if (v == null) return '';
  if (typeof v !== 'string') throw bad(`${field} must be text`);
  if (v.length > max) throw bad(`${field} is too long (max ${max})`);
  return v;
}
function textOrNull(v: unknown, field: string, max: number): string | null {
  if (v == null || v === '') return null;
  return text(v, field, max);
}
function bool(v: unknown, field: string): boolean {
  if (typeof v !== 'boolean') throw bad(`${field} must be true or false`);
  return v;
}
function int(v: unknown, field: string, min: number, max: number): number {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max) throw bad(`${field} must be a whole number`);
  return n;
}
function isoOrNull(v: unknown, field: string): string | null {
  if (v == null || v === '') return null;
  if (typeof v !== 'string' || v.length > 40 || Number.isNaN(Date.parse(v))) throw bad(`${field} must be a date`);
  return new Date(v).toISOString();
}
function url(v: unknown, field: string, { relative = false, empty = false } = {}): string {
  const s = text(v, field, 2000).trim();
  if (!s) { if (empty) return ''; throw bad(`${field} is required`); }
  if (relative && s.startsWith('/') && !s.startsWith('//')) return s;
  try {
    const u = new URL(s);
    if (u.protocol === 'https:' || u.protocol === 'http:') return s;
  } catch { /* fall through */ }
  throw bad(`${field} must be an http(s) link${relative ? ' or a site path' : ''}`);
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function id(v: unknown, field = 'id'): string {
  if (typeof v !== 'string' || !UUID.test(v)) throw bad(`${field} must be an id`);
  return v.toLowerCase();
}
function obj(v: unknown, field: string): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw bad(`${field} must be an object`);
  return v as Record<string, unknown>;
}

function slugify(s: string) {
  return s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100).replace(/-+$/g, '') || 'post';
}

async function uniqueSlug(base: string, selfId: string | null) {
  const rows = check(await db.from('posts').select('id, slug').like('slug', `${base}%`)) as { id: string; slug: string }[];
  const taken = new Set(rows.filter((r) => r.id !== selfId).map((r) => r.slug));
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
}

// --- sessions --------------------------------------------------------------------

function b64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function session(req: Request) {
  const token = req.headers.get('x-admin-token') ?? '';
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new HttpError(401, 'not logged in');
  const hash = await sha256(token);
  const row = check(await db.from('admin_sessions').select('token_hash, expires_at')
    .eq('token_hash', hash).gt('expires_at', new Date().toISOString()).maybeSingle()) as
    { token_hash: string; expires_at: string } | null;
  if (!row || !timingSafeEqual(row.token_hash, hash)) throw new HttpError(401, 'session expired, log in again');
  return row;
}

async function loginGuard(ip: string) {
  const ok = await rpc<boolean>('rate_hit', { p_bucket: 'login', p_ip_hash: ip, p_max: 5, p_window_seconds: 900, p_record: false });
  if (!ok) throw new HttpError(429, 'too many failed tries, wait 15 minutes');
}

async function verifyPassword(req: Request, password: unknown) {
  if (typeof password !== 'string' || !password || password.length > 200) throw bad('password is required');
  const ip = await ipHash(req);
  await loginGuard(ip);
  if (!(await rpc<boolean>('admin_verify_password', { p_password: password }))) {
    await rpc('rate_record', { p_bucket: 'login', p_ip_hash: ip });
    throw new HttpError(401, 'wrong password');
  }
}

// --- content ---------------------------------------------------------------------

const POST_LIST = 'id, slug, title, summary, cover_url, tags, published, published_at, created_at, updated_at';
const POST_FULL = `${POST_LIST}, content_html`;

async function savePost(p: Record<string, unknown>) {
  const selfId = has(p, 'id') ? id(p.id) : null;
  const cur = selfId
    ? check(await db.from('posts').select('id, slug, title, published, published_at').eq('id', selfId).maybeSingle()) as
      { id: string; slug: string; title: string; published: boolean; published_at: string | null } | null
    : null;
  if (selfId && !cur) throw new HttpError(404, 'no such post');

  const row: Record<string, unknown> = {};
  if (has(p, 'title') || !cur) row.title = text(p.title, 'title', 300).trim();
  if (has(p, 'summary') || !cur) row.summary = text(p.summary, 'summary', 2000);
  if (has(p, 'content_html') || !cur) row.content_html = text(p.content_html, 'content_html', 1_200_000);
  if (has(p, 'cover_url')) row.cover_url = p.cover_url ? url(p.cover_url, 'cover_url', { relative: true }) : null;
  if (has(p, 'tags')) {
    if (!Array.isArray(p.tags) || p.tags.length > 30) throw bad('tags must be a list (max 30)');
    row.tags = [...new Set(p.tags.map((t) => text(t, 'tag', 50).trim()).filter(Boolean))];
  }
  if (has(p, 'published')) row.published = bool(p.published, 'published');
  if (has(p, 'published_at')) row.published_at = isoOrNull(p.published_at, 'published_at');

  const title = (row.title as string | undefined) ?? cur?.title ?? '';
  if (has(p, 'slug') || !cur) {
    const given = text(p.slug, 'slug', 200).trim();
    row.slug = await uniqueSlug(slugify(given || title), selfId);
  }
  const published = (row.published as boolean | undefined) ?? cur?.published ?? false;
  const publishedAt = has(row, 'published_at') ? row.published_at : cur?.published_at ?? null;
  if (published && !publishedAt) row.published_at = new Date().toISOString();

  if (cur && !Object.keys(row).length) throw bad('nothing to save');
  const q = cur ? db.from('posts').update(row).eq('id', cur.id) : db.from('posts').insert(row);
  const r = await q.select(POST_FULL).single();
  if (r.error?.code === '23505') throw new HttpError(409, 'that slug is taken, try again');
  return { post: check(r) };
}

async function saveNote(n: Record<string, unknown>) {
  const selfId = has(n, 'id') ? id(n.id) : null;
  const row: Record<string, unknown> = {};
  if (has(n, 'body_html') || !selfId) {
    row.body_html = text(n.body_html, 'body_html', 10_000).trim();
    if (!row.body_html) throw bad('the note is empty');
  }
  if (has(n, 'created_at')) { const d = isoOrNull(n.created_at, 'created_at'); if (d) row.created_at = d; }
  if (has(n, 'published')) row.published = bool(n.published, 'published');
  if (selfId && !Object.keys(row).length) throw bad('nothing to save');
  const r = selfId
    ? await db.from('notes').update(row).eq('id', selfId).select('*').maybeSingle()
    : await db.from('notes').insert(row).select('*').single();
  const note = check(r);
  if (!note) throw new HttpError(404, 'no such note');
  return { note };
}

async function savePhoto(p: Record<string, unknown>) {
  const selfId = has(p, 'id') ? id(p.id) : null;
  const row: Record<string, unknown> = {};
  if (has(p, 'url') || !selfId) row.url = url(p.url, 'url', { relative: true });
  if (has(p, 'storage_path')) row.storage_path = textOrNull(p.storage_path, 'storage_path', 400);
  if (has(p, 'width')) row.width = int(p.width, 'width', 0, 100_000);
  if (has(p, 'height')) row.height = int(p.height, 'height', 0, 100_000);
  if (has(p, 'alt')) row.alt = text(p.alt, 'alt', 1000);
  if (has(p, 'caption')) row.caption = text(p.caption, 'caption', 500);
  if (has(p, 'taken_on')) row.taken_on = text(p.taken_on, 'taken_on', 60);
  if (has(p, 'sort')) row.sort = int(p.sort, 'sort', -1_000_000, 1_000_000);
  if (has(p, 'published')) row.published = bool(p.published, 'published');
  if (has(p, 'palette')) {
    // a few #rrggbb colors, most common first; the admin uses them to place new photos by color
    if (!Array.isArray(p.palette) || p.palette.length > 8 || !p.palette.every((c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c))) {
      throw bad('palette must be up to 8 #rrggbb colors');
    }
    row.palette = (p.palette as string[]).map((c) => c.toLowerCase());
  }
  if (selfId && !Object.keys(row).length) throw bad('nothing to save');
  const r = selfId
    ? await db.from('gallery').update(row).eq('id', selfId).select('*').maybeSingle()
    : await db.from('gallery').insert(row).select('*').single();
  const photo = check(r);
  if (!photo) throw new HttpError(404, 'no such photo');
  return { photo };
}

// --- uploads ---------------------------------------------------------------------

const BUCKET_TYPES: Record<string, Record<string, string>> = {
  gallery: { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' },
  media: { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif', 'image/svg+xml': 'svg' },
};
// What `upload` produces: <16 hex>/<sanitized name>. Anything else is refused by media.delete.
const UPLOAD_PATH = /^[0-9a-f]{16}\/[a-z0-9][a-z0-9._-]{0,119}$/;

function sanitizeFilename(name: string, ext: string) {
  const base = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/\.[a-z0-9]{1,5}$/, '')
    .replace(/[^a-z0-9._-]+/g, '-').replace(/\.{2,}/g, '.').replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '')
    .slice(0, 100).replace(/[^a-z0-9]+$/, '');
  return `${base || 'file'}.${ext}`;
}

async function upload(b: Record<string, unknown>) {
  const bucket = text(b.bucket, 'bucket', 20);
  const types = BUCKET_TYPES[bucket];
  if (!types) throw bad('bucket must be gallery or media');
  const contentType = text(b.contentType, 'contentType', 100).toLowerCase();
  const ext = types[contentType];
  if (!ext) throw bad(`contentType must be one of ${Object.keys(types).join(', ')}`);
  const filename = text(b.filename, 'filename', 300);
  const path = `${hex(crypto.getRandomValues(new Uint8Array(8)).buffer)}/${sanitizeFilename(filename, ext)}`;
  const { data, error } = await db.storage.from(bucket).createSignedUploadUrl(path);
  if (error || !data) { console.error(error); throw new HttpError(500, 'storage error'); }
  const publicUrl = db.storage.from(bucket).getPublicUrl(path).data.publicUrl;
  return { path, signedUrl: data.signedUrl, token: data.token, publicUrl };
}

async function removeObject(bucket: string, path: string) {
  const { error } = await db.storage.from(bucket).remove([path]);
  if (error) { console.error(error); throw new HttpError(500, 'storage error'); }
}

// --- kv --------------------------------------------------------------------------

function kvValue(key: string, v: unknown) {
  const o = obj(v, 'value');
  if (key === 'now_playing') {
    return {
      title: text(o.title, 'title', 200).trim(),
      artist: text(o.artist, 'artist', 200).trim(),
      url: url(o.url, 'url', { empty: true }),
    };
  }
  if (key === 'pet') {
    const name = text(o.name, 'name', 40).trim() || 'Tortu';
    const lastFed = isoOrNull(o.last_fed, 'last_fed') ?? new Date().toISOString();
    return { name, last_fed: lastFed };
  }
  if (key === 'gallery') return { show_dates: bool(o.show_dates, 'show_dates') };
  throw bad('key must be now_playing, pet or gallery');
}

// --- router ----------------------------------------------------------------------

serve(async (req, b) => {
  const action = b.action;

  if (action === 'login') {
    await verifyPassword(req, b.password);
    const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
    const expires_at = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
    check(await db.from('admin_sessions').insert({ token_hash: await sha256(token), expires_at }));
    await db.from('admin_sessions').delete().lt('expires_at', new Date().toISOString()); // opportunistic purge
    return { token, expires_at };
  }

  const s = await session(req);

  switch (action) {
    case 'me': return { ok: true, expires_at: s.expires_at };
    case 'logout':
      check(await db.from('admin_sessions').delete().eq('token_hash', s.token_hash));
      return { ok: true };
    case 'password': {
      await verifyPassword(req, b.current);
      const next = b.next;
      if (typeof next !== 'string' || next.length < 12) throw bad('the new password needs at least 12 characters');
      if (new TextEncoder().encode(next).length > 72) throw bad('the new password is too long (max 72 bytes)');
      await rpc('admin_set_password', { p_password: next });
      check(await db.from('admin_sessions').delete().neq('token_hash', s.token_hash));
      return { ok: true };
    }

    case 'posts.list':
      return { posts: check(await db.from('posts').select(POST_LIST).order('created_at', { ascending: false })) };
    case 'posts.get': {
      const post = check(await db.from('posts').select(POST_FULL).eq('id', id(b.id)).maybeSingle());
      if (!post) throw new HttpError(404, 'no such post');
      return { post };
    }
    case 'posts.save': return await savePost(obj(b.post, 'post'));
    case 'posts.delete':
      check(await db.from('posts').delete().eq('id', id(b.id)));
      return { ok: true };

    case 'notes.list':
      return { notes: check(await db.from('notes').select('*').order('created_at', { ascending: false })) };
    case 'notes.save': return await saveNote(obj(b.note, 'note'));
    case 'notes.delete':
      check(await db.from('notes').delete().eq('id', id(b.id)));
      return { ok: true };

    case 'gallery.list':
      return { photos: check(await db.from('gallery').select('*').order('sort').order('created_at', { ascending: false })) };
    case 'gallery.save': return await savePhoto(obj(b.photo, 'photo'));
    case 'gallery.delete': {
      const row = check(await db.from('gallery').delete().eq('id', id(b.id)).select('storage_path').maybeSingle()) as
        { storage_path: string | null } | null;
      if (row?.storage_path) await removeObject('gallery', row.storage_path);
      return { ok: true };
    }
    case 'gallery.reorder': {
      if (!Array.isArray(b.ids) || b.ids.length > 2000) throw bad('ids must be a list');
      const ids = b.ids.map((x) => id(x, 'ids[]'));
      if (new Set(ids).size !== ids.length) throw bad('ids must not repeat');
      await rpc('gallery_reorder', { p_ids: ids });
      return { ok: true };
    }

    case 'upload': return await upload(b);
    case 'media.delete': {
      const path = text(b.path, 'path', 200);
      if (path.includes('..') || !UPLOAD_PATH.test(path)) throw bad('path must be one that upload returned');
      await removeObject('media', path);
      return { ok: true };
    }

    case 'guestbook.list':
      return {
        entries: check(await db.from('guestbook').select('id, name, website, message, approved, created_at')
          .order('approved').order('created_at', { ascending: false })),
      };
    case 'guestbook.moderate': {
      const entry = check(await db.from('guestbook').update({ approved: bool(b.approved, 'approved') }).eq('id', id(b.id))
        .select('id, name, website, message, approved, created_at').maybeSingle());
      if (!entry) throw new HttpError(404, 'no such entry');
      return { entry };
    }
    case 'guestbook.delete':
      check(await db.from('guestbook').delete().eq('id', id(b.id)));
      return { ok: true };

    case 'kv.set': {
      const key = text(b.key, 'key', 40);
      const value = kvValue(key, b.value);
      const row = check(await db.from('kv').upsert({ key, value }).select('key, value').single());
      return row;
    }

    default:
      throw bad('unknown action');
  }
}, MAX_BODY);
