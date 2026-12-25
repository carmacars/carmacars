-- 7558 (REQ-1336, Dec 24 2026): "Lists not newest first ... default to newest first by the date that matters for that list,
-- keep a Sort control, and remember the choice per person."
--   1. list_sorts: the sort a person chose for a list, one row a person and list. A person is a user, or a referral partner
--      (their portal link is their sign-in). The ids of the lists are in web/src/lib/lists.ts; the server saves no other.
--   2. public.my_list_sorts and public.list_sort_save: the server alone calls them, for the person signed in. The read is
--      named my_* so that an Admin viewing a portal as someone sees that person's order; the save is refused there
--      (web/src/server/view-as.ts).
--   3. owner_pipeline_read gives the date of each owner referral credit, so that list can be sorted too.
-- No applied migration is edited. SCHEMA_MARKER 7558.

create table list_sorts (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid,
  partner_id  uuid,
  list        text not null check (list ~ '^[a-z0-9-]{2,60}$'),
  sort        text not null check (sort in ('newest', 'oldest', 'active', 'az', 'priority', 'usual')),
  updated_at  timestamptz not null default now(),
  check (num_nonnulls(user_id, partner_id) = 1),
  unique (user_id, list),
  unique (partner_id, list)
);
comment on table list_sorts is 'REQ-1336: the sort a person chose for a list (web/src/lib/lists.ts); without a row the list opens newest first.';
alter table list_sorts enable row level security;
create policy admin_all on list_sorts for all to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on list_sorts from public, anon, authenticated;
grant all on list_sorts to service_role;

create function public.my_list_sorts(p_user uuid, p_partner uuid default null) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_object_agg(s.list, s.sort), '{}'::jsonb) from list_sorts s
   where (p_partner is null and s.user_id = p_user) or (p_user is null and s.partner_id = p_partner)
$$;

create function public.list_sort_save(p_user uuid, p_list text, p_sort text, p_partner uuid default null) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_partner is not null then
    insert into list_sorts (user_id, partner_id, list, sort) values (p_user, p_partner, p_list, p_sort)
    on conflict (partner_id, list) do update set sort = excluded.sort, updated_at = now();
  else
    insert into list_sorts (user_id, list, sort) values (p_user, p_list, p_sort)
    on conflict (user_id, list) do update set sort = excluded.sort, updated_at = now();
  end if;
exception when check_violation then
  raise exception 'Not a list or a sort' using errcode = '22023';
end $$;

revoke all on function public.my_list_sorts(uuid, uuid), public.list_sort_save(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.my_list_sorts(uuid, uuid), public.list_sort_save(uuid, text, text, uuid) to service_role;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7558: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;
do $$
begin
  perform pg_temp.patch_fn((select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname = 'owner_pipeline_read'),
    $o$'amount_cents', c.amount_cents, 'paid_at', c.paid_at)$o$, $n$'amount_cents', c.amount_cents, 'paid_at', c.paid_at, 'created_at', c.created_at)$n$);
end $$;

-- the locks on existing tables, last
alter table list_sorts add foreign key (user_id) references users (id) on delete cascade,
  add foreign key (partner_id) references referral_partners (id) on delete cascade;
