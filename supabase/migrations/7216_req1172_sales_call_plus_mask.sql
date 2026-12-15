-- 7216 (REQ-1172, owner Dec 15: "Salespeople cant seem to call"). A Sales rep pressed Call on a booking request and the
-- phone sheet said "Open the record again and press Call or Text there"; no call started.
-- Cause: numbers are stored as "+16475550134". app.mask_phone_text (0970) finds a number with a regex whose first group is
-- the character before the number. PostgreSQL prefers the longest first group, so on "+1647..." it took the "+" as that
-- character and the number as "1647...": the "+" stayed on screen and the rep saw "+(647) •••-••34". The Call and Text
-- buttons send what was shown; app.phone_unmask_for compares it with app.phone_mask_display, which gives "(647) •••-••34",
-- so the record, the kept masks and the people lookups all missed, and every Sales call or text to a "+1" number failed.
-- Fix: (1) the "+" goes with the number when it is masked (as the "(" already did), so the screen shows "(647) •••-••34";
-- (2) phone_unmask_for drops a leading "+" or "+1" before the bracket, so pages already open (and the app) work at once.
-- No applied migration is edited: both functions are patched from their live definitions.
set local check_function_bodies = off;

create or replace function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7216: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.mask_phone_text(uuid,text,text)'::regprocedure,
  $o$case when m[1] = '(' then '(' || m[2] else m[2] end$o$,
  $n$case when m[1] in ('(', '+') then m[1] || m[2] else m[2] end$n$);

select pg_temp.patch_fn('app.phone_unmask_for(uuid,jsonb,boolean)'::regprocedure,
  $o$begin
  if v_masked = '' then$o$,
  $n$begin
  -- 7216: "+(647) •••-••34" (a page masked before 7216) is the same number as "(647) •••-••34"
  v_masked := regexp_replace(v_masked, '^\+\s*(1\s*)?\(', '(');
  if v_masked = '' then$n$);

revoke all on function app.phone_unmask_for(uuid, jsonb, boolean) from public, anon, authenticated;
grant execute on function app.phone_unmask_for(uuid, jsonb, boolean) to service_role;
