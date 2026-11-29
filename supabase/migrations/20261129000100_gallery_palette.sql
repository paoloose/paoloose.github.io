-- Gallery: each photo's palette (hex colors, most common first) so new photos can be placed
-- next to the most similar ones, and a public kv key for gallery display settings.

alter table public.gallery add column if not exists palette text[] not null default '{}';

drop policy if exists "public read public kv keys" on public.kv;
create policy "public read public kv keys" on public.kv
  for select to anon, authenticated using (key in ('now_playing', 'pet', 'gallery'));

insert into public.kv (key, value) values ('gallery', '{"show_dates": false}')
  on conflict (key) do nothing;
