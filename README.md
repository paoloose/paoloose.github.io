# paoloose.site

My little home on the web. Built with [Astro](https://astro.build), Node 26 (`.node-version`).

```sh
npm ci && npm run dev     # http://localhost:4321
npm run build             # static site in dist/
```

## Editing content (no code needed)

Everything lives in `data/` as JSON:

| file | what |
| --- | --- |
| `site.json` | name, tagline, short bio, links, nav, pet name |
| `status.json` | mood, "currently", now playing |
| `friends.json` | friends' 88x31 buttons (put images in `public/buttons/`) |
| `neighbors.json` | sites I like |
| `guestbook.json` | set `provider_url` (Atabook, guestbooks.meadow.cafe…) to open signing |
| `updates.json` | site changelog |
| `gallery.json` | photos (files in `public/gallery/`) |
| `gifs.json` | my button, blinkies, decorative gifs (files in `public/gifs/`) |
| `projects.config.json` | how GitHub repos are filtered, pinned, categorized, renamed |

Blog posts are markdown files in `src/content/blog/` with `title` and `date` frontmatter.

## Projects

Fetched from the GitHub API at build time (`GH_TOKEN` optional, avoids rate limits).
If the API fails, `data/repos.cache.json` (refreshed on every successful build) is used.
Curate with `data/projects.config.json`: `exclude`, `pinned`, `categories`, `overrides`, `extra` (repos from other owners).

## Art

`npm run gifs` regenerates the pixel gifs (button, blinkies, turtle) from `scripts/art/make_gifs.py`.
Silkscreen font is OFL (scripts/art/).
