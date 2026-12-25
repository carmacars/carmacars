-- 7672 (REQ-1377, Dec 25: "Automate all of these things so I never have to do them again").
-- An accepted booking that is not paid yet no longer waits for an Admin close to its pickup.
--   1. Its handover job is made, and given to a field person, from handover_schedule_hours before the pickup (it was made only
--      once the booking was paid). The job says the keys stay until the booking is paid; the database refuses the handover until
--      then, as before. Paid: the note goes. Released, expired or cancelled: the job is cancelled, as before.
--   2. The renter gets the link to pay twice more: within a day of the pickup and within 3 hours of it.
--   3. An unpaid booking on hold is released by the rules that were there (app.expire_unpaid): nothing changes for the customer.
--   4. The customer service agent answers a renter who will be late or wants the car longer at once.
-- No applied migration is edited: functions are patched from their live text. SCHEMA_MARKER 7672.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7672: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- accepted, not paid, and close to its pickup
create function app.unpaid_near_pickup(b bookings, p_now timestamptz default now()) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select b.status = 'pending_payment' and b.booking_type::text <> 'owner' and not coalesce(b.is_placeholder, false)
     and coalesce(b.rental_pay_method, 'card') not in ('insurer', 'platform_payout')
     and b.pickup_at > p_now - interval '2 hours'
     and b.pickup_at <= p_now + make_interval(hours => (app.settings()).handover_schedule_hours)
$$;

-- 1. the handover job
select pg_temp.patch_fn('app.field_jobs_sync_pre0283(uuid)'::regprocedure,
  $o$if b.id is null or b.status not in ('confirmed', 'on_rent') or$o$,
  $n$if b.id is null or (b.status not in ('confirmed', 'on_rent') and not app.unpaid_near_pickup(b)) or$n$);
select pg_temp.patch_fn('app.field_jobs_sync_pre0283(uuid)'::regprocedure,
  $o$if leg = 'pickup' and (b.status <> 'confirmed' or$o$,
  $n$if leg = 'return' and b.status = 'pending_payment' then continue; end if;   -- 7672
    if leg = 'pickup' and (b.status not in ('confirmed', 'pending_payment') or$n$);
select pg_temp.patch_fn('app.field_jobs_sync_pre0283(uuid)'::regprocedure,
  $o$  v_note constant text := 'Made from the booking. Fleet can change the time, the place or who does it.';
begin$o$,
  $n$  v_paid constant text := 'Made from the booking. Fleet can change the time, the place or who does it.';
  v_unpaid constant text := 'Not paid yet: keep the keys until the booking says Booked. Made from the booking. Fleet can change the time, the place or who does it.';   -- 7672
  v_note text := v_paid;
begin$n$);
select pg_temp.patch_fn('app.field_jobs_sync_pre0283(uuid)'::regprocedure,
  $o$  foreach leg in array array['pickup', 'return'] loop$o$,
  $n$  if b.status = 'pending_payment' then
    v_note := v_unpaid;
  else
    update field_jobs set instructions = v_paid where booking_id = b.id and instructions = v_unpaid and status in ('scheduled', 'acknowledged');
  end if;
  foreach leg in array array['pickup', 'return'] loop$n$);
-- the hold ended and a fresh offer went out: nobody goes to a pickup that is not booked, and a later payment makes the job again
select pg_temp.patch_fn('app.ops_booking_status_after()'::regprocedure,
  $o$  elsif new.status in ('cancelled', 'no_show', 'declined', 'expired') then$o$,
  $n$  elsif old.status = 'pending_payment' and new.status in ('requested', 'offered') then   -- 7672
    update field_jobs set status = 'cancelled', cancel_reason = 'Not paid in time'
     where booking_id = new.id and status in ('scheduled', 'acknowledged');
  elsif new.status in ('cancelled', 'no_show', 'declined', 'expired') then$n$);
select pg_temp.patch_fn('app.field_jobs_sync_pre0283(uuid)'::regprocedure,
  $o$where x.booking_id = b.id and x.kind = any (v_kinds)) then$o$,
  $n$where x.booking_id = b.id and x.kind = any (v_kinds) and x.cancel_reason is distinct from 'Not paid in time') then$n$);
-- the booking moved while it was unpaid: its job moves too
select pg_temp.patch_fn('app.bookings_field_jobs_auto()'::regprocedure,
  $o$if new.status in ('confirmed', 'on_rent')$o$, $n$if new.status in ('confirmed', 'on_rent', 'pending_payment')$n$);

create function app.says_late_or_longer(p_text text) returns boolean
language sql immutable set search_path = public, app, pg_temp as $$
  select coalesce(p_text, '') ~* '\m(running late|be late|late (return|drop)|stuck in traffic|extend|extension|keep (it|the car)( \w+){0,3} longer|(one|two|another|extra|more|few) (more )?(day|days|hour|hours)|longer than)\M'
$$;

-- 2. the sweep, every 5 minutes with the other pickup checks
create function app.unpaid_pickup_sweep(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r record;
  n integer := 0;
  v_step text;
begin
  for r in select b.id, b.renter_id, b.vehicle_id, b.pickup_at from bookings b
            where b.status = 'pending_payment' and app.unpaid_near_pickup(b, p_now) and not app.booking_is_test(b.id) loop
    n := n + app.field_jobs_sync(r.id);
    v_step := case when r.pickup_at <= p_now then null when r.pickup_at <= p_now + interval '3 hours' then '3h' when r.pickup_at <= p_now + interval '24 hours' then '24h' end;
    continue when v_step is null or app.local_hour(p_now) not between 7 and 21;
    continue when app.booking_part_open(r.id, 'rental') + app.booking_part_open(r.id, 'fees') <= 0;
    -- an e-Transfer they reported, or a payment on its way, is being checked; a reminder just sent is enough
    continue when exists (select 1 from etransfer_reports e where e.booking_id = r.id and e.status = 'open')
               or exists (select 1 from payments p where p.booking_id = r.id and p.kind in ('charge', 'hold') and p.status in ('pending', 'requires_action') and p.created_at > p_now - interval '30 minutes')
               or exists (select 1 from app_events e where e.code = 'renter_recovery_pay' and e.entity_id = r.id and e.created_at > p_now - interval '2 hours');
    if app.emit_event('renter_recovery_pay', 'booking', r.id,
         jsonb_build_object('booking_id', r.id, 'renter_id', r.renter_id, 'vehicle_id', r.vehicle_id, '_immediate', true),
         'unpaid_pickup:' || r.id || ':' || extract(epoch from r.pickup_at)::bigint || ':' || v_step) is not null then n := n + 1; end if;
  end loop;
  return n;
end $$;
select pg_temp.patch_fn('app.notify_reminders(timestamptz)'::regprocedure,
  $o$  begin
    v := v + app.id_pickup_sweep(p_now);$o$,
  $n$  begin
    v := v + app.unpaid_pickup_sweep(p_now);   -- 7672 (REQ-1377)
  exception when others then
    raise warning '7672: unpaid pickup sweep failed: %', sqlerrm;
  end;
  begin
    v := v + app.id_pickup_sweep(p_now);$n$);

-- 4. a renter who will be late or wants the car longer is first in the line, with what to answer
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure,
  $o$      null, case when x.kind in ('c', 'l') then 2 else 3 end);
    if v_id is null and v_role = 'sales' then$o$,
  $n$      null, case when x.kind = 'r' and app.says_late_or_longer(x.said) then 1 when x.kind in ('c', 'l') then 2 else 3 end);   -- 7672
    if v_id is null and v_role = 'sales' then$n$);

revoke all on function app.unpaid_near_pickup(bookings, timestamptz), app.unpaid_pickup_sweep(timestamptz), app.says_late_or_longer(text) from public, anon, authenticated;
grant execute on function app.unpaid_near_pickup(bookings, timestamptz), app.unpaid_pickup_sweep(timestamptz), app.says_late_or_longer(text) to service_role;
