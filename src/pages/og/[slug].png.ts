// /og/<post slug>.png: the social preview card of each post (see src/lib/og.ts).
import type { APIRoute } from 'astro';
import { getPosts, postDate, type Post } from '../../lib/blog';
import { fmtDay } from '../../lib/format';
import { card } from '../../lib/og';

export async function getStaticPaths() {
  return (await getPosts()).map((post) => ({ params: { slug: post.id }, props: { post } }));
}

export const GET: APIRoute = async ({ props }) => {
  const { post } = props as { post: Post };
  const png = await card({ title: post.data.title, kicker: `Blog · ${fmtDay(postDate(post))}`, footer: 'Paolo Flores · paoloose.site' });
  return new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png' } });
};
