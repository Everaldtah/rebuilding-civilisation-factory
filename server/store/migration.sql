-- DRAFT (not applied anywhere): the store's tables and rpcs for Zenith.net's Supabase Postgres. Apply on a STAGING
-- project first (docs/STORE.md "Go live"). Only the service role (the store's API routes, server side) reads or writes
-- these: RLS is on with no policies, and every function is SECURITY DEFINER with execute granted to service_role only.
-- Players never get a key to these tables; the game talks to the API routes. Separate from the Versus tables on
-- purpose: nothing here is read by Versus, and the store never touches versus_*.
--
-- Contents: store_docs (entitlements, open checkouts, checkout sessions, the receipt ledger, subscription index:
-- optimistic versioned JSON, server/store/io.ts), store_audit (purchases, refunds, duplicates, bad signatures), the
-- rpcs pgio.ts calls, an RTBF helper and the retention job.
--
-- No card data, names or emails are stored: the payment provider (merchant of record) keeps the order, the buyer's
-- email and the tax records. The store keeps a pseudonymous account id (HMAC of the Zenith.net user id), the product
-- keys and the provider's order / invoice / subscription ids.

begin;

-- ------------------------------------------------------------------------------------------------------ docs
create table if not exists public.store_docs (
  key        text primary key,
  doc        jsonb not null,
  ver        bigint not null default 1,
  updated_at timestamptz not null default now(),
  -- an entitlement doc keeps at most 500 receipts (src/store/entitlements.ts RX_KEEP)
  constraint store_docs_size check (pg_column_size(doc) < 262144),
  -- keys: e_/p_<aid>, c_<session>, x_<receipt>, u_<subscription> (server/store/io.ts)
  constraint store_docs_key check (key ~ '^[epcxu]_' and char_length(key) <= 200)
);
create index if not exists store_docs_updated on public.store_docs (updated_at);
-- the ledger and the session docs carry the account id: RTBF finds them by it
create index if not exists store_docs_aid on public.store_docs ((doc->>'aid')) where key like 'x\_%' or key like 'c\_%' or key like 'u\_%';
alter table public.store_docs enable row level security;
revoke all on public.store_docs from public, anon, authenticated;

-- compare-and-set: p_ver = the version read (0 = the doc did not exist). true = written.
create or replace function public.store_cas(p_key text, p_ver bigint, p_doc jsonb)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_ver = 0 then
    insert into public.store_docs (key, doc, ver) values (p_key, p_doc, 1) on conflict (key) do nothing;
    return found;
  end if;
  update public.store_docs set doc = p_doc, ver = ver + 1, updated_at = now() where key = p_key and ver = p_ver;
  return found;
end;
$$;

-- ------------------------------------------------------------------------------------------------------ audit
create table if not exists public.store_audit (
  id   bigserial primary key,
  at   timestamptz not null default now(),
  kind text not null,
  row  jsonb not null
);
create index if not exists store_audit_at on public.store_audit (at);
create index if not exists store_audit_kind on public.store_audit (kind, at);
alter table public.store_audit enable row level security;
revoke all on public.store_audit from public, anon, authenticated;

create or replace function public.store_audit_add(p_kind text, p_row jsonb)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.store_audit (kind, row) values (left(p_kind, 20), p_row);
$$;

-- what support looks at: purchases of something already owned (refund them), partial refunds, unmapped products,
-- webhooks with a bad signature (someone probing the endpoint, or a rotated secret not yet in env)
create or replace view public.store_attention as
  select kind, row, at from public.store_audit
  where kind in ('store_duplicate', 'store_partial_refund', 'store_unmapped', 'store_orphan', 'store_refund_unknown', 'store_bad_sig', 'store_mismatch', 'store_checkout_err')
    and at > now() - interval '30 days'
  order by at desc;
revoke all on public.store_attention from public, anon, authenticated;

-- ------------------------------------------------------------------------------------------------------ RTBF + retention
-- Erase one account's store data. The API computes p_aid from the account (StoreService.aidOf). The provider keeps
-- its own order records (it is the merchant of record): erasure there is a separate request to the provider.
create or replace function public.store_forget(p_aid text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.store_docs where key in ('e_' || p_aid, 'p_' || p_aid);
  delete from public.store_docs where (key like 'x\_%' or key like 'c\_%' or key like 'u\_%') and doc->>'aid' = p_aid;
  delete from public.store_audit where row->>'aid' = p_aid;
end;
$$;

-- Checkout sessions are only needed until the order lands: keep 30 days. Audit rows: 400 days (a refund or chargeback
-- can arrive months later). The receipt ledger (x_) and entitlements stay while the account exists.
create or replace function public.store_retention()
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.store_docs where key like 'c\_%' and updated_at < now() - interval '30 days';
  delete from public.store_docs where key like 'p\_%' and updated_at < now() - interval '30 days';
  delete from public.store_audit where at < now() - interval '400 days';
$$;

revoke execute on function public.store_cas(text, bigint, jsonb) from public, anon, authenticated;
revoke execute on function public.store_audit_add(text, jsonb) from public, anon, authenticated;
revoke execute on function public.store_forget(text) from public, anon, authenticated;
revoke execute on function public.store_retention() from public, anon, authenticated;
grant execute on function public.store_cas(text, bigint, jsonb) to service_role;
grant execute on function public.store_audit_add(text, jsonb) to service_role;
grant execute on function public.store_forget(text) to service_role;
grant execute on function public.store_retention() to service_role;
grant select, insert, update, delete on public.store_docs, public.store_audit to service_role;
grant select on public.store_attention to service_role;

-- daily retention (pg_cron; enable the extension on the project first)
-- select cron.schedule('store-retention', '17 4 * * *', $$select public.store_retention()$$);

commit;
