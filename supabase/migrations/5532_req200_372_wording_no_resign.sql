-- 5532: REQ-200, REQ-372: a change of the agreement's wording by an Admin does not ask the renter to sign again.
-- Owner (early Nov, Nov 29 13:41 "no"): "Changes to rental agreements should not force renters to sign again."
-- 0542 made every change to a booking after signing an amended version that is not signed again (rental terms 15.4),
-- but left an Admin's wording change (0198) as a new version to sign. It now follows the same rule: the signed
-- agreement stays signed, the new version is marked amended and carries the original signature, and only an
-- Additional Driver who never signed this booking's agreement signs. The switch amend_without_signature (default on)
-- still turns the old behaviour back on for every kind of change.
-- No applied migration is edited.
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

alter function app.agreement_plan(uuid) rename to agreement_plan_pre5532;
create function app.agreement_plan(p_booking uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare
  pl jsonb := app.agreement_plan_pre5532(p_booking);
  v_signers jsonb;
begin
  if pl ->> 'state' <> 'version' or not coalesce((pl ->> 'wording_changed')::boolean, false)
     or not coalesce((app.settings()).amend_without_signature, true) then
    return pl;
  end if;
  select coalesce(jsonb_agg(s), '[]'::jsonb) into v_signers
    from jsonb_array_elements(coalesce(pl -> 'signers', '[]'::jsonb)) s
   where s ->> 'role' = 'additional_driver'
     and not exists (select 1 from rental_agreement_signers g join rental_agreements a on a.id = g.agreement_id
                      where a.booking_id = p_booking and g.booking_driver_id = nullif(s ->> 'booking_driver_id', '')::uuid and g.signed_at is not null)
     and not exists (select 1 from agreement_version_signers g join agreement_versions v on v.id = g.version_id
                      where v.booking_id = p_booking and g.booking_driver_id = nullif(s ->> 'booking_driver_id', '')::uuid and g.signed_at is not null);
  return pl || jsonb_build_object('material', jsonb_array_length(v_signers) > 0, 'signers', v_signers, 'amended', true,
                                  'amended_on', to_char(app.today(), 'YYYY-MM-DD'));
end $$;
select pg_temp.copy_grants('app.agreement_plan(uuid)'::regprocedure, 'app.agreement_plan_pre5532(uuid)'::regprocedure);
comment on function app.agreement_plan(uuid) is 'What the agreement job does next (0154). 0542 and 5532: a change after signing, wording included, is an amendment under section 15.4 of the rental terms: a version marked amended, not signed again (only a driver who never signed signs).';
