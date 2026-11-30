import type { APIRoute } from 'astro';
import { getPosts, postDate } from '../../lib/blog';
import { esc } from '../../lib/format';

export const GET: APIRoute = async ({ site }) => {
  const at = (path: string) => new URL(path, site).href;
  const items = (await getPosts()).filter((p) => !p.data.draft).map((p) => {
    const url = at(`/blog/${p.id}/`);
    return `    <item>
      <title>${esc(p.data.title)}</title>
      <link>${url}</link>
      <guid isPermaLink="true">${url}</guid>
      <pubDate>${new Date(postDate(p)).toUTCString()}</pubDate>
      <description>${esc(p.data.summary)}</description>
${p.data.tags.map((t) => `      <category>${esc(t)}</category>`).join('\n')}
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
