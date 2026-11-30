// `public` edge function: anonymous, rate-limited writes. Contract: docs/LIVE.md.
// Deployed with verify_jwt false. Uses the injected service role key; every table write
// goes through the security definer helpers in supabase/migrations.
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';

const SUPA_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const db = createClient(SUPA_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

const MAX_BODY = 16 * 1024;

// --- shared http helpers (kept in sync with ../admin/index.ts) --------------------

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

// Salt: an explicit IP_SALT secret if one is set, else derived from the service role key
// (never stored anywhere). Rotating either changes every hash (like history resets).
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

const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : null);

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(fn, args);
  if (error) { console.error(fn, error); throw new HttpError(500, 'database error'); }
  return data as T;
}

// --- actions ------------------------------------------------------------------------

type Bump = { value: number; counted: boolean }[];
const bump = async (key: string, bucket: string, ip: string, max: number, windowSeconds: number | null) =>
  (await rpc<Bump>('counter_bump', {
    p_key: key, p_bucket: bucket, p_ip_hash: ip, p_max: max, p_window_seconds: windowSeconds,
  }))[0]!;

const rateHit = (bucket: string, ip: string, max: number, windowSeconds: number) =>
  rpc<boolean>('rate_hit', { p_bucket: bucket, p_ip_hash: ip, p_max: max, p_window_seconds: windowSeconds, p_record: true });

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

// Posts are static files in the site's repo (src/content/blog), so a post exists when the site serves it.
const SITE = 'https://paoloose.site';
const seenPosts = new Map<string, number>(); // slug -> when it last answered 200
async function postExists(slug: string) {
  const at = seenPosts.get(slug);
  if (at && Date.now() - at < 36e5) return true;
  const res = await fetch(`${SITE}/blog/${slug}/`, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(5000) })
    .catch(() => { throw new HttpError(503, 'could not reach the site, try again later'); });
  if (res.status !== 200) return false;
  seenPosts.set(slug, Date.now());
  return true;
}

function validWebsite(s: string) {
  if (s.length > 200) return false;
  try { const u = new URL(s); return (u.protocol === 'http:' || u.protocol === 'https:') && !!u.hostname; }
  catch { return false; }
}

serve(async (req, body) => {
  const action = body.action;
  switch (action) {
    case 'hit': {
      const r = await bump('visits', 'hit', await ipHash(req), 1, 30 * 60);
      return { visits: Number(r.value) };
    }
    case 'poke': {
      // antiflood: a burst limit per visitor, a longer per-visitor budget, and a ceiling for everyone together
      const ip = await ipHash(req);
      const slow = async () => {
        const { data } = await db.from('counters').select('value').eq('key', 'pokes').maybeSingle();
        return new HttpError(429, 'too many pokes, slow down', { pokes: Number(data?.value ?? 0) });
      };
      if (!(await rateHit('poke:burst', ip, 4, 10))) throw await slow();
      if (!(await rateHit('poke:all', '*', 240, 60))) throw await slow();
      const r = await bump('pokes', 'poke', ip, 40, 10 * 60);
      if (!r.counted) throw new HttpError(429, 'too many pokes, slow down', { pokes: Number(r.value) });
      return { pokes: Number(r.value) };
    }
    case 'feed': {
      const r = await rpc<{ feeds: number; pet: unknown; already: boolean }>('pet_feed', { p_ip_hash: await ipHash(req) });
      const out: Record<string, unknown> = { feeds: Number(r.feeds), pet: r.pet };
      if (r.already) out.already = true;
      return out;
    }
    case 'like': {
      const slug = str(body.slug);
      if (!slug || slug.length > 120 || !SLUG.test(slug)) throw new HttpError(400, 'invalid slug');
      if (!(await postExists(slug))) throw new HttpError(404, 'no such post');
      const r = await bump(`like:${slug}`, `like:${slug}`, await ipHash(req), 1, null);
      return r.counted ? { likes: Number(r.value) } : { likes: Number(r.value), already: true };
    }
    case 'sign': {
      const name = str(body.name)?.trim() ?? null;
      const message = str(body.message)?.trim() ?? null;
      const website = str(body.website)?.trim() ?? null;
      const hp = str(body.hp);
      if (hp === null || hp !== '') return { ok: true, pending: true }; // honeypot: pretend it worked
      if (name === null || !name || name.length > 40) throw new HttpError(400, 'name is required (up to 40 characters)');
      if (message === null || !message || message.length > 500) throw new HttpError(400, 'message is required (up to 500 characters)');
      if (website === null || (website && !validWebsite(website))) throw new HttpError(400, 'website must be an http(s) link up to 200 characters');
      const ip = await ipHash(req);
      if (!(await rateHit('sign', ip, 3, 3600))) {
        throw new HttpError(429, 'you signed a few times already, try again in an hour');
      }
      // antiflood across visitors: a global hourly ceiling and a cap on the moderation queue
      const { count, error: qErr } = await db.from('guestbook').select('id', { count: 'exact', head: true }).eq('approved', false);
      if (qErr) throw new HttpError(500, 'database error');
      if ((count ?? 0) >= 40 || !(await rateHit('sign:all', '*', 20, 3600))) {
        throw new HttpError(429, 'the guestbook is getting a lot of messages right now, try again later');
      }
      // the same message twice from one visitor is stored once
      const { data: dup } = await db.from('guestbook').select('id').eq('ip_hash', ip).eq('message', message).limit(1);
      if (dup?.length) return { ok: true, pending: true };
      const { error } = await db.from('guestbook').insert({ name, message, website: website || null, approved: false, ip_hash: ip });
      if (error) { console.error(error); throw new HttpError(500, 'database error'); }
      return { ok: true, pending: true };
    }
    default:
      throw new HttpError(400, 'unknown action');
  }
}, MAX_BODY);
