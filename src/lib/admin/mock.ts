// DEV ONLY (`/admin/?mock`): an in-memory stand-in for the `admin` edge function, so the UI can be
// exercised and screenshotted before the backend is deployed. Never bundled in production builds.
export {};
const now = Date.now();
const iso = (hAgo: number) => new Date(now - hAgo * 36e5).toISOString();
const id = () => crypto.randomUUID();

const db = {
  notes: [
    { id: id(), body_html: 'Shipped the <strong>admin</strong> page. <a href="https://paoloose.site">Look</a>.', created_at: iso(3), published: true },
    { id: id(), body_html: 'Trying <code>fnm</code> again.', created_at: iso(60), published: false },
  ],
  gallery: [
    { id: id(), url: '/images/photo.jpeg', storage_path: null, width: 400, height: 400, alt: 'Paolo smiling, wearing big headphones.', caption: 'Jacaranda season', taken_on: '2026', sort: 10, published: true, created_at: iso(900) },
    { id: id(), url: '/images/avatar-art.jpg', storage_path: null, width: 400, height: 400, alt: '', caption: '', taken_on: '2025', sort: 20, published: false, created_at: iso(800) },
  ],
  guestbook: [
    { id: id(), name: 'Ana', website: 'https://example.com', message: 'Love the turtle!\nSecond line.', approved: false, created_at: iso(1) },
    { id: id(), name: 'Bob', website: null, message: 'Hi from the other side of the web.', approved: true, created_at: iso(70) },
  ],
};

type Req = Record<string, any>;
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
const save = <T extends { id: string }>(list: T[], item: Partial<T>, extra: (x: T) => void = () => {}) => {
  let row = item.id ? list.find((x) => x.id === item.id) : undefined;
  if (row) Object.assign(row, item);
  else { row = { ...(item as T), id: id(), created_at: (item as any).created_at ?? new Date().toISOString() }; list.unshift(row); }
  extra(row);
  return row;
};

function admin(b: Req, token: string | null) {
  if (b.action === 'login') return b.password ? json({ token: 'mock-token', expires_at: new Date(now + 7 * 864e5).toISOString() }) : json({ error: 'bad password' }, 401);
  if (token !== 'mock-token') return json({ error: 'unauthorized' }, 401);
  switch (b.action) {
    case 'me': return json({ ok: true, expires_at: new Date(now + 7 * 864e5).toISOString() });
    case 'logout': case 'password': return json({ ok: true });
    case 'notes.list': return json({ notes: db.notes });
    case 'notes.save': return json({ note: save(db.notes as any[], b.note) });
    case 'notes.delete': db.notes = db.notes.filter((p) => p.id !== b.id); return json({ ok: true });
    case 'gallery.list': return json({ photos: db.gallery });
    case 'gallery.save': return json({ photo: save(db.gallery as any[], b.photo) });
    case 'gallery.delete': db.gallery = db.gallery.filter((p) => p.id !== b.id); return json({ ok: true });
    case 'gallery.reorder': db.gallery.sort((x, y) => b.ids.indexOf(x.id) - b.ids.indexOf(y.id)); db.gallery.forEach((p, i) => { p.sort = i; }); return json({ ok: true });
    case 'guestbook.list': return json({ entries: [...db.guestbook].sort((a, c) => Number(a.approved) - Number(c.approved)) });
    case 'guestbook.moderate': { const e = db.guestbook.find((x) => x.id === b.id)!; e.approved = b.approved; return json({ entry: e }); }
    case 'guestbook.delete': db.guestbook = db.guestbook.filter((p) => p.id !== b.id); return json({ ok: true });
    case 'kv.set': return json({ key: b.key, value: b.value });
    case 'upload': return json({ path: `mock/${b.filename}`, signedUrl: `mock-upload://${b.filename}`, token: 't', publicUrl: '/images/photo.jpeg' });
    default: return json({ error: `unknown action ${b.action}` }, 400);
  }
}

const real = window.fetch.bind(window);
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.startsWith('mock-upload://')) return new Response(null, { status: 200 });
  if (url.endsWith('/functions/v1/admin')) {
    const token = new Headers(init?.headers).get('x-admin-token');
    await new Promise((r) => setTimeout(r, 120));
    return admin(JSON.parse(String(init?.body ?? '{}')), token);
  }
  return real(input as RequestInfo, init);
};
console.info('[admin] mock backend on');
