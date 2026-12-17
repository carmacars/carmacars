-- 5921 (REQ-360, owner Dec 4 7:04 PM: "You need to allow signing without all of the info, like overrides, for example, by staff and
-- admin"): the renter is stopped at signing while the agreement's blanks they fill are open (REQ-360, web action signAgreement),
-- and an Admin or the staff who check cars out may let the signature go ahead without them, with a reason (the Agreement
-- card's override of 0154, which only an Admin could press). The override covers the blanks that were open when it was made;
-- a blank that opens later stops the signature again. public.renter_sign_stop lists what still stops the renter.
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

-- 0154's body, with Admin or staff who check cars out
create or replace function app.agreement_override(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare
  b bookings;
  v_missing jsonb;
  v_id uuid;
begin
  if not (app.user_is_admin(p_by) or app.user_may_handover(p_by)) then raise exception 'Only an Admin or the staff who check cars out override the agreement check' using errcode = '42501'; end if;
  select * into b from bookings where id = (p ->> 'booking')::uuid;
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  if length(btrim(coalesce(p ->> 'reason', ''))) < 5 then raise exception 'Say why the renter may sign and check in without these fields' using errcode = '22023'; end if;
  select coalesce(jsonb_object_agg(x ->> 'key', x ->> 'label'), '{}'::jsonb) into v_missing
    from jsonb_array_elements(app.agreement_missing(b.id)) x where (x ->> 'required')::boolean;
  insert into agreement_overrides (booking_id, missing, reason, by_user) values (b.id, v_missing, btrim(p ->> 'reason'), p_by) returning id into v_id;
  perform app.log_booking_event(b.id, 'agreement_override', b.status::text, b.status::text, null,
    format('Signing and check-out allowed with agreement fields missing: %s. Reason: %s', (select string_agg(value, '; ') from jsonb_each_text(v_missing)), btrim(p ->> 'reason')),
    p_by, 'staff', jsonb_build_object('override_id', v_id, 'missing', v_missing));
  return jsonb_build_object('id', v_id, 'missing', v_missing);
end $$;

-- the Agreement card shows the override to the same people
alter function app.agreement_state(uuid, uuid) rename to agreement_state_pre5921;
create function app.agreement_state(p_by uuid, p_booking uuid) returns jsonb
language sql stable security definer set search_path = public, app as $$
  select app.agreement_state_pre5921(p_by, p_booking) || jsonb_build_object('can_override', app.user_is_admin(p_by) or app.user_may_handover(p_by))
$$;
select pg_temp.copy_grants('app.agreement_state(uuid, uuid)'::regprocedure, 'app.agreement_state_pre5921(uuid, uuid)'::regprocedure);

-- what still stops the renter from signing: the blanks they fill that no override covers
create or replace function public.renter_sign_stop(p_booking uuid, p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
begin
  perform app.assert_booking_renter(p_booking, p_by);
  return coalesce((select jsonb_agg(x) from jsonb_array_elements(app.agreement_renter_missing(p_booking)) x
                    where coalesce((x ->> 'required')::boolean, true)
                      and not exists (select 1 from agreement_overrides o where o.booking_id = p_booking and o.missing ? (x ->> 'key'))), '[]'::jsonb);
end $$;
revoke all on function public.renter_sign_stop(uuid, uuid) from public, anon, authenticated;
grant execute on function public.renter_sign_stop(uuid, uuid) to service_role;
