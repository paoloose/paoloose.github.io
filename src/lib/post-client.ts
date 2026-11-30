// Browser helpers for post pages: the like button and, for client-rendered posts, the same
// polish the build applies (src/lib/prose.ts) minus the highlighting, which comes from highlight.js.
import { act, fresh, store, fmtNum } from './live-client';
import { slugify, fmtDay, readingTime } from './format';
import { tags } from './render';
import type { Post } from './supa';

const LIKED = 'paoloose:liked';
const likedSet = (): Set<string> => {
  try { return new Set(JSON.parse(store.get('local', LIKED) || '[]')); } catch { return new Set(); }
};

/** The like button of a `.post[data-slug]`: remembers this browser's likes and shows the shared count. */
export function initLike(post: HTMLElement) {
  const slug = post.dataset.slug!;
  const btn = post.querySelector<HTMLButtonElement>('.like')!;
  const n = btn.querySelector<HTMLElement>('.like__n')!;
  const label = btn.querySelector<HTMLElement>('.like__label')!;
  const set = (pressed: boolean) => {
    btn.setAttribute('aria-pressed', String(pressed));
    label.textContent = pressed ? 'Liked' : 'Like';
  };
  const show = (likes: number) => { n.textContent = likes ? fmtNum(likes) : ''; };
  set(likedSet().has(slug));

  fresh<{ value: number }[]>(`counters?select=value&key=eq.${encodeURIComponent('like:' + slug)}`)
    .then((rows) => { if (rows) show(Number(rows[0]?.value ?? 0)); });

  btn.addEventListener('click', async () => {
    if (btn.getAttribute('aria-pressed') === 'true') return;
    set(true);
    btn.classList.add('is-pop');
    setTimeout(() => btn.classList.remove('is-pop'), 300);
    const r = await act<{ likes: number }>('like', { slug });
    if (r?.likes == null) { set(false); return; }
    show(r.likes);
    const s = likedSet(); s.add(slug);
    store.set('local', LIKED, JSON.stringify([...s]));
  });
}

/** Fill an empty <Post /> frame with a post fetched in the browser: same markup the build prints. */
export function fillPost(post: HTMLElement, p: Post) {
  const $ = <T extends HTMLElement = HTMLElement>(s: string) => post.querySelector<T>(s)!;
  const date = p.published_at ?? p.created_at;
  post.dataset.slug = p.slug;
  $('h1').textContent = p.title;
  const sum = $('.post__summary');
  sum.textContent = p.summary;
  sum.hidden = !p.summary;
  const t = $<HTMLTimeElement>('.post__meta time');
  t.dateTime = date;
  t.textContent = fmtDay(date);
  $('.post__time').textContent = `${readingTime(p.content_html ?? '')} min read`;
  $('.post__meta').insertAdjacentHTML('afterend', tags(p.tags));
  const body = $('.prose');
  body.innerHTML = p.content_html ?? ''; // trusted: written by the admin editor
  enhance(body);
  highlightCode(body);
  initLike(post);
  post.hidden = false;
}

/** Ids on h2/h3, scrollable tables, lazy images. */
export function enhance(root: HTMLElement) {
  const seen = new Map<string, number>();
  for (const h of root.querySelectorAll<HTMLElement>('h2, h3')) {
    if (h.id) continue;
    const base = slugify(h.textContent ?? '');
    const k = seen.get(base) ?? 0;
    seen.set(base, k + 1);
    h.id = k ? `${base}-${k + 1}` : base;
  }
  for (const t of root.querySelectorAll('table')) {
    if (t.parentElement?.classList.contains('prose__table')) continue;
    const wrap = Object.assign(document.createElement('div'), { className: 'prose__table', tabIndex: 0 });
    wrap.setAttribute('role', 'region'); wrap.setAttribute('aria-label', 'Table');
    t.replaceWith(wrap); wrap.append(t);
  }
  for (const img of root.querySelectorAll('img')) { img.loading = 'lazy'; img.decoding = 'async'; }
}

const HLJS = 'https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.9.0/highlight.min.js';
const HLJS_SRI = 'sha384-F/bZzf7p3Joyp5psL90p/p89AZJsndkSoGwRpXcZhleCWhd8SnRuoYo4d0yirjJp';
/** Highlight code blocks with highlight.js from cdnjs; silently skipped if it can't load. */
export function highlightCode(root: HTMLElement) {
  const blocks = root.querySelectorAll<HTMLElement>('pre > code[class*="language-"]');
  if (!blocks.length) return;
  const s = Object.assign(document.createElement('script'), { src: HLJS, async: true, crossOrigin: 'anonymous', integrity: HLJS_SRI });
  s.onload = () => {
    const hljs = (window as unknown as { hljs?: { highlightElement(el: HTMLElement): void; getLanguage(l: string): unknown } }).hljs;
    if (!hljs) return;
    for (const b of blocks) {
      const lang = /language-([\w+#.-]+)/.exec(b.className)?.[1] ?? '';
      if (hljs.getLanguage(lang)) hljs.highlightElement(b);
    }
  };
  document.head.append(s);
}
