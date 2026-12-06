-- Train 3 security audit fixes (99_r35sec, 99_r48sec): a definer trigger function closed to PUBLIC, four join-path indexes,
-- and pg_temp last in the search_path of every definer function that lacks it (6060, 6090, 6140 and 6141 functions).
revoke execute on function app.payouts_release() from public;
grant execute on function app.payouts_release() to service_role;

create index if not exists handover_readings_on_behalf_of on handover_readings (on_behalf_of);
create index if not exists payouts_call_deck on payouts (call_deck_id);
create index if not exists payouts_field_pay_line on payouts (field_pay_line_id);
create index if not exists payouts_referral_partner on payouts (referral_partner_id);

do $$
declare r record; sp text;
begin
  for r in
    select p.oid, p.oid::regprocedure as sig,
           (select substr(c, length('search_path=') + 1) from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%') as cur
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where p.prosecdef and n.nspname in ('public', 'app')
       and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c ~ '^search_path=.*, pg_temp$')
  loop
    sp := coalesce(nullif(regexp_replace(coalesce(r.cur, ''), '(,\s*)?pg_temp\s*$', ''), ''), 'public');
    execute format('alter function %s set search_path = %s, pg_temp', r.sig, sp);
  end loop;
end $$;
