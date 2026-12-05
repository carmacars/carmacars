-- 5621 (REQ-775; Dec 4): an Admin may record a pickup or a past trip on a car whose plate is not on file.
-- Owner, Dec 5 (CC-10474, the CLA250 of the owner's own, no plate on file): "just leave the plate blank then or something, just figure it out."
-- Before (5212, REQ-141): a missing plate stopped every pickup and past trip, and no override passed it ("A missing plate
-- cannot be overridden"). The plate of a car that already went out cannot be asked from the renter.
-- Now: the check "plate" is listed on a pickup and on a past trip, and only an Admin's override passes it (staff ask, an
-- Admin approves, as for every check); it is logged with the reason as every override is. Publishing a car without its plate
-- stays refused. The plate step (To do, email) is unchanged: the plate is still asked. No applied migration is edited.
-- SCHEMA_MARKER 5621.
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
  if position(p_old in d) = 0 then raise exception '5621: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- the words of the check
alter function app.override_label(text) rename to override_label_pre5621;
create function app.override_label(p_code text) returns text
language sql immutable as $$
  select case p_code when 'plate' then 'The car has no plate on file (an Admin may record it anyway)' else app.override_label_pre5621(p_code) end
$$;
select pg_temp.copy_grants('app.override_label(text)'::regprocedure, 'app.override_label_pre5621(text)'::regprocedure);

-- a past trip lists it too (5212 listed it on a pickup only)
alter function app.handover_blockers(uuid, uuid, text, jsonb) rename to handover_blockers_pre5621;
create function app.handover_blockers(p_by uuid, p_booking uuid, p_kind text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v jsonb := app.handover_blockers_pre5621(p_by, p_booking, p_kind, p);
begin
  if p_kind = 'past_trip' and app.plate_block((select vehicle_id from bookings where id = p_booking), 'handed over') is not null then
    v := v || jsonb_build_array(jsonb_build_object('code', 'plate', 'label', app.override_label('plate')));
  end if;
  return v;
end $$;
select pg_temp.copy_grants('app.handover_blockers(uuid, uuid, text, jsonb)'::regprocedure, 'app.handover_blockers_pre5621(uuid, uuid, text, jsonb)'::regprocedure);

-- the handover guard lets the override that lists the plate through; the override refusal is for staff only
select pg_temp.patch_fn('app.booking_plate_guard()'::regprocedure,
  $o$    m := app.plate_block(new.vehicle_id, 'handed over');
    if m is not null then raise exception '%', m using errcode = '23514'; end if;$o$,
  $n$    m := app.plate_block(new.vehicle_id, 'handed over');
    if m is not null and not app.override_skips(new.id, 'plate') then raise exception '%', m using errcode = '23514'; end if;$n$);
select pg_temp.patch_fn('app.handover_override(uuid, jsonb)'::regprocedure,
  $o$if m is not null then raise exception '%. A missing plate cannot be overridden', m using errcode = '23514'; end if;$o$,
  $n$if m is not null and not app.user_is_admin(p_by) then raise exception '%. Only an Admin records a car without its plate', m using errcode = '23514'; end if;$n$);

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname in ('override_label_pre5621', 'handover_blockers_pre5621') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
