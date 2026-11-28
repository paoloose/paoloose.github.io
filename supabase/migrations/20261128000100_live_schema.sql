-- Live data schema. Contract: docs/LIVE.md.
-- Public pages read with the publishable key (roles anon/authenticated) through
-- select-only RLS policies. Every write goes through the edge functions (service_role).

create extension if not exists pgcrypto with schema extensions;

-- updated_at trigger -----------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function public.set_updated_at() from public, anon, authenticated;

-- posts -------------------------------------------------------------------------

create table public.posts (
  id            uuid primary key default gen_random_uuid(),
  slug          text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 120),
  title         text not null default '',
  summary       text not null default '',
  content_html  text not null default '',
  cover_url     text,
  tags          text[] not null default '{}',
  published     boolean not null default false,
  published_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index posts_published_idx on public.posts (published_at desc nulls last) where published;
create index posts_created_idx on public.posts (created_at desc);

create trigger posts_updated_at before update on public.posts
  for each row execute function public.set_updated_at();

-- notes (microblog) -------------------------------------------------------------

create table public.notes (
  id          uuid primary key default gen_random_uuid(),
  body_html   text not null default '',
  created_at  timestamptz not null default now(),
  published   boolean not null default true
);

create index notes_created_idx on public.notes (created_at desc);

-- gallery -----------------------------------------------------------------------

create table public.gallery (
  id            uuid primary key default gen_random_uuid(),
  url           text not null,
  storage_path  text,
  width         int not null default 0 check (width >= 0),
  height        int not null default 0 check (height >= 0),
  alt           text not null default '',
  caption       text not null default '',
  taken_on      text not null default '',
  sort          int not null default 0,
  published     boolean not null default true,
  created_at    timestamptz not null default now()
);

create index gallery_order_idx on public.gallery (sort, created_at desc);

-- guestbook ---------------------------------------------------------------------

create table public.guestbook (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  website     text,
  message     text not null,
  approved    boolean not null default false,
  ip_hash     text not null default '',
  created_at  timestamptz not null default now()
);

create index guestbook_order_idx on public.guestbook (approved, created_at desc);

-- counters ----------------------------------------------------------------------

create table public.counters (
  key    text primary key,
  value  bigint not null default 0
);

-- kv ----------------------------------------------------------------------------

create table public.kv (
  key         text primary key,
  value       jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now()
);

create trigger kv_updated_at before update on public.kv
  for each row execute function public.set_updated_at();

-- admin -------------------------------------------------------------------------

create table public.admin_secret (
  id             int primary key default 1 check (id = 1),
  password_hash  text not null,
  updated_at     timestamptz not null default now()
);

create trigger admin_secret_updated_at before update on public.admin_secret
  for each row execute function public.set_updated_at();

create table public.admin_sessions (
  token_hash  text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at  timestamptz not null,
  created_at  timestamptz not null default now()
);

create index admin_sessions_expires_idx on public.admin_sessions (expires_at);

-- rate limiting -----------------------------------------------------------------

create table public.rate_hits (
  id       bigint generated always as identity primary key,
  bucket   text not null,
  ip_hash  text not null,
  at       timestamptz not null default now()
);

create index rate_hits_lookup_idx on public.rate_hits (bucket, ip_hash, at desc);
create index rate_hits_at_idx on public.rate_hits (at);

-- RLS: enabled everywhere, select-only policies for the public tables ------------

alter table public.posts          enable row level security;
alter table public.notes          enable row level security;
alter table public.gallery        enable row level security;
alter table public.guestbook      enable row level security;
alter table public.counters       enable row level security;
alter table public.kv             enable row level security;
alter table public.admin_secret   enable row level security;
alter table public.admin_sessions enable row level security;
alter table public.rate_hits      enable row level security;

-- Nobody but service_role writes. Strip the default Supabase grants first.
revoke all on table
  public.posts, public.notes, public.gallery, public.guestbook, public.counters,
  public.kv, public.admin_secret, public.admin_sessions, public.rate_hits
  from anon, authenticated;

grant select on table public.posts, public.notes, public.gallery, public.counters, public.kv
  to anon, authenticated;

create policy "public read published posts" on public.posts
  for select to anon, authenticated using (published);

create policy "public read published notes" on public.notes
  for select to anon, authenticated using (published);

create policy "public read published photos" on public.gallery
  for select to anon, authenticated using (published);

create policy "public read counters" on public.counters
  for select to anon, authenticated using (true);

create policy "public read public kv keys" on public.kv
  for select to anon, authenticated using (key in ('now_playing', 'pet'));

-- guestbook: anon gets the safe columns of approved rows only. ip_hash is never
-- granted, and the RLS policy hides unapproved rows, so the security_invoker view
-- below cannot leak anything either.
grant select (id, name, website, message, approved, created_at) on public.guestbook
  to anon, authenticated;

create policy "public read approved guestbook entries" on public.guestbook
  for select to anon, authenticated using (approved);

create view public.guestbook_public
  with (security_invoker = true)
  as
  select id, name, website, message, created_at
  from public.guestbook
  where approved
  order by created_at desc;

revoke all on public.guestbook_public from anon, authenticated;
grant select on public.guestbook_public to anon, authenticated;

-- admin_secret, admin_sessions, rate_hits: RLS on, no policies, no grants.

grant all on table
  public.posts, public.notes, public.gallery, public.guestbook, public.counters,
  public.kv, public.admin_secret, public.admin_sessions, public.rate_hits
  to service_role;
grant select on public.guestbook_public to service_role;
