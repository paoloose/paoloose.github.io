# Supabase backend

Project `oqfrpwwqyaczawlbmdbj`. The contract every page codes against is `docs/LIVE.md`.

## Layout

```
supabase/
  config.toml                          verify_jwt per function, read on deploy
  migrations/
    20261128000100_live_schema.sql     tables, select-only RLS policies, grants, guestbook_public view
    20261128000200_live_storage.sql    public buckets `gallery` and `media` (no storage policies; `media` is legacy)
    20261128000300_live_functions.sql  password check/set, rate limit, counters (service_role only)
    20261128000400_live_pet.sql        pet feed, like-key bookkeeping trigger, gallery reorder
    20261128000500_live_lockdown.sql   revoke rpc access to the project's rls_auto_enable()
  functions/
    public/index.ts                    anonymous actions: hit, poke, feed, like, sign
    admin/index.ts                     login/sessions and every content write
```

Security model in one paragraph: `anon` and `authenticated` can only `select` published rows of
`posts`, `notes`, `gallery`, all `counters`, the `now_playing` and `pet` rows of `kv`, and
approved guestbook entries through `guestbook_public` (no `ip_hash`). They have no insert,
update or delete grant on any table, no execute grant on any helper function, and no policy on
`storage.objects` (buckets are public for reading only). Every write goes through an edge
function, which uses the injected `SUPABASE_SERVICE_ROLE_KEY`.

IP addresses are stored only as `sha256(salt + ip)`. The salt is derived inside the edge
functions from the `IP_SALT` secret if it exists, else from the service role key; it is never
stored. Setting or changing `IP_SALT` (or rotating the service role key) changes every hash, which
resets the "1 like per ip" history and the running rate-limit windows. Nothing else breaks.

## Redeploy

Pushing to `main` deploys both functions when something under `supabase/functions/` (or
`supabase/config.toml`) changed: `.github/workflows/functions.yml` type checks them, deploys, and
calls each one. It can also be run by hand from the Actions tab. It uses the repo variable
`SUPABASE_PROJECT_ID` and the secret `SUPABASE_ACCESS_TOKEN`. Migrations are never applied by CI.

By hand, with the CLI (v3):

```sh
supabase functions deploy --remote=oqfrpwwqyaczawlbmdbj --use-api
```

Both must keep `verify_jwt` off (set in `config.toml`): they authenticate on their own (`admin`
with `x-admin-token`).
`public` and `admin` duplicate a small block of HTTP helpers (CORS, body parsing, ip hashing);
keep the two copies in sync.

Migrations are applied in order (`supabase db push`, or paste each file into the SQL editor).
They are not idempotent; apply each once.

## Emergency password rotation (from SQL, without plaintext)

The normal way is the admin page (`password` action, which also logs out every other session).
If the password is lost, compute a bcrypt hash on your own machine and only paste the hash:

```sh
# prompts for the password, prints only the hash (needs python3-bcrypt)
python3 -c 'import bcrypt,getpass; print(bcrypt.hashpw(getpass.getpass().encode(), bcrypt.gensalt(10)).decode().replace("$2b$","$2a$",1))'
# or: htpasswd -nBC 10 x | cut -d: -f2 | sed 's/^\$2y\$/$2a$/'
```

Then in the SQL editor:

```sql
update public.admin_secret set password_hash = '<the $2a$10$… hash>' where id = 1;
delete from public.admin_sessions;               -- log every session out
delete from public.rate_hits where bucket = 'login';  -- clear a lockout, if any
```

The `$2a$` prefix is what pgcrypto's `crypt()` expects; for passwords under 72 bytes it is the
same algorithm as `$2b$`/`$2y$`. Never put the plaintext in SQL: it would end up in the query logs.

## Housekeeping

- Expired sessions are purged on every login. Windowed `rate_hits` rows older than two days are
  purged now and then by `rate_hit()`; `like:<slug>` rows are kept forever (that is the
  "1 like per ip per post" memory).
- To reset the public counters: `update public.counters set value = 0 where key in ('visits','pokes','feeds');`
