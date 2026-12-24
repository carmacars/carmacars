-- 7466 (REQ-1314, Dec 24 2026): what the renter's booking page says about the money after the pickup.
-- Renters asked by text and chat, for days, when their deposit comes back, what a charge after the trip is, and what is due
-- next on a rental paid in parts. The database knew each answer; the page did not show it. One read for the booking's renter:
--   deposit  the deposit as it stands (taken, being checked, partly kept, held back, on its way, given back) with the day it is
--            promised by (app.deposit_release_reminders) and which of our two checks is done (1010),
--   charges  the charges added after the booking and issued to the renter, with what the deposit paid of each,
--   refunds  the refunds of a cancellation, and any other refund once approved, with the day each is due,
--   plan     the payments of a rental paid weekly, every 2 weeks or monthly (app.booking_pay_schedule).
-- Read only: it changes nothing, moves no money and sends nothing.
-- What is paid of the rental itself: its price less what a pay link would still ask for (app.payreq_part_max). The schedule's
-- own paid_cents is not used: it also counts extensions, add-ons, tolls and charges after the trip, which pay no instalment.
create function app.renter_plan_paid(p_booking uuid, p_owed bigint) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select greatest(p_owed - app.payreq_part_max(p_booking, 'balance'), 0)
$$;
comment on function app.renter_plan_paid(uuid, bigint) is 'What is paid of the rental price itself on a payment plan, without extensions, add-ons, tolls and later charges (7466, REQ-1314).';
revoke all on function app.renter_plan_paid(uuid, bigint) from public, anon, authenticated;
grant execute on function app.renter_plan_paid(uuid, bigint) to service_role;

-- The part of a payment plan due by now: the first payment and every payment whose day has come, less what is paid of the
-- rental. Never more than what is open.
create function app.renter_plan_due(p_booking uuid, p_now timestamptz default now()) returns bigint
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  ps jsonb := app.booking_pay_schedule(p_booking, p_now);
  v_open bigint := app.payreq_part_max(p_booking, 'balance');
begin
  if ps ->> 'plan' is null or ps ->> 'plan' not in ('weekly', 'biweekly', 'monthly') or jsonb_array_length(coalesce(ps -> 'schedule', '[]'::jsonb)) < 2 then return null; end if;
  return least(v_open,
    greatest((select coalesce(sum((x ->> 'cents')::bigint), 0) from jsonb_array_elements(ps -> 'schedule') x
               where (x ->> 'seq')::integer = 1 or (x ->> 'due_at')::timestamptz <= p_now) - app.renter_plan_paid(p_booking, (ps ->> 'owed_cents')::bigint), 0));
end $$;
comment on function app.renter_plan_due(uuid, timestamptz) is 'The part of the open balance due by now on a rental paid weekly, every 2 weeks or monthly; null without such a plan (7466, REQ-1314).';
revoke all on function app.renter_plan_due(uuid, timestamptz) from public, anon, authenticated;
grant execute on function app.renter_plan_due(uuid, timestamptz) to service_role;

create function public.server_renter_after_trip(p_booking uuid, p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  d deposits;
  ps jsonb;
  v_paid bigint;
begin
  perform app.assert_booking_renter(p_booking, p_by);
  select * into b from bookings where id = p_booking;
  select * into d from deposits where booking_id = b.id and status not in ('pending', 'failed') order by created_at desc limit 1;
  ps := app.booking_pay_schedule(b.id);
  v_paid := app.renter_plan_paid(b.id, (ps ->> 'owed_cents')::bigint);
  return jsonb_build_object(
    'deposit', jsonb_build_object(
      'required_cents', case when b.booking_type::text = 'owner' then 0 else coalesce(app.deposit_for_method(b, coalesce(b.deposit_pay_method, 'card')), 0) end, 'waived', b.deposit_waived_at is not null, 'pay_method', b.deposit_pay_method, 'days', (app.settings()).deposit_release_reminder_days,
      'taken', case when d.id is null then null else jsonb_build_object(
        'status', d.status, 'amount_cents', d.amount_cents, 'method', d.method, 'paid_method', d.paid_method,
        'card', (select coalesce(initcap(p.card_brand) || ' ending ' || p.card_last4, 'card ending ' || p.card_last4) from payments p where p.id = d.hold_payment_id),
        'kept_cents', d.applied_cents, 'released_cents', d.released_cents, 'released_at', d.released_at,
        'held_back_cents', d.held_back_cents, 'held_back_until', d.held_back_until,
        -- the money itself: a release or refund written but not finished at the bank yet
        'sending', exists (select 1 from payments p where p.booking_id = b.id and p.purpose = 'deposit' and p.kind in ('release', 'refund') and p.status = 'pending'),
        'lapsed', d.hold_lapsed_at is not null,
        'due_on', (select x.due_on from app.deposit_release_reminders() x where x.deposit_id = d.id)) end,
      'car_checked', (select r.fleet_done_at is not null from deposit_reviews r where r.booking_id = b.id),
      'tolls_checked', (select r.finance_done_at is not null from deposit_reviews r where r.booking_id = b.id)),
    'charges', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'type', l.charge_type, 'label', coalesce(nullif(btrim(l.description), ''), f.label),
        'cents', l.amount_cents + l.hst_cents, 'on', l.created_at,
        'from_deposit_cents', coalesce((select sum(e.amount_cents) from deposit_events e where e.line_item_id = l.id and e.kind = 'applied'), 0),
        'paid', l.payment_id is not null and exists (select 1 from payments p where p.id = l.payment_id and p.status = 'succeeded')) order by l.created_at, l.id)
      from booking_line_items l join fee_types f on f.code = l.charge_type
     where l.booking_id = b.id and l.stage in ('check_in', 'after_return', 'on_decline') and l.voided_at is null and l.charged_to_renter
       and (l.statement_id is not null or l.payment_id is not null) and l.charge_type <> 'deposit'), '[]'::jsonb),
    'refunds', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'cents', r.amount_cents, 'status', r.status, 'due_by', r.due_by, 'paid_at', r.paid_at,
        'method', (select p.method from payments p where p.id = r.payment_id)) order by r.created_at)
      from refunds r where r.booking_id = b.id and r.amount_cents > 0
       and (r.status in ('approved', 'processing', 'paid', 'failed') or (r.status = 'pending_approval' and r.reason in ('cancellation', 'carmacars_cancelled')))), '[]'::jsonb),
    'plan', case when ps ->> 'plan' in ('weekly', 'biweekly', 'monthly') and jsonb_array_length(coalesce(ps -> 'schedule', '[]'::jsonb)) > 1
                 then jsonb_build_object('every', ps ->> 'plan', 'paid_cents', v_paid, 'open_cents', (ps ->> 'owed_cents')::bigint - v_paid, 'due_cents', app.renter_plan_due(b.id),
                        'rows', (select jsonb_agg(jsonb_build_object('seq', x -> 'seq', 'due_at', x -> 'due_at', 'cents', x -> 'cents',
                                   'paid', (x ->> 'through_cents')::bigint <= v_paid) order by (x ->> 'seq')::integer) from jsonb_array_elements(ps -> 'schedule') x)) end);
end $$;
comment on function public.server_renter_after_trip(uuid, uuid) is 'The renter''s own booking (7466, REQ-1314): the deposit as it stands and the day it is promised by, the charges issued after the booking, the refunds and the payment plan. Read only.';
revoke all on function public.server_renter_after_trip(uuid, uuid) from public, anon, authenticated;
grant execute on function public.server_renter_after_trip(uuid, uuid) to service_role;
