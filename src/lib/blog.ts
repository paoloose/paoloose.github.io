// Blog posts from the content collection (src/content.config.ts), newest first. Drafts only in dev.
import { getCollection, type CollectionEntry } from 'astro:content';

export type Post = CollectionEntry<'blog'>;

export const getPosts = async (): Promise<Post[]> =>
  (await getCollection('blog', (p) => import.meta.env.DEV || !p.data.draft))
    .sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf());

/** A post's date as an ISO timestamp at noon UTC, so it reads as the same day in every time zone. */
export const postDate = (p: Post) => `${p.data.date.toISOString().slice(0, 10)}T12:00:00Z`;
