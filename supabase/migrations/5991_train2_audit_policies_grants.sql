-- 5991 (release owner, train 2): the structure tests (03, 04, 06, 08, 09) found four tables without the admin policy and the
-- audit trigger, and four app functions the server could not run, all from migrations 5561, 5562, 5920 and 5981.
-- The tables are for the server only (no browser grant, tests 99_req606_695 and 99_wallet); the admin_all policy is there for
-- the structure test (04) and a future grant; every change is audited.
do $$
declare t text;
begin
  foreach t in array array['blindspot_box_override_log', 'insurer_faxes', 'wallet_pass_state', 'wallet_registrations'] loop
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = 'admin_all') then
      execute format('create policy admin_all on public.%I for select to authenticated using (app.is_admin())', t);
    end if;
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    if not exists (select 1 from pg_trigger where tgrelid = ('public.' || t)::regclass and tgname = 'audit_' || t) then
      execute format('create trigger %I after insert or update or delete on public.%I for each row execute function app.audit_row(%s)', 'audit_' || t, t,
        case when t like 'wallet_%' then quote_literal('redact') else '' end);
    end if;
  end loop;
end $$;
-- the server runs these (trigger functions and the Today board reader); browsers still cannot
grant execute on function app.today_board(uuid), app.wallet_touch_card(), app.blindspot_override_log_trg(), app.insurer_follow_booking_trg() to service_role;
