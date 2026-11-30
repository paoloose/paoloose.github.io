// The live tables the public pages read, shared by the build (src/lib/live.ts) and the browser
// (src/components/Live.astro), so both ask Supabase the same question. Contract: docs/LIVE.md.
import type { Post, Note, Photo, GuestEntry } from './supa';

export interface Sources { posts: Post; notes: Note; gallery: Photo; guestbook: GuestEntry }
export type Source = keyof Sources;

const SOURCES: Record<Source, { from: string; build: string; list: string }> = {
  posts: {
    from: 'posts?published=eq.true&order=published_at.desc.nullslast,created_at.desc',
    build: '*',
    list: 'id,slug,title,summary,tags,published_at,created_at',
  },
  notes: {
    from: 'notes?published=eq.true&order=created_at.desc',
    build: '*',
    list: 'id,body_html,created_at',
  },
  gallery: {
    from: 'gallery?published=eq.true&order=sort.asc,created_at.desc',
    build: '*',
    list: 'id,url,width,height,alt,caption,taken_on',
  },
  guestbook: {
    from: 'guestbook_public?order=created_at.desc',
    build: '*',
    list: 'id,name,website,message,created_at',
  },
};

/** PostgREST path for a source: everything at build time, only what lists show in the browser. */
export const query = (s: Source, mode: 'build' | 'list' = 'list', limit?: number) =>
  `${SOURCES[s].from}&select=${SOURCES[s][mode]}${limit ? `&limit=${limit}` : ''}`;
