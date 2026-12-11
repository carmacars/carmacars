-- 5613: REQ-550. The owner's later cars: "the next car an owner adds starts from the terms of the cars they already have, and
-- joins the Form A (or Form B) automatically". Two parts:
--   1. app.set_vehicle_terms (the terms the car is set up with) is patched: a Fee or Revenue Share the caller did not give
--      comes from the owner's most recent other car (app.owner_terms_resolve source 'other_car'), not from the standard grid
--      by car count (app.standard_terms_for_car). A value the caller gives is kept; terms that differ from the owner's
--      other cars wait for an Admin as before.
--   2. app.owner_screen_forms (what the owner still has to sign) is wrapped: a Form A or Form B signed before a car it covers
--      was added is 'needed' again (reason 'new_car'). The form made then already lists every car (app.owner_form_ab_facts),
--      so signing it once covers the new car as well as the old ones.
-- No applied migration is edited: functions are wrapped (_pre5613).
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

-- the grid a new car is set up against: the standard grid, except that a Fee or Revenue Share the owner already has on
-- another car (app.owner_terms_resolve source 'other_car') is the default. Terms equal to those are on the grid for the
-- approval check; anything else is off it and waits for an Admin as before.
create function app.standard_terms_for_car(p_owner uuid, p_mode management_mode, p_vehicle uuid)
returns table (insurance_fee_cents bigint, tracker_fee_cents bigint, revenue_share_bps integer, install_fee_cents bigint, vehicle_count integer)
language sql stable security definer set search_path = public, app, pg_temp as $$
  with s as (select * from app.standard_terms(p_owner, p_mode)),
       r as (select app.owner_terms_resolve(p_vehicle, null, p_owner, p_mode) as j)
  select case when r.j -> 'sources' ->> 'insurance_fee_cents' = 'other_car' then (r.j ->> 'insurance_fee_cents')::bigint else s.insurance_fee_cents end,
         case when r.j -> 'sources' ->> 'tracker_fee_cents' = 'other_car' then (r.j ->> 'tracker_fee_cents')::bigint else s.tracker_fee_cents end,
         case when r.j -> 'sources' ->> 'revenue_share_bps' = 'other_car' then (r.j ->> 'revenue_share_bps')::integer else s.revenue_share_bps end,
         case when r.j -> 'sources' ->> 'install_fee_cents' = 'other_car' then (r.j ->> 'install_fee_cents')::bigint else s.install_fee_cents end,
         s.vehicle_count
    from s, r
$$;
revoke all on function app.standard_terms_for_car(uuid, management_mode, uuid) from public, anon, authenticated;
grant execute on function app.standard_terms_for_car(uuid, management_mode, uuid) to service_role;

-- app.set_vehicle_terms uses it in place of the standard grid (patched from its live definition; refuses if the text is not found)
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '5613: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.set_vehicle_terms(uuid, uuid, jsonb)'::regprocedure,
  'select * into std from app.standard_terms(v.owner_id, v_mode);',
  'select * into std from app.standard_terms_for_car(v.owner_id, v_mode, p_vehicle);');

alter function app.owner_screen_forms(uuid) rename to owner_screen_forms_pre5613;
create function app.owner_screen_forms(p_owner uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(
           case when e ->> 'status' = 'signed' and exists (
                  select 1 from vehicles v join vehicle_schedules s on s.vehicle_id = v.id and s.superseded_by is null
                   where v.owner_id = p_owner and v.status not in ('exited', 'declined', 'total_loss')
                     and ((e ->> 'code' = 'A' and s.onboarding_method in ('co_registrant', 'transfer'))
                       or (e ->> 'code' = 'B' and s.onboarding_method in ('lease_existing_corporation', 'lease_new_owner_corporation')))
                     and v.created_at > coalesce((e ->> 'signed_at')::timestamptz, (select x.reviewed_at from owner_agreement_forms x where x.id = (e ->> 'form_id')::uuid)))
                then e || jsonb_build_object('status', 'needed', 'reason', 'new_car')
                else e end
           order by e ->> 'code'), '[]'::jsonb)
    from jsonb_array_elements(app.owner_screen_forms_pre5613(p_owner)) e
$$;
select pg_temp.copy_grants('app.owner_screen_forms(uuid)'::regprocedure, 'app.owner_screen_forms_pre5613(uuid)'::regprocedure);
revoke all on function app.owner_screen_forms_pre5613(uuid) from public, anon, authenticated;
grant execute on function app.owner_screen_forms_pre5613(uuid) to service_role;
