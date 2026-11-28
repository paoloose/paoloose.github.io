-- Pet feed and like-key bookkeeping. Security definer, pinned search_path, service_role only.

-- Feed Tortu: 1 counted feed per ip per 10 min. Returns { feeds, pet, already }.
create or replace function public.pet_feed(p_ip_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  b record;
  pet jsonb;
begin
  select * into b from public.counter_bump('feeds', 'feed', p_ip_hash, 1, 600);

  if b.counted then
    insert into public.kv as k (key, value)
    values ('pet', jsonb_build_object('name', 'Tortu', 'last_fed', to_jsonb(now())))
    on conflict (key) do update
      set value = k.value || jsonb_build_object('last_fed', to_jsonb(now()))
    returning k.value into pet;
  else
    select k.value into pet from public.kv k where k.key = 'pet';
  end if;

  return jsonb_build_object('feeds', b.value, 'pet', coalesce(pet, '{}'::jsonb), 'already', not b.counted);
end;
$$;

-- Keep like:<slug> counters and rate buckets in step with post slugs. --------------

create or replace function public.posts_like_keys()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.slug is distinct from old.slug then
    insert into public.counters as c (key, value)
    select 'like:' || new.slug, value from public.counters where key = 'like:' || old.slug
    on conflict (key) do update set value = c.value + excluded.value;
    delete from public.counters where key = 'like:' || old.slug;
    update public.rate_hits set bucket = 'like:' || new.slug where bucket = 'like:' || old.slug;
  elsif tg_op = 'DELETE' then
    delete from public.counters where key = 'like:' || old.slug;
    delete from public.rate_hits where bucket = 'like:' || old.slug;
  end if;
  return null;
end;
$$;

create trigger posts_like_keys after update of slug or delete on public.posts
  for each row execute function public.posts_like_keys();

revoke all on function public.pet_feed(text) from public, anon, authenticated;
revoke all on function public.posts_like_keys() from public, anon, authenticated;
grant execute on function public.pet_feed(text) to service_role;

-- Gallery reorder in one statement: sort = position in the given id list.
create or replace function public.gallery_reorder(p_ids uuid[])
returns void
language sql
security definer
set search_path = ''
as $$
  update public.gallery g
     set sort = o.ord - 1
    from unnest(p_ids) with ordinality as o(id, ord)
   where g.id = o.id;
$$;

revoke all on function public.gallery_reorder(uuid[]) from public, anon, authenticated;
grant execute on function public.gallery_reorder(uuid[]) to service_role;
