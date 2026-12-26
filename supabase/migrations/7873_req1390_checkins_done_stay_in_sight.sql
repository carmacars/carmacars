-- 7873 (REQ-1390, staff bug report BR-507, Dec 26 2026): a check-in left the Check-in page the moment it was recorded, so the
-- field person could not find the car they had just handed over. The page now also asks for what was done: the person's own
-- check-ins and check-outs recorded in the last 7 days, newest first, one row for each, by the time it happened.
-- The to-do list also kept a return under its first date after the rental was extended (a car due today stood first, as weeks
-- late): a return whose own day has passed now goes by the booking's return time when that is later.
-- Each row says whether its job opens: a job page opens from 36 hours before to 24 hours after it is done (field_job_of), so the
-- page does not link a row that would only lead back to Today.
set local check_function_bodies = off;

create function app.field_check_done(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if not coalesce(app.user_is_field(p_user), false) then raise exception 'Not permitted' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.leg, 'at', x.at, 'due', false, 'late', false, 'opens', (app.field_job_of(p_user, x.id)).id is not null, 'place', x.place,
           'car', app.vehicle_name(x.vehicle_id), 'plate', v.plate, 'booking_number', x.booking_number, 'renter', r.legal_name) order by x.at desc, x.id)
    from (select distinct on (b.id, k.leg) j.id, k.leg, k.at, j.place, b.vehicle_id, b.booking_number, b.renter_id
            from field_jobs j join bookings b on b.id = j.booking_id
            cross join lateral (select case when j.kind in ('handover', 'delivery') then 'pickup' else 'return' end as leg,
                                       case when j.kind in ('handover', 'delivery') then b.handed_over_at else b.checked_in_at end as at) k
           where j.assigned_to = p_user and j.kind in ('handover', 'delivery', 'return_check_in', 'pickup_from_renter') and j.status <> 'cancelled'
             and b.status::text in ('on_rent', 'returned', 'closed') and k.at > now() - interval '7 days'
           order by b.id, k.leg, j.created_at desc) x
    join vehicles v on v.id = x.vehicle_id left join renters r on r.id = x.renter_id), '[]'::jsonb);
end $$;
revoke all on function app.field_check_done(uuid) from public, anon, authenticated;
grant execute on function app.field_check_done(uuid) to service_role;
comment on function app.field_check_done(uuid) is 'REQ-1390 (7873): the check-ins and check-outs of a field person recorded in the last 7 days, newest first.';

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7873: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

do $$
declare v_at text := $q$(case when j.kind in ('return_check_in', 'pickup_from_renter') and app.local_date(j.scheduled_at) < app.today() then greatest(j.scheduled_at, b.return_at) else j.scheduled_at end)$q$;
begin
  perform pg_temp.patch_fn('app.field_check_list(uuid)'::regprocedure,
    $q$'at', j.scheduled_at, 'due', app.local_date(j.scheduled_at) <= app.today(), 'late', app.local_date(j.scheduled_at) < app.today(),$q$,
    format($q$'at', %1$s, 'due', app.local_date(%1$s) <= app.today(), 'late', app.local_date(%1$s) < app.today(), 'opens', (app.field_job_of(p_user, j.id)).id is not null,$q$, v_at));
end $$;

do $$
declare f regprocedure;
begin
  -- later releases put layers around app.door: the one that answers check_list is found by its text
  select p.oid::regprocedure into strict f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and p.proname like 'door%' and p.prosrc like '%return app.field_check_list(p_user);%';
  perform pg_temp.patch_fn(f, 'return app.field_check_list(p_user);',
    'return case when p ->> ''done'' = ''true'' then app.field_check_done(p_user) else app.field_check_list(p_user) end;');
end $$;
