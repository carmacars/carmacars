-- 5531: Revive an expired booking in one step (REQ-579, owner Dec 4 10:28: "don't rebook them with a new booking number.
-- Just revive their booking and put them into the same booking ... And make sure to record their payments as well.").
-- SCHEMA_MARKER 5531. No applied migration is edited.
-- Before: Reopen offer (which re-prices the booking and needs new dates when the pickup has passed), then Book it now,
-- then each payment recorded one by one. Now one Admin action, ops_do booking_revive {booking, reason?, payments?}:
--   1. the expired request reopens (app.reopen_expired_request: its event, the offer_expired To do resolved);
--   2. a fresh offer version at the SAME price and dates (app.issue_offer, quietly: no "offer ready" email or text), also
--      when the pickup has passed (a renter who already has the car);
--   3. booked now (app.offer_book_now: an Admin's is approved at once, the car held, the booking waits for payment);
--   4. each payment given is recorded as Record a payment does (app.record_booking_payment), so a booking paid in full is
--      confirmed by the same rules.
-- One transaction: a refusal anywhere (the car taken for those dates, a payment refused) leaves the booking expired.
-- The web layer then makes the renter's agreement and the Sign and pay link (bookNowAgreement), as Book it now does.
-- Admins only: it records money. The connector tool revive_booking calls it (preview, then confirm). The Admin dialog
-- sends rental_paid_cents, deposit_paid_cents, method, received_on and reference instead of the payments list.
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

-- ================================================================ 1. the action
create function app.booking_revive(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  v_reason text := nullif(btrim(coalesce(p ->> 'reason', '')), '');
  v_pays jsonb := coalesce(p -> 'payments', '[]'::jsonb);
  v_who text := coalesce((select full_name from users where id = p_by), 'An Admin');
  v_version integer;
  v_book jsonb;
  v_pay jsonb;
  v_done jsonb := '[]'::jsonb;
  x jsonb;
begin
  if p_by is null or not app.user_is_admin(p_by) then raise exception 'An Admin revives a booking (it records payments)' using errcode = '42501'; end if;
  select * into b from bookings
   where id::text = p ->> 'booking' or booking_number = upper(btrim(coalesce(p ->> 'booking', p ->> 'booking_number', '')))
   for update;
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  if b.status <> 'expired' then
    raise exception 'Booking % is %: only an expired booking is revived', b.booking_number, replace(b.status::text, '_', ' ') using errcode = '23514';
  end if;
  if jsonb_typeof(v_pays) <> 'array' then raise exception 'payments is a list' using errcode = '22023'; end if;
  -- the Admin dialog's flat fields: the rental with its fees (covers both) and the deposit received in one payment
  if jsonb_array_length(v_pays) = 0 then
    for x in select jsonb_build_object('covers', case k when 'rental' then 'both' else k end, 'amount_cents', (p ->> (k || '_paid_cents'))::numeric::bigint)
               from unnest(array['rental', 'deposit']) k where coalesce(nullif(p ->> (k || '_paid_cents'), ''), '0')::numeric <> 0 loop
      v_pays := v_pays || jsonb_build_array(x || jsonb_strip_nulls(jsonb_build_object('method', coalesce(nullif(p ->> 'method', ''), 'e_transfer'),
        'received_on', nullif(p ->> 'received_on', ''), 'reference', nullif(p ->> 'reference', ''), 'note', 'Recorded with the revive')));
    end loop;
  end if;
  for x in select * from jsonb_array_elements(v_pays) loop
    if jsonb_typeof(x) <> 'object' then raise exception 'Each payment is {covers, method, amount_cents, received_on, reference, note}' using errcode = '22023'; end if;
    if (x ? 'amount_cents') and coalesce((x ->> 'amount_cents')::numeric, 0) <= 0 then raise exception 'A payment amount is more than zero' using errcode = '22023'; end if;
  end loop;
  -- a clear refusal before anything moves (app.approve_offer_pre0130 checks the same)
  if b.blocks_calendar and not app.vehicle_is_available(b.vehicle_id, b.pickup_at, b.return_at, b.id) then
    raise exception 'The car is no longer free for these dates: blocked by %. Move the other booking or change this one''s dates first',
      coalesce(app.vehicle_blocker(b.vehicle_id, b.pickup_at, b.return_at, b.id), 'a booking or a calendar block') using errcode = '23P01';
  end if;

  perform app.reopen_expired_request(b.id, p_by, format('Revived by %s on the same booking number%s', v_who, coalesce(': ' || v_reason, '')));
  -- the same price and dates, no "offer ready" email or text (the renter's one link is the Sign and pay page)
  perform set_config('app.offer_quiet', 'on', true);
  v_version := app.issue_offer(b.id, p_by, null, now() + interval '24 hours');
  perform set_config('app.offer_quiet', '', true);
  v_book := app.offer_book_now(p_by, b.id, coalesce(v_reason, 'Revived: the renter could not finish signing'));

  for x in select * from jsonb_array_elements(v_pays) loop
    v_pay := app.record_booking_payment(p_by, (x - 'booking') || jsonb_build_object('booking', b.id));
    v_done := v_done || jsonb_build_array(v_pay);
  end loop;

  select * into b from bookings where id = b.id;
  perform app.log_booking_event(b.id, 'adjusted', 'expired', b.status::text, v_version,
    format('Revived by %s on the same booking number (offer version %s, same price): %s payment(s) recorded%s', v_who, v_version,
           jsonb_array_length(v_done), coalesce('. ' || v_reason, '')), p_by, 'staff');
  return jsonb_build_object('booking_id', b.id, 'booking_number', b.booking_number, 'status', b.status, 'offer_version', v_version,
    'book_now', v_book, 'payments', v_done);
end $$;
revoke all on function app.booking_revive(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.booking_revive(uuid, jsonb) to service_role;
comment on function app.booking_revive(uuid, jsonb) is 'REQ-579 (5531): revive an expired booking on the same number: reopen, the same offer again, booked now, payments recorded. Admins only.';

-- ================================================================ 2. the door
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5531;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call = 'ops_do' and p_name = 'booking_revive' then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return app.booking_revive(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  return app.door_pre5531(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5531(uuid, text, text, text, jsonb)'::regprocedure);

-- ================================================================ 3. the connector's tool
alter function app.api_action(text) rename to api_action_pre5531;
create function app.api_action(p_tool text) returns jsonb
language sql immutable set search_path = public, app, pg_temp as $$
  select case p_tool
    when 'revive_booking' then '{"call":"ops_do","name":"booking_revive","target":"booking"}'::jsonb
    else app.api_action_pre5531(p_tool) end
$$;
select pg_temp.copy_grants('app.api_action(text)'::regprocedure, 'app.api_action_pre5531(text)'::regprocedure);

