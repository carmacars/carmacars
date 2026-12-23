-- 7405 (REQ-938, REQ-940, Dec 22 2026): the staff Leads page answered "The system was busy" (E-J3LQFZ, Dec 22 22:13Z). Measured on the live server: for
-- one Sales person app.sales_leads took 5.8 s and app.sales_dashboard 2.4 s, because the questions about the person (role, onboarded) and
-- about each lead were asked by small sql functions, planned again on every call, for each of about 600 leads. No rule changes here:
-- the same functions in plpgsql keep their plan, and the onboarding check asks its slow setting last.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7405: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;
-- a function in language sql is planned again on every call from another function; in plpgsql its plan is kept. The query is not changed.
create function pg_temp.keep_plan(p_sig regprocedure) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig); v_src text; v_lang text; v_set boolean;
begin
  select p.prosrc, l.lanname, p.proretset into v_src, v_lang, v_set from pg_proc p join pg_language l on l.oid = p.prolang where p.oid = p_sig;
  if v_lang <> 'sql' or v_set then raise exception '7405: % is not a one value sql function', p_sig; end if;
  d := replace(d, E'\n LANGUAGE sql\n', E'\n LANGUAGE plpgsql\n');
  d := replace(d, '$function$' || v_src || '$function$', E'$function$\nbegin\n  return (' || rtrim(btrim(v_src, E' \n'), ';') || E'\n  );\nend $function$');
  execute d;
end $$;
select pg_temp.keep_plan(f) from unnest(array[
  'app.sl_sees(uuid, leads)', 'app.sl_type(leads)', 'app.sl_is_chat(leads)', 'app.sl_listed(leads)', 'app.sl_listed_pre3230(leads)', 'app.sl_route_ok(uuid, leads, timestamptz)', 'app.lead_visible_to_sales(text, uuid, uuid, jsonb, uuid)',
  'app.user_is_admin(uuid)', 'app.user_va_has(uuid, text[])', 'app.staff_gate_ok(uuid)', 'app.staff_fully_onboarded(uuid)', 'app.staff_is_test(uuid)', 'app.email_is_test(text)', 'app.lead_hold_role(uuid)',
  'app.sl_source(leads)', 'app.sl_source_pre6630(leads)', 'app.sl_source_pre3231(leads)', 'app.sl_phone(leads)', 'app.sl_name(uuid)', 'app.sl_priority(leads, timestamptz)',
  'app.sl_cap(uuid, timestamptz)', 'app.sl_cap_n(uuid)', 'app.contact_source_json(uuid, uuid)',
  'app.sl_row(leads, uuid)', 'app.sl_row_pre6400(leads, uuid)', 'app.sl_row_pre5770(leads, uuid)', 'app.sl_row_pre3230(leads, uuid)', 'app.sl_row_pre2870(leads, uuid)', 'app.sl_row_pre2411(leads, uuid)',
  'app.sl_row_pre2320(leads, uuid)']::regprocedure[]) f;

-- the onboarding setting sits in a row of over 1,000 columns: a statement that names it costs 0.2 ms even when its value is not needed. It is
-- read only for a person none of the cheap questions lets in. The answer is the same.
select pg_temp.patch_fn('app.staff_fully_onboarded(uuid)', '      or not coalesce((app.settings()).staff_onboarding_gate, false)
', '');
select pg_temp.patch_fn('app.staff_fully_onboarded(uuid)', '  return (select p_user is null', '  if (select p_user is null');
select pg_temp.patch_fn('app.staff_fully_onboarded(uuid)', '      or app.staff_is_test(p_user)
  );', '      or app.staff_is_test(p_user)) then return true; end if;
  return not coalesce((select x.staff_onboarding_gate from app.settings_now() x), false);');

-- the load test (vps-ops, action load-test, 03:00 to 05:00 Toronto) crowds the public database on purpose: the errors it causes are kept, under a kind
-- of their own, so the error log and the daily busy checks (REQ-123, 938, 940, 941) count only what happened by itself.
alter table client_errors drop constraint client_errors_kind_check;
alter table client_errors add constraint client_errors_kind_check check (kind in ('crash', 'network', 'transition', 'stale_build', 'translation', 'foreign', 'server', 'load_test'));
select pg_temp.patch_fn('app.site_errors(uuid, jsonb)', '''translation'', ''foreign'')', '''translation'', ''foreign'', ''load_test'')');
select pg_temp.patch_fn('app.site_errors(uuid, jsonb)', 'stale_build, translation or foreign''', 'stale_build, translation, foreign or load_test''');
-- the two runs whose errors were read one by one (the crowd phase of each, from its run log)
update client_errors set kind = 'load_test'
 where kind = 'server' and (message ilike '%the database is busy%' or message ilike '%connection from connection pool%')
   and (created_at between '2026-12-21 20:40:23+00' and '2026-12-21 20:41:10+00' or created_at between '2026-12-22 08:06:52+00' and '2026-12-22 08:08:00+00');
