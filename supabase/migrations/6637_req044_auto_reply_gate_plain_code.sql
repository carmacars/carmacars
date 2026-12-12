-- REQ-044 (Abbas Nov 26: "auto replies work for texts and socials; find why they stopped"). Two causes, this is the database half.
-- The auto-reply answer is chosen by plain code since REQ-835 (web/src/features/auto-reply/faq.ts pickAnswer): no model is called. The gate
-- (public.server_auto_reply_gate, 2110, patched in 2751 and 5091) still asked app.ai_allow('faq_reply', 400), the AI allowance of the day,
-- before it let any text, email, WhatsApp, Messenger or Instagram question through. An answer that costs no AI must not wait on an AI
-- allowance (the allowance is empty whenever the Workers AI spend stop or the local-only route has no model). The gate keeps its other
-- rules: channel on, the sender's answers of the day, a person already talking with them, opted out, staff number.
-- The other cause (the 90% confidence bar against a word-cover score) is fixed in code: faq.ts pickAnswer returns 1 when its rules pass.
-- No applied migration is edited: the function is patched in place.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6637: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('public.server_auto_reply_gate(jsonb)'::regprocedure,
  $o$v_b := app.ai_allow('faq_reply', 400);
  if v_b is null or not coalesce((v_b ->> 'ok')::boolean, false) then$o$,
  $n$-- 6637 (REQ-044): the answer is plain code (REQ-835), so no AI allowance is asked
  if false then$n$);
