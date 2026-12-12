// One renderer per live list, shared by the build (set:html) and the browser (innerHTML) so a refreshed
// list is exactly what the build would have printed. Styles: src/styles/live.css.
// Text is escaped; note bodies are trusted HTML written in /admin.
import type { Source, Sources } from './sources';
import { esc, fmtDay, fmtShort } from './format';

/** http(s) links only; anything else (javascript:, typos) is dropped. */
export const safeUrl = (u: string | null | undefined) => {
  try { return u && /^https?:$/.test(new URL(u).protocol) ? u : null; } catch { return null; }
};

const time = (iso: string, fmt: (iso: string) => string) => `<time class="meta" datetime="${esc(iso)}">${fmt(iso)}</time>`;

type Renderer<S extends Source> = (row: Sources[S], i: number, compact: boolean) => string;

export const RENDER: { [S in Source]: Renderer<S> } = {
  notes: (n, _, compact) =>
    `<li class="note">${time(n.created_at, compact ? fmtShort : fmtDay)}<div class="note__body">${n.body_html}</div></li>`,

  gallery: (p, i) => {
    // the caption lives on the figure as data: the grid only shows the date, /gallery's lightbox reads it
    const date = p.taken_on ? `<span class="meta photo__date">${esc(p.taken_on)}</span>` : '';
    return `<li class="photo" style="--r: ${p.width / p.height}"><figure${p.caption ? ` data-cap="${esc(p.caption)}"` : ''}>`
      + `<a href="${esc(p.url)}"><img src="${esc(p.url)}" width="${p.width}" height="${p.height}" alt="${esc(p.alt)}" title="${esc(p.alt)}" loading="${i < 4 ? 'eager' : 'lazy'}" decoding="async"></a>`
      + (date ? `<figcaption>${date}</figcaption>` : '')
      + `</figure></li>`;
  },

  guestbook: (e) => {
    const url = safeUrl(e.website);
    const name = url ? `<a href="${esc(url)}" rel="nofollow ugc noopener">${esc(e.name)}</a>` : `<span>${esc(e.name)}</span>`;
    return `<li class="entry"><p class="entry__msg">${esc(e.message)}</p><p class="entry__who">${name} ${time(e.created_at, fmtDay)}</p></li>`;
  },
};

export const renderAll = <S extends Source>(s: S, rows: Sources[S][], compact = false) =>
  rows.map((r, i) => RENDER[s](r, i, compact)).join('');
