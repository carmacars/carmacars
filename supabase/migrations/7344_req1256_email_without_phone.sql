-- 7344 (REQ-1256, BR-501): a lead or request with no phone number to call is not held to "call first".
-- BR-501 ([person 68] P, Dec 20): "Email is the only contact method because owner lead did not provide phone number. But does not
-- let me email because i didn't call first." app.contact_blocked (6400) asked for a call attempt even when there was no number
-- to dial. With no number it now answers false, so Text and Email come on at once; the screens and lead_contact read it.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7344: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.contact_blocked(uuid,uuid,uuid,text)'::regprocedure,
  'return not app.call_attempted(p_by, l.id, p_renter, v_num);',
  'if v_num is null then return false; end if;
  return not app.call_attempted(p_by, l.id, p_renter, v_num);');
