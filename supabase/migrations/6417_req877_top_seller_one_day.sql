-- 6417 (REQ-877 follow-up, Abbas Dec 11 22:17 UTC): "The top seller of the month should get 1 free day, not 2."
-- The setting staff_perk_top_seller_days becomes 1 (default and the live row), and the monthly job's notice says the number of days, not "a free weekend".
-- SCHEMA_MARKER 6417.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6417: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

alter table program_settings alter column staff_perk_top_seller_days set default 1;
update program_settings set staff_perk_top_seller_days = 1 where staff_perk_top_seller_days <> 1;
select set_config('app.settings_gen', gen_random_uuid()::text, true);
comment on column program_settings.staff_perk_top_seller_days is 'Staff rewards (3261, 6417): free days for the top seller of the month (1 by default).';

select pg_temp.patch_fn('app.job_staff_perks(timestamptz)'::regprocedure,
  $o$format('Top seller of %s: a free weekend', to_char(v_last, 'FMMonth'))$o$,
  $n$format('Top seller of %s: %s free rental day%s', to_char(v_last, 'FMMonth'), s.staff_perk_top_seller_days, case when s.staff_perk_top_seller_days = 1 then '' else 's' end)$n$);
select pg_temp.patch_fn('app.job_staff_perks(timestamptz)'::regprocedure,
  $o$You have %s free rental days for a weekend.$o$,
  $n$You have %s free rental day(s) to use.$n$);
