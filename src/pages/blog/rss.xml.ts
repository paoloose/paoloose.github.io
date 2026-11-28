import type { APIRoute } from 'astro';
import { getPosts } from '../../lib/live';
import { site } from '../../lib/data';
import { esc } from '../../lib/format';

export const GET: APIRoute = async () => {
  const posts = await getPosts();
  const items = posts.map((p) => {
    const url = new URL(`/blog/${p.slug}/`, site.url).href;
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
    <title>${esc(site.fullName)}, blog</title>
    <link>${new URL('/blog/', site.url).href}</link>
    <atom:link href="${new URL('/blog/rss.xml', site.url).href}" rel="self" type="application/rss+xml" />
    <description>${esc(site.tagline)}</description>
    <language>en</language>
${items}
  </channel>
</rss>
`;
  return new Response(xml, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } });
};
