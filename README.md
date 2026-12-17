# paoloose.site

My little home on the web: a static [Astro](https://astro.build) site on GitHub Pages, with live bits
(blog, notes, gallery, guestbook, the footer turtle) in Supabase. Node 26 (`.node-version`).

```sh
npm ci && npm run dev     # http://localhost:4321, edits reload as you save
npm run check             # types
npm run new "Post title"  # a new blog post (a draft), open it in the dev server and write
npm run build             # static site in dist/
```

## Where things live

| what | where |
| --- | --- |
| bio, tagline, picture | `src/pages/index.astro` |
| nav, page title, meta | `src/layouts/Layout.astro` |
| GitHub and LinkedIn links | `src/components/SocialLinks.astro` |
| which projects show, pinned order, blurbs, badges, icons | `src/components/Projects.astro` (icons in `public/projects/`) |
| inner page shell (title + lede) | `src/layouts/Page.astro` |
| blog posts | `src/content/blog/<slug>/index.mdx` |
| notes, photos, guestbook, now playing | `/admin/` (Supabase, see `docs/LIVE.md`) |

Content is written in the `.astro` and `.mdx` files themselves, so the dev server reloads on every save.

## Writing a post

`npm run new "Title"` creates `src/content/blog/<slug>/index.mdx` as a draft (drafts only show in
`npm run dev`). Write Markdown; keep images and diagrams in the same folder (`![alt](./photo.png)` is resized to WebP at build time). Besides plain Markdown:

```mdx
import graph from './graph.svg?raw';

<Fact>
  A fun fact, in a card with the turtle.
</Fact>

<Diagram svg={graph}>
  The caption. The SVG is inlined, so `currentColor` follows the theme.
</Diagram>

<aside>A side note, in the margin on wide screens.</aside>
```

Remove `draft: true` and push to publish. Each post gets a social preview card at `/og/<slug>.png` (src/lib/og.ts). Likes are counted per slug, so don't rename a published post's folder.

## Live data

Notes, photos and the guestbook are printed at build time from Supabase, then refreshed in the
browser, so changes made in `/admin/` show up without a deploy. Lists go through `src/components/Live.astro`: one query
(`src/lib/sources.ts`) and one renderer (`src/lib/render.ts`) for both the build and the browser.
`data/*.cache.json` are the committed fallbacks the build uses when Supabase or GitHub are down;
builds rewrite them only when something changed. The site redeploys on every push to `main` and once a day.

Contract, tables, edge functions and admin details: `docs/LIVE.md` and `supabase/README.md`.

## Projects

Fetched from the GitHub API at build time (`GH_TOKEN` optional, avoids rate limits), with
`data/repos.cache.json` and `data/languages.cache.json` as fallbacks.

See the [crayon icon guide](docs/PROJECT-ICONS.md) for visual references, a reusable image prompt and export instructions.
