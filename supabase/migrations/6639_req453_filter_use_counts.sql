-- 6639 -- REQ-453 (Dec 12): how often each list filter is used, so unused filters can be cut ("each remaining filter has a count of uses").
-- One row per list, filter and Toronto day. The page records the names of the filters in use (never their values: a value can be a
-- search text or a person); only the server (service role) writes; Admin reads.
create table filter_use_counts (
  list_id text not null check (list_id ~ '^[a-z0-9_.:-]{1,60}$'),
  filter  text not null check (filter ~ '^[a-z0-9_.-]{1,40}$'),
  day     date not null default app.today(),
  uses    integer not null default 0 check (uses >= 0),
  primary key (list_id, filter, day)
);
comment on table filter_use_counts is 'REQ-453: how many times each filter of each list was applied per day (names only, no values).';
alter table filter_use_counts enable row level security;
create policy admin_all on filter_use_counts for all to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on filter_use_counts from anon, authenticated;
grant select on filter_use_counts to authenticated;

create function app.filter_use_record(p_user uuid, p jsonb) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_list text := p ->> 'list';
  v_name text;
  v_n integer := 0;
begin
  if p_user is null or v_list is null or v_list !~ '^[a-z0-9_.:-]{1,60}$' or jsonb_typeof(p -> 'filters') <> 'array' then return; end if;
  for v_name in select distinct x from jsonb_array_elements_text(p -> 'filters') x loop
    exit when v_n >= 8;
    if v_name !~ '^[a-z0-9_.-]{1,40}$' then continue; end if;
    v_n := v_n + 1;
    insert into filter_use_counts (list_id, filter, day, uses) values (v_list, v_name, app.today(), 1)
      on conflict (list_id, filter, day) do update set uses = filter_use_counts.uses + 1;
  end loop;
end $$;
create function public.filter_use_record(p_user uuid, p jsonb) returns void
language sql security definer set search_path = public, app, pg_temp as $$ select app.filter_use_record(p_user, p) $$;
revoke all on function app.filter_use_record(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.filter_use_record(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.filter_use_record(uuid, jsonb), public.filter_use_record(uuid, jsonb) to service_role;

-- the report: uses per list and filter over the last p_days days, most used first
create function public.filter_use_report(p_user uuid, p_days integer default 30) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if not app.user_is_admin(p_user) then raise exception 'Not permitted' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('list', t.list_id, 'filter', t.filter, 'uses', t.uses, 'days', t.days) order by t.uses desc, t.list_id, t.filter)
    from (select list_id, filter, sum(uses)::integer uses, count(*)::integer days from filter_use_counts
           where day > app.today() - least(greatest(coalesce(p_days, 30), 1), 365) group by list_id, filter) t), '[]'::jsonb);
end $$;
revoke all on function public.filter_use_report(uuid, integer) from public, anon, authenticated;
grant execute on function public.filter_use_report(uuid, integer) to service_role;
