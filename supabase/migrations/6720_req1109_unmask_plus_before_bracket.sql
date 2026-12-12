-- 6720 (REQ-1109, REQ-770 hotfix, Dec 12: Sales staff could not Call or Text a renter from a booking request: "Open the record again and
-- press Call or Text there"). A renter's number stored as "+(647) 555-1234" (a plus with no country code) is shown masked as
-- "+(647) •••-••34": the mask keeps the plus (it takes it as the character before the number) but the kept mask and the
-- record's own mask are "(647) •••-••34", so the button's text matched nothing and the call never started.
-- The server now drops a plus that stands directly before a bracket before it compares. No applied migration is edited.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6720: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.phone_unmask_for(uuid,jsonb,boolean)'::regprocedure,
  $o$v_masked text := btrim(coalesce(p ->> 'masked', ''));$o$,
  $n$v_masked text := regexp_replace(btrim(coalesce(p ->> 'masked', '')), '^\+(?=\()', '');$n$);
