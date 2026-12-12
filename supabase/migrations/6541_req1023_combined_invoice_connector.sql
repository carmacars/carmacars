-- 6541: the Admin connector can combine owner invoices (REQ-1023). Every tool runs the same database action as the Admin
-- master invoice page (6540), previewed then confirmed like every other connector write:
--   combine_owner_invoices        {owner_id} every open invoice of the owner, or {ids} chosen invoices of one owner
--   add_to_combined_invoice       {id} the master (id or INV number), {ids} optional: which open invoices (default all)
--   remove_from_combined_invoice  {id, invoice} the invoice stands alone again
--   issue_combined_invoice        {id} the owner sees it in their portal; no email is sent
--   pay_combined_invoice          {id, method, reference, received_on, amount_cents?, note?} spread oldest first, no receipt email
--   void_combined_invoice         {id, reason} every invoice stands alone again
-- The record shown before and after is the master with its lines and live totals (app.oim_json).
--
-- Owners combine too (Abbas Dec 12 03:57Z: "The owner should be able to combine their invoices too, not just the admin."):
--   public.server_owner_invoice_combine(p_by, {action: combine}) every invoice the owner sees as open (issued, something owing,
--     not a draft, not already on a combined invoice; at least 2) goes on one combined invoice, issued at once. No email.
--   {action: split, id} undoes a combined invoice the owner made themselves (one Admin made stays): every invoice stands alone
--     again, with what was paid on it kept.
--   app.owner_portal_home gains combinable (how many invoices the owner can combine now); a combined invoice read by the owner
--     gains can_split.
-- SCHEMA_MARKER stays 6579 (higher). No applied migration is edited.
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

alter function app.api_target(text, jsonb) rename to api_target_pre6541;
create function app.api_target(p_kind text, a jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare m owner_invoice_masters;
begin
  if p_kind = 'combined_invoice' then
    m := app.oim_find(a);
    return case when m.id is null then null else app.oim_json(m) end;
  end if;
  return app.api_target_pre6541(p_kind, a);
exception when invalid_text_representation then return null;
end $$;
select pg_temp.copy_grants('app.api_target(text, jsonb)'::regprocedure, 'app.api_target_pre6541(text, jsonb)'::regprocedure);

alter function app.api_action(text) rename to api_action_pre6541;
create function app.api_action(p_tool text) returns jsonb
language sql immutable set search_path = public, app, pg_temp as $$
  select case p_tool
    when 'combine_owner_invoices' then '{"call":"admin_do","name":"owner_invoice_combine","target":"combined_invoice"}'::jsonb
    when 'add_to_combined_invoice' then '{"call":"admin_do","name":"owner_invoice_master_add","target":"combined_invoice"}'::jsonb
    when 'remove_from_combined_invoice' then '{"call":"admin_do","name":"owner_invoice_master_remove","target":"combined_invoice"}'::jsonb
    when 'issue_combined_invoice' then '{"call":"admin_do","name":"owner_invoice_master_issue","target":"combined_invoice"}'::jsonb
    when 'pay_combined_invoice' then '{"call":"admin_do","name":"owner_invoice_master_pay","target":"combined_invoice"}'::jsonb
    when 'void_combined_invoice' then '{"call":"admin_do","name":"owner_invoice_master_void","target":"combined_invoice"}'::jsonb
    else app.api_action_pre6541(p_tool) end
$$;
select pg_temp.copy_grants('app.api_action(text)'::regprocedure, 'app.api_action_pre6541(text)'::regprocedure);

-- ================================================================ owners combine their own invoices
-- what the owner may combine: open to them (a draft is not shown to an owner)
create function app.oim_owner_open(p_owner uuid) returns setof owner_invoices
language sql stable security definer set search_path = public, app, pg_temp as $$
  select * from app.oim_open(p_owner) i where i.status <> 'draft'
$$;

create function app.owner_invoice_combine_mine(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_owner uuid := app.portal_owner_id(p_by);
  v_take uuid[];
  m owner_invoice_masters;
  v_lines jsonb;
begin
  perform 1 from owners where id = v_owner for update;   -- one combine at a time per owner
  if coalesce(p ->> 'action', 'combine') = 'combine' then
    select array_agg(i.id order by i.billing_date, i.invoice_number) into v_take from app.oim_owner_open(v_owner) i;
    if coalesce(cardinality(v_take), 0) < 2 then
      raise exception 'You have % open invoice%: at least 2 are needed to combine', coalesce(cardinality(v_take), 0),
        case when coalesce(cardinality(v_take), 0) = 1 then '' else 's' end using errcode = '23514';
    end if;
    insert into owner_invoice_masters (owner_id, status, issued_at, issued_by, created_by)
    values (v_owner, 'issued', now(), p_by, p_by) returning * into m;
    update owner_invoices set combined_into_id = m.id where id = any (v_take);
    insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
    values (p_by, 'owner_invoice_master_combine', 'owner_invoice_masters', m.id::text, null,
            jsonb_build_object('by', 'owner', 'invoices', (select jsonb_agg(invoice_number order by billing_date, invoice_number) from owner_invoices where id = any (v_take))));
    return app.oim_json(m);
  elsif p ->> 'action' = 'split' then
    select * into m from owner_invoice_masters x
     where (x.id::text = p ->> 'id' or x.invoice_number = upper(btrim(coalesce(p ->> 'id', '')))) and x.owner_id = v_owner and x.status <> 'draft' for update;
    if m.id is null then raise exception 'Invoice not found' using errcode = 'P0002'; end if;
    if m.status = 'void' then return app.oim_json(m) || jsonb_build_object('repeat', true); end if;
    if m.created_by is distinct from p_by then raise exception 'We combined this invoice for you: call us to split it' using errcode = '42501'; end if;
    select jsonb_agg(invoice_number order by billing_date, invoice_number) into v_lines from owner_invoices where combined_into_id = m.id;
    update owner_invoices set combined_into_id = null where combined_into_id = m.id;
    update owner_invoice_masters set status = 'void', void_reason = 'Split again by the owner', voided_at = now(), voided_by = p_by where id = m.id returning * into m;
    insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
    values (p_by, 'owner_invoice_master_void', 'owner_invoice_masters', m.id::text, jsonb_build_object('invoices', v_lines), jsonb_build_object('by', 'owner', 'reason', m.void_reason));
    return app.oim_json(m) || jsonb_build_object('restored', coalesce(v_lines, '[]'::jsonb));
  end if;
  raise exception 'Action is combine or split' using errcode = '22023';
end $$;

create function public.server_owner_invoice_combine(p_by uuid, p jsonb) returns jsonb
language plpgsql security invoker set search_path = public, app as $$
begin
  return app.owner_invoice_combine_mine(p_by, coalesce(p, '{}'::jsonb));
end $$;

alter function app.owner_portal_master(uuid, text) rename to owner_portal_master_pre6541;
create function app.owner_portal_master(p_by uuid, p_number text) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v jsonb := app.owner_portal_master_pre6541(p_by, p_number);
begin
  if v is null then return null; end if;
  return v || jsonb_build_object('can_split', (select m.status = 'issued' and m.created_by = p_by from owner_invoice_masters m where m.id = (v ->> 'id')::uuid));
end $$;
select pg_temp.copy_grants('app.owner_portal_master(uuid, text)'::regprocedure, 'app.owner_portal_master_pre6541(uuid, text)'::regprocedure);

alter function app.owner_portal_home(uuid) rename to owner_portal_home_pre6541;
create function app.owner_portal_home(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v jsonb := app.owner_portal_home_pre6541(p_by);
begin
  if v is null or not (v ? 'invoices') then return v; end if;
  return v || jsonb_build_object('combinable', (select count(*) from app.oim_owner_open(app.portal_owner_id(p_by))));
end $$;
select pg_temp.copy_grants('app.owner_portal_home(uuid)'::regprocedure, 'app.owner_portal_home_pre6541(uuid)'::regprocedure);

revoke all on function app.oim_owner_open(uuid), app.owner_invoice_combine_mine(uuid, jsonb), public.server_owner_invoice_combine(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.oim_owner_open(uuid), app.owner_invoice_combine_mine(uuid, jsonb), public.server_owner_invoice_combine(uuid, jsonb) to service_role;
