-- DRAFT (not applied anywhere): the Versus tables and rpcs for Zenith.net's Supabase Postgres. Apply on a STAGING
-- project first (docs/ZENITH_VERSUS.md "Deploy"). Only the service role (the Zenith.net API routes, server side) reads
-- or writes these: RLS is on with no policies, and every function is SECURITY DEFINER with execute granted to
-- service_role only. Players never get a key to these tables; the game talks to the API routes.
--
-- Contents: versus_docs (ledger, snapshot, profile, raid, alliance, war docs: optimistic versioned JSON),
-- versus_rank (season / alliance rankings), versus_audit (anti-cheat trail), the rpcs pgio.ts calls, an RTBF helper
-- and the retention job.

begin;

-- ------------------------------------------------------------------------------------------------------ docs
create table if not exists public.versus_docs (
  key        text primary key,
  doc        jsonb not null,
  ver        bigint not null default 1,
  updated_at timestamptz not null default now(),
  -- a doc is small: a ledger holds at most 200 entries, a snapshot 600 buildings (server/zenith-versus/versus.ts)
  constraint versus_docs_size check (pg_column_size(doc) < 1048576),
  -- keys: l_/s_/p_/m_<vid>, r_<raid>, a_<alliance>, w_<war>, t_<tag>, s_/b_<season> (one letter, then the id)
  constraint versus_docs_key check (key ~ '^[a-z]_' and char_length(key) <= 200)
);
create index if not exists versus_docs_updated on public.versus_docs (updated_at);
alter table public.versus_docs enable row level security;
revoke all on public.versus_docs from public, anon, authenticated;

-- compare-and-set: p_ver = the version read (0 = the doc did not exist). true = written.
create or replace function public.versus_cas(p_key text, p_ver bigint, p_doc jsonb)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_ver = 0 then
    insert into public.versus_docs (key, doc, ver) values (p_key, p_doc, 1) on conflict (key) do nothing;
    return found;
  end if;
  update public.versus_docs set doc = p_doc, ver = ver + 1, updated_at = now() where key = p_key and ver = p_ver;
  return found;
end;
$$;

-- ------------------------------------------------------------------------------------------------------ rankings
create table if not exists public.versus_rank (
  store text not null,
  key   text not null,
  value double precision not null,
  primary key (store, key)
);
create index if not exists versus_rank_top on public.versus_rank (store, value desc, key);
alter table public.versus_rank enable row level security;
revoke all on public.versus_rank from public, anon, authenticated;

create or replace function public.versus_rank_set(p_store text, p_key text, p_value double precision)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.versus_rank (store, key, value) values (p_store, p_key, p_value)
  on conflict (store, key) do update set value = excluded.value;
$$;

-- 1-based rank (highest first, ties by key), null when not ranked
create or replace function public.versus_rank_of(p_store text, p_key text)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select case when me.value is null then null else (
    select count(*)::integer + 1 from public.versus_rank r
    where r.store = p_store and (r.value > me.value or (r.value = me.value and r.key < p_key))
  ) end
  from (select (select value from public.versus_rank where store = p_store and key = p_key) as value) me;
$$;

-- ------------------------------------------------------------------------------------------------------ anti-cheat audit
-- One row per settled raid (the service's replay against the client's claim) and per refused snapshot. Read by the
-- lead / moderators only (dashboard SQL), never by the game.
create table if not exists public.versus_audit (
  id   bigserial primary key,
  at   timestamptz not null default now(),
  kind text not null,
  row  jsonb not null
);
create index if not exists versus_audit_at on public.versus_audit (at);
create index if not exists versus_audit_mismatch on public.versus_audit ((row->>'atk')) where (row->>'mismatch') = 'true' or (row->>'disputed') = 'true';
alter table public.versus_audit enable row level security;
revoke all on public.versus_audit from public, anon, authenticated;

create or replace function public.versus_audit_add(p_kind text, p_row jsonb)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.versus_audit (kind, row) values (left(p_kind, 20), p_row);
$$;

-- players whose games claimed results the replay did not give (or whose live logs were disputed), last 7 days
create or replace view public.versus_suspects as
  select row->>'atk' as vid, count(*) as flagged, max(at) as last
  from public.versus_audit
  where kind = 'raid' and at > now() - interval '7 days' and ((row->>'mismatch') = 'true' or (row->>'disputed') = 'true')
  group by 1
  order by 2 desc;
revoke all on public.versus_suspects from public, anon, authenticated;

-- ------------------------------------------------------------------------------------------------------ RTBF + retention
-- Erase one player's Versus data. The API computes p_vid from the account (vidOf(secret, uid)); the alliance member
-- pointer and the war rosters keep only the display name, which this also blanks.
create or replace function public.versus_forget(p_vid text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.versus_docs where key in ('l_' || p_vid, 's_' || p_vid, 'p_' || p_vid, 'm_' || p_vid);
  delete from public.versus_rank where key = p_vid;
  delete from public.versus_audit where row->>'atk' = p_vid or row->>'def' = p_vid or row->>'vid' = p_vid;
end;
$$;

-- Raid records (r_*) are only needed while a raid settles and for disputes: keep 30 days. Audit rows: 90 days.
create or replace function public.versus_retention()
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.versus_docs where key like 'r\_%' and updated_at < now() - interval '30 days';
  delete from public.versus_audit where at < now() - interval '90 days';
$$;

revoke execute on function public.versus_cas(text, bigint, jsonb) from public, anon, authenticated;
revoke execute on function public.versus_rank_set(text, text, double precision) from public, anon, authenticated;
revoke execute on function public.versus_rank_of(text, text) from public, anon, authenticated;
revoke execute on function public.versus_audit_add(text, jsonb) from public, anon, authenticated;
revoke execute on function public.versus_forget(text) from public, anon, authenticated;
revoke execute on function public.versus_retention() from public, anon, authenticated;
grant execute on function public.versus_cas(text, bigint, jsonb) to service_role;
grant execute on function public.versus_rank_set(text, text, double precision) to service_role;
grant execute on function public.versus_rank_of(text, text) to service_role;
grant execute on function public.versus_audit_add(text, jsonb) to service_role;
grant execute on function public.versus_forget(text) to service_role;
grant execute on function public.versus_retention() to service_role;
grant select, insert, update, delete on public.versus_docs, public.versus_rank, public.versus_audit to service_role;
grant usage, select on sequence public.versus_audit_id_seq to service_role;
grant select on public.versus_suspects to service_role;

commit;

-- Daily retention (pg_cron, if the project has it enabled):
--   select cron.schedule('versus-retention', '17 4 * * *', $$select public.versus_retention()$$);
