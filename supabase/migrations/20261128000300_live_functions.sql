-- Helpers for the edge functions. All security definer with a pinned empty
-- search_path, and callable by service_role only (never anon/authenticated).
-- The IP salt is not stored here: the edge functions derive it from their own secrets.

-- Admin password (pgcrypto bcrypt). ----------------------------------------------

create or replace function public.admin_verify_password(p_password text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select s.password_hash = extensions.crypt(p_password, s.password_hash)
       from public.admin_secret s where s.id = 1),
    false);
$$;

create or replace function public.admin_set_password(p_password text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_password is null or length(p_password) < 12 or octet_length(p_password) > 72 then
    raise exception 'password must be 12 to 72 bytes';
  end if;
  insert into public.admin_secret (id, password_hash)
  values (1, extensions.crypt(p_password, extensions.gen_salt('bf', 10)))
  on conflict (id) do update set password_hash = excluded.password_hash;
end;
$$;

-- Rate limiting: atomic check-and-record. ---------------------------------------
-- Returns true when the action is allowed (fewer than p_max hits in the window).
-- p_window_seconds null = forever. p_record false = check only.

create or replace function public.rate_hit(
  p_bucket text, p_ip_hash text, p_max int, p_window_seconds int, p_record boolean default true
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  n int;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_bucket || '|' || p_ip_hash, 0));

  select count(*) into n
    from public.rate_hits h
   where h.bucket = p_bucket and h.ip_hash = p_ip_hash
     and (p_window_seconds is null or h.at > now() - make_interval(secs => p_window_seconds));

  if n >= p_max then
    return false;
  end if;

  if p_record then
    insert into public.rate_hits (bucket, ip_hash) values (p_bucket, p_ip_hash);
  end if;

  -- Opportunistic purge. Every windowed bucket is at most a few hours long;
  -- like:<slug> buckets are "ever" and are kept.
  if random() < 0.02 then
    delete from public.rate_hits
     where at < now() - interval '2 days' and bucket not like 'like:%';
  end if;

  return true;
end;
$$;

create or replace function public.rate_record(p_bucket text, p_ip_hash text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.rate_hits (bucket, ip_hash) values (p_bucket, p_ip_hash);
$$;

-- Counters. -----------------------------------------------------------------------

create or replace function public.counter_incr(p_key text, p_by bigint default 1)
returns bigint
language sql
security definer
set search_path = ''
as $$
  insert into public.counters as c (key, value) values (p_key, p_by)
  on conflict (key) do update set value = c.value + excluded.value
  returning c.value;
$$;

-- Rate-limited increment: counts only when rate_hit allows it, always returns the total.
create or replace function public.counter_bump(
  p_key text, p_bucket text, p_ip_hash text, p_max int, p_window_seconds int
)
returns table (value bigint, counted boolean)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.rate_hit(p_bucket, p_ip_hash, p_max, p_window_seconds, true) then
    return query select public.counter_incr(p_key, 1), true;
  else
    return query select coalesce((select c.value from public.counters c where c.key = p_key), 0::bigint), false;
  end if;
end;
$$;

-- Grants: service_role only. -------------------------------------------------------

revoke all on function public.admin_verify_password(text) from public, anon, authenticated;
revoke all on function public.admin_set_password(text) from public, anon, authenticated;
revoke all on function public.rate_hit(text, text, int, int, boolean) from public, anon, authenticated;
revoke all on function public.rate_record(text, text) from public, anon, authenticated;
revoke all on function public.counter_incr(text, bigint) from public, anon, authenticated;
revoke all on function public.counter_bump(text, text, text, int, int) from public, anon, authenticated;

grant execute on function public.admin_verify_password(text) to service_role;
grant execute on function public.admin_set_password(text) to service_role;
grant execute on function public.rate_hit(text, text, int, int, boolean) to service_role;
grant execute on function public.rate_record(text, text) to service_role;
grant execute on function public.counter_incr(text, bigint) to service_role;
grant execute on function public.counter_bump(text, text, text, int, int) to service_role;
