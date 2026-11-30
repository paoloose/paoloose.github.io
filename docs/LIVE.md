# Live data contract (serif/live)

The site stays a static Astro build on GitHub Pages. Live data comes from Supabase project
`oqfrpwwqyaczawlbmdbj` (https://oqfrpwwqyaczawlbmdbj.supabase.co).

Every agent codes against this file and `src/lib/supa.ts`. If you need to change the contract,
say so in your final report instead of silently diverging.

## Rules

- Public pages read with the **publishable key** (`sb_publishable_…`, safe to commit) through
  PostgREST, protected by RLS (select-only policies). No public insert/update/delete policies at all.
- Every write goes through an **edge function** that uses the service role internally.
- Pages render at **build time** from Supabase (with a committed JSON cache fallback, like
  `src/lib/projects.ts`), then **refresh on the client** so changes show without a redeploy.
  A page must look right with JS off and with Supabase down.
- No dependency on `@supabase/supabase-js` in public pages; use plain `fetch` (helpers in
  `src/lib/supa.ts`). The admin page may use whatever it needs.
- Sentence case, English only, no email anywhere, no "Co-Authored-By" trailers in commits.

## Tables (schema `public`)

| table | columns | public read |
|---|---|---|
| `posts` | `id uuid pk`, `slug text unique`, `title text`, `summary text`, `content_html text` (source of truth, produced by the admin editor), `cover_url text null`, `tags text[] default '{}'`, `published bool default false`, `published_at timestamptz null`, `created_at`, `updated_at` | rows where `published` |
| `notes` | `id uuid pk`, `body_html text` (short, inline formatting + links only), `created_at timestamptz` (editable, used as the note date), `published bool default true` | rows where `published` |
| `gallery` | `id uuid pk`, `url text` (absolute storage URL or site-relative path), `storage_path text null`, `width int`, `height int`, `alt text`, `caption text`, `taken_on text` (free text like "2026" or "March 2026"), `sort int default 0`, `published bool default true`, `palette text[]` (up to 8 `#rrggbb`, most common first), `created_at` | rows where `published` |
| `guestbook` | `id uuid pk`, `name text`, `website text null`, `message text`, `approved bool default false`, `ip_hash text`, `created_at` | via view `guestbook_public` (id, name, website, message, created_at) where `approved` |
| `counters` | `key text pk`, `value bigint` | all rows. Keys: `visits`, `pokes`, `feeds`, `like:<post slug>` |
| `kv` | `key text pk`, `value jsonb`, `updated_at` | keys `now_playing`, `pet`, `gallery` only |
| `admin_secret` | single row (`id int pk check (id = 1)`), `password_hash text` (pgcrypto bcrypt), `updated_at` | none |
| `admin_sessions` | `token_hash text pk` (sha256 hex of the token), `expires_at`, `created_at` | none |
| `rate_hits` | `bucket text`, `ip_hash text`, `at timestamptz` | none |

`kv.gallery` = `{ "show_dates": false }` (dates are hidden unless this is true; off by default).
`kv.now_playing` = `{ "title": "", "artist": "", "url": "" }` (empty title = nothing playing).
`kv.pet` = `{ "name": "Tortu", "last_fed": "<iso>" }`. Hunger is derived client-side:
hours since `last_fed` → `full` (< 6h), `ok` (< 24h), `hungry` (≥ 24h).

Storage buckets (public read): `gallery` (photos), `media` (blog images and diagrams).

## Edge functions

Both are deployed with `verify_jwt: false` and answer CORS for `https://paoloose.site`,
`http://localhost:*` and `http://127.0.0.1:*` (preflight and every response, errors included;
allowed request headers: `content-type, apikey, x-admin-token, authorization, x-client-info`). Body and response are JSON. Errors:
`{ "error": "message" }` with a 4xx/5xx status. IPs are only stored as salted sha256 hashes.

### `public` — `POST {SUPA_URL}/functions/v1/public`

Body `{ "action": ..., ... }`:

| action | body | returns | limits |
|---|---|---|---|
| `hit` | — | `{ visits }` | 1 per ip per 30 min counts; always returns the total |
| `poke` | — | `{ pokes }` | antiflood: 4 per ip per 10 s, 40 per ip per 10 min, 240 per minute for everyone together |
| `feed` | — | `{ feeds, pet }` (`pet` = kv.pet) | 1 counted feed per ip per 10 min; otherwise returns current state with `"already": true` |
| `like` | `{ slug }` | `{ likes }` | slug must be a published post; 1 per ip per slug ever |
| `sign` | `{ name, website?, message, hp }` | `{ ok: true, pending: true }` | `hp` is a honeypot and must be empty; name ≤ 40, message ≤ 500, website must be http(s) ≤ 200; 3 per ip per hour, 20 per hour for everyone together, refused while 40 entries wait for moderation; a repeated message from the same ip is not stored again; lands unapproved |

### `admin` — `POST {SUPA_URL}/functions/v1/admin`

Header `x-admin-token: <token>` on everything except `login`. Body `{ "action": ..., ... }`:

| action | body | returns |
|---|---|---|
| `login` | `{ password }` | `{ token, expires_at }` (7 days). 5 failed tries per ip per 15 min, then 429 |
| `me` | — | `{ ok: true, expires_at }` |
| `logout` | — | `{ ok: true }` |
| `password` | `{ current, next }` (next ≥ 12 chars) | `{ ok: true }`, revokes other sessions |
| `posts.list` | — | `{ posts: Post[] }` all, newest first, without `content_html` |
| `posts.get` | `{ id }` | `{ post }` |
| `posts.save` | `{ post }` (no id = insert). Slug auto-derived from title if empty. Setting `published` true sets `published_at` if null | `{ post }` |
| `posts.delete` | `{ id }` | `{ ok: true }` |
| `notes.list` / `notes.save` / `notes.delete` | same shape (`note`) | `{ notes }` / `{ note }` / `{ ok }` |
| `gallery.list` / `gallery.save` / `gallery.delete` | same shape (`photo`); delete also removes the storage object | `{ photos }` / `{ photo }` / `{ ok }` |
| `gallery.reorder` | `{ ids: string[] }` | `{ ok: true }`. Sets `sort` = index in `ids` for each id, in one statement |
| `upload` | `{ bucket: "gallery" \| "media", filename, contentType }` | `{ path, signedUrl, token, publicUrl }` — see "Uploads" below |
| `media.delete` | `{ path }` (a `path` returned by `upload`, bucket `media`) | `{ ok: true }` |
| `guestbook.list` | — | `{ entries }` all, pending first |
| `guestbook.moderate` | `{ id, approved }` | `{ entry }` |
| `guestbook.delete` | `{ id }` | `{ ok: true }` |
| `kv.set` | `{ key: "now_playing" \| "pet" \| "gallery", value }` | `{ key, value }` |

Behaviour details (as deployed):

- `*.save` with an `id` is a partial update: only the fields present are written; unknown fields
  (`created_at` on posts and photos, `updated_at`, …) are ignored. Without `id` it inserts.
  `posts.save` re-derives the slug from the title when `slug` is sent empty, and makes any slug
  unique by appending `-2`, `-3`, …. A slug change carries the post's `like:<slug>` counter over.
- Lists: `posts.list` and `notes.list` newest `created_at` first; `gallery.list` by `sort`, then
  newest; `guestbook.list` pending first, then newest (`ip_hash` is never returned).
- Validation errors are 400 with a readable message; unknown ids 404; bad or expired token 401;
  rate limits 429; bodies over 16 KB (`public`) or 1.5 MB (`admin`) 413.
- Public: `poke` over its limit answers 429 `{ error, pokes }`; `like` on an already-liked post
  answers 200 `{ likes, already: true }`; a filled honeypot answers `{ ok: true, pending: true }`
  and stores nothing.

### Uploads

1. `upload` picks the final object path: `<16 random hex>/<sanitized filename>` (lowercase ASCII,
   `[a-z0-9._-]`, at most ~100 chars, extension forced to match `contentType`). The client's
   filename only seeds the readable part. Use the returned `path` and `publicUrl`; never rebuild them.
2. The client sends a plain `PUT signedUrl` with the file as the raw body and a `content-type`
   header (no multipart, no other headers). `signedUrl` already carries the upload token in its
   query string; it is valid for 2 hours and for one upload (a second PUT gets 400 "Duplicate").
3. `publicUrl` (`{SUPA_URL}/storage/v1/object/public/<bucket>/<path>`) serves the file right away.
   Store `path` as `gallery.storage_path` for photos (so `gallery.delete` removes the object), and
   call `media.delete { path }` to remove a blog image. Allowed types: jpeg, png, webp, gif, avif,
   plus svg in `media`; 10 MB per file.

## Pages and features

- Every live list (`posts`, `notes`, `gallery`, `guestbook`) is a `<Live source=…>` (src/components/Live.astro):
  printed at build time and refreshed in the browser with the same renderer (src/lib/render.ts) and the
  same query (src/lib/sources.ts). While a refresh runs on an empty list, a skeleton replaces the empty message.
- `/` homepage: profile, GitHub chart, projects (curated in src/components/Projects.astro), turtle run.
  Sidebar: Listening to (kv.now_playing), Local time, Notes (`notes`), Writing (`posts`).
- Footer: a faint gray tint. The Blobmoji walking turtle lives on the footer's top edge and *is*
  Tortu, the shared pet: click = poke (counted, not shown), and the speech bubble carries a small
  "Feed" link, the Easter egg (the feed count shows only after feeding). Its lines and pace depend
  on hunger; a flurry of clicks makes it hide in its shell for a while. The visit count sits in
  the small "Site updated" line.
- `/guestbook/` page: approved entries + sign form (pending until approved). Linked in the nav.
- `/blog/` list, `/blog/<slug>/` posts (build time). A post published after the last build has no page
  yet, so GitHub Pages answers with 404.html, which fetches the post and renders it in place
  (src/pages/404.astro). Like button on posts.
- `/notes/` all notes.
- `/gallery/` from `gallery`. The admin computes each upload's palette in the browser and inserts it
  next to the photo with the closest palette (then `gallery.reorder`), so the gallery stays ordered by color.
  Gallery uploads are always re-encoded (WebP by default, 1800 px), which strips EXIF and GPS.
- `/admin/`: master password → token in `sessionStorage`. Rich editor (Tiptap) for posts and
  notes, gallery manager, guestbook moderation, now playing, password change. `noindex`.

## Post HTML (what the editor emits and the public CSS must style)

`h2 h3 h4 p strong em s code a ul ol li blockquote hr img figure figcaption table thead tbody
tr th td pre>code.language-<lang> aside div.fact` plus `figure.diagram` containing a raw inline `<svg>`
(diagrams use `currentColor` and `var(--…)` so they follow the theme). Code is highlighted on
the public page at build/render time with highlight.js class names (`hljs-*`).

`<aside>` is a side note: no classes, inline content only (`strong em s code a` and text), placed
between blocks at the top level. The public blog renders it as a margin note on wide screens and
as an inline aside on narrow ones.

`<div class="fact">` is a fun fact: same inline-only content as `aside`, between blocks at the top level.
The public page renders it as a small card with the Blobmoji turtle and a "Fun fact" label.
