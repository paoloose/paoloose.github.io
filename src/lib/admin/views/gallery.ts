import type { Photo } from '../../supa';
import { call, upload } from '../api';
import { prepareImage, isImage, type Format } from '../image';
import { h, toast, errMsg, confirmDialog, store, debounce } from '../ui';
import type { View } from './types';

const OPTS = 'admin:gallery:opts';
interface Opts { downscale: boolean; format: Format; publish: boolean }

export function galleryView(): View {
  const el = h('section', { class: 'view' });
  let photos: Photo[] = [];
  const opts: Opts = { downscale: true, format: 'image/jpeg', publish: false, ...store.get<Opts>(OPTS) };
  const pending = new Map<string, ReturnType<typeof debounce>>();
  let inflight = 0;

  const file = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
  const pick = h('button', { type: 'button', class: 'btn btn--primary' }, 'Add photos');
  const down = h('input', { type: 'checkbox', checked: opts.downscale });
  const fmt = h('select', { class: 'input input--inline', 'aria-label': 'Format' },
    new Option('JPEG', 'image/jpeg'), new Option('WebP', 'image/webp'), new Option('Keep original', 'keep'));
  fmt.value = opts.format;
  const pub = h('input', { type: 'checkbox', checked: opts.publish });
  const progress = h('ul', { class: 'uploads', 'aria-live': 'polite' });
  const grid = h('div', { class: 'grid', 'aria-busy': 'true' }, h('p', { class: 'muted' }, 'Loading photos…'));
  const drop = h('div', { class: 'drop' },
    h('div', { class: 'drop__row' }, pick, h('span', { class: 'muted' }, 'or drop images here')),
    h('div', { class: 'drop__opts' },
      h('label', { class: 'check' }, down, ' Downscale to 2400 px'),
      h('label', { class: 'check' }, 'Format ', fmt),
      h('label', { class: 'check' }, pub, ' Publish right away')),
    progress, file);

  el.append(h('header', { class: 'vhead' }, h('h1', { class: 'vhead__title' }, 'Gallery'), h('p', { class: 'vhead__note muted' }, 'Drag to reorder, or use the arrows.')), drop, grid);

  const saveOpts = () => { opts.downscale = down.checked; opts.format = fmt.value as Format; opts.publish = pub.checked; store.set(OPTS, opts); };
  for (const i of [down, fmt, pub]) i.addEventListener('change', saveOpts);
  pick.addEventListener('click', () => file.click());
  file.addEventListener('change', () => { addFiles([...(file.files ?? [])]); file.value = ''; });
  drop.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); drop.classList.add('is-over'); } });
  drop.addEventListener('dragleave', () => drop.classList.remove('is-over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('is-over'); addFiles([...(e.dataTransfer?.files ?? [])]); });

  async function addFiles(files: File[]) {
    const imgs = files.filter(isImage);
    if (!imgs.length) return;
    let sort = Math.max(0, ...photos.map((p) => p.sort)) + 10;
    for (const f of imgs) {
      const li = h('li', {}, `${f.name}: preparing…`);
      progress.append(li);
      try {
        const p = await prepareImage(f, opts.downscale ? 2400 : 0, opts.format);
        li.textContent = `${f.name}: uploading ${(p.blob.size / 1024 / 1024).toFixed(1)} MB…`;
        const u = await upload('gallery', p.blob, p.filename);
        const year = String(new Date(f.lastModified || Date.now()).getFullYear());
        const r = await call<{ photo: Photo }>('gallery.save', {
          photo: { url: u.publicUrl, storage_path: u.path, width: p.width, height: p.height, alt: '', caption: '', taken_on: year, sort, published: opts.publish },
        });
        sort += 10;
        photos.push(r.photo);
        li.remove();
        paint();
      } catch (e) {
        li.textContent = `${f.name}: failed. ${errMsg(e)}`;
        li.className = 'is-err';
        setTimeout(() => li.remove(), 9000);
      }
    }
    toast(imgs.length > 1 ? 'Photos added. Add alt text before publishing.' : 'Photo added. Add alt text before publishing.');
  }

  const persist = (p: Photo, card?: HTMLElement) => {
    let d = pending.get(p.id);
    if (!d) {
      d = debounce(async () => {
        inflight++;
        card?.classList.add('is-saving');
        try {
          const r = await call<{ photo: Photo }>('gallery.save', { photo: p });
          Object.assign(p, r.photo);
          card?.classList.remove('is-saving');
          card?.classList.add('is-saved');
          setTimeout(() => card?.classList.remove('is-saved'), 1200);
        } catch (e) { toast(`Could not save the photo. ${errMsg(e)}`, 'err'); }
        finally { inflight--; pending.delete(p.id); }
      }, 600);
      pending.set(p.id, d);
    }
    d();
  };

  const reorder = (from: number, to: number) => {
    if (to < 0 || to >= photos.length || from === to) return;
    const [p] = photos.splice(from, 1);
    photos.splice(to, 0, p!);
    // renumber, then save only the rows whose sort changed
    photos.forEach((x, i) => { const s = (i + 1) * 10; if (x.sort !== s) { x.sort = s; persist(x); } });
    paint();
    (grid.children[to]?.querySelector(`[data-dir="${from < to ? 'next' : 'prev'}"]`) as HTMLElement | null)?.focus();
  };

  let dragFrom = -1;
  const card = (p: Photo, i: number) => {
    const c = h('article', { class: `ph${p.published ? '' : ' is-hidden'}`, dataset: { i: String(i) } });
    // only the photo is a drag handle, so text in the fields stays selectable
    c.addEventListener('pointerdown', (e) => { c.draggable = Boolean((e.target as HTMLElement).closest('.ph__img')); });
    const input = (label: string, key: 'alt' | 'caption' | 'taken_on', ph: string) => {
      const inp = h('input', { class: 'input input--small', value: p[key] ?? '', placeholder: ph, 'aria-label': label });
      inp.addEventListener('input', () => { p[key] = inp.value; if (key === 'alt') c.classList.toggle('no-alt', !inp.value.trim()); persist(p, c); });
      return h('label', { class: 'field field--tight' }, h('span', { class: 'field__label' }, label), inp);
    };
    const pubBox = h('input', { type: 'checkbox', class: 'switch', checked: p.published });
    pubBox.addEventListener('change', () => {
      if (pubBox.checked && !p.alt.trim()) toast('This photo has no alt text yet.', 'info');
      p.published = pubBox.checked; c.classList.toggle('is-hidden', !p.published); persist(p, c);
    });
    const del = h('button', { type: 'button', class: 'btn btn--small btn--ghost btn--danger-text' }, 'Delete');
    del.addEventListener('click', async () => {
      if (!(await confirmDialog('Delete this photo?', 'The file is removed from storage too.'))) return;
      try { await call('gallery.delete', { id: p.id }); photos = photos.filter((x) => x.id !== p.id); paint(); toast('Photo deleted'); }
      catch (e) { toast(`Could not delete. ${errMsg(e)}`, 'err'); }
    });
    c.classList.toggle('no-alt', !p.alt?.trim());
    c.append(
      h('div', { class: 'ph__img' }, h('img', { src: p.url, alt: p.alt, loading: 'lazy', width: p.width, height: p.height }),
        h('span', { class: 'ph__dims mono' }, `${p.width}×${p.height}`)),
      h('div', { class: 'ph__body' },
        input('Alt text', 'alt', 'What’s in the photo'),
        input('Caption', 'caption', 'Optional'),
        input('Taken', 'taken_on', '2026, or March 2026'),
        h('div', { class: 'ph__foot' },
          h('label', { class: 'switch-wrap' }, pubBox, h('span', { class: 'switch-text' }, 'Published')),
          h('span', { class: 'grow' }),
          h('button', { type: 'button', class: 'btn btn--icon', 'aria-label': 'Move earlier', title: 'Move earlier', dataset: { dir: 'prev' }, disabled: i === 0, onclick: () => reorder(i, i - 1) }, '←'),
          h('button', { type: 'button', class: 'btn btn--icon', 'aria-label': 'Move later', title: 'Move later', dataset: { dir: 'next' }, disabled: i === photos.length - 1, onclick: () => reorder(i, i + 1) }, '→'),
          del)),
    );
    c.addEventListener('dragstart', (e) => {
      dragFrom = i; c.classList.add('is-dragging'); e.dataTransfer!.effectAllowed = 'move'; e.dataTransfer!.setData('text/plain', String(i));
    });
    c.addEventListener('dragend', () => { c.classList.remove('is-dragging'); c.draggable = false; dragFrom = -1; });
    c.addEventListener('dragover', (e) => { if (dragFrom > -1) { e.preventDefault(); c.classList.add('is-target'); } });
    c.addEventListener('dragleave', () => c.classList.remove('is-target'));
    c.addEventListener('drop', (e) => { if (dragFrom > -1) { e.preventDefault(); e.stopPropagation(); c.classList.remove('is-target'); reorder(dragFrom, i); } });
    return c;
  };

  const paint = () => {
    grid.removeAttribute('aria-busy');
    if (!photos.length) { grid.replaceChildren(h('p', { class: 'empty' }, 'No photos yet.')); return; }
    grid.replaceChildren(...photos.map(card));
  };

  call<{ photos: Photo[] }>('gallery.list').then((r) => {
    photos = (r.photos ?? []).sort((a, b) => a.sort - b.sort || Date.parse(a.created_at) - Date.parse(b.created_at));
    paint();
  }).catch((e) => grid.replaceChildren(h('p', { class: 'empty is-err' }, `Could not load photos. ${errMsg(e)}`)));

  return {
    el,
    dirty: () => pending.size > 0 || inflight > 0,
    save: () => { for (const d of pending.values()) d.flush(); },
    destroy: () => { for (const d of pending.values()) d.flush(); },
  };
}
