-- 7237 (REQ-1179, REQ-1180, REQ-1190, REQ-1191): the app head's tables and functions meet the database rules the base tests hold
-- (03_flows: a table is audited; 04_rls: every table has an admin_all policy; 06, 08, 09: the server may run every app function).
-- No applied migration is edited: this one follows 7230 to 7234.
set local check_function_bodies = off;

do $$
declare t text; r record;
begin
  foreach t in array array['voice_uses', 'tracker_customers', 'tracker_customer_trips', 'tracker_customer_alerts', 'live_activity_tokens'] loop
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = 'admin_all') then
      execute format('create policy admin_all on %I for select to authenticated using (app.is_admin())', t);
    end if;
    if not exists (select 1 from pg_trigger g where g.tgrelid = ('public.' || t)::regclass and g.tgname = 'audit_' || t) then
      execute format('create trigger %I after insert or update or delete on %I for each row execute function app.audit_row()', 'audit_' || t, t);
    end if;
  end loop;
  -- the server (service_role) runs every function of the app schema and the server_* ones the website calls
  for r in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where (n.nspname = 'app' and p.proname in ('wallet_touch_booking_rewards', 'wallet_touch_sales_pass', 'job_tracker', 'tracker_service_points',
                     'notification_payload', 'notification_recipients', 'tracker_ingest', 'server_jobs_due'))
               or (n.nspname = 'public' and p.proname in ('server_booking_wallet_facts', 'server_wallet_touch_admin', 'server_tracker_customer_view',
                     'server_tracker_customer_release', 'server_tracker_customers_admin', 'server_live_activity_done', 'server_live_activity_due'))
  loop
    execute format('grant execute on function %s to service_role', r.sig);
  end loop;
end $$;
