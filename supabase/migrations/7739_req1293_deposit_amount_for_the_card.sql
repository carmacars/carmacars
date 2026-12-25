-- 7739 (REQ-1293, seen live Dec 25): the pickup-day hold on a saved debit card asked the higher debit deposit, but the emails and
-- the deposit link said the credit card amount. The link then did not offer the saved card either (its amount was not that card's).
--   app.deposit_amount_said(booking): the one amount to say and to ask: the deposit taken, or the amount for the card on file
--   (or for cash and e-Transfer). app.deposit_card_amount(booking): the card part of it, for every link. Every email and "still needed" line reads it. An offer keeps its own amount.
-- No message is sent by this migration.
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text, p_times int default 1) returns void language plpgsql as $$
declare
  d text := pg_get_functiondef(p_fn);
  n int := (length(d) - length(replace(d, p_old, ''))) / length(p_old);
begin
  if n <> p_times then raise exception '7739: the text to change is % times in %, not %', n, p_fn, p_times; end if;
  execute replace(d, p_old, p_new);
end $$;

-- a hold on a card: the amount for the card on file (or the kind of card the renter chose), whatever the deposit's own method is
create function app.deposit_card_amount(b bookings) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.deposit_hold_amount(b, coalesce(app.deposit_auto_card(b) ->> 'funding', case when b.renter_pay_choice = 'debit' then 'debit' end, 'credit'))
$$;
revoke all on function app.deposit_card_amount(bookings) from public, anon, authenticated;
grant execute on function app.deposit_card_amount(bookings) to service_role;
comment on function app.deposit_card_amount(bookings) is 'REQ-1293 (7739): what a deposit hold asks on the card on file: more on a debit card where one is allowed.';

-- a deposit taken is said as taken; an e-Transfer that covers only a part of it is not (the rest is still needed)
create function app.deposit_amount_said(b bookings) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when coalesce(b.deposit_cents, 0) <= 0 or b.status::text in ('requested', 'offered', 'tentative') then b.deposit_cents
    else coalesce(
      (select d.amount_cents from deposits d where d.booking_id = b.id and d.status in ('held', 'captured', 'settled') and d.amount_cents >= b.deposit_cents
        order by d.created_at desc limit 1),
      case when b.deposit_pay_method in ('cash', 'e_transfer') then app.deposit_for_method(b, b.deposit_pay_method) else app.deposit_card_amount(b) end) end
$$;
revoke all on function app.deposit_amount_said(bookings) from public, anon, authenticated;
grant execute on function app.deposit_amount_said(bookings) to service_role;
comment on function app.deposit_amount_said(bookings) is 'REQ-1293 (7739): the deposit to say and to ask on a booking: what was taken, or the amount for the card on file, cash or e-Transfer.';

-- the links. A link the pay page asked again for another kind of card (server_payreq_hold_reset) stays live: never replaced while in use
select pg_temp.patch_fn('app.deposit_link_live(bookings)'::regprocedure, 'q.amount_cents = b.deposit_cents',
  $n$(q.amount_cents = app.deposit_card_amount(b)
                         or (q.last_error like 'hold_amount:%' and q.amount_cents in (b.deposit_cents, app.debit_deposit_cents(b))))$n$);
select pg_temp.patch_fn('public.server_deposit_link_payreq(uuid, text)'::regprocedure, 'b.deposit_cents', 'app.deposit_card_amount(b)', 2);
select pg_temp.patch_fn('app.payreq_create_pre0202(uuid, jsonb)'::regprocedure, 'v_amount := b.deposit_cents;', 'v_amount := app.deposit_card_amount(b);');
-- the daily link while the car is out with the deposit owed
select pg_temp.patch_fn('public.server_deposit_pending_link(uuid, text)'::regprocedure, 'x.amount_cents', 'app.deposit_card_amount(b)', 2);
-- the renter's pages: the walkthrough's deposit line, and "Deposit still owed" while the car is out
select pg_temp.patch_fn('app.deposit_pending_state(uuid)'::regprocedure, $o$'amount_cents', x.amount_cents$o$,
  $n$'amount_cents', (select app.deposit_card_amount(k) from bookings k where k.id = x.booking_id)$n$);
create function public.server_deposit_amount(p_booking uuid) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.deposit_amount_said(b) from bookings b where b.id = p_booking
$$;
revoke all on function public.server_deposit_amount(uuid) from public, anon, authenticated;
grant execute on function public.server_deposit_amount(uuid) to service_role;

-- the emails and texts
select pg_temp.patch_fn('app.ntf_booking_pre0681(uuid)'::regprocedure, $o$'deposit_amount', app.fmt_money(b.deposit_cents)$o$, $n$'deposit_amount', app.fmt_money(app.deposit_amount_said(b))$n$);
-- the live database wrapped this read in another order (6441 and 6552), so the text sits in another layer there: patch the one layer that has it
do $$
declare v_fn regprocedure[];
begin
  select array_agg(p.oid::regprocedure) into v_fn from pg_proc p
   where p.pronamespace = 'app'::regnamespace and p.proname like 'ntf\_payload%' and position('app.fmt_money(coalesce(b.deposit_cents, 0))' in p.prosrc) > 0;
  if coalesce(cardinality(v_fn), 0) <> 1 then raise exception '7739: the deposit amount is in % layers of ntf_payload, not 1', coalesce(cardinality(v_fn), 0); end if;
  perform pg_temp.patch_fn(v_fn[1], 'app.fmt_money(coalesce(b.deposit_cents, 0))', 'app.fmt_money(coalesce(app.deposit_amount_said(b), 0))');
end $$;
select pg_temp.patch_fn('app.record_deposit_declined(uuid, uuid, text, uuid, timestamptz)'::regprocedure, $o$'deposit_amount_cents', b.deposit_cents$o$, $n$'deposit_amount_cents', app.deposit_amount_said(b)$n$);

-- what is still needed: the renter's list, and the staff list at the handover
select pg_temp.patch_fn('app.renter_still_needed_pre2920(uuid)'::regprocedure, $o$'Deposit ' || app.fmt_money(b.deposit_cents)$o$, $n$'Deposit ' || app.fmt_money(app.deposit_amount_said(b))$n$);
select pg_temp.patch_fn('app.pickup_outstanding(uuid)'::regprocedure, 'to_char(b.deposit_cents / 100.0', 'to_char(app.deposit_amount_said(b) / 100.0');
