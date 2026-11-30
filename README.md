# paoloose.site

My little home on the web: a static [Astro](https://astro.build) site on GitHub Pages, with live bits
(blog, notes, gallery, guestbook, the footer turtle) in Supabase. Node 26 (`.node-version`).

```sh
npm ci && npm run dev     # http://localhost:4321, edits reload as you save
npm run check             # types
npm run build             # static site in dist/
```

## Where things live

| what | where |
| --- | --- |
| bio, tagline, picture | `src/pages/index.astro` |
| nav, page title, meta | `src/layouts/Layout.astro` |
| GitHub and LinkedIn links | `src/components/SocialLinks.astro` |
| which projects show, pinned order, blurbs, badges | `src/components/Projects.astro` |
| inner page shell (title + lede) | `src/layouts/Page.astro` |
| posts, notes, photos, guestbook, now playing | `/admin/` (Supabase, see `docs/LIVE.md`) |

Content is written in the `.astro` files themselves, so the dev server reloads on every save.

## Live data

Pages are printed at build time from Supabase, then refreshed in the browser, so changes made in
`/admin/` show up without a deploy. Lists go through `src/components/Live.astro`: one query
(`src/lib/sources.ts`) and one renderer (`src/lib/render.ts`) for both the build and the browser.
`data/*.cache.json` are the committed fallbacks the build uses when Supabase or GitHub are down;
builds rewrite them only when something changed. The site redeploys on every push to `main` and once a day.

Contract, tables, edge functions and admin details: `docs/LIVE.md` and `supabase/README.md`.

## Projects

Fetched from the GitHub API at build time (`GH_TOKEN` optional, avoids rate limits), with
`data/repos.cache.json` and `data/languages.cache.json` as fallbacks.
