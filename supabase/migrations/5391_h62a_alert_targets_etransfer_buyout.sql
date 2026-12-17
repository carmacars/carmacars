-- 5391 (R50 hotfix 2, CI doctor, REQ-117): the notices staff_etransfer_unmatched (5350, entity etransfer_receipt) and
-- staff_buyout_requested (5322, entity vehicle_buyout) get a page when tapped. 99_r48_alert_targets failed on them:
-- "every kind of record a staff notice is written for is known". Both are a record kind (as 5196 did for the others):
-- * etransfer_receipt: the open "Match e-Transfer" To do of the receipt (tasks.related_id, 5350), in the viewer's portal:
--   the Admin opens that queue (/admin/tasks?queue=...), Finance opens the task (/staff/tasks/<id>), by the 'task' kind (2960).
-- * vehicle_buyout: the owner's page at #leaving (the owner of the car): /admin/owners/<id>#leaving, /staff/owners/<id>#leaving.
--   alert_path_for keeps a '#' that the record path carries (it cuts only at '?').
create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

alter function app.alert_entity_kind(text) rename to alert_entity_kind_pre5391;
create function app.alert_entity_kind(p_entity text) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select case when p_entity in ('etransfer_receipt', 'vehicle_buyout') then 'record' else app.alert_entity_kind_pre5391(p_entity) end
$$;
alter function app.alert_entity_table(text) rename to alert_entity_table_pre5391;
create function app.alert_entity_table(p_entity text) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select case p_entity when 'etransfer_receipt' then 'etransfer_receipts' when 'vehicle_buyout' then 'vehicle_buyouts' else app.alert_entity_table_pre5391(p_entity) end
$$;
alter function app.alert_target(uuid, boolean, boolean, text, uuid, text, jsonb) rename to alert_target_pre5391;
create function app.alert_target(p_user uuid, p_admin boolean, p_field_only boolean, p_entity text, p_id uuid,
                                 p_rule text default null, p_payload jsonb default null) returns text
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_id uuid;
  v_path text;
begin
  if p_entity = 'vehicle_buyout' then
    select v.owner_id into v_id from vehicle_buyouts b join vehicles v on v.id = b.vehicle_id where b.id = p_id;
    if v_id is null then return null; end if;
    v_path := app.alert_target_pre5391(p_user, p_admin, p_field_only, 'owner', v_id, p_rule, p_payload);
    return case when v_path is not null then v_path || '#leaving' end;
  elsif p_entity = 'etransfer_receipt' then
    -- an open To do first; Finance opens the Finance one, the Admin the one he has (the Admin's, else Finance's queue)
    select t.id into v_id from tasks t where t.related_table = 'etransfer_receipts' and t.related_id = p_id
     order by (t.status in ('done', 'cancelled')), (not p_admin and t.queue <> 'finance'), t.created_at desc limit 1;
    if v_id is null then return null; end if;
    return app.alert_target_pre5391(p_user, p_admin, p_field_only, 'task', v_id, p_rule, p_payload);
  end if;
  return app.alert_target_pre5391(p_user, p_admin, p_field_only, p_entity, p_id, p_rule, p_payload);
end $$;
select pg_temp.copy_grants('app.alert_entity_kind(text)', 'app.alert_entity_kind_pre5391(text)');
select pg_temp.copy_grants('app.alert_entity_table(text)', 'app.alert_entity_table_pre5391(text)');
select pg_temp.copy_grants('app.alert_target(uuid, boolean, boolean, text, uuid, text, jsonb)', 'app.alert_target_pre5391(uuid, boolean, boolean, text, uuid, text, jsonb)');
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname ~ '_pre5391$' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- SCHEMA_MARKER 5391.
