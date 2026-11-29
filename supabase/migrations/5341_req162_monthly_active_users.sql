-- 5341 (REQ-162, owner Nov 28 12:31: "How many monthly active users do we have?"): one number per month for the website and
-- the app, signed-in users beside visitors.
--   1. traction_metrics: mau_users_web and mau_users_app (distinct signed-in users with a visit in the month, bots and staff
--      left out) beside mau_web and mau_app (distinct browsers, 5162). The investor Traction slide shows every active
--      metric, so the slide gets both lines without a page change.
--   2. app.traction_refresh also stores them (same rule as 5162: a month already stored keeps its value once its visits are
--      deleted after 90 days).
--   3. app.mau_months(by, {months}): per month the stored website and app figures, and (months still in the kept visits)
--      the distinct visitors and signed-in users over both, the users by type (renters, owners, other) and the staff
--      users, who are never part of the other numbers. An owner who is also a renter counts as an owner.
--   4. admin_read 'mau_months' (the Admin dashboard) and the connector tool monthly_active_users (admin:read).
-- No applied migration is edited: functions are wrapped (_pre5341).
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

insert into traction_metrics (business, code, label, unit, note, sort_order) values
  ('carmacars', 'mau_users_web', 'Monthly active users signed in, website', 'people', 'Distinct signed-in accounts (renters, owners and others, not staff) with a visit in the month, from the site''s own beacon.', 11),
  ('carmacars', 'mau_users_app', 'Monthly active users signed in, app', 'people', 'Distinct signed-in accounts that opened the iPhone or Android app in the month.', 21)
on conflict (business, code) do nothing;

alter function app.traction_refresh(timestamptz) rename to traction_refresh_pre5341;
create function app.traction_refresh(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_first date := date_trunc('month', coalesce((select min(started_at) from visitor_sessions), p_now) at time zone 'America/Toronto')::date;
  v_n integer := app.traction_refresh_pre5341(p_now);
  v_u integer;
begin
  insert into traction_monthly (business, code, month, value)
  select 'carmacars', 'mau_users_' || x.via, x.m, x.n from (
    select s.via, date_trunc('month', s.started_at at time zone 'America/Toronto')::date m, count(distinct s.user_id) n
      from visitor_sessions s where s.started_at >= (v_first::timestamp at time zone 'America/Toronto') and s.exclude_reason is null and s.user_id is not null group by 1, 2) x
   where x.m > v_first or not exists (select 1 from traction_monthly t where t.business = 'carmacars' and t.code = 'mau_users_' || x.via and t.month = x.m)
  on conflict (business, code, month) do update set value = excluded.value, updated_at = now() where traction_monthly.value is distinct from excluded.value;
  get diagnostics v_u = row_count;
  return v_n + v_u;
end $$;
select pg_temp.copy_grants('app.traction_refresh(timestamptz)'::regprocedure, 'app.traction_refresh_pre5341(timestamptz)'::regprocedure);

create function app.mau_months(p_by uuid, p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_n integer := least(greatest(coalesce(nullif(p ->> 'months', '')::integer, 12), 1), 36);
  v_this date := date_trunc('month', app.today())::date;
  v_first date := (select date_trunc('month', app.local_date(min(started_at)))::date from visitor_sessions);
begin
  if not app.user_is_admin(p_by) then raise exception 'Only an Admin reads the monthly active users' using errcode = '42501'; end if;
  return jsonb_build_object(
    'months', coalesce((select jsonb_agg(r order by r ->> 'month' desc) from (
      select jsonb_build_object('month', g::date, 'in_progress', g::date = v_this,
        'visitors_web', (select t.value from traction_monthly t where t.business = 'carmacars' and t.code = 'mau_web' and t.month = g::date),
        'visitors_app', (select t.value from traction_monthly t where t.business = 'carmacars' and t.code = 'mau_app' and t.month = g::date),
        'users_web', (select t.value from traction_monthly t where t.business = 'carmacars' and t.code = 'mau_users_web' and t.month = g::date),
        'users_app', (select t.value from traction_monthly t where t.business = 'carmacars' and t.code = 'mau_users_app' and t.month = g::date),
        'visitors', l.visitors, 'users', l.users,
        'users_by_type', case when l.users is not null then jsonb_build_object('renters', l.renters, 'owners', l.owners, 'other', l.users - l.renters - l.owners) end,
        'staff_users', l.staff) as r
      from generate_series(v_this - make_interval(months => v_n - 1), v_this, interval '1 month') g
      left join lateral (
        select case when g::date > v_first or g::date = v_this then (select count(distinct s.visitor_id) from visitor_sessions s where s.exclude_reason is null
                 and s.started_at >= (g::date::timestamp at time zone 'America/Toronto') and s.started_at < ((g::date + interval '1 month')::timestamp at time zone 'America/Toronto')) end as visitors,
               u.users, u.renters, u.owners, u.staff
          from (select count(*) filter (where c.kind = 'c')::integer as users,
                       count(*) filter (where c.kind = 'c' and exists (select 1 from renters r where r.user_id = c.user_id) and not exists (select 1 from owners o where o.user_id = c.user_id))::integer as renters,
                       count(*) filter (where c.kind = 'c' and exists (select 1 from owners o where o.user_id = c.user_id))::integer as owners,
                       count(*) filter (where c.kind = 's')::integer as staff
                  from (select s.user_id, case when s.exclude_reason is null then 'c' else 's' end as kind from visitor_sessions s
                         where s.user_id is not null and (s.exclude_reason is null or s.exclude_reason = 'staff')
                           and (g::date > v_first or g::date = v_this)
                           and s.started_at >= (g::date::timestamp at time zone 'America/Toronto') and s.started_at < ((g::date + interval '1 month')::timestamp at time zone 'America/Toronto')
                         group by 1, 2) c) u) l on true) x), '[]'::jsonb),
    'visits_kept_since', (select app.local_date(min(started_at)) from visitor_sessions),
    'note', 'Months are Toronto months. visitors_web, visitors_app, users_web and users_app are the stored monthly figures (the investor Traction slide). visitors and users (both channels, each person once) and users_by_type are counted from the kept visits and are null for months before them. Bots and staff are left out of visitors and users; staff_users counts the staff who signed in.');
end $$;
comment on function app.mau_months(uuid, jsonb) is 'REQ-162 (5341): monthly active users, one row a month: website and app visitors and signed-in users, by type. Admin only.';

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5341;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call = 'admin_read' and p_name = 'mau_months' then
    perform app.door_begin(p_user, p_aal);
    return app.mau_months(p_user, p);
  end if;
  return app.door_pre5341(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5341(uuid, text, text, text, jsonb)'::regprocedure);

alter function app.api_call(text, text, jsonb, text) rename to api_call_pre5341;
create function app.api_call(p_hash text, p_tool text, p_args jsonb, p_client text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a jsonb := case when jsonb_typeof(p_args) = 'object' then p_args else '{}'::jsonb end;
  chk jsonb;
  k api_keys;
  v_result jsonb;
begin
  if p_tool <> 'monthly_active_users' then return app.api_call_pre5341(p_hash, p_tool, p_args, p_client); end if;
  chk := app.api_key_check(p_hash, 'admin:read', p_tool, a, p_client);
  if not (chk ->> 'ok')::boolean then return chk; end if;
  k := jsonb_populate_record(null::api_keys, chk -> 'key');
  perform app.door_begin(k.user_id, 'aal2');
  begin
    v_result := app.mau_months(k.user_id, a);
  exception when others then
    insert into api_calls (key_id, user_id, tool, target, args, ok, error, client) values (k.id, k.user_id, p_tool, p_tool, a, false, left(sqlerrm, 500), left(p_client, 64));
    return jsonb_build_object('ok', false, 'status', case sqlstate when '42501' then 403 else 400 end, 'error', regexp_replace(sqlerrm, '^.*?ERROR:\s*', ''));
  end;
  insert into api_calls (key_id, user_id, tool, target, args, ok, client) values (k.id, k.user_id, p_tool, p_tool, a, true, left(p_client, 64));
  return jsonb_build_object('ok', true, 'result', v_result);
end $$;
select pg_temp.copy_grants('app.api_call(text, text, jsonb, text)'::regprocedure, 'app.api_call_pre5341(text, text, jsonb, text)'::regprocedure);

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname = any (array['mau_months', 'traction_refresh', 'traction_refresh_pre5341', 'door_pre5341', 'api_call_pre5341']) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
