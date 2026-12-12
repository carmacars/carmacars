-- 6613 (REQ-1056, owner Dec 12 2026 04:49Z: "Give each owner that has (invoices to pay and also has income for us to pay
-- them) the option to receive the payout with the invoices subtracted or to pay the invoices (either combined or individually)
-- and then receive the payout"; 04:52Z: "Do this asap, urgent").
--   owners.payout_invoice_choice: 'deduct' (the default: the statement takes the open invoices off the payout, as before) or
--     'pay_first' (the owner pays the invoices, one by one or combined, and gets the full payout).
--   Statement build: for an owner on pay_first, no open invoice is deducted from that statement and no unpaid invoice is moved
--     to the payout (app.owner_uncollected_to_payout). The invoices keep their own deduct-from date: it is set past the payout
--     only while the statement is built and put back right after, in the same transaction. The statement keeps the choice it
--     was built with (owner_statements.invoice_choice).
--   Payout approval: the payout of a statement built with pay_first waits while any of the owner's invoices is still open
--     (app.payout_approve_in_call refuses with the invoice numbers). Paid, it can be approved for the full amount.
--   Changing the choice (owner portal and app, Admin, connector set_owner_payout_choice) rebuilds the owner's draft statements
--     at once. Changed to deduct, a statement already approved with pay_first stops waiting; its open invoices are deducted
--     from the next statement. No email is sent.
-- Built after 6603 (statement rebuild, app.owner_statement_take_owed): take_owed also skips invoices whose deduct-from date
-- is past the payout, so the same move covers it. SCHEMA_MARKER 6613. No applied migration is edited.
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

alter table owners add column payout_invoice_choice text not null default 'deduct' check (payout_invoice_choice in ('deduct', 'pay_first')),
  add column payout_invoice_choice_at timestamptz, add column payout_invoice_choice_by uuid references users (id);
create index owners_payout_invoice_choice_by_idx on owners (payout_invoice_choice_by);
alter table owner_statements add column invoice_choice text not null default 'deduct' check (invoice_choice in ('deduct', 'pay_first'));

-- the owner's invoices a statement would take off the payout: open, something owing, and not already taken off an approved
-- statement waiting to be paid (that statement collects it: the owner is never asked to pay it too)
create function app.owner_open_for_payout(p_owner uuid) returns setof owner_invoices
language sql stable security definer set search_path = public, app, pg_temp as $$
  select * from owner_invoices i
   where i.owner_id = p_owner and i.status in ('issued', 'failed', 'in_arrears', 'partially_deducted') and i.balance_cents > 0
     and not exists (select 1 from owner_statement_lines l join owner_statements s on s.id = l.owner_statement_id
                      where l.owner_invoice_id = i.id and l.line_type in ('fees_deducted', 'arrears_moved') and s.status = 'approved')
$$;

-- what the owner and Admin see: the choice and what is open
create function app.owner_payout_choice_json(p_owner uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('choice', o.payout_invoice_choice, 'chosen_at', o.payout_invoice_choice_at,
           'chosen_by_owner', o.payout_invoice_choice_by is not null and o.payout_invoice_choice_by = o.user_id,
           'open_count', (select count(*) from app.owner_open_for_payout(o.id)),
           'open_cents', (select coalesce(sum(balance_cents), 0) from app.owner_open_for_payout(o.id)),
           'open_invoices', (select coalesce(jsonb_agg(invoice_number order by billing_date, invoice_number), '[]'::jsonb) from app.owner_open_for_payout(o.id)),
           'waiting', (select coalesce(jsonb_agg(jsonb_build_object('statement_number', s.statement_number, 'payout_cents', s.payout_cents) order by s.statement_month), '[]'::jsonb)
                         from owner_statements s where s.owner_id = o.id and s.invoice_choice = 'pay_first' and s.status not in ('draft', 'void', 'paid')
                          and exists (select 1 from payouts p where p.owner_statement_id = s.id and p.status in ('draft', 'pending_approval'))))
    from owners o where o.id = p_owner
$$;

-- pay_first: unpaid invoices are not moved to the payout
alter function app.owner_uncollected_to_payout(uuid, date) rename to owner_uncollected_to_payout_pre6613;
create function app.owner_uncollected_to_payout(p_owner uuid, p_payout_on date) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if (select payout_invoice_choice from owners where id = p_owner) = 'pay_first' then return 0; end if;
  return app.owner_uncollected_to_payout_pre6613(p_owner, p_payout_on);
end $$;
select pg_temp.copy_grants('app.owner_uncollected_to_payout(uuid, date)'::regprocedure, 'app.owner_uncollected_to_payout_pre6613(uuid, date)'::regprocedure);

-- pay_first: the open invoices sit past this payout while the statement is built, then get their own date back
alter function app.build_owner_statement(uuid, date, uuid) rename to build_owner_statement_pre6613;
create function app.build_owner_statement(p_owner uuid, p_month date, p_by uuid default null) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_choice text := coalesce((select payout_invoice_choice from owners where id = p_owner), 'deduct');
  v_id uuid;
  v_keep jsonb;
begin
  if v_choice = 'pay_first' then
    select jsonb_object_agg(i.id::text, jsonb_build_object('d', i.deduct_from_payout_on)) into v_keep
      from app.owner_open_for_payout(p_owner) i;
    update owner_invoices set deduct_from_payout_on = date '9999-12-31' where id in (select (jsonb_object_keys(coalesce(v_keep, '{}'::jsonb)))::uuid);
  end if;
  v_id := app.build_owner_statement_pre6613(p_owner, p_month, p_by);
  if v_keep is not null then
    update owner_invoices i set deduct_from_payout_on = nullif(v_keep -> i.id::text ->> 'd', '')::date
     where i.id in (select (jsonb_object_keys(v_keep))::uuid) and i.deduct_from_payout_on = date '9999-12-31';
  end if;
  update owner_statements set invoice_choice = v_choice where id = v_id and status = 'draft' and invoice_choice is distinct from v_choice;
  return v_id;
end $$;
select pg_temp.copy_grants('app.build_owner_statement(uuid, date, uuid)'::regprocedure, 'app.build_owner_statement_pre6613(uuid, date, uuid)'::regprocedure);

-- the payout of a pay_first statement waits until the owner's invoices are paid
alter function app.payout_approve_in_call(uuid, uuid, uuid) rename to payout_approve_in_call_pre6613;
create function app.payout_approve_in_call(p_by uuid, p_id uuid, p_deck uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s owner_statements;
  v_open text;
begin
  select st.* into s from payouts p join owner_statements st on st.id = p.owner_statement_id where p.id = p_id;
  if s.id is not null and s.invoice_choice = 'pay_first' then
    select string_agg(invoice_number, ', ' order by billing_date, invoice_number) into v_open from app.owner_open_for_payout(s.owner_id) i
     where least(coalesce(i.issued_at::date, i.billing_date), i.billing_date) <= s.payout_date;   -- not an invoice billed after this payout
    if v_open is not null then
      raise exception 'Waiting for the owner: they chose to pay their invoices first (still open: %). Change the choice to deduct on their Invoices tab to pay out now with the invoices left for the next statement', v_open using errcode = '23514';
    end if;
  end if;
  return app.payout_approve_in_call_pre6613(p_by, p_id, p_deck);
end $$;
select pg_temp.copy_grants('app.payout_approve_in_call(uuid, uuid, uuid)'::regprocedure, 'app.payout_approve_in_call_pre6613(uuid, uuid, uuid)'::regprocedure);

-- set the choice (owner for themselves, or an Admin with owner_id); the draft statements follow at once
create function app.owner_payout_choice_set(p_by uuid, p_owner uuid, p_choice text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  o owners;
  s record;
begin
  if p_choice is null or p_choice not in ('deduct', 'pay_first') then raise exception 'Choose deduct or pay_first' using errcode = '22023'; end if;
  select * into o from owners where id = p_owner for update;
  if o.id is null then raise exception 'Owner not found' using errcode = 'P0002'; end if;
  if o.payout_invoice_choice is distinct from p_choice then
    update owners set payout_invoice_choice = p_choice, payout_invoice_choice_at = now(), payout_invoice_choice_by = p_by where id = o.id;
    insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
    values (p_by, 'owner_payout_invoice_choice', 'owners', o.id::text, jsonb_build_object('choice', o.payout_invoice_choice),
            jsonb_build_object('choice', p_choice, 'by', case when p_by = o.user_id then 'owner' else 'admin' end));
    for s in select statement_month from owner_statements where owner_id = o.id and status = 'draft' loop
      perform app.build_owner_statement(o.id, s.statement_month, p_by);
    end loop;
    if p_choice = 'deduct' then
      update owner_statements set invoice_choice = 'deduct' where owner_id = o.id and status not in ('draft', 'void', 'paid') and invoice_choice = 'pay_first';
    end if;
  end if;
  return app.owner_payout_choice_json(o.id);
end $$;

create function app.owner_payout_choice_admin(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  perform app.assert_admin(p_by);
  return app.owner_payout_choice_set(p_by, nullif(p ->> 'owner_id', '')::uuid, p ->> 'choice');
end $$;

create function public.server_owner_payout_choice(p_by uuid, p_choice text) returns jsonb
language plpgsql security invoker set search_path = public, app as $$
begin
  return app.owner_payout_choice_set(p_by, app.portal_owner_id(p_by), p_choice);
end $$;

-- the owner's home and the Admin invoice list carry it
alter function app.owner_portal_home(uuid) rename to owner_portal_home_pre6613;
create function app.owner_portal_home(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v jsonb := app.owner_portal_home_pre6613(p_by);
begin
  if v is null or not (v ? 'invoices') then return v; end if;
  return v || jsonb_build_object('payout_choice', app.owner_payout_choice_json(app.portal_owner_id(p_by)));
end $$;
select pg_temp.copy_grants('app.owner_portal_home(uuid)'::regprocedure, 'app.owner_portal_home_pre6613(uuid)'::regprocedure);

alter function app.owner_invoices_admin(uuid, jsonb) rename to owner_invoices_admin_pre6613;
create function app.owner_invoices_admin(p_by uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.owner_invoices_admin_pre6613(p_by, p);
  v_owner uuid := nullif(p ->> 'owner_id', '')::uuid;
begin
  if v_owner is null then return v; end if;
  return v || jsonb_build_object('payout_choice', app.owner_payout_choice_json(v_owner));
end $$;
select pg_temp.copy_grants('app.owner_invoices_admin(uuid, jsonb)'::regprocedure, 'app.owner_invoices_admin_pre6613(uuid, jsonb)'::regprocedure);

-- the door (Admin) and the connector
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6613;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call = 'admin_do' and p_name = 'owner_payout_choice' then
    perform app.door_begin(p_user, p_aal);
    return app.owner_payout_choice_admin(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  return app.door_pre6613(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6613(uuid, text, text, text, jsonb)'::regprocedure);
revoke all on function app.door_pre6613(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function app.door_pre6613(uuid, text, text, text, jsonb) to service_role;

alter function app.api_target(text, jsonb) rename to api_target_pre6613;
create function app.api_target(p_kind text, a jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if p_kind = 'payout_choice' then return app.owner_payout_choice_json(nullif(a ->> 'owner_id', '')::uuid); end if;
  return app.api_target_pre6613(p_kind, a);
exception when invalid_text_representation then return null;
end $$;
select pg_temp.copy_grants('app.api_target(text, jsonb)'::regprocedure, 'app.api_target_pre6613(text, jsonb)'::regprocedure);

alter function app.api_action(text) rename to api_action_pre6613;
create function app.api_action(p_tool text) returns jsonb
language sql immutable set search_path = public, app, pg_temp as $$
  select case p_tool
    when 'set_owner_payout_choice' then '{"call":"admin_do","name":"owner_payout_choice","target":"payout_choice"}'::jsonb
    else app.api_action_pre6613(p_tool) end
$$;
select pg_temp.copy_grants('app.api_action(text)'::regprocedure, 'app.api_action_pre6613(text)'::regprocedure);

revoke all on function app.owner_open_for_payout(uuid), app.owner_payout_choice_json(uuid), app.owner_payout_choice_set(uuid, uuid, text),
  app.owner_payout_choice_admin(uuid, jsonb), public.server_owner_payout_choice(uuid, text) from public, anon, authenticated;
grant execute on function app.owner_open_for_payout(uuid), app.owner_payout_choice_json(uuid), app.owner_payout_choice_set(uuid, uuid, text),
  app.owner_payout_choice_admin(uuid, jsonb), public.server_owner_payout_choice(uuid, text) to service_role;
