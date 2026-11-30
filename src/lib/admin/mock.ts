// DEV ONLY (`/admin/?mock`): an in-memory stand-in for the `admin` edge function, so the UI can be
// exercised and screenshotted before the backend is deployed. Never bundled in production builds.
export {};
const now = Date.now();
const iso = (hAgo: number) => new Date(now - hAgo * 36e5).toISOString();
const id = () => crypto.randomUUID();

const SAMPLE = `<p>The platform is a GitOps-managed K3s cluster. A team adopts modules <strong>one at a time</strong>, on a running system.</p>

<aside>Side notes sit in the margin on wide screens.</aside>

<h2>The model</h2>

<pre><code class="language-python">def is_valid(self, active):
    return all(self.modules[m].hard &lt;= active for m in active)</code></pre>

<figure class="diagram">
<svg viewBox="0 0 480 120" role="img" aria-label="A to B" font-family="inherit"><g fill="none" stroke="currentColor" stroke-width="1.25"><rect x="40" y="36" width="140" height="48" rx="6"/><rect x="300" y="36" width="140" height="48" rx="6"/><path d="M180 60 H296"/><path d="M288 54 L296 60 L288 66"/></g><g fill="currentColor" font-size="14" text-anchor="middle"><text x="110" y="65">Base</text><text x="370" y="65">Module</text></g></svg>
<figcaption>Solid arrows are hard dependencies.</figcaption>
</figure>

<ul>
<li><strong>Pre-wired endpoints.</strong> Alloy already exports traces to <code>otel-traces:4317</code>.</li>
<li>Mesh-ready policies.</li>
</ul>

<table>
<thead><tr><th>Measure</th><th>Value</th></tr></thead>
<tbody>
<tr><td>Orders run</td><td>25 of 25</td></tr>
</tbody>
</table>`;

const db = {
  posts: [
    { id: id(), slug: 'order-independent-quality-modules-kubernetes', title: 'Order-independent quality modules for a GitOps Kubernetes platform', summary: 'How I made mesh, zero trust and resilience modules adoptable in any valid order.', content_html: SAMPLE, cover_url: null, tags: ['kubernetes', 'gitops'], published: true, published_at: iso(400), created_at: iso(500), updated_at: iso(30) },
    { id: id(), slug: 'notes-on-turtles', title: 'Notes on turtles', summary: 'Slow is a lifestyle.', content_html: '<p>Draft.</p>', cover_url: null, tags: [], published: false, published_at: null, created_at: iso(5), updated_at: iso(2) },
  ],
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
  const strip = ({ content_html, ...p }: any) => p;
  switch (b.action) {
    case 'me': return json({ ok: true, expires_at: new Date(now + 7 * 864e5).toISOString() });
    case 'logout': case 'password': return json({ ok: true });
    case 'posts.list': return json({ posts: db.posts.map(strip) });
    case 'posts.get': return json({ post: db.posts.find((p) => p.id === b.id) });
    case 'posts.save': return json({ post: save(db.posts as any[], b.post, (p) => { p.updated_at = new Date().toISOString(); if (!p.slug) p.slug = p.title.toLowerCase().replace(/\W+/g, '-'); if (p.published && !p.published_at) p.published_at = new Date().toISOString(); }) });
    case 'posts.delete': db.posts = db.posts.filter((p) => p.id !== b.id); return json({ ok: true });
    case 'notes.list': return json({ notes: db.notes });
    case 'notes.save': return json({ note: save(db.notes as any[], b.note) });
    case 'notes.delete': db.notes = db.notes.filter((p) => p.id !== b.id); return json({ ok: true });
    case 'gallery.list': return json({ photos: db.gallery });
    case 'gallery.save': return json({ photo: save(db.gallery as any[], b.photo) });
    case 'gallery.delete': db.gallery = db.gallery.filter((p) => p.id !== b.id); return json({ ok: true });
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
