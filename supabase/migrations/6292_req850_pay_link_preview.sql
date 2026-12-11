-- REQ-850: the airwallex_payment_link preview says what the tool now does: the website's own pay page, open 3 days.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6292: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.api_call_pre5830(text, text, jsonb, text)'::regprocedure,
  'Make an Airwallex payment link of %s for booking %s (one use, expires in 7 days). Nothing is sent to the renter: you send the link.',
  'Make a payment link of %s for booking %s: the website''s own pay page (one use, open for 3 days). Nothing is sent to the renter: you send the link.');
