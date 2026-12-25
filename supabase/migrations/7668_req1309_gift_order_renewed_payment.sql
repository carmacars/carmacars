-- REQ-1309: a gift card order whose card form timed out gets a renewed payment (the old one is cancelled at the processor first).
-- The order refused it ("not waiting for payment") until a day had passed. While it waits for payment it now takes the newest one.
-- The first of the order's payments to succeed makes the card active and is written on it; any later one finds the order no longer
-- waiting and is given back at once. So a payment that was given back can never make a card active, whichever payment the order holds.
-- (The order's id on a payment is written only by our server.) app.gift_order_paid is the live definition with that change and the line about a closed card.
create or replace function app.gift_order_intent(p_id uuid, p_intent text) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  update gift_cards set stripe_intent_id = p_intent where id = p_id and status = 'pending_payment';
  if not found and not exists (select 1 from gift_cards where id = p_id and stripe_intent_id = p_intent) then
    raise exception 'This gift card order is not waiting for payment' using errcode = '23514';
  end if;
end $$;

CREATE OR REPLACE FUNCTION app.gift_order_paid(p_id uuid, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app', 'pg_temp'
AS $function$
declare
  g gift_cards;
  v_now date := (now() at time zone 'America/Toronto')::date;
begin
  select * into g from gift_cards where id = p_id for update;
  if g.id is null then raise exception 'Gift card order not found' using errcode = 'P0002'; end if;
  if g.status = 'active' and g.stripe_intent_id = p ->> 'id' then return jsonb_build_object('ok', true, 'already', true, 'id', g.id); end if;
  -- its own payment read again after the card was voided or used up: never given back by itself, a person decides that
  if g.paid_at is not null and g.stripe_intent_id = p ->> 'id' then return jsonb_build_object('ok', false, 'reason', 'closed', 'message', 'This gift card is no longer active.'); end if;
  if g.status <> 'pending_payment' then return jsonb_build_object('ok', false, 'reason', 'not_pending', 'message', 'This gift card order is not waiting for payment.'); end if;
  if coalesce(p ->> 'status', '') <> 'succeeded' then return jsonb_build_object('ok', false, 'reason', 'not_paid', 'message', 'The card was not charged.'); end if;
  if lower(coalesce(p ->> 'currency', '')) <> 'cad' or (p ->> 'amount_cents')::bigint is distinct from g.initial_cents then
    return jsonb_build_object('ok', false, 'reason', 'amount_mismatch', 'message', 'The amount paid does not match the gift card. We will look into it and contact you.');
  end if;
  update gift_cards set status = 'active', stripe_intent_id = p ->> 'id', paid_at = now(), card_text = nullif(left(btrim(coalesce(p ->> 'card_text', '')), 60), '') where id = g.id returning * into g;
  insert into gift_card_ledger (gift_card_id, kind, amount_cents, created_by, reason) values (g.id, 'issue', g.initial_cents, g.buyer_user_id, 'Paid online');
  select * into g from gift_cards where id = g.id;
  perform app.gift_emit('renter_gift_card_receipt', g, 'paid', g.buyer_email, g.buyer_name, g.buyer_user_id, jsonb_build_object(
    'delivery_text', case when g.send_on is null or g.send_on <= v_now then 'Emailed today' else 'Emailed on ' || app.fmt_day(g.send_on) end,
    'payment_date', app.fmt_date(now()), 'card_text', coalesce(g.card_text, 'Card'), 'is_rental', g.kind = 'gifted_rental', 'rental_text', coalesce(g.rental_text, '')));
  perform app.gift_emit('staff_gift_card_sold', g, 'paid', null, null, null, jsonb_build_object('gift_kind', 'sold', 'buyer_name', coalesce(g.buyer_name, 'A buyer')));
  if g.send_on is null or g.send_on <= v_now then perform app.gift_deliver(g.id, null, false); end if;
  return jsonb_build_object('ok', true, 'id', g.id, 'code_last4', g.code_last4, 'view_token', g.view_token, 'amount_cents', g.initial_cents,
                            'recipient_name', g.recipient_name, 'send_on', g.send_on);
end $function$;

-- Review of 7610 and 7613 (REQ-1313, REQ-1314), two gaps:
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '7668: the text to change was not found in %', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;
-- 1. a booking signed on paper has no signature on file here, so a person could not confirm it when nothing is due
select pg_temp.patch_fn('app.nothing_due_ready(uuid)'::regprocedure,
$o$and app.sign_pay_state(b.id) ->> 'step' = 'pay'$o$,
$n$and (b.agreement_on_paper or app.sign_pay_state(b.id) ->> 'step' = 'pay')$n$);
-- 2. a link for the payment due now, opened before staff recorded that same payment, stayed payable for its 2 hours and would have
--    taken the next payment of the plan early: asked again just before the card is charged
select pg_temp.patch_fn('public.server_payreq_still_owed(uuid)'::regprocedure,
$o$  return jsonb_build_object('ok', true, 'owed_cents', v_owed);
end $o$,
$n$  if q.reason = 'the payment due on your booking' and q.amount_cents > coalesce(app.renter_plan_due(q.booking_id), v_owed) then
    return jsonb_build_object('ok', false, 'owed_cents', v_owed,
      'message', 'The payment due on your booking has changed: nothing was charged. Your booking page shows what is due now.');
  end if;
  return jsonb_build_object('ok', true, 'owed_cents', v_owed);
end $n$);
