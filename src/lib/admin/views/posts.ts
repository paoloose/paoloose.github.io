import type { Post } from '../../supa';
import { call, upload } from '../api';
import { prepareImage } from '../image';
import { h, toast, errMsg, fmtDate, fmtDateTime, toLocalInput, fromLocalInput, slugify, confirmDialog, modal, store, debounce, ago } from '../ui';
import type { View } from './types';
import type { PostEditor } from '../editor/post-editor';

const draftKey = (id: string | null) => `admin:draft:post:${id ?? 'new'}`;
interface Draft { at: number; post: Fields }
interface Fields { title: string; slug: string; summary: string; tags: string[]; cover_url: string | null; published: boolean; published_at: string | null; content_html: string }

const loadEditor = () => import('../editor/post-editor');

export function postsList(): View {
  const el = h('section', { class: 'view' });
  const list = h('div', { class: 'rows', 'aria-busy': 'true' }, h('p', { class: 'muted' }, 'Loading posts…'));
  let filter: 'all' | 'draft' | 'published' = 'all';
  let posts: Post[] = [];
  const tabs = h('div', { class: 'seg', role: 'group', 'aria-label': 'Filter' });
  const paint = () => {
    tabs.replaceChildren(...(['all', 'draft', 'published'] as const).map((f) => {
      const n = f === 'all' ? posts.length : posts.filter((p) => (f === 'published') === p.published).length;
      return h('button', { type: 'button', class: 'seg__btn', 'aria-pressed': String(filter === f), onclick: () => { filter = f; paint(); } },
        `${f === 'all' ? 'All' : f === 'draft' ? 'Drafts' : 'Published'} `, h('span', { class: 'count' }, String(n)));
    }));
    const shown = posts.filter((p) => filter === 'all' || (filter === 'published') === p.published);
    list.removeAttribute('aria-busy');
    if (!shown.length) { list.replaceChildren(h('p', { class: 'empty' }, posts.length ? 'Nothing here.' : 'No posts yet. Write the first one.')); return; }
    list.replaceChildren(...shown.map((p) => {
      const local = store.get<Draft>(draftKey(p.id));
      return h('a', { class: 'row', href: `#/posts/${p.id}` },
        h('span', { class: 'row__main' },
          h('span', { class: 'row__title' }, p.title || 'Untitled'),
          h('span', { class: 'row__sub mono' }, `/blog/${p.slug}/`, p.tags?.length ? ` · ${p.tags.join(', ')}` : '')),
        h('span', { class: 'row__meta' },
          local && local.at > Date.parse(p.updated_at) ? h('span', { class: 'chip chip--warn' }, 'Local changes') : null,
          h('span', { class: `chip ${p.published ? 'chip--on' : ''}` }, p.published ? 'Published' : 'Draft'),
          h('time', { class: 'row__date', datetime: p.published_at ?? p.updated_at, title: `Updated ${fmtDateTime(p.updated_at)}` },
            p.published ? fmtDate(p.published_at) : `Edited ${ago(p.updated_at)}`)));
    }));
  };
  el.append(
    h('header', { class: 'vhead' },
      h('h1', { class: 'vhead__title' }, 'Posts'),
      h('div', { class: 'vhead__actions' }, h('a', { class: 'btn btn--primary', href: '#/posts/new' }, 'New post'))),
    tabs, list);
  call<{ posts: Post[] }>('posts.list').then((r) => { posts = r.posts ?? []; paint(); })
    .catch((e) => list.replaceChildren(h('p', { class: 'empty is-err' }, `Could not load posts. ${errMsg(e)}`)));
  // warm the editor chunk while the list is open
  setTimeout(() => { loadEditor().catch(() => {}); }, 400);
  return { el };
}

export function postEdit(idParam: string): View {
  let id: string | null = idParam === 'new' ? null : idParam;
  let ed: PostEditor | null = null;
  let saved = '';
  let saving = false;
  let slugTouched = Boolean(id);
  let server: Post | null = null;

  const el = h('section', { class: 'view view--edit' });
  const status = h('span', { class: 'vhead__status', role: 'status' });
  const saveBtn = h('button', { type: 'button', class: 'btn btn--primary', title: 'Save (Ctrl+S)' }, 'Save');
  const delBtn = h('button', { type: 'button', class: 'btn btn--ghost btn--danger-text', hidden: !id }, 'Delete');
  const previewBtn = h('button', { type: 'button', class: 'btn' }, 'Preview');
  const htmlBtn = h('button', { type: 'button', class: 'btn btn--ghost', title: 'View or paste the post HTML' }, 'HTML');
  const banner = h('div', { class: 'banner', hidden: true, role: 'status' });

  const title = h('textarea', { class: 'title-input', placeholder: 'Title', 'aria-label': 'Title', rows: 1, spellcheck: true });
  const fitTitle = () => { title.style.height = 'auto'; title.style.height = `${title.scrollHeight}px`; };
  title.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ed?.focus(); } });
  new ResizeObserver(fitTitle).observe(title);
  const slug = h('input', { class: 'input mono', placeholder: 'from-the-title', autocomplete: 'off', spellcheck: false });
  const summary = h('textarea', { class: 'input', rows: 3, placeholder: 'One or two sentences for the list and link previews.' });
  const tags = h('input', { class: 'input', placeholder: 'kubernetes, notes', autocomplete: 'off' });
  const cover = h('input', { class: 'input', placeholder: 'https://… (optional)', autocomplete: 'off', type: 'url' });
  const coverImg = h('img', { class: 'cover__img', alt: '', hidden: true });
  const coverFile = h('input', { type: 'file', accept: 'image/*', hidden: true });
  const coverUp = h('button', { type: 'button', class: 'btn btn--small' }, 'Upload');
  const coverDel = h('button', { type: 'button', class: 'btn btn--small btn--ghost' }, 'Remove');
  const published = h('input', { type: 'checkbox', class: 'switch' });
  const pubAt = h('input', { type: 'datetime-local', class: 'input' });
  const info = h('p', { class: 'hint' });
  const edMount = h('div', { class: 'ed-wrap' }, h('p', { class: 'muted ed-loading' }, 'Loading editor…'));

  const field = (label: string, input: HTMLElement, hint?: string) =>
    h('label', { class: 'field' }, h('span', { class: 'field__label' }, label), input, hint ? h('span', { class: 'hint' }, hint) : null);

  el.append(
    h('header', { class: 'vhead vhead--sticky' },
      h('a', { class: 'back', href: '#/posts' }, '← Posts'),
      status,
      h('div', { class: 'vhead__actions' }, delBtn, htmlBtn, previewBtn, saveBtn)),
    banner,
    h('div', { class: 'edit' },
      h('div', { class: 'edit__main' }, title, edMount),
      h('aside', { class: 'edit__side', 'aria-label': 'Post details' },
        h('div', { class: 'field field--row' }, h('span', { class: 'field__label' }, 'Published'),
          h('label', { class: 'switch-wrap' }, published, h('span', { class: 'switch-text' }, 'Visible on the site'))),
        field('Date', pubAt, 'Set when first published if left empty.'),
        field('Slug', slug, 'Lowercase, dashes. Follows the title until you edit it.'),
        field('Summary', summary),
        field('Tags', tags, 'Comma separated.'),
        h('div', { class: 'field' }, h('span', { class: 'field__label' }, 'Cover image'), cover,
          h('div', { class: 'cover' }, coverImg, h('div', { class: 'cover__btns' }, coverUp, coverDel)), coverFile),
        info)),
  );

  const parseTags = (s: string) => [...new Set(s.split(',').map((t) => t.trim()).filter(Boolean))];
  const collect = (): Fields => ({
    title: title.value.trim(), slug: slugify(slug.value) || '', summary: summary.value.trim(), tags: parseTags(tags.value),
    cover_url: cover.value.trim() || null, published: published.checked, published_at: fromLocalInput(pubAt.value),
    content_html: ed ? ed.getHTML() : server?.content_html ?? '',
  });
  const fill = (f: Partial<Fields>) => {
    if (f.title !== undefined) { title.value = f.title; requestAnimationFrame(fitTitle); }
    if (f.slug !== undefined) slug.value = f.slug;
    if (f.summary !== undefined) summary.value = f.summary ?? '';
    if (f.tags !== undefined) tags.value = (f.tags ?? []).join(', ');
    if (f.cover_url !== undefined) cover.value = f.cover_url ?? '';
    if (f.published !== undefined) published.checked = Boolean(f.published);
    if (f.published_at !== undefined) pubAt.value = toLocalInput(f.published_at);
    if (f.content_html !== undefined && ed) ed.setHTML(f.content_html);
    paintCover();
  };
  const paintCover = () => { const u = cover.value.trim(); coverImg.hidden = !u; if (u) coverImg.src = u; coverDel.hidden = !u; };
  const snap = () => JSON.stringify(collect());
  const isDirty = () => Boolean(ed) && snap() !== saved;
  const paintStatus = () => {
    if (saving) { status.textContent = 'Saving…'; return; }
    status.textContent = isDirty() ? 'Unsaved changes' : server ? `Saved ${ago(server.updated_at)}` : 'New post';
    status.classList.toggle('is-dirty', isDirty());
  };
  const autosave = debounce(() => {
    if (isDirty()) store.set(draftKey(id), { at: Date.now(), post: collect() } satisfies Draft);
    else store.del(draftKey(id));
    paintStatus();
  }, 700);
  const changed = () => { paintStatus(); autosave(); };

  title.addEventListener('input', () => { if (/\n/.test(title.value)) title.value = title.value.replace(/\s*\n\s*/g, ' '); fitTitle(); if (!slugTouched) slug.value = slugify(title.value); changed(); });
  slug.addEventListener('input', () => { slugTouched = slug.value.trim() !== ''; changed(); });
  slug.addEventListener('blur', () => { slug.value = slugify(slug.value); if (!slug.value) { slugTouched = false; slug.value = slugify(title.value); } });
  for (const i of [summary, tags, pubAt, published]) i.addEventListener('input', changed);
  published.addEventListener('change', changed);
  cover.addEventListener('input', () => { paintCover(); changed(); });
  coverDel.addEventListener('click', () => { cover.value = ''; paintCover(); changed(); });
  coverUp.addEventListener('click', () => coverFile.click());
  coverFile.addEventListener('change', async () => {
    const f = coverFile.files?.[0];
    coverFile.value = '';
    if (!f) return;
    coverUp.disabled = true; coverUp.textContent = 'Uploading…';
    try { cover.value = await uploadImage(f); paintCover(); changed(); toast('Cover uploaded'); }
    catch (e) { toast(`Upload failed: ${errMsg(e)}`, 'err'); }
    finally { coverUp.disabled = false; coverUp.textContent = 'Upload'; }
  });

  async function uploadImage(f: File) {
    const p = await prepareImage(f, 2400, 'keep');
    const u = await upload('media', p.blob, p.filename);
    return u.publicUrl;
  }

  const paintInfo = () => {
    info.textContent = server ? `Created ${fmtDateTime(server.created_at)} · updated ${fmtDateTime(server.updated_at)}` : '';
    delBtn.hidden = !id;
  };

  async function save() {
    if (saving || !ed) return;
    const f = collect();
    if (!f.title) { toast('Give the post a title first.', 'err'); title.focus(); return; }
    saving = true; saveBtn.disabled = true; paintStatus();
    const wasNew = !id;
    try {
      const { post } = await call<{ post: Post }>('posts.save', { post: id ? { id, ...f } : f });
      server = post; id = post.id;
      if (post.slug !== undefined && post.slug !== f.slug) slug.value = post.slug;
      if (post.published_at !== undefined) pubAt.value = toLocalInput(post.published_at);
      slugTouched = true;
      saved = snap();
      store.del(draftKey(wasNew ? null : id));
      store.del(draftKey(id));
      if (wasNew) { history.replaceState(null, '', `#/posts/${id}`); dispatchEvent(new Event('admin:rehash')); }
      paintInfo();
      banner.hidden = true;
      toast(post.published ? 'Saved. It’s live after the next refresh of the site.' : 'Draft saved');
    } catch (e) {
      toast(`Could not save. ${errMsg(e)}`, 'err');
    } finally { saving = false; saveBtn.disabled = false; paintStatus(); }
  }

  saveBtn.addEventListener('click', save);
  delBtn.addEventListener('click', async () => {
    if (!id) return;
    if (!(await confirmDialog('Delete this post?', `“${title.value || 'Untitled'}” will be gone for good, including from the site.`))) return;
    try {
      await call('posts.delete', { id });
      store.del(draftKey(id));
      saved = snap();
      toast('Post deleted');
      location.hash = '#/posts';
    } catch (e) { toast(`Could not delete. ${errMsg(e)}`, 'err'); }
  });
  previewBtn.addEventListener('click', () => preview(collect()));
  htmlBtn.addEventListener('click', async () => {
    if (!ed) return;
    const ta = h('textarea', { class: 'input input--code', rows: 18, spellcheck: false, 'aria-label': 'Post HTML' });
    ta.value = ed.getHTML();
    const v = await modal({
      title: 'Post HTML', wide: true,
      body: [ta, h('p', { class: 'hint' }, 'This is exactly what gets saved. Paste HTML here to replace the body.')],
      buttons: [{ label: 'Close', value: '' }, { label: 'Replace body', value: 'ok', kind: 'primary' }],
    });
    if (v === 'ok') { ed.setHTML(ta.value); changed(); }
  });

  const offerDraft = (d: Draft) => {
    banner.hidden = false;
    banner.replaceChildren(
      h('span', {}, `There’s a local draft from ${ago(d.at)} with changes that were never saved.`),
      h('span', { class: 'banner__btns' },
        h('button', { type: 'button', class: 'btn btn--small btn--primary', onclick: () => { fill(d.post); slugTouched = true; banner.hidden = true; changed(); toast('Local draft restored'); } }, 'Restore'),
        h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => { store.del(draftKey(id)); banner.hidden = true; } }, 'Discard')));
  };

  (async () => {
    try {
      const [mod, got] = await Promise.all([
        loadEditor(),
        id ? call<{ post: Post }>('posts.get', { id }) : Promise.resolve(null),
      ]);
      server = got?.post ?? null;
      edMount.replaceChildren();
      ed = mod.createPostEditor(edMount, { onChange: changed, uploadImage });
      if (server) fill({ ...server, tags: server.tags ?? [] });
      else fill({ title: '', slug: '', summary: '', tags: [], cover_url: null, published: false, published_at: null, content_html: '' });
      saved = snap();
      paintInfo(); paintStatus();
      const d = store.get<Draft>(draftKey(id));
      if (d && JSON.stringify(d.post) !== saved && (!server || d.at > Date.parse(server.updated_at))) offerDraft(d);
      else if (d) store.del(draftKey(id));
      (server ? ed : null)?.focus() ?? title.focus();
    } catch (e) {
      edMount.replaceChildren(h('p', { class: 'empty is-err' }, `Could not open the post. ${errMsg(e)}`));
    }
  })();

  const tick = setInterval(paintStatus, 30_000);
  return {
    el, save, dirty: isDirty,
    destroy: () => { clearInterval(tick); autosave.flush(); ed?.destroy(); },
  };
}

/** Render the post roughly like the public page, with highlighted code. */
async function preview(f: Fields) {
  const { highlight } = await import('../editor/hl');
  const body = h('div', { class: 'prose pv__body' });
  body.innerHTML = f.content_html;
  for (const code of body.querySelectorAll('pre > code')) {
    const lang = [...code.classList].find((c) => c.startsWith('language-'))?.slice(9) ?? '';
    code.innerHTML = highlight(code.textContent ?? '', lang);
    code.classList.add('hljs');
  }
  const date = f.published_at ? fmtDate(f.published_at) : f.published ? 'Today' : 'Draft';
  await modal({
    title: 'Preview', wide: true,
    body: h('article', { class: 'pv' },
      h('p', { class: 'pv__meta mono' }, date, f.tags.length ? ` · ${f.tags.join(' · ')}` : ''),
      h('h1', { class: 'pv__title' }, f.title || 'Untitled'),
      f.summary ? h('p', { class: 'pv__sum' }, f.summary) : null,
      f.cover_url ? h('img', { class: 'pv__cover', src: f.cover_url, alt: '' }) : null,
      body),
    buttons: [{ label: 'Close', value: 'close', kind: 'primary' }],
  });
}
