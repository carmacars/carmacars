-- 7227 (REQ-1220, Dec 18): the office agent accounts (6341: Agent Fleet, Agent Sales, Agent Growth, Agent General Admin tasks) are
-- Admin users, so app.owner_names() counted "agent" and their full names as owner names, and the outbound text filter turned the
-- word "agent" in a text ("CarmaCars ({{agent}}): your car is waiting...") into "our team". They are not people: no address
-- that ends in @agents.invalid is an owner name.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7227: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.owner_names()'::regprocedure,
  'where not app.is_test_user(u.id)',
  'where not app.is_test_user(u.id) and lower(u.email) not like ''%@agents.invalid''');
