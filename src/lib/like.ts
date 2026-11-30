// The like button on posts: one like per browser (remembered locally), counted by the `like` action.
import { act, fresh, store, fmtNum } from './live-client';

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
