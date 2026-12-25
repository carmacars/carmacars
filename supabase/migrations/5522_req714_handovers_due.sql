-- 5522 (REQ-714; Dec 4): the staff "Check-ins and check-outs" tab lists what is due, not only today.
-- [person 67] (BR-451, Dec 2): "if you just crest like a tab that just shows check ins and check out it would make it alot easier."
-- app.handovers_today (0130) lists today's only (and nothing the next days). app.handovers_due is the same list for the next
-- p.days days (3 by default, up to 14): confirmed bookings whose pickup is late (up to 7 days) or due, and on-rent bookings whose
-- return is overdue or due, each with its car, plate and renter. Staff who hand cars over only. Read only. SCHEMA_MARKER 5522.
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

create function app.handovers_due(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_days integer := least(14, greatest(0, coalesce(nullif(p ->> 'days', '')::integer, 3)));
begin
  if not app.user_may_handover(p_by) then raise exception 'Not permitted' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(t.x order by t.ts) from (
    select b.pickup_at ts, jsonb_build_object('booking_number', b.booking_number, 'kind', 'pickup', 'at', b.pickup_at, 'vehicle', app.vehicle_name(b.vehicle_id),
                              'plate', (select v.plate from vehicles v where v.id = b.vehicle_id),
                              'renter', (select r.legal_name from renters r where r.id = b.renter_id), 'late', b.pickup_at < now(),
                              'minutes_late', greatest(0, floor(extract(epoch from (now() - b.pickup_at)) / 60))::integer) x
      from bookings b
     where b.status = 'confirmed' and b.pickup_at > now() - interval '7 days' and app.local_date(b.pickup_at) <= app.today() + v_days
    union all
    select b.return_at ts, jsonb_build_object('booking_number', b.booking_number, 'kind', 'return', 'at', b.return_at, 'vehicle', app.vehicle_name(b.vehicle_id),
                              'plate', (select v.plate from vehicles v where v.id = b.vehicle_id),
                              'renter', (select r.legal_name from renters r where r.id = b.renter_id), 'late', b.return_at < now(),
                              'minutes_late', greatest(0, floor(extract(epoch from (now() - b.return_at)) / 60))::integer)
      from bookings b
     where b.status = 'on_rent' and app.local_date(b.return_at) <= app.today() + v_days) t), '[]'::jsonb);
end $$;
revoke all on function app.handovers_due(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.handovers_due(uuid, jsonb) to service_role;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5522;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call = 'ops_read' and p_name = 'handovers_due' then
    perform app.door_begin(p_user, p_aal);
    return app.handovers_due(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  -- the booking's id from its number, for the photo upload of a check-out opened from a list that only has the number
  if p_call = 'ops_read' and p_name = 'handover_booking_id' then
    perform app.door_begin(p_user, p_aal);
    if not app.user_may_handover(p_user) then raise exception 'Not permitted' using errcode = '42501'; end if;
    return jsonb_build_object('id', (select id from bookings where booking_number = upper(btrim(coalesce(p ->> 'booking', ''))) limit 1));
  end if;
  return app.door_pre5522(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5522(uuid, text, text, text, jsonb)'::regprocedure);
revoke all on function app.door_pre5522(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function app.door_pre5522(uuid, text, text, text, jsonb) to service_role;
