-- 5731 (REQ-390, REQ-689, REQ-741). Two gaps found by the train 2 end-to-end run (release-21b, deposit link):
-- 1. 5642 sends the deposit hold link by email first, but the booking's Money tab and the field checklist read only
--    texted_at, so an emailed link showed nothing. app.deposit_link_state now also returns emailed_at.
-- 2. Five renter messages with a pay link still said "The card is entered in Stripe's own form" (Stripe closed the
--    account; cards are taken by Airwallex). They now name no processor, as 5642's email does.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '5731: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.deposit_link_state(uuid)'::regprocedure,
  $o$'texted_at', q.texted_at, 'opened_at'$o$, $n$'texted_at', q.texted_at, 'emailed_at', q.emailed_at, 'opened_at'$n$);

select pg_temp.patch_fn(f::regprocedure,
  $o$The card is entered in Stripe''s own form; CarmaCars never sees the card number.$o$,
  $n$The card is entered in our payment processor''s secure form; CarmaCars never sees the card number.$n$)
  from unnest(array['public.server_rolling_link_send(uuid, text)', 'app.payreq_send(uuid, jsonb)', 'public.server_balance_payreq_send(uuid, text)',
                    'public.server_deposit_link_send_pre5642(uuid, text)', 'public.server_deposit_link_send_pre2970(uuid, text)']) f;
