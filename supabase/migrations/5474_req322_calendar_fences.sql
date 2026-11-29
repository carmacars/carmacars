-- 5474 (REQ-322; review of 5472 and 5473, Nov 29). No applied migration is edited. SCHEMA_MARKER 5474.
--   1. Test accounts are fenced: no shift or interview invite for test staff (app.staff_is_test), test Admins or test
--      applicants (app.email_is_test), as the Admin call deck does (5150).
--   2. No burst on the first run: a first invite (shift or interview) goes only when the event is 14 days away or less,
--      and one sweep sends at most 20 emails a person; the rest go on the next runs (every 15 minutes).
--   3. app.calendar_invites_resend_broken runs from the townhall job, only once the templates are loaded, and sends a
--      broken invite again once only (not when a newer invite of that kind exists). 5472 ran it once at migration time:
--      that is safe in production, where admin_call_invite and staff_townhall_invite were loaded long before (5000, 5150).
--   4. app.car_change takes no row locks of its own while it runs as a preview (app.car_change_preview); the confirm does.
--      Its search_path names pg_temp.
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
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '5474: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. test accounts fenced
select pg_temp.patch_fn('app.staff_calendar_events(timestamptz)'::regprocedure,
  $o$     and u.status = 'active' and nullif(btrim(coalesce(u.email, '')), '') is not null$o$,
  $n$     and u.status = 'active' and nullif(btrim(coalesce(u.email, '')), '') is not null and not app.staff_is_test(u.id)$n$);
select pg_temp.patch_fn('app.staff_calendar_events(timestamptz)'::regprocedure,
  $o$   where a.status = 'booked' and sl.starts_at > p_now$o$,
  $n$   where a.status = 'booked' and sl.starts_at > p_now and not app.email_is_test(a.email) and not app.staff_is_test(ad.user_id)$n$);

-- ================================================================ 2. no burst: 14 days ahead for every first invite, 20 a person a run
select pg_temp.patch_fn('app.staff_calendar_sweep(timestamptz)'::regprocedure,
  $o$  n integer := 0;
begin$o$,
  $n$  n integer := 0;
  v_per jsonb := '{}'::jsonb;
begin$n$);
select pg_temp.patch_fn('app.staff_calendar_sweep(timestamptz)'::regprocedure,
  $o$    if last.id is null or last.method = 'CANCEL' then
      continue when e ->> 'kind' = 'shift' and (e ->> 'starts_at')::timestamptz > p_now + interval '14 days';$o$,
  $n$    continue when coalesce((v_per ->> (e ->> 'user_id'))::integer, 0) >= 20;
    if last.id is null or last.method = 'CANCEL' then
      continue when (e ->> 'starts_at')::timestamptz > p_now + interval '14 days';
      v_per := v_per || jsonb_build_object(e ->> 'user_id', coalesce((v_per ->> (e ->> 'user_id'))::integer, 0) + 1);$n$);
select pg_temp.patch_fn('app.staff_calendar_sweep(timestamptz)'::regprocedure,
  $o$    elsif last.starts_at <> (e ->> 'starts_at')::timestamptz or last.ends_at <> (e ->> 'ends_at')::timestamptz then
      perform app.staff_calendar_send(e, 'REQUEST', last);$o$,
  $n$    elsif last.starts_at <> (e ->> 'starts_at')::timestamptz or last.ends_at <> (e ->> 'ends_at')::timestamptz then
      v_per := v_per || jsonb_build_object(e ->> 'user_id', coalesce((v_per ->> (e ->> 'user_id'))::integer, 0) + 1);
      perform app.staff_calendar_send(e, 'REQUEST', last);$n$);

-- ================================================================ 3. the resend: after the templates, once
create or replace function app.calendar_invites_resend_broken() returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r record;
  n integer := 0;
begin
  if exists (select 1 from notification_catalogue c where c.code in ('admin_call_invite', 'staff_townhall_invite')
              and (c.template_html is null or c.template_text is null or c.template_html like 'templates/%' or c.template_text like 'templates/%')) then
    return 0;
  end if;
  for r in select distinct on (m.user_id, m.template_code) m.user_id, m.template_code, m.body, m.created_at
             from messages m where m.template_code in ('admin_call_invite', 'staff_townhall_invite') and m.user_id is not null
            order by m.user_id, m.template_code, m.created_at desc loop
    continue when r.body is null or r.body not like 'templates/%'
               or exists (select 1 from calendar_invites x where x.user_id = r.user_id and x.created_at > r.created_at
                             and x.kind = case r.template_code when 'admin_call_invite' then 'admin_call' else 'townhall' end);
    if r.template_code = 'admin_call_invite' then
      n := n + (select count(app.admin_call_invite_send(i.user_id, i.email, i.name, i.first_name, 'REQUEST', app.admin_call_series(now())))
                  from app.admin_call_invitees() i where i.user_id = r.user_id and app.admin_call_series(now()) is not null);
    else
      n := n + (select count(app.townhall_invite_send(i.user_id, i.email, i.name, i.first_name, 'REQUEST', null, app.townhall_series(now())))
                  from app.townhall_invitees() i where i.user_id = r.user_id and app.townhall_series(now()) is not null);
    end if;
  end loop;
  return n;
end $$;

alter function app.job_townhall(timestamptz) rename to job_townhall_pre5474;
create function app.job_townhall(p_now timestamptz default now()) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v text := app.job_townhall_pre5474(p_now);
begin
  return v || format('; %s broken invites sent again', app.calendar_invites_resend_broken());
end $$;
select pg_temp.copy_grants('app.job_townhall(timestamptz)'::regprocedure, 'app.job_townhall_pre5474(timestamptz)'::regprocedure);
revoke all on function app.job_townhall_pre5474(timestamptz) from public, anon, authenticated;
grant execute on function app.job_townhall_pre5474(timestamptz) to service_role;

-- ================================================================ 4. the preview takes no row locks of its own
select pg_temp.patch_fn('app.car_change(uuid, jsonb)'::regprocedure,
  $o$  perform 1 from vehicles where id in ((select x.vehicle_id from bookings x where x.id::text = p ->> 'booking' or x.booking_number = upper(btrim(coalesce(p ->> 'booking', '')))), v_to)
   order by id for no key update;
  select * into b from bookings where id::text = p ->> 'booking' or booking_number = upper(btrim(coalesce(p ->> 'booking', ''))) for update;$o$,
  $n$  if coalesce(current_setting('app.car_change_preview', true), '') = 'on' then
    select * into b from bookings where id::text = p ->> 'booking' or booking_number = upper(btrim(coalesce(p ->> 'booking', '')));
  else
    perform 1 from vehicles where id in ((select x.vehicle_id from bookings x where x.id::text = p ->> 'booking' or x.booking_number = upper(btrim(coalesce(p ->> 'booking', '')))), v_to)
     order by id for no key update;
    select * into b from bookings where id::text = p ->> 'booking' or booking_number = upper(btrim(coalesce(p ->> 'booking', ''))) for update;
  end if;$n$);
alter function app.car_change(uuid, jsonb) set search_path = public, app, pg_temp;
select pg_temp.patch_fn('app.car_change_preview(uuid, jsonb)'::regprocedure,
  $o$  begin
    v := app.car_change($o$,
  $n$  begin
    perform set_config('app.car_change_preview', 'on', true);
    v := app.car_change($n$);
