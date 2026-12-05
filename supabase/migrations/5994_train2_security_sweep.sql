-- 5994 (train 2 security sweep; rules of 99_r35sec and 99_r48sec): train 2's merged migrations left
--   1. security definer functions in public and app whose search_path does not end with pg_temp (a temporary object
--      could shadow a table name): each gets its own search_path with pg_temp added last (public, app, pg_temp if none);
--   2. three trigger functions executable by PUBLIC: revoked (triggers run them as the table owner);
--   3. four foreign keys with no index: indexed.
-- Extension functions are left alone. Functions added after this migration follow the rule themselves.
do $$
declare r record; v_path text;
begin
  for r in
    select p.oid, (select substr(c, 13) from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%' limit 1) as path
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where p.prosecdef and n.nspname in ('public', 'app')
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
       and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c ~ '^search_path=.*, pg_temp$')
  loop
    v_path := coalesce(nullif(btrim(regexp_replace(r.path, '(^|,\s*)pg_temp(?=\s*(,|$))', '', 'g'), ', '), ''), 'public, app');
    execute format('alter function %s set search_path = %s, pg_temp', r.oid::regprocedure, v_path);
  end loop;
end $$;

revoke execute on function app.tg_contact_chat(), app.tg_contact_messages(), app.tg_contact_phone_outbox() from public;
grant execute on function app.tg_contact_chat(), app.tg_contact_messages(), app.tg_contact_phone_outbox() to service_role;

create index if not exists blindspot_box_override_log_by_user_idx on blindspot_box_override_log (by_user);
create index if not exists contact_blocks_sender_idx on contact_blocks (sender_id);
create index if not exists insurer_faxes_created_by_idx on insurer_faxes (created_by);
create index if not exists insurer_faxes_invoice_idx on insurer_faxes (invoice_id);
