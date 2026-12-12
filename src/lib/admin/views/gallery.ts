import { rest, type Photo } from '../../supa';
import { call, upload } from '../api';
import { prepareImage, isImage, type Format } from '../image';
import { palette, paletteSignature, pixels, placeFor, signature, SIGNATURE_VERSION, type Signature } from '../palette';
import { h, field, viewHead, toast, errMsg, confirmDialog, store, debounce } from '../ui';
import type { View } from './types';

const OPTS = 'admin:gallery:opts';
interface Opts { downscale: boolean; format: Format; publish: boolean }
const MAX_SIDE = 1800;
const SIGS = `admin:gallery:signatures:${SIGNATURE_VERSION}`;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "March 2026" from a camera filename (PXL_20260321_…, IMG_20260321…, 2026-03-21 …), else from the file's date. */
function takenOn(f: File) {
  const m = f.name.match(/(20\d\d)[-_]?(0[1-9]|1[0-2])[-_]?([0-3]\d)/);
  if (m) return `${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
  const d = new Date(f.lastModified || Date.now());
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

async function readPixels(blob: Blob) {
  const bmp = await createImageBitmap(blob);
  try { return pixels(bmp); } finally { bmp.close(); }
}

/** The color signature of every photo, in order. Files are read once per browser, then remembered by url. */
async function signatures(photos: Photo[]): Promise<Signature[]> {
  const known = store.get<Record<string, Signature>>(SIGS) ?? {};
  const out = photos.map((p) => known[p.url]);
  const todo = photos.map((_, i) => i).filter((i) => !out[i]);
  const work = async () => {
    for (let i = todo.shift(); i !== undefined; i = todo.shift()) {
      const p = photos[i]!;
      try {
        const r = await fetch(p.url);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        known[p.url] = out[i] = signature(await readPixels(await r.blob()));
      } catch { out[i] = paletteSignature(p.palette ?? []); } // not remembered, so it is read again next time
    }
  };
  await Promise.all(Array.from({ length: 6 }, work));
  // forget deleted photos
  store.set(SIGS, Object.fromEntries(photos.filter((p) => known[p.url]).map((p) => [p.url, known[p.url]])));
  return out as Signature[];
}

export function galleryView(): View {
  const el = h('section', { class: 'view' });
  let photos: Photo[] = [];
  const opts: Opts = { downscale: true, format: 'image/webp', publish: false, ...store.get<Opts>(OPTS) };
  // gallery uploads are always re-encoded, which drops EXIF (GPS included), so "keep original" is not offered
  if (opts.format === 'keep') opts.format = 'image/webp';
  const pending = new Map<string, ReturnType<typeof debounce>>();
  let inflight = 0;

  const file = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
  const pick = h('button', { type: 'button', class: 'btn btn--primary' }, 'Add photos');
  const down = h('input', { type: 'checkbox', checked: opts.downscale });
  const fmt = h('select', { class: 'input input--inline', 'aria-label': 'Format' },
    new Option('WebP', 'image/webp'), new Option('JPEG', 'image/jpeg'));
  fmt.value = opts.format;
  const pub = h('input', { type: 'checkbox', checked: opts.publish });
  const progress = h('ul', { class: 'uploads', 'aria-live': 'polite' });
  const grid = h('div', { class: 'grid', 'aria-busy': 'true' }, h('p', { class: 'muted' }, 'Loading photos…'));
  const drop = h('div', { class: 'drop' },
    h('div', { class: 'drop__row' }, pick, h('span', { class: 'muted' }, 'or drop images here')),
    h('div', { class: 'drop__opts' },
      h('label', { class: 'check' }, down, ` Downscale to ${MAX_SIDE} px`),
      h('label', { class: 'check' }, 'Format ', fmt),
      h('label', { class: 'check' }, pub, ' Publish right away')),
    progress, file);

  // gallery-wide setting: show "taken on" dates on the public page (kv.gallery)
  const dates = h('input', { type: 'checkbox', class: 'switch', disabled: true });
  rest<{ value: { show_dates?: boolean } }[]>('kv?select=value&key=eq.gallery')
    .then((r) => { dates.checked = r[0]?.value?.show_dates === true; dates.disabled = false; })
    .catch(() => { dates.checked = false; dates.disabled = false; });
  dates.addEventListener('change', async () => {
    dates.disabled = true;
    try {
      await call('kv.set', { key: 'gallery', value: { show_dates: dates.checked } });
      toast(dates.checked ? 'Dates are shown on the gallery' : 'Dates are hidden on the gallery');
    } catch (e) { dates.checked = !dates.checked; toast(`Could not save. ${errMsg(e)}`, 'err'); }
    finally { dates.disabled = false; }
  });

  el.append(viewHead('Gallery',
    h('p', { class: 'vhead__note muted' }, 'New photos are placed where their colors fit best. Drag or use the arrows to adjust.'),
    h('label', { class: 'switch-wrap' }, dates, h('span', { class: 'switch-text' }, 'Show dates on the gallery'))), drop, grid);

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
    let placed = 0;
    for (const f of imgs) {
      const li = h('li', {}, `${f.name}: preparing…`);
      progress.append(li);
      try {
        const p = await prepareImage(f, opts.downscale ? MAX_SIDE : 0, opts.format);
        const px = await readPixels(p.blob);
        const colors = palette(px);
        li.textContent = `${f.name}: uploading ${(p.blob.size / 1024 / 1024).toFixed(1)} MB…`;
        const u = await upload('gallery', p.blob, p.filename);
        li.textContent = `${f.name}: finding its place by color…`;
        const at = placeFor(signature(px), await signatures(photos));
        const r = await call<{ photo: Photo }>('gallery.save', {
          photo: { url: u.publicUrl, storage_path: u.path, width: p.width, height: p.height, alt: '', caption: '', taken_on: takenOn(f), sort: at, published: opts.publish, palette: colors },
        });
        photos.splice(at, 0, r.photo);
        await call('gallery.reorder', { ids: photos.map((x) => x.id) });
        photos.forEach((x, i) => { x.sort = i; });
        placed++;
        li.remove();
        paint();
        grid.children[at]?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      } catch (e) {
        li.textContent = `${f.name}: failed. ${errMsg(e)}`;
        li.className = 'is-err';
        setTimeout(() => li.remove(), 9000);
      }
    }
    if (placed) toast(placed > 1 ? 'Photos added by color. Add alt text before publishing.' : 'Photo added by color. Add alt text before publishing.');
  }

  // save a photo only after typing pauses (Ctrl+S / leaving the view flushes it right away)
  const SAVE_MS = 2000;
  const saving = new Set<string>();
  const queued = new Set<string>();

  const persist = (p: Photo, card?: HTMLElement) => {
    let d = pending.get(p.id);
    if (!d) {
      d = debounce(() => save(p, card), SAVE_MS);
      pending.set(p.id, d);
    }
    d();
  };

  const save = async (p: Photo, card?: HTMLElement) => {
    pending.delete(p.id); // edits from here on get a fresh debounce
    if (saving.has(p.id)) { queued.add(p.id); return; } // one follow-up with the latest values
    saving.add(p.id);
    inflight++;
    card?.classList.add('is-saving');
    try {
      const r = await call<{ photo: Photo }>('gallery.save', { photo: p });
      Object.assign(p, r.photo);
      card?.classList.remove('is-saving');
      card?.classList.add('is-saved');
      setTimeout(() => card?.classList.remove('is-saved'), 1200);
    } catch (e) {
      card?.classList.remove('is-saving');
      toast(`Could not save the photo. ${errMsg(e)}`, 'err');
      pending.set(p.id, debounce(() => save(p, card), SAVE_MS)); // still dirty: the next edit or Ctrl+S retries
    } finally {
      saving.delete(p.id);
      inflight--;
      if (queued.delete(p.id)) save(p, card);
    }
  };

  const reorder = (from: number, to: number) => {
    if (to < 0 || to >= photos.length || from === to) return;
    const [p] = photos.splice(from, 1);
    photos.splice(to, 0, p!);
    // one call renumbers everything (sort = position)
    photos.forEach((x, i) => { x.sort = i; });
    inflight++;
    call('gallery.reorder', { ids: photos.map((x) => x.id) })
      .catch((e) => toast(`Could not save the order. ${errMsg(e)}`, 'err'))
      .finally(() => { inflight--; });
    paint();
    (grid.children[to]?.querySelector(`[data-dir="${from < to ? 'next' : 'prev'}"]`) as HTMLElement | null)?.focus();
  };

  let dragFrom = -1;
  const card = (p: Photo, i: number) => {
    const c = h('article', { class: `ph${p.published ? '' : ' is-hidden'}`, dataset: { i: String(i) } });
    // only the photo is a drag handle, so text in the fields stays selectable
    c.addEventListener('pointerdown', (e) => { c.draggable = Boolean((e.target as HTMLElement).closest('.ph__img')); });
    const img = h('img', { src: p.url, alt: p.alt, title: p.alt, loading: 'lazy', width: p.width, height: p.height });
    const input = (label: string, key: 'alt' | 'caption' | 'taken_on', ph: string) => {
      const inp = h('input', { class: 'input input--small', value: p[key] ?? '', placeholder: ph, 'aria-label': label });
      inp.addEventListener('input', () => {
        p[key] = inp.value;
        if (key === 'alt') { c.classList.toggle('no-alt', !inp.value.trim()); img.alt = img.title = inp.value; }
        persist(p, c);
      });
      return field(label, inp, { mod: 'tight' });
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
      h('div', { class: 'ph__img' }, img,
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
