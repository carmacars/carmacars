-- 6700 (REQ-1087 hotfix): 6674 wrote format('Not opened. %.0s%s', ...) in app.job_staff_alerts. Postgres format() has no
-- precision ("%.0s" is not a type specifier), so the job failed every minute and no staff alert was made. The text is now a
-- positional format ('Not opened. %2$s'): the same wording, the name argument left unused.
-- SCHEMA_MARKER 6700. No applied migration is edited: the live function is patched.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6700: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.job_staff_alerts(timestamptz)'::regprocedure,
  $o$'Not opened. %.0s%s'$o$,
  $n$'Not opened. %2$s'$n$);
