import type { Note } from '../../supa';
import { call } from '../api';
import { h, toast, errMsg, fmtDateTime, toLocalInput, fromLocalInput, confirmDialog, store, debounce } from '../ui';
import type { View } from './types';
import type { NoteEditor } from '../editor/note-editor';

const DRAFT = 'admin:draft:note';

export function notesView(): View {
  const el = h('section', { class: 'view' });
  let notes: Note[] = [];
  let editing: Note | null = null;
  let ed: NoteEditor | null = null;
  let busy = false;

  const mount = h('div', { class: 'composer__ed' }, h('p', { class: 'muted ed-loading' }, 'Loading editor…'));
  const date = h('input', { type: 'datetime-local', class: 'input input--inline', 'aria-label': 'Date' });
  const pub = h('input', { type: 'checkbox', class: 'switch', checked: true });
  const submit = h('button', { type: 'button', class: 'btn btn--primary' }, 'Post note');
  const cancel = h('button', { type: 'button', class: 'btn btn--ghost', hidden: true }, 'Cancel');
  const mode = h('p', { class: 'composer__mode', hidden: true });
  const list = h('div', { class: 'notes', 'aria-busy': 'true' }, h('p', { class: 'muted' }, 'Loading notes…'));

  el.append(
    h('header', { class: 'vhead' }, h('h1', { class: 'vhead__title' }, 'Notes')),
    h('div', { class: 'composer card' }, mode, mount,
      h('div', { class: 'composer__foot' },
        h('label', { class: 'field field--inline' }, h('span', { class: 'field__label' }, 'Date'), date),
        h('label', { class: 'switch-wrap' }, pub, h('span', { class: 'switch-text' }, 'Published')),
        h('span', { class: 'grow' }), cancel, submit)),
    list);

  const resetComposer = () => {
    editing = null;
    ed?.setHTML('');
    date.value = toLocalInput(new Date().toISOString());
    pub.checked = true;
    submit.textContent = 'Post note';
    cancel.hidden = true; mode.hidden = true;
    store.del(DRAFT);
  };
  const saveDraft = debounce(() => {
    if (editing || !ed) return;
    if (ed.isEmpty()) store.del(DRAFT); else store.set(DRAFT, { html: ed.getHTML(), at: Date.now() });
  }, 500);

  const paint = () => {
    list.removeAttribute('aria-busy');
    if (!notes.length) { list.replaceChildren(h('p', { class: 'empty' }, 'No notes yet.')); return; }
    list.replaceChildren(...notes.map((n) => {
      const body = h('div', { class: 'note__body' });
      body.innerHTML = n.body_html;
      return h('article', { class: `note${editing?.id === n.id ? ' is-editing' : ''}` },
        h('div', { class: 'note__head' },
          h('time', { class: 'note__date mono', datetime: n.created_at }, fmtDateTime(n.created_at)),
          n.published ? null : h('span', { class: 'chip' }, 'Hidden'),
          h('span', { class: 'grow' }),
          h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => edit(n) }, 'Edit'),
          h('button', { type: 'button', class: 'btn btn--small btn--ghost btn--danger-text', onclick: () => remove(n) }, 'Delete')),
        body);
    }));
  };
  const sort = () => notes.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));

  const edit = (n: Note) => {
    editing = n;
    ed?.setHTML(n.body_html);
    date.value = toLocalInput(n.created_at);
    pub.checked = n.published;
    submit.textContent = 'Save note';
    cancel.hidden = false; mode.hidden = false;
    mode.textContent = `Editing the note from ${fmtDateTime(n.created_at)}`;
    paint();
    ed?.focus();
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const remove = async (n: Note) => {
    if (!(await confirmDialog('Delete this note?', 'It will disappear from the site.'))) return;
    try {
      await call('notes.delete', { id: n.id });
      notes = notes.filter((x) => x.id !== n.id);
      if (editing?.id === n.id) resetComposer();
      paint(); toast('Note deleted');
    } catch (e) { toast(`Could not delete. ${errMsg(e)}`, 'err'); }
  };
  const send = async () => {
    if (!ed || busy) return;
    if (ed.isEmpty()) { toast('Write something first.', 'err'); ed.focus(); return; }
    busy = true; submit.disabled = true;
    const note = { ...(editing ? { id: editing.id } : {}), body_html: ed.getHTML(), created_at: fromLocalInput(date.value) ?? new Date().toISOString(), published: pub.checked };
    try {
      const r = await call<{ note: Note }>('notes.save', { note });
      notes = [r.note, ...notes.filter((x) => x.id !== r.note.id)];
      sort();
      toast(editing ? 'Note saved' : pub.checked ? 'Note posted' : 'Note saved as hidden');
      resetComposer();
      paint();
    } catch (e) { toast(`Could not save. ${errMsg(e)}`, 'err'); }
    finally { busy = false; submit.disabled = false; }
  };
  submit.addEventListener('click', send);
  cancel.addEventListener('click', () => { resetComposer(); paint(); });

  import('../editor/note-editor').then(({ createNoteEditor }) => {
    mount.replaceChildren();
    ed = createNoteEditor(mount, { onSubmit: send, onChange: saveDraft });
    const d = store.get<{ html: string }>(DRAFT);
    date.value = toLocalInput(new Date().toISOString());
    if (d?.html) ed.setHTML(d.html);
  }).catch((e) => mount.replaceChildren(h('p', { class: 'is-err' }, `Editor failed to load. ${errMsg(e)}`)));

  call<{ notes: Note[] }>('notes.list').then((r) => { notes = r.notes ?? []; sort(); paint(); })
    .catch((e) => list.replaceChildren(h('p', { class: 'empty is-err' }, `Could not load notes. ${errMsg(e)}`)));

  return {
    el, save: send,
    dirty: () => Boolean(editing && ed && ed.getHTML() !== editing.body_html),
    destroy: () => { saveDraft.flush(); ed?.destroy(); },
  };
}
