-- REQ-352 (Oct 27): renters earn points on completed, fully paid rentals; a refund takes the points back.
-- Before: app.rewards_on_close (0214, 1305) gave the rental's points when the booking closed, whether or not the renter had
-- paid in full, and a refund of the rental after that left the points in place (only an Admin's Reverse took them back).
-- Now:
--   1. A closed booking earns its points only when nothing is owed on the rental and the fees (app.booking_owed_cents,
--      6770, the Money tab's figure). A booking closed with money owed earns them when the last payment is recorded
--      (a trigger on payments; each award is once, by its source key, as before).
--   2. A refund of the rental or the fees (not the deposit, not a tip) on a booking that earned rental points takes back
--      the same share of those points as the share of the rental payments refunded, never more than the points still
--      standing for that rental and never below a zero balance. A rental refunded in full is marked reversed, so it no
--      longer counts toward the tier. Each refund is reversed once (source key refund:<payment id>).
-- Neither step ever blocks a payment or a booking (errors are warnings). No applied migration is edited.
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

-- ================================================================ 1. earned only when paid in full
alter function app.rewards_on_close(uuid) rename to rewards_on_close_pre7102;
create function app.rewards_on_close(p_booking uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if app.booking_owed_cents(p_booking) > 0 then return jsonb_build_object('waiting', 'not paid in full'); end if;
  return app.rewards_on_close_pre7102(p_booking);
end $$;
select pg_temp.copy_grants('app.rewards_on_close(uuid)'::regprocedure, 'app.rewards_on_close_pre7102(uuid)'::regprocedure);
revoke all on function app.rewards_on_close_pre7102(uuid) from public, anon, authenticated;
grant execute on function app.rewards_on_close_pre7102(uuid) to service_role;

-- ================================================================ 2. a refund takes its share of the points back
create function app.rewards_refund_reverse(p_refund uuid) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r payments;
  e reward_ledger;
  v_paid bigint;
  v_left integer;
  v_pts integer;
begin
  select * into r from payments where id = p_refund;
  if r.id is null or r.kind <> 'refund' or r.status <> 'succeeded' or r.booking_id is null or r.purpose in ('deposit', 'tip') then return 0; end if;
  select * into e from reward_ledger where source_key = 'rental:' || r.booking_id and kind = 'earn' for update;
  if e.id is null or e.reversed_at is not null then return 0; end if;
  select coalesce(sum(p.amount_cents), 0) into v_paid from payments p
   where p.booking_id = r.booking_id and p.status = 'succeeded' and p.kind in ('charge', 'capture') and p.purpose not in ('deposit', 'tip');
  if v_paid <= 0 then return 0; end if;
  -- the points still standing for this rental: earned, less what earlier refunds took back
  v_left := e.points + coalesce((select sum(l.points) from reward_ledger l where l.kind = 'reverse' and l.action = 'rental' and (l.meta ->> 'entry') = e.id::text), 0)::int;
  v_pts := least(v_left, ceil(e.points::numeric * least(r.amount_cents, v_paid) / v_paid)::int, greatest(app.rewards_balance(e.renter_id), 0));
  if v_pts <= 0 then return 0; end if;
  insert into reward_ledger (renter_id, points, kind, action, source_key, booking_id, reason, meta)
  values (e.renter_id, -v_pts, 'reverse', 'rental', 'refund:' || r.id, r.booking_id,
          'Refund on booking ' || coalesce((select booking_number from bookings where id = r.booking_id), '') || ': points taken back',
          jsonb_build_object('entry', e.id, 'refund_id', r.id, 'refund_cents', r.amount_cents))
  on conflict (source_key) do nothing;
  if not found then return 0; end if;
  if v_left - v_pts <= 0 then update reward_ledger set reversed_at = now() where id = e.id; end if;
  perform app.rewards_sync_tier(e.renter_id);
  return v_pts;
end $$;
revoke all on function app.rewards_refund_reverse(uuid) from public, anon, authenticated;
grant execute on function app.rewards_refund_reverse(uuid) to service_role;

create function app.rewards_payments_after() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  begin
    if new.kind = 'refund' then
      perform app.rewards_refund_reverse(new.id);
    elsif new.kind in ('charge', 'capture') and new.purpose not in ('deposit', 'tip')
          and exists (select 1 from bookings b where b.id = new.booking_id and b.status = 'closed') then
      perform app.rewards_on_close(new.booking_id);   -- a closed booking paid in full now earns its points
    end if;
  exception when others then
    raise warning 'rewards: payment % not applied: %', new.id, sqlerrm;   -- points never block a payment
  end;
  return null;
end $$;
revoke all on function app.rewards_payments_after() from public, anon, authenticated;
grant execute on function app.rewards_payments_after() to service_role;

-- at commit, once the payment and the booking's other rows are in place
create constraint trigger payments_rewards after insert or update of status on payments
  deferrable initially deferred for each row when (new.status = 'succeeded' and new.booking_id is not null)
  execute function app.rewards_payments_after();
