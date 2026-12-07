-- 5751 (BR-463, owner Dec 4: "send offer back by overriding any requirements to send back a offer"). An Admin sends or edits
-- an offer past the checks that refuse it, with a reason that is kept: the car is not open for new bookings, the booking
-- would run past the car's Exit Date, the car is not free for the dates, and a request another person is answering.
-- The call carries override_reason (3 characters or more) and only an Admin may use it; anyone else is refused. It sets
-- app.offer_override for that one transaction, the four refusals above let it through, and the booking's history and the
-- audit log say who passed what and why. The stale-screen check (expected_version) is never passed: it is what keeps a
-- second press from sending a second offer. No applied migration is edited: the refusals are patched in place and the
-- door is wrapped.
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
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then
    raise exception '5751: the text to change was not found in %: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

create function app.offer_override_on() returns boolean
language sql stable as $$ select coalesce(current_setting('app.offer_override', true), '') = 'on' $$;
revoke all on function app.offer_override_on() from public, anon, authenticated;
grant execute on function app.offer_override_on() to service_role;

select pg_temp.patch_fn('app.send_offer_pre0148(uuid, uuid, text, timestamptz)'::regprocedure,
  $o$if not coalesce(app.vehicle_bookable(b.vehicle_id), false) then$o$,
  $n$if not coalesce(app.vehicle_bookable(b.vehicle_id), false) and not app.offer_override_on() then$n$);
select pg_temp.patch_fn('app.send_offer_pre0148(uuid, uuid, text, timestamptz)'::regprocedure,
  $o$if v.exit_date is not null and app.local_date(b.return_at) > v.exit_date then$o$,
  $n$if v.exit_date is not null and app.local_date(b.return_at) > v.exit_date and not app.offer_override_on() then$n$);
select pg_temp.patch_fn('app.send_offer_pre0148(uuid, uuid, text, timestamptz)'::regprocedure,
  $o$if b.blocks_calendar and not app.vehicle_is_available(b.vehicle_id, b.pickup_at, b.return_at, b.id) then$o$,
  $n$if b.blocks_calendar and not app.vehicle_is_available(b.vehicle_id, b.pickup_at, b.return_at, b.id) and not app.offer_override_on() then$n$);
select pg_temp.patch_fn('app.send_offer(uuid, uuid, text, timestamptz)'::regprocedure,
  $o$if c.booking_id is not null then$o$,
  $n$if c.booking_id is not null and not app.offer_override_on() then$n$);
select pg_temp.patch_fn('app.request_answer_guard(uuid, uuid, text, integer)'::regprocedure,
  $o$if c.booking_id is not null and c.claimed_by <> p_user then$o$,
  $n$if c.booking_id is not null and c.claimed_by <> p_user and not app.offer_override_on() then$n$);

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5751;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_reason text := btrim(coalesce(p ->> 'override_reason', ''));
  v_booking bookings;
  v_out jsonb;
begin
  if p_call in ('admin_do', 'ops_do') and p_name in ('send_offer', 'offer_revise', 'resend_offer') and v_reason <> '' then
    perform app.door_begin(p_user, p_aal);
    if not app.user_is_admin(p_user) then raise exception 'Only an Admin sends an offer past a failed check' using errcode = '42501'; end if;
    if length(v_reason) < 3 then raise exception 'Give the reason for sending the offer past the failed check' using errcode = '22023'; end if;
    select * into v_booking from bookings where id::text = p ->> 'booking' or booking_number = upper(btrim(coalesce(p ->> 'booking', '')));
    perform set_config('app.offer_override', 'on', true);
    v_out := app.door_pre5751(p_user, p_aal, p_call, p_name, p - 'override_reason');
    perform set_config('app.offer_override', '', true);
    if v_booking.id is not null then
      insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
      values (p_user, 'offer_override', 'bookings', v_booking.id::text, jsonb_build_object('call', p_name, 'reason', left(v_reason, 500)));
      perform app.log_booking_event(v_booking.id, 'adjusted', v_booking.status::text, (select status::text from bookings where id = v_booking.id), null,
        'Offer sent past the failed checks (Admin override): ' || left(v_reason, 500), p_user, 'staff');
    end if;
    return case when jsonb_typeof(v_out) = 'object' then v_out || jsonb_build_object('override', true) else v_out end;
  end if;
  return app.door_pre5751(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5751(uuid, text, text, text, jsonb)'::regprocedure);
revoke all on function app.door_pre5751(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function app.door_pre5751(uuid, text, text, text, jsonb) to service_role;

comment on function app.offer_override_on() is 'BR-463 (5751): an Admin''s offer is being sent past the failed checks (override_reason on the call).';
