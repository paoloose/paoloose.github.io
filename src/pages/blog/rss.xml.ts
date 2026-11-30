import type { APIRoute } from 'astro';
import { load } from '../../lib/live';
import { esc } from '../../lib/format';

export const GET: APIRoute = async ({ site }) => {
  const at = (path: string) => new URL(path, site).href;
  const items = (await load('posts')).map((p) => {
    const url = at(`/blog/${p.slug}/`);
    return `    <item>
      <title>${esc(p.title)}</title>
      <link>${url}</link>
      <guid isPermaLink="true">${url}</guid>
      <pubDate>${new Date(p.published_at ?? p.created_at).toUTCString()}</pubDate>
      <description>${esc(p.summary ?? '')}</description>
${p.tags.map((t) => `      <category>${esc(t)}</category>`).join('\n')}
    </item>`;
  }).join('\n');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Paolo Flores, blog</title>
    <link>${at('/blog/')}</link>
    <atom:link href="${at('/blog/rss.xml')}" rel="self" type="application/rss+xml" />
    <description>Notes on databases, compilers, containers and clusters.</description>
    <language>en</language>
${items}
  </channel>
</rss>
`;
  return new Response(xml, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } });
};
