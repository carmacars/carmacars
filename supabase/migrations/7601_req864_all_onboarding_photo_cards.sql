-- REQ-864 (owner, Dec 11 2026: fix every open staff bug report). 6390 puts each onboarding car that still misses listing
-- photos on every field person's Today, but stopped at the 10 oldest. On Dec 24 the live site has 17 cars in onboarding, so
-- a newer one (the 2014 Taurus of the report) could be left out again. The stop is now 50 cars. SCHEMA_MARKER 7601.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7601: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.fx_today(uuid,date)'::regprocedure, 'order by v.created_at limit 10) x;', 'order by v.created_at limit 50) x;');
