-- REQ-352 (Oct 27): renters earn points on completed, fully paid rentals; a refund takes the points back.
-- Before: app.rewards_on_close (0214, 1305) gave the rental's points when the booking closed, whether or not the renter had
-- paid in full, and a refund of the rental after that left the points in place (only an Admin's Reverse took them back).
-- Now:
--   1. A closed booking earns its points only when nothing is owed on the rental and the fees (app.booking_owed_cents,
--      6770, the Money tab's figure). A booking closed with money owed earns them when the last payment is recorded
--      (a trigger on payments; each award is once, by its source key, as before).
--   2. A refund of the rental or the fees (payments for booking_total, extension, addon: the parts app.booking_owed_cents
--      counts; never the deposit, a tip, damage, tolls or later charges) on a booking that earned rental points takes back
--      the same share of those points (and of the rebook points, 1305) as the share of the rental payments refunded so
--      far: the target is round(earned * refunded / paid) less what was already taken back by any path (an earlier refund
--      or an Admin's Reverse), never more than earned in total and never below a zero balance. A rental refunded in full
--      is marked reversed, so it no longer counts toward the tier. Each refund is reversed once per entry (source key
--      refund:<payment id>, refund-rebook:<payment id>).
--   3. An Admin's Reverse (rewards_reverse, 0214) takes back only what is still standing: earned less what refunds took.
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

-- the payments of the rental and the fees (what app.booking_owed_cents counts)
create function app.rewards_rental_purpose(p_purpose text) returns boolean
language sql immutable set search_path = public, app, pg_temp as $$
  select coalesce(p_purpose in ('booking_total', 'extension', 'addon'), false)
$$;
revoke all on function app.rewards_rental_purpose(text) from public, anon, authenticated;
grant execute on function app.rewards_rental_purpose(text) to service_role;

-- the points of an earn entry already taken back, by any path (a refund, an Admin's Reverse): a positive number
create function app.rewards_reversed_of(p_entry uuid) returns integer
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(-sum(l.points), 0)::int from reward_ledger l where l.kind = 'reverse' and (l.meta ->> 'entry') = p_entry::text
$$;
revoke all on function app.rewards_reversed_of(uuid) from public, anon, authenticated;
grant execute on function app.rewards_reversed_of(uuid) to service_role;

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
  v_refunded bigint;
  v_done integer;
  v_pts integer;
  v_total integer := 0;
begin
  select * into r from payments where id = p_refund;
  if r.id is null or r.kind <> 'refund' or r.status <> 'succeeded' or r.booking_id is null or not app.rewards_rental_purpose(r.purpose) then return 0; end if;
  select coalesce(sum(p.amount_cents), 0) into v_paid from payments p
   where p.booking_id = r.booking_id and p.status = 'succeeded' and p.kind in ('charge', 'capture') and app.rewards_rental_purpose(p.purpose);
  if v_paid <= 0 then return 0; end if;
  select coalesce(sum(p.amount_cents), 0) into v_refunded from payments p
   where p.booking_id = r.booking_id and p.status = 'succeeded' and p.kind = 'refund' and app.rewards_rental_purpose(p.purpose);
  for e in select * from reward_ledger l where l.kind = 'earn' and l.source_key in ('rental:' || r.booking_id, 'rebook:' || r.booking_id) and l.reversed_at is null
            order by l.source_key for update loop
    -- the share refunded so far, rounded once on the total, less what any path already took back
    v_done := app.rewards_reversed_of(e.id);
    v_pts := least(round(e.points::numeric * least(v_refunded, v_paid) / v_paid)::int - v_done, e.points - v_done, greatest(app.rewards_balance(e.renter_id), 0));
    continue when v_pts <= 0;
    insert into reward_ledger (renter_id, points, kind, action, source_key, booking_id, reason, meta)
    values (e.renter_id, -v_pts, 'reverse', e.action, case when e.action = 'rental' then 'refund:' else 'refund-' || e.action || ':' end || r.id, r.booking_id,
            'Refund on booking ' || coalesce((select booking_number from bookings where id = r.booking_id), '') || ': points taken back',
            jsonb_build_object('entry', e.id, 'refund_id', r.id, 'refund_cents', r.amount_cents))
    on conflict (source_key) do nothing;
    continue when not found;
    if v_done + v_pts >= e.points then update reward_ledger set reversed_at = now() where id = e.id; end if;
    if e.action = 'rental' then perform app.rewards_sync_tier(e.renter_id); end if;
    v_total := v_total + v_pts;
  end loop;
  return v_total;
end $$;
revoke all on function app.rewards_refund_reverse(uuid) from public, anon, authenticated;
grant execute on function app.rewards_refund_reverse(uuid) to service_role;

create function app.rewards_payments_after() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  begin
    if new.kind = 'refund' then
      perform app.rewards_refund_reverse(new.id);
    elsif new.kind in ('charge', 'capture') and app.rewards_rental_purpose(new.purpose)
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

-- ================================================================ 3. an Admin's Reverse takes back only what is still standing
alter function app.rewards_admin_do(uuid, text, jsonb) rename to rewards_admin_do_pre7102;
create function app.rewards_admin_do(p_by uuid, p_name text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  l reward_ledger;
  v_reason text := nullif(btrim(coalesce(p ->> 'reason', '')), '');
  v_done integer;
begin
  if p_name <> 'rewards_reverse' then return app.rewards_admin_do_pre7102(p_by, p_name, p); end if;
  perform app.assert_admin(p_by);
  if v_reason is null then raise exception 'Write the reason (for example: referral fraud)' using errcode = '22023'; end if;
  select * into l from reward_ledger where id = nullif(p ->> 'id', '')::uuid for update;
  if l.id is null then raise exception 'Entry not found' using errcode = 'P0002'; end if;
  if l.kind <> 'earn' and l.kind <> 'adjust' then raise exception 'Only points earned or added can be reversed' using errcode = '22023'; end if;
  v_done := case when l.points > 0 then app.rewards_reversed_of(l.id) else 0 end;
  if l.reversed_at is not null or (l.points > 0 and v_done >= l.points) then raise exception 'Already reversed' using errcode = '23505'; end if;
  update reward_ledger set reversed_at = now() where id = l.id;
  insert into reward_ledger (renter_id, points, kind, action, source_key, booking_id, reason, created_by, meta)
  values (l.renter_id, -(l.points - v_done), 'reverse', l.action, 'reverse:' || l.id, l.booking_id, 'Reversed: ' || v_reason, p_by,
          jsonb_build_object('entry', l.id) || case when v_done > 0 then jsonb_build_object('already_reversed', v_done) else '{}'::jsonb end);
  if l.action = 'review_site' then update reviews set reward_points = false where booking_id = l.booking_id and reward_points; end if;
  if l.action = 'rental' then perform app.rewards_sync_tier(l.renter_id); end if;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after) values (p_by, p_name, 'reward_ledger', l.id::text, jsonb_build_object('reason', v_reason));
  return jsonb_build_object('reversed', l.id, 'balance', app.rewards_balance(l.renter_id));
end $$;
select pg_temp.copy_grants('app.rewards_admin_do(uuid, text, jsonb)'::regprocedure, 'app.rewards_admin_do_pre7102(uuid, text, jsonb)'::regprocedure);
revoke all on function app.rewards_admin_do_pre7102(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function app.rewards_admin_do_pre7102(uuid, text, jsonb) to service_role;
