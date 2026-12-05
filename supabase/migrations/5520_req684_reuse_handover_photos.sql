-- 5520 (REQ-684, P0 with REQ-713; Dec 4): reuse the other side's photos on a check-in or check-out, one button each way.
-- The owner (Nov 30, repeated Dec 4 10:38): "Most of the times, a vehicle is not driven between bookings ... the checkout
-- from the last booking can apply as a check-in for the next booking ... or vice versa ... It should be like a button."
-- app.handover_reuse_source answers "what would be reused" (ops_read handover_reuse_source, staff who hand cars over):
--   kind 'return'  the check-out reuses this booking's own check-in (its completed pickup report);
--   kind 'pickup'  the check-in reuses the car's last completed check-out (a return report of an earlier booking).
-- It returns the source report's odometer, fuel and photo keys (not the licence, a signature or a selfie). The website copies
-- each photo under this booking (bookings/{id}/one-screen/...) and the one-screen check-in or check-out records it as usual,
-- with "Reused from ..." in the report's note as the audit mark. Read only. SCHEMA_MARKER 5520.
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

create function app.handover_reuse_source(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  v_kind text := p ->> 'kind';
  c condition_reports;
begin
  if not app.user_may_handover(p_by) then raise exception 'Not permitted' using errcode = '42501'; end if;
  if v_kind not in ('pickup', 'return') then raise exception 'Say check-in (pickup) or check-out (return)' using errcode = '22023'; end if;
  select * into b from bookings where id::text = p ->> 'booking' or booking_number = upper(btrim(coalesce(p ->> 'booking', ''))) limit 1;
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  if v_kind = 'return' then
    select * into c from condition_reports r
     where r.booking_id = b.id and r.kind = 'pickup' and r.completed_at is not null
     order by r.completed_at desc limit 1;
  else
    select * into c from condition_reports r
     where r.vehicle_id = b.vehicle_id and r.kind = 'return' and r.completed_at is not null and r.booking_id is distinct from b.id
     order by r.completed_at desc limit 1;
  end if;
  if c.id is null then
    return jsonb_build_object('found', false, 'why', case when v_kind = 'return' then 'This booking has no finished check-in to reuse.'
                                                          else 'This car has no finished check-out from an earlier booking to reuse.' end);
  end if;
  return jsonb_build_object('found', true, 'report_id', c.id, 'kind', c.kind, 'completed_at', c.completed_at,
    'booking_number', (select x.booking_number from bookings x where x.id = c.booking_id),
    'odometer_km', c.odometer_km, 'fuel_pct', c.fuel_pct,
    'photos', coalesce((select jsonb_agg(jsonb_build_object('bucket', ph.storage_bucket, 'path', ph.storage_path, 'shot', ph.shot, 'angle', ph.angle) order by ph.seq)
                          from (select * from condition_report_photos x
                                 where x.condition_report_id = c.id and x.storage_path is not null
                                   and x.shot <> 'licence' and x.shot !~ '^signature' and coalesce(x.angle, '') <> 'selfie'
                                 order by x.seq limit 40) ph), '[]'::jsonb));
end $$;
revoke all on function app.handover_reuse_source(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.handover_reuse_source(uuid, jsonb) to service_role;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5520;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call = 'ops_read' and p_name = 'handover_reuse_source' then
    perform app.door_begin(p_user, p_aal);
    return app.handover_reuse_source(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  return app.door_pre5520(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5520(uuid, text, text, text, jsonb)'::regprocedure);
revoke all on function app.door_pre5520(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function app.door_pre5520(uuid, text, text, text, jsonb) to service_role;
