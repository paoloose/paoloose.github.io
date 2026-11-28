import { rest, hunger, type NowPlaying, type Pet } from '../../supa';
import { call, logout, session } from '../api';
import { h, toast, errMsg, fmtDateTime, ago, confirmDialog } from '../ui';
import type { View } from './types';

interface Entry { id: string; name: string; website: string | null; message: string; approved: boolean; created_at: string }

export function guestbookView(onCount: (n: number) => void): View {
  const el = h('section', { class: 'view' });
  const box = h('div', { 'aria-busy': 'true' }, h('p', { class: 'muted' }, 'Loading entries…'));
  let entries: Entry[] = [];
  el.append(h('header', { class: 'vhead' }, h('h1', { class: 'vhead__title' }, 'Guestbook')), box);

  const entry = (e: Entry) => {
    const toggle = h('button', { type: 'button', class: `btn btn--small${e.approved ? '' : ' btn--primary'}` }, e.approved ? 'Unapprove' : 'Approve');
    toggle.addEventListener('click', async () => {
      toggle.disabled = true;
      try {
        const r = await call<{ entry: Entry }>('guestbook.moderate', { id: e.id, approved: !e.approved });
        Object.assign(e, r.entry ?? { approved: !e.approved });
        paint(); toast(e.approved ? 'Approved. It shows on the guestbook now.' : 'Hidden from the guestbook');
      } catch (err) { toast(`Could not update. ${errMsg(err)}`, 'err'); toggle.disabled = false; }
    });
    const del = h('button', { type: 'button', class: 'btn btn--small btn--ghost btn--danger-text' }, 'Delete');
    del.addEventListener('click', async () => {
      if (!(await confirmDialog('Delete this entry?', `The message from ${e.name} will be gone for good.`))) return;
      try { await call('guestbook.delete', { id: e.id }); entries = entries.filter((x) => x.id !== e.id); paint(); toast('Entry deleted'); }
      catch (err) { toast(`Could not delete. ${errMsg(err)}`, 'err'); }
    });
    const site = e.website && /^https?:\/\//i.test(e.website) ? h('a', { href: e.website, rel: 'nofollow noopener noreferrer', target: '_blank', class: 'gb__site mono' }, e.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')) : null;
    return h('article', { class: `gb${e.approved ? '' : ' is-pending'}` },
      h('div', { class: 'gb__head' }, h('strong', { class: 'gb__name' }, e.name), site,
        h('time', { class: 'gb__date mono', datetime: e.created_at, title: fmtDateTime(e.created_at) }, ago(e.created_at))),
      h('p', { class: 'gb__msg' }, e.message),
      h('div', { class: 'gb__foot' }, toggle, del));
  };
  const paint = () => {
    box.removeAttribute('aria-busy');
    const pending = entries.filter((e) => !e.approved), approved = entries.filter((e) => e.approved);
    onCount(pending.length);
    box.replaceChildren(
      h('h2', { class: 'sub' }, 'Waiting for you ', h('span', { class: 'count' }, String(pending.length))),
      pending.length ? h('div', { class: 'gbs' }, ...pending.map(entry)) : h('p', { class: 'empty' }, 'Nothing to moderate.'),
      h('h2', { class: 'sub' }, 'Approved ', h('span', { class: 'count' }, String(approved.length))),
      approved.length ? h('div', { class: 'gbs' }, ...approved.map(entry)) : h('p', { class: 'empty' }, 'No approved entries yet.'));
  };
  call<{ entries: Entry[] }>('guestbook.list').then((r) => { entries = r.entries ?? []; paint(); })
    .catch((e) => box.replaceChildren(h('p', { class: 'empty is-err' }, `Could not load the guestbook. ${errMsg(e)}`)));
  return { el };
}

export function statusView(): View {
  const el = h('section', { class: 'view view--narrow' });
  const title = h('input', { class: 'input', placeholder: 'Song title', autocomplete: 'off' });
  const artist = h('input', { class: 'input', placeholder: 'Artist', autocomplete: 'off' });
  const url = h('input', { class: 'input', type: 'url', placeholder: 'https://… (optional)', autocomplete: 'off' });
  const save = h('button', { type: 'submit', class: 'btn btn--primary' }, 'Save');
  const clear = h('button', { type: 'button', class: 'btn btn--ghost' }, 'Nothing playing');
  const npNote = h('p', { class: 'hint' });
  const petBox = h('div', { class: 'pet' }, h('p', { class: 'muted' }, 'Loading…'));
  const counters = h('dl', { class: 'stats' });
  let pet: Pet | null = null;

  const form = h('form', { class: 'card stack' },
    h('h2', { class: 'card__title' }, 'Listening to'),
    h('label', { class: 'field' }, h('span', { class: 'field__label' }, 'Title'), title),
    h('label', { class: 'field' }, h('span', { class: 'field__label' }, 'Artist'), artist),
    h('label', { class: 'field' }, h('span', { class: 'field__label' }, 'Link'), url),
    npNote,
    h('div', { class: 'actions' }, clear, save));
  el.append(
    h('header', { class: 'vhead' }, h('h1', { class: 'vhead__title' }, 'Now playing and pet')),
    form,
    h('div', { class: 'card stack' }, h('h2', { class: 'card__title' }, 'Tortu, the shared pet'), petBox),
    h('div', { class: 'card stack' }, h('h2', { class: 'card__title' }, 'Counters'), counters));

  const setNP = async (v: NowPlaying) => {
    save.disabled = true;
    try {
      await call('kv.set', { key: 'now_playing', value: v });
      toast(v.title ? 'Now playing updated' : 'Cleared');
      npNote.textContent = v.title ? '' : 'Nothing is showing on the site.';
    } catch (e) { toast(`Could not save. ${errMsg(e)}`, 'err'); }
    finally { save.disabled = false; }
  };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const u = url.value.trim();
    if (u && !/^https?:\/\//i.test(u)) { toast('The link must start with http:// or https://', 'err'); url.focus(); return; }
    if (!title.value.trim()) { toast('Add a title, or use “Nothing playing”.', 'err'); title.focus(); return; }
    setNP({ title: title.value.trim(), artist: artist.value.trim(), url: u });
  });
  clear.addEventListener('click', () => { title.value = artist.value = url.value = ''; setNP({ title: '', artist: '', url: '' }); });

  const paintPet = () => {
    if (!pet) { petBox.replaceChildren(h('p', { class: 'muted' }, 'No pet state yet.'), resetBtn()); return; }
    const state = hunger(pet);
    petBox.replaceChildren(
      h('dl', { class: 'stats' },
        h('div', {}, h('dt', {}, 'Name'), h('dd', {}, pet.name)),
        h('div', {}, h('dt', {}, 'Last fed'), h('dd', { title: fmtDateTime(pet.last_fed) }, ago(pet.last_fed))),
        h('div', {}, h('dt', {}, 'Mood'), h('dd', {}, h('span', { class: `chip ${state === 'hungry' ? 'chip--warn' : 'chip--on'}` }, state)))),
      resetBtn());
  };
  const resetBtn = () => h('button', { type: 'button', class: 'btn', onclick: async () => {
    if (!(await confirmDialog('Reset Tortu?', 'Sets “last fed” to right now, so the turtle is full again.', 'Reset', false))) return;
    const value: Pet = { name: pet?.name || 'Tortu', last_fed: new Date().toISOString() };
    try { const r = await call<{ value: Pet }>('kv.set', { key: 'pet', value }); pet = r.value ?? value; paintPet(); toast('Tortu is full'); }
    catch (e) { toast(`Could not reset. ${errMsg(e)}`, 'err'); }
  } }, 'Reset (fed now)');

  rest<{ key: string; value: unknown }[]>('kv?select=key,value&key=in.(now_playing,pet)').then((rows) => {
    const np = rows.find((r) => r.key === 'now_playing')?.value as NowPlaying | undefined;
    pet = (rows.find((r) => r.key === 'pet')?.value as Pet | undefined) ?? null;
    if (np) { title.value = np.title ?? ''; artist.value = np.artist ?? ''; url.value = np.url ?? ''; }
    npNote.textContent = np?.title ? '' : 'Nothing is showing on the site.';
    paintPet();
  }).catch((e) => { petBox.replaceChildren(h('p', { class: 'is-err' }, `Could not load. ${errMsg(e)}`)); });
  rest<{ key: string; value: number }[]>('counters?select=key,value&order=key').then((rows) => {
    const main = rows.filter((r) => !r.key.startsWith('like:'));
    const likes = rows.filter((r) => r.key.startsWith('like:')).reduce((s, r) => s + Number(r.value), 0);
    counters.replaceChildren(...main.map((r) => h('div', {}, h('dt', {}, r.key), h('dd', { class: 'mono' }, Number(r.value).toLocaleString('en')))),
      h('div', {}, h('dt', {}, 'likes'), h('dd', { class: 'mono' }, likes.toLocaleString('en'))));
  }).catch(() => counters.replaceChildren(h('p', { class: 'muted' }, 'Counters unavailable.')));
  return { el };
}

export function accountView(): View {
  const el = h('section', { class: 'view view--narrow' });
  const cur = h('input', { class: 'input', type: 'password', autocomplete: 'current-password', required: true });
  const next = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', minLength: 12, required: true });
  const again = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', required: true });
  const btn = h('button', { type: 'submit', class: 'btn btn--primary' }, 'Change password');
  const s = session();
  const form = h('form', { class: 'card stack' },
    h('h2', { class: 'card__title' }, 'Change the password'),
    h('label', { class: 'field' }, h('span', { class: 'field__label' }, 'Current password'), cur),
    h('label', { class: 'field' }, h('span', { class: 'field__label' }, 'New password'), next, h('span', { class: 'hint' }, 'At least 12 characters.')),
    h('label', { class: 'field' }, h('span', { class: 'field__label' }, 'New password, again'), again),
    h('p', { class: 'hint' }, 'Other sessions are logged out when it changes.'),
    h('div', { class: 'actions' }, btn));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (next.value.length < 12) { toast('The new password needs at least 12 characters.', 'err'); next.focus(); return; }
    if (next.value !== again.value) { toast('The new passwords don’t match.', 'err'); again.focus(); return; }
    if (next.value === cur.value) { toast('That’s the same password.', 'err'); next.focus(); return; }
    btn.disabled = true;
    try { await call('password', { current: cur.value, next: next.value }); form.reset(); toast('Password changed. Other sessions were logged out.'); }
    catch (err) { toast(`Could not change it. ${errMsg(err)}`, 'err'); }
    finally { btn.disabled = false; }
  });
  el.append(
    h('header', { class: 'vhead' }, h('h1', { class: 'vhead__title' }, 'Account')),
    h('div', { class: 'card stack' },
      h('h2', { class: 'card__title' }, 'This session'),
      h('p', {}, s ? `Logged in until ${fmtDateTime(s.expires_at)}. The token lives in this tab only.` : 'Not logged in.'),
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn', onclick: async () => { await logout(); location.hash = ''; location.reload(); } }, 'Log out'))),
    form);
  return { el };
}
