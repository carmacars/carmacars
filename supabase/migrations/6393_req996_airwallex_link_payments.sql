-- 6393 (REQ-996, Dec 11 2026): an Airwallex payment-link payment can be recorded on its booking.
-- 1. CC-10850 ($500, int_uspdlp2llhoxfbj4pnv): a link payment came back with no card, and linking refused it with "Stripe
--    shows no card on this payment". The website now reads the card from the payment's attempts when the payment itself
--    has none (web/src/integrations/payments/airwallex.ts). If Airwallex still shows no card, the message names Airwallex.
-- 2. CC-10843 ($214.53, int_uspdpxxschoylk5q1oe): the coverage is the renter's credit card, so the rental must be paid on
--    that card, and recording asks someone to confirm it is the same card. The connector's airwallex_record_paid had no way
--    to say so. It now takes same_card (the Admin checked the card), which goes through to the same check (0203).
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6393: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.link_stripe_payment(uuid,jsonb)'::regprocedure,
  $o$raise exception 'Stripe shows no card on this payment: record it with Record a payment instead' using errcode = '23514';$o$,
  $n$raise exception 'Airwallex shows no card on this payment: record it with Record a payment instead' using errcode = '23514';$n$);

select pg_temp.patch_fn('public.server_stripe_link_untied(uuid,uuid,jsonb)'::regprocedure,
  $o$then raise exception 'Stripe shows no card on this payment: record it with Record a payment instead' using errcode = '23514'; end if;$o$,
  $n$then raise exception 'Airwallex shows no card on this payment: record it with Record a payment instead' using errcode = '23514'; end if;$n$);
select pg_temp.patch_fn('public.server_stripe_link_untied(uuid,uuid,jsonb)'::regprocedure,
  $o$r := app.link_stripe_payment(p_by, jsonb_build_object('booking', b.id, 'as', plan ->> 'as', 'verified', v, 'note', v_note));$o$,
  $n$r := app.link_stripe_payment(p_by, jsonb_build_object('booking', b.id, 'as', plan ->> 'as', 'verified', v, 'note', v_note,
           'same_card', coalesce((v ->> 'same_card')::boolean, false)));$n$);
select pg_temp.patch_fn('public.server_stripe_link_untied(uuid,uuid,jsonb)'::regprocedure,
  $o$'source', 'dashboard', 'stripe_id', v_intent, 'verified', v || jsonb_build_object('amount_cents', (plan ->> 'rental_cents')::bigint), 'note', v_note));$o$,
  $n$'source', 'dashboard', 'stripe_id', v_intent, 'verified', v || jsonb_build_object('amount_cents', (plan ->> 'rental_cents')::bigint), 'note', v_note,
           'same_card', coalesce((v ->> 'same_card')::boolean, false)));$n$);

-- the connector keeps same_card in the confirmed call's parameters
select pg_temp.patch_fn('app.api_call_pre5830(text,text,jsonb,text)'::regprocedure,
  $o$v_params := jsonb_build_object('id', v_rec ->> 'booking_id', 'booking_number', v_target, 'payment_intent', v_args ->> 'payment_intent');$o$,
  $n$v_params := jsonb_build_object('id', v_rec ->> 'booking_id', 'booking_number', v_target, 'payment_intent', v_args ->> 'payment_intent',
                                  'same_card', coalesce((v_args ->> 'same_card')::boolean, false));$n$);
