// Tiny DOM + feedback helpers: element builder, toasts, confirm/prompt dialogs, dates.

type Child = Node | string | null | undefined | false;
type Attrs = Record<string, unknown> & { class?: string; dataset?: Record<string, string> };

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...kids: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') e.className = String(v);
    else if (k === 'dataset') Object.assign(e.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v as EventListener);
    else if (k in e && typeof v !== 'string') (e as unknown as Record<string, unknown>)[k] = v;
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) e.append(c);
  return e;
}

/** A labelled control: <label class="field"><span class="field__label">…</span>control hint</label>. */
export const field = (label: string, control: Node, opts: { hint?: string; mod?: string } = {}) =>
  h('label', { class: `field${opts.mod ? ` field--${opts.mod}` : ''}` }, h('span', { class: 'field__label' }, label), control,
    opts.hint ? h('span', { class: 'hint' }, opts.hint) : null);

/** A view's title bar. */
export const viewHead = (title: string, ...rest: Child[]) => h('header', { class: 'vhead' }, h('h1', { class: 'vhead__title' }, title), ...rest);

export const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector<T>(sel)!;

export function toast(msg: string, kind: 'ok' | 'err' | 'info' = 'ok') {
  const box = $('.toasts');
  const t = h('div', { class: `toast toast--${kind}`, role: kind === 'err' ? 'alert' : 'status' }, msg);
  box.append(t);
  const ms = kind === 'err' ? 6000 : 2600;
  setTimeout(() => { t.classList.add('is-out'); setTimeout(() => t.remove(), 300); }, ms);
}

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A modal <dialog>. Resolves with the button value, or '' on Esc/backdrop. */
export function modal(opts: { title: string; body?: Child | Child[]; buttons: { label: string; value: string; kind?: 'primary' | 'danger' }[]; wide?: boolean; onOpen?: (d: HTMLDialogElement) => void; validate?: (value: string) => boolean }): Promise<string> {
  return new Promise((resolve) => {
    const d = h('dialog', { class: `dlg${opts.wide ? ' dlg--wide' : ''}` });
    const form = h('form', { method: 'dialog', class: 'dlg__form' },
      h('h2', { class: 'dlg__title' }, opts.title),
      h('div', { class: 'dlg__body' }, ...(Array.isArray(opts.body) ? opts.body : [opts.body])),
      h('div', { class: 'dlg__actions' },
        // "Cancel" is a plain button so Enter submits the primary action, not the first button
        ...opts.buttons.map((b) => h('button', {
          class: `btn${b.kind ? ` btn--${b.kind}` : ''}`, value: b.value, type: b.value ? 'submit' : 'button',
          onclick: b.value ? undefined : () => d.close(''),
        }, b.label))),
    );
    form.addEventListener('submit', (e) => {
      const v = ((e as SubmitEvent).submitter as HTMLButtonElement | null)?.value ?? opts.buttons.find((b) => b.kind === 'primary')?.value ?? '';
      if (v && opts.validate && !opts.validate(v)) { e.preventDefault(); return; }
      e.preventDefault();
      d.close(v);
    });
    d.append(form);
    d.addEventListener('close', () => { resolve(d.returnValue); d.remove(); });
    d.addEventListener('click', (e) => { if (e.target === d) d.close(''); });
    document.body.append(d);
    d.showModal();
    opts.onOpen?.(d);
  });
}

export async function confirmDialog(title: string, body: string, ok = 'Delete', danger = true) {
  const v = await modal({ title, body: h('p', {}, body), buttons: [{ label: 'Cancel', value: '' }, { label: ok, value: 'ok', kind: danger ? 'danger' : 'primary' }] });
  return v === 'ok';
}

export async function promptDialog(title: string, label: string, value = '', opts: { placeholder?: string; ok?: string; type?: string; hint?: string } = {}) {
  const input = h('input', { class: 'input', value, type: opts.type ?? 'text', placeholder: opts.placeholder ?? '', autocomplete: 'off' });
  const v = await modal({
    title,
    body: [h('label', { class: 'field' }, h('span', { class: 'field__label' }, label), input), opts.hint ? h('p', { class: 'hint' }, opts.hint) : null],
    buttons: [{ label: 'Cancel', value: '' }, { label: opts.ok ?? 'Save', value: 'ok', kind: 'primary' }],
    onOpen: () => { input.focus(); input.select(); },
  });
  return v === 'ok' ? input.value : null;
}

const dtf = new Intl.DateTimeFormat('en', { year: 'numeric', month: 'short', day: 'numeric' });
const dtt = new Intl.DateTimeFormat('en', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
export const fmtDate = (iso?: string | null) => (iso ? dtf.format(new Date(iso)) : '—');
export const fmtDateTime = (iso?: string | null) => (iso ? dtt.format(new Date(iso)) : '—');

export function ago(iso: string | number) {
  const s = (Date.now() - (typeof iso === 'number' ? iso : Date.parse(iso))) / 1000;
  if (s < 45) return 'just now';
  const m = s / 60, hr = m / 60, d = hr / 24;
  if (m < 60) return `${Math.round(m)} min ago`;
  if (hr < 24) return `${Math.round(hr)} h ago`;
  if (d < 30) return `${Math.round(d)} d ago`;
  return fmtDate(new Date(iso).toISOString());
}

/** ISO -> value for <input type="datetime-local"> (local time). */
export function toLocalInput(iso?: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
export const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);

export function slugify(s: string) {
  return s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '');
}

export const store = {
  get<T>(k: string): T | null { try { return JSON.parse(localStorage.getItem(k) ?? 'null'); } catch { return null; } },
  set(k: string, v: unknown) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full or blocked */ } },
  del(k: string) { try { localStorage.removeItem(k); } catch { /* blocked */ } },
};

export function debounce<A extends unknown[]>(f: (...a: A) => void, ms: number) {
  let t = 0;
  const d = (...a: A) => { clearTimeout(t); t = window.setTimeout(() => f(...a), ms); };
  d.flush = (...a: A) => { clearTimeout(t); f(...a); };
  d.cancel = () => clearTimeout(t);
  return d;
}
