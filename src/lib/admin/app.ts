// /admin/ client app: login gate, hash router, global shortcuts.
import { session, me, login, logout, onUnauthorized, call } from './api';
import { $, toast, errMsg, confirmDialog } from './ui';
import type { View } from './views/types';
import { postsList, postEdit } from './views/posts';
import { notesView } from './views/notes';
import { galleryView } from './views/gallery';
import { guestbookView, statusView, accountView } from './views/misc';

const root = $('.adm');
const loginEl = $('.login');
const shell = $('.shell');
const viewEl = $('#view');
const loginForm = $<HTMLFormElement>('.login__form');
const pw = $<HTMLInputElement>('#pw');
const loginBtn = $<HTMLButtonElement>('.login__btn');
const loginMsg = $('.login__msg');
const badge = $('.nav__badge');

const setPending = (n: number) => { badge.textContent = n ? String(n) : ''; badge.hidden = !n; };

const routes: Record<string, (p: string[]) => View> = {
  posts: (p) => (p[0] ? postEdit(p[0]) : postsList()),
  notes: () => notesView(),
  gallery: () => galleryView(),
  guestbook: () => guestbookView(setPending),
  status: () => statusView(),
  account: () => accountView(),
};

let current: View | null = null;
let currentHash = '';

function parse() {
  const [name = 'posts', ...params] = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  return routes[name] ? { name, params } : { name: 'posts', params: [] };
}

async function route() {
  if (current?.dirty?.() && location.hash !== currentHash) {
    const go = await confirmDialog('Leave without saving?', 'Your changes stay in a local draft on this device, so you can restore them later.', 'Leave', false);
    if (!go) { history.replaceState(null, '', currentHash || '#/posts'); return; }
  }
  const { name, params } = parse();
  current?.destroy?.();
  current = routes[name]!(params);
  currentHash = location.hash || '#/posts';
  viewEl.replaceChildren(current.el);
  for (const a of document.querySelectorAll<HTMLAnchorElement>('[data-nav]')) {
    if (a.dataset.nav === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  document.title = `${name[0]!.toUpperCase()}${name.slice(1)} · admin`;
  viewEl.focus({ preventScroll: true });
  scrollTo({ top: 0 });
}

function showLogin(msg = '') {
  root.dataset.state = 'login';
  loginEl.hidden = false;
  shell.hidden = true;
  loginMsg.textContent = msg;
  loginMsg.hidden = !msg;
  pw.value = '';
  setTimeout(() => pw.focus(), 30);
}

let booted = false;
function showApp() {
  root.dataset.state = 'app';
  loginEl.hidden = true;
  shell.hidden = false;
  if (!booted) {
    booted = true;
    route();
    // the pending count for the nav badge
    call<{ entries: { approved: boolean }[] }>('guestbook.list').then((r) => setPending((r.entries ?? []).filter((e) => !e.approved).length)).catch(() => {});
  }
}

loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!pw.value) return;
  loginBtn.disabled = true;
  loginBtn.textContent = 'Checking…';
  loginMsg.hidden = true;
  try {
    await login(pw.value);
    pw.value = '';
    showApp();
  } catch (err) {
    loginMsg.textContent = errMsg(err);
    loginMsg.hidden = false;
    pw.select();
  } finally {
    loginBtn.disabled = false;
    loginBtn.textContent = 'Log in';
  }
});

onUnauthorized((msg) => { if (root.dataset.state === 'app') showLogin(msg); });

$('.side__logout').addEventListener('click', async () => {
  if (current?.dirty?.() && !(await confirmDialog('Log out with unsaved changes?', 'They stay in a local draft on this device.', 'Log out', false))) return;
  await logout();
  current?.destroy?.();
  current = null; booted = false;
  viewEl.replaceChildren();
  showLogin('Logged out.');
});

addEventListener('admin:rehash', () => { currentHash = location.hash; });
addEventListener('hashchange', () => { if (root.dataset.state === 'app') route(); });
addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's') {
    e.preventDefault();
    if (root.dataset.state === 'app' && !document.querySelector('dialog[open]')) current?.save?.();
  }
});
addEventListener('beforeunload', (e) => { if (current?.dirty?.()) { e.preventDefault(); e.returnValue = ''; } });

export async function boot() {
  if (!session()) return showLogin();
  try {
    if (await me()) showApp();
    else showLogin('Your session ended. Log in again.');
  } catch (e) {
    showLogin(errMsg(e));
  }
}

if (import.meta.env.DEV) {
  (window as unknown as Record<string, unknown>).__admin = {
    roundTrip: async (html: string) => (await import('./editor/post-editor')).roundTrip(html),
    toast,
  };
}
