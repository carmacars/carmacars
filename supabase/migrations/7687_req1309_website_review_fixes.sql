-- REQ-1309, REQ-1313, REQ-1314 (Dec 25): three gaps the review of the website release found, all on the renter's money pages.
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '7687: the text to change was not found in %', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;
-- 1. a gift card's own payment read again after the card was voided or used up: never given back by itself, a person decides that
select pg_temp.patch_fn('app.gift_order_paid(uuid, jsonb)'::regprocedure,
$o$  if g.status <> 'pending_payment' then return jsonb_build_object('ok', false, 'reason', 'not_pending'$o$,
$n$  if g.paid_at is not null and g.stripe_intent_id = p ->> 'id' then return jsonb_build_object('ok', false, 'reason', 'closed', 'message', 'This gift card is no longer active.'); end if;
  if g.status <> 'pending_payment' then return jsonb_build_object('ok', false, 'reason', 'not_pending'$n$);
-- 2. a booking signed on paper has no signature on file here, so a person could not confirm it when nothing is due
select pg_temp.patch_fn('app.nothing_due_ready(uuid)'::regprocedure,
$o$and app.sign_pay_state(b.id) ->> 'step' = 'pay'$o$,
$n$and (b.agreement_on_paper or app.sign_pay_state(b.id) ->> 'step' = 'pay')$n$);
-- 3. a link for the payment due now, opened before staff recorded that same payment, stayed payable for its 2 hours and would have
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
