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
| `gallery` | `id uuid pk`, `url text` (absolute storage URL or site-relative path), `storage_path text null`, `width int`, `height int`, `alt text`, `caption text`, `taken_on text` (free text like "2026" or "March 2026"), `sort int default 0`, `published bool default true`, `created_at` | rows where `published` |
| `guestbook` | `id uuid pk`, `name text`, `website text null`, `message text`, `approved bool default false`, `ip_hash text`, `created_at` | via view `guestbook_public` (id, name, website, message, created_at) where `approved` |
| `counters` | `key text pk`, `value bigint` | all rows. Keys: `visits`, `pokes`, `feeds`, `like:<post slug>` |
| `kv` | `key text pk`, `value jsonb`, `updated_at` | keys `now_playing`, `pet` only |
| `admin_secret` | single row (`id int pk check (id = 1)`), `password_hash text` (pgcrypto bcrypt), `updated_at` | none |
| `admin_sessions` | `token_hash text pk` (sha256 hex of the token), `expires_at`, `created_at` | none |
| `rate_hits` | `bucket text`, `ip_hash text`, `at timestamptz` | none |

`kv.now_playing` = `{ "title": "", "artist": "", "url": "" }` (empty title = nothing playing).
`kv.pet` = `{ "name": "Tortu", "last_fed": "<iso>" }`. Hunger is derived client-side:
hours since `last_fed` → `full` (< 6h), `ok` (< 24h), `hungry` (≥ 24h).

Storage buckets (public read): `gallery` (photos), `media` (blog images and diagrams).

## Edge functions

Both are deployed with `verify_jwt: false` and answer CORS for `https://paoloose.site`,
`http://localhost:*` and `http://127.0.0.1:*`. Body and response are JSON. Errors:
`{ "error": "message" }` with a 4xx/5xx status. IPs are only stored as salted sha256 hashes.

### `public` — `POST {SUPA_URL}/functions/v1/public`

Body `{ "action": ..., ... }`:

| action | body | returns | limits |
|---|---|---|---|
| `hit` | — | `{ visits }` | 1 per ip per 30 min counts; always returns the total |
| `poke` | — | `{ pokes }` | 30 per ip per minute |
| `feed` | — | `{ feeds, pet }` (`pet` = kv.pet) | 1 counted feed per ip per 10 min; otherwise returns current state with `"already": true` |
| `like` | `{ slug }` | `{ likes }` | slug must be a published post; 1 per ip per slug ever |
| `sign` | `{ name, website?, message, hp }` | `{ ok: true, pending: true }` | `hp` is a honeypot and must be empty; name ≤ 40, message ≤ 500, website must be http(s) ≤ 200; 3 per ip per hour; lands unapproved |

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
| `upload` | `{ bucket: "gallery" \| "media", filename, contentType }` | `{ path, signedUrl, token, publicUrl }` — client PUTs the file to `signedUrl` (Storage signed upload URL) |
| `guestbook.list` | — | `{ entries }` all, pending first |
| `guestbook.moderate` | `{ id, approved }` | `{ entry }` |
| `guestbook.delete` | `{ id }` | `{ ok: true }` |
| `kv.set` | `{ key: "now_playing" \| "pet", value }` | `{ key, value }` |

## Pages and features

- `/` homepage: "Right now" is deleted. Sidebar keeps Listening to (kv.now_playing), Local time,
  Notes (microblog, `notes`), Writing (`posts`), Friends (still JSON), Blinkies.
- Footer: slight accent tint. The Blobmoji walking turtle moves from the header line into the
  footer and *is* Tortu, the shared pet: click = poke (shared count), a small feed action =
  feed (shared), its look/lines depend on hunger. A quiet visitor count line lives here too.
- `/guestbook/` page: approved entries + sign form (pending until approved). Linked in the nav.
- `/blog/` list, `/blog/<slug>/` posts (build time), `/blog/post/?s=<slug>` client-rendered
  fallback for posts published after the last build. Like button on posts.
- `/gallery/` from `gallery`.
- `/admin/`: master password → token in `sessionStorage`. Rich editor (Tiptap) for posts and
  notes, gallery manager, guestbook moderation, now playing, password change. `noindex`.

## Post HTML (what the editor emits and the public CSS must style)

`h2 h3 h4 p strong em s code a ul ol li blockquote hr img figure figcaption table thead tbody
tr th td pre>code.language-<lang> aside` plus `figure.diagram` containing a raw inline `<svg>`
(diagrams use `currentColor` and `var(--…)` so they follow the theme). Code is highlighted on
the public page at build/render time with highlight.js class names (`hljs-*`).

`<aside>` is a side note: no classes, inline content only (`strong em s code a` and text), placed
between blocks at the top level. The public blog renders it as a margin note on wide screens and
as an inline aside on narrow ones.
