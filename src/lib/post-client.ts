// Browser helpers for post pages: the like button and, for client-rendered posts, the same
// polish the build applies (src/lib/prose.ts) minus the highlighting, which comes from highlight.js.
import { act, fresh, store, fmtNum } from './live-client';
import { slugify } from './format';

const LIKED = 'paoloose:liked';
const likedSet = (): Set<string> => {
  try { return new Set(JSON.parse(store.get('local', LIKED) || '[]')); } catch { return new Set(); }
};

export function initLike(btn: HTMLButtonElement) {
  const slug = btn.dataset.slug!;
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

/** Ids on h2/h3, scrollable tables, lazy images, side notes moved beside their paragraph. */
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
  for (const a of root.querySelectorAll(':scope > aside')) {
    const prev = a.previousElementSibling;
    if (prev?.tagName === 'P') prev.before(a);
  }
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
