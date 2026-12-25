-- 7444 (REQ-019, Dec 24): a signed owner booking whose car is not free waits. 7442 confirmed it with app.confirm_unpaid_booking, which
--   answers "taken" by withdrawing the offer and emailing the owner: it did so to a booking whose car was only late coming back.
--   Now the car is checked first: not free, the booking keeps its place and staff get one To do that names what holds the car. The
--   offers job looks again every run, so it confirms by itself once the car is recorded back, and the To do closes.
create or replace function app.confirm_free_booking(p_booking uuid) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  s jsonb;
  v jsonb;
  v_user uuid;
begin
  select * into b from bookings where id = p_booking;
  if b.id is null or b.status <> 'pending_payment' or b.booking_type <> 'owner' or coalesce(b.renter_due_at_booking_cents, 0) > 0 then return; end if;
  s := app.sign_pay_state(b.id);
  if s ->> 'step' is distinct from 'pay' then return; end if;
  -- the same lock on the car as every confirmation (0019), so the answer below still holds when it is confirmed
  perform 1 from vehicles where id = b.vehicle_id for no key update;
  if b.blocks_calendar and not app.vehicle_is_available(b.vehicle_id, b.pickup_at, b.return_at, b.id) then
    v := jsonb_build_object('ok', false, 'message', coalesce(app.car_out_blocker(b.vehicle_id, b.id), 'the car has another booking or a block on these dates')
           || '. It confirms by itself once the car is free. If it will not be back in time, offer the owner another car or other dates');
  else
    select r.user_id into v_user from renters r where r.id = b.renter_id;
    begin
      v := app.confirm_unpaid_booking(b.id, v_user);
    exception when others then
      v := jsonb_build_object('ok', false, 'message', sqlerrm);
    end;
  end if;
  if coalesce((v ->> 'ok')::boolean, false) then
    update tasks set status = 'done', completed_at = now(), completion_note = 'The booking is confirmed.'
     where dedupe_key = 'confirm_free_booking:' || b.id and status in ('open', 'in_progress', 'waiting');
  elsif not exists (select 1 from tasks where dedupe_key = 'confirm_free_booking:' || b.id) then   -- one To do a booking: closed by hand, it stays closed
    perform app.raise_task(p_type => 'confirm_offline_booking', p_title => format('Confirm %s: signed, nothing to pay', b.booking_number),
      p_detail => format('The owner signed for their own car and owes nothing, but the booking is not confirmed: %s.', coalesce(v ->> 'message', 'no reason given')),
      p_booking => b.id, p_due_at => now(), p_priority => 'high', p_dedupe => 'confirm_free_booking:' || b.id, p_queue => 'cs');
  end if;
end $$;

create function app.confirm_waiting_free_bookings() returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r record;
begin
  -- a refusal for another reason than the car is tried again after a day, not every run (each one is written in the history)
  for r in select b.id from bookings b where b.status = 'pending_payment' and b.booking_type = 'owner' and b.return_at > now()
              and not exists (select 1 from booking_events e where e.booking_id = b.id and e.kind = 'payment_refused' and e.created_at > now() - interval '1 day')
            order by b.pickup_at, b.id loop
    begin
      perform app.confirm_free_booking(r.id);
    exception when others then
      raise warning 'confirm_free_booking %: %', r.id, sqlerrm;
    end;
  end loop;
end $$;
comment on function app.confirm_waiting_free_bookings() is 'Signed owner bookings that waited for their car, looked at again (7444, REQ-019).';
revoke all on function app.confirm_waiting_free_bookings() from public, anon, authenticated;
grant execute on function app.confirm_waiting_free_bookings() to service_role;

create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '7444: the text to change was not found in %', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.job_offers_expire(timestamptz)'::regprocedure, $o$begin
  if not exists (select 1 from bookings b where b.status = 'offered'$o$, $n$begin
  perform app.confirm_waiting_free_bookings();
  if not exists (select 1 from bookings b where b.status = 'offered'$n$);
