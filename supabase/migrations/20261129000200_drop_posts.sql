-- Blog posts moved to MDX files in the repo (src/content/blog), so the posts table and the
-- media bucket (blog images) are no longer used. like:<slug> counters stay in public.counters.
drop table if exists public.posts;
drop function if exists public.posts_like_keys();
delete from storage.buckets where id = 'media';
