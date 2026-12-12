-- 6540: Combine an owner's invoices into one master invoice (REQ-1023, owner Dec 12 2026 00:29Z: "there should be separate
-- invoices for each thing, as well as just a way to combine all the invoices into one with a click of a button somehow, with
-- making each separate invoice into a combined line item on one master invoice").
--
-- Design: every charge keeps its own owner invoice (nothing about it changes: debits, payout deductions, payments, voids).
-- A master invoice (owner_invoice_masters, numbered from the same INV- sequence) lists an owner's open invoices as one line
-- each; owner_invoices.combined_into_id marks each original as covered by it. The master holds no money of its own: its
-- total, paid and owing are always read from its invoices, so no statement, debit or balance counts anything twice.
--   combine (Admin, one click): every open or draft invoice of the owner with something owing, not already on a master.
--   remove a line: the invoice stands alone again.
--   issue: the owner sees the master in their portal (no email: Abbas approves owner emails first); its draft invoices
--          are issued quietly with it.
--   record a payment: one e-Transfer (or cheque, cash, transfer) on the master is spread over its invoices, oldest first,
--          as one payment recorded by hand on each (app.record_manual_payment), receipts not emailed.
--   void (a reason): the master is void and every invoice stands alone again, with what was paid on it kept.
-- The owner portal reads a master like an invoice (app.owner_portal_invoice, the home list, the PDF), kind 'combined'.
-- SCHEMA_MARKER 6540. No applied migration is edited.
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

create table owner_invoice_masters (
  id             uuid primary key default gen_random_uuid(),
  invoice_number text not null unique default ('INV-' || nextval('owner_invoice_number_seq')),
  owner_id       uuid not null references owners (id),
  status         text not null default 'draft' check (status in ('draft', 'issued', 'void')),
  title          text check (title is null or length(title) <= 120),
  notes          text check (notes is null or length(notes) <= 1000),
  due_on         date,
  issued_at      timestamptz,
  issued_by      uuid references users (id),
  void_reason    text,
  voided_at      timestamptz,
  voided_by      uuid references users (id),
  created_by     uuid references users (id),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check (status <> 'void' or void_reason is not null)
);
create index owner_invoice_masters_owner_idx on owner_invoice_masters (owner_id, created_at);
create trigger owner_invoice_masters_updated before update on owner_invoice_masters for each row execute function app.set_updated_at();
alter table owner_invoice_masters enable row level security;
create policy admin_all on owner_invoice_masters for all to authenticated using (app.is_admin()) with check (app.is_admin());
create trigger audit_owner_invoice_masters after insert or update or delete on owner_invoice_masters for each row execute function app.audit_row();
comment on table owner_invoice_masters is 'REQ-1023 (6540): one master invoice listing an owner''s invoices as lines; money stays on the invoices';

alter table owner_invoices add column if not exists combined_into_id uuid references owner_invoice_masters (id);
create index if not exists owner_invoices_combined_into_id_fk on owner_invoices (combined_into_id) where combined_into_id is not null;
comment on column owner_invoices.combined_into_id is 'REQ-1023 (6540): the master invoice this invoice is a line of (cleared when the master is voided or the line removed)';

-- ---------------------------------------------------------------- reading a master
-- What one invoice of a master says on its line.
create function app.oim_what(i owner_invoices) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(i.title, case when i.kind = 'monthly' then 'Fees for ' || to_char(i.period_month, 'FMMonth YYYY') else app.oi_label(i.kind) end)
$$;

-- A master's lines and totals, read from its invoices now.
create function app.oim_json(m owner_invoice_masters) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with l as (
    select i.*, app.vehicle_name(i.vehicle_id) as car, app.oim_what(i) as what from owner_invoices i where i.combined_into_id = m.id
  ), t as (
    select coalesce(sum(total_cents) filter (where status <> 'void'), 0) as total, coalesce(sum(paid_cents), 0) as paid,
           coalesce(sum(deducted_cents), 0) as deducted, coalesce(sum(greatest(balance_cents, 0)) filter (where status <> 'void'), 0) as owing,
           count(*) as n, count(*) filter (where status = 'draft') as drafts, count(distinct vehicle_id) as cars,
           bool_or(status in ('processing', 'retry_processing')) as processing
      from l
  )
  select jsonb_build_object(
    'id', m.id, 'invoice_number', m.invoice_number, 'owner_id', m.owner_id, 'owner_name', (select o.legal_name from owners o where o.id = m.owner_id),
    'kind', 'combined', 'kind_label', 'Combined invoice',
    'title', coalesce(m.title, 'Combined invoice: ' || t.n || case when t.n = 1 then ' invoice' else ' invoices' end),
    'notes', m.notes, 'due_on', m.due_on, 'created_at', m.created_at, 'issued_at', m.issued_at, 'voided_at', m.voided_at, 'void_reason', m.void_reason,
    'stored_status', m.status,
    'status', case when m.status = 'void' then 'void' when t.n > 0 and t.owing <= 0 then 'paid' else m.status end,
    'total_cents', t.total, 'paid_cents', t.paid, 'deducted_cents', t.deducted, 'balance_cents', t.owing,
    'partly_paid', m.status <> 'void' and t.owing > 0 and (t.paid + t.deducted) > 0,
    'line_count', t.n, 'draft_count', t.drafts, 'car_count', t.cars, 'processing', coalesce(t.processing, false),
    'vehicle_name', case when t.cars = 0 then null when t.cars = 1 then (select min(car) from l) else t.cars || ' cars' end,
    'lines', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'invoice_number', l.invoice_number, 'what', l.what, 'vehicle_name', l.car,
                 'status', l.status, 'total_cents', l.total_cents, 'paid_cents', l.paid_cents, 'deducted_cents', l.deducted_cents,
                 'balance_cents', case when l.status = 'void' then 0 else greatest(l.balance_cents, 0) end, 'billing_date', l.billing_date)
               order by l.billing_date, l.invoice_number) from l), '[]'::jsonb))
    from t
$$;

-- An owner's invoices that can go on a master: open or draft, something owing, not a credit note, not on a master already.
create function app.oim_open(p_owner uuid) returns setof owner_invoices
language sql stable security definer set search_path = public, app, pg_temp as $$
  select * from owner_invoices i
   where i.owner_id = p_owner and i.combined_into_id is null and i.kind <> 'credit_note'
     and i.status in ('draft', 'issued', 'failed', 'in_arrears', 'partially_deducted') and i.balance_cents > 0
   order by i.billing_date, i.invoice_number
$$;

create function app.oim_find(p jsonb) returns owner_invoice_masters
language sql stable security definer set search_path = public, app, pg_temp as $$
  select * from owner_invoice_masters m where m.id::text = p ->> 'id' or m.invoice_number = upper(btrim(coalesce(p ->> 'id', '')))
$$;

-- One master for the Admin: the lines, the totals, what can be done, the history.
create function app.owner_invoice_master_admin(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  m owner_invoice_masters := app.oim_find(p);
  v jsonb;
begin
  perform app.assert_admin(p_by);
  if m.id is null then raise exception 'Invoice not found' using errcode = 'P0002'; end if;
  v := app.oim_json(m);
  return v || jsonb_build_object(
    'owner_email', (select o.email from owners o where o.id = m.owner_id),
    'voided_by', (select u.full_name from users u where u.id = m.voided_by),
    'addable', (select count(*) from app.oim_open(m.owner_id)),
    'can', jsonb_build_object('issue', m.status = 'draft' and (v ->> 'line_count')::int > 0, 'void', m.status <> 'void',
                              'remove', m.status <> 'void', 'add', m.status <> 'void',
                              'record_payment', m.status = 'issued' and (v ->> 'balance_cents')::bigint > 0 and not (v ->> 'processing')::boolean),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('action', a.action, 'at', a.at, 'by', (select u.full_name from users u where u.id = a.actor_user_id),
                  'detail', a.after) order by a.at, a.id), '[]'::jsonb)
                  from audit_log a where a.entity_table = 'owner_invoice_masters' and a.entity_id = m.id::text and a.action like 'owner_invoice_master%'));
end $$;

-- ---------------------------------------------------------------- the actions (Admin)
create function app.owner_invoice_combine(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_owner uuid;
  v_ids uuid[];
  v_take uuid[];
  m owner_invoice_masters;
begin
  perform app.assert_admin(p_by);
  -- p.owner_id: every open invoice of the owner; p.ids: only these (each must be open, of one owner, not on a master)
  if jsonb_typeof(p -> 'ids') = 'array' and jsonb_array_length(p -> 'ids') > 0 then
    select array_agg(x::uuid) into v_ids from jsonb_array_elements_text(p -> 'ids') x;
    select min(owner_id::text)::uuid into v_owner from owner_invoices where id = any (v_ids);
    if (select count(distinct owner_id) from owner_invoices where id = any (v_ids)) > 1 then
      raise exception 'Choose invoices of one owner' using errcode = '22023';
    end if;
  else
    v_owner := nullif(p ->> 'owner_id', '')::uuid;
  end if;
  if v_owner is null or not exists (select 1 from owners where id = v_owner) then raise exception 'Owner not found' using errcode = 'P0002'; end if;
  perform 1 from owners where id = v_owner for update;   -- one combine at a time per owner
  select array_agg(i.id order by i.billing_date, i.invoice_number) into v_take
    from app.oim_open(v_owner) i where v_ids is null or i.id = any (v_ids);
  if v_ids is not null and coalesce(cardinality(v_take), 0) <> cardinality(v_ids) then
    raise exception 'Only open or draft invoices with something owing, not already on a combined invoice, can be combined' using errcode = '23514';
  end if;
  if coalesce(cardinality(v_take), 0) < 2 then
    raise exception 'There are % open invoices for this owner: at least 2 are needed to combine', coalesce(cardinality(v_take), 0) using errcode = '23514';
  end if;
  insert into owner_invoice_masters (owner_id, title, notes, due_on, created_by)
  values (v_owner, nullif(btrim(coalesce(p ->> 'title', '')), ''), nullif(btrim(coalesce(p ->> 'notes', '')), ''), nullif(p ->> 'due_on', '')::date, p_by)
  returning * into m;
  update owner_invoices set combined_into_id = m.id where id = any (v_take);
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (p_by, 'owner_invoice_master_combine', 'owner_invoice_masters', m.id::text, null,
          jsonb_build_object('invoices', (select jsonb_agg(invoice_number order by billing_date, invoice_number) from owner_invoices where id = any (v_take))));
  return app.oim_json(m);
end $$;

-- Add more of the owner's open invoices to a master that is not void (p.ids, or every open one).
create function app.owner_invoice_master_add(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  m owner_invoice_masters := app.oim_find(p);
  v_take uuid[];
begin
  perform app.assert_admin(p_by);
  if m.id is null then raise exception 'Invoice not found' using errcode = 'P0002'; end if;
  select * into m from owner_invoice_masters where id = m.id for update;
  if m.status = 'void' then raise exception 'Invoice % is void', m.invoice_number using errcode = '23514'; end if;
  select array_agg(i.id) into v_take from app.oim_open(m.owner_id) i
   where jsonb_typeof(p -> 'ids') is distinct from 'array' or i.id::text in (select jsonb_array_elements_text(p -> 'ids'));
  if v_take is null then raise exception 'No other open invoice of this owner to add' using errcode = '23514'; end if;
  update owner_invoices set combined_into_id = m.id where id = any (v_take);
  -- an issued master issues what joins it, quietly, as at issue
  if m.status = 'issued' then
    perform app.owner_invoice_issue(p_by, jsonb_build_object('id', i.id, 'quiet', true)) from owner_invoices i where i.id = any (v_take) and i.status = 'draft';
  end if;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (p_by, 'owner_invoice_master_add', 'owner_invoice_masters', m.id::text, null,
          jsonb_build_object('invoices', (select jsonb_agg(invoice_number) from owner_invoices where id = any (v_take))));
  return app.oim_json(m);
end $$;

create function app.owner_invoice_master_remove(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  m owner_invoice_masters := app.oim_find(p);
  i owner_invoices;
begin
  perform app.assert_admin(p_by);
  if m.id is null then raise exception 'Invoice not found' using errcode = 'P0002'; end if;
  if m.status = 'void' then raise exception 'Invoice % is void', m.invoice_number using errcode = '23514'; end if;
  select * into i from owner_invoices where (id::text = p ->> 'invoice' or invoice_number = upper(btrim(coalesce(p ->> 'invoice', '')))) and combined_into_id = m.id for update;
  if i.id is null then raise exception 'That invoice is not on %', m.invoice_number using errcode = 'P0002'; end if;
  update owner_invoices set combined_into_id = null where id = i.id;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (p_by, 'owner_invoice_master_remove', 'owner_invoice_masters', m.id::text, jsonb_build_object('invoice', i.invoice_number), null);
  return app.oim_json(m);
end $$;

-- Issue: the owner sees it in their portal. No email (REQ-1023: owner emails wait for Abbas). Its drafts are issued quietly.
create function app.owner_invoice_master_issue(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  m owner_invoice_masters := app.oim_find(p);
begin
  perform app.assert_admin(p_by);
  if m.id is null then raise exception 'Invoice not found' using errcode = 'P0002'; end if;
  select * into m from owner_invoice_masters where id = m.id for update;
  if m.status = 'issued' then return app.oim_json(m) || jsonb_build_object('repeat', true); end if;
  if m.status <> 'draft' then raise exception 'Invoice % is %', m.invoice_number, m.status using errcode = '23514'; end if;
  if not exists (select 1 from owner_invoices where combined_into_id = m.id) then raise exception 'Invoice % has no lines', m.invoice_number using errcode = '23514'; end if;
  perform app.owner_invoice_issue(p_by, jsonb_build_object('id', i.id, 'quiet', true)) from owner_invoices i where i.combined_into_id = m.id and i.status = 'draft';
  update owner_invoice_masters set status = 'issued', issued_at = now(), issued_by = p_by where id = m.id returning * into m;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (p_by, 'owner_invoice_master_issue', 'owner_invoice_masters', m.id::text, jsonb_build_object('status', 'draft'), jsonb_build_object('status', 'issued', 'emailed', false));
  return app.oim_json(m);
end $$;

create function app.owner_invoice_master_void(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  m owner_invoice_masters := app.oim_find(p);
  v_reason text := nullif(btrim(coalesce(p ->> 'reason', '')), '');
  v_lines jsonb;
begin
  perform app.assert_admin(p_by);
  if m.id is null then raise exception 'Invoice not found' using errcode = 'P0002'; end if;
  if v_reason is null then raise exception 'Give the reason' using errcode = '22023'; end if;
  select * into m from owner_invoice_masters where id = m.id for update;
  if m.status = 'void' then return app.oim_json(m) || jsonb_build_object('repeat', true); end if;
  select jsonb_agg(invoice_number order by billing_date, invoice_number) into v_lines from owner_invoices where combined_into_id = m.id;
  update owner_invoices set combined_into_id = null where combined_into_id = m.id;
  update owner_invoice_masters set status = 'void', void_reason = v_reason, voided_at = now(), voided_by = p_by where id = m.id returning * into m;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (p_by, 'owner_invoice_master_void', 'owner_invoice_masters', m.id::text, jsonb_build_object('invoices', v_lines), jsonb_build_object('reason', v_reason));
  return app.oim_json(m) || jsonb_build_object('restored', coalesce(v_lines, '[]'::jsonb));
end $$;

-- One payment on the master, spread over its invoices oldest first (each a payment recorded by hand, no receipt email).
create function app.owner_invoice_master_pay(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  m owner_invoice_masters := app.oim_find(p);
  v jsonb;
  v_left bigint;
  v_take bigint;
  v_done jsonb := '[]'::jsonb;
  v_r jsonb;
  i owner_invoices;
begin
  perform app.assert_admin(p_by);
  if m.id is null then raise exception 'Invoice not found' using errcode = 'P0002'; end if;
  select * into m from owner_invoice_masters where id = m.id for update;
  if m.status <> 'issued' then raise exception 'Issue invoice % before recording a payment on it', m.invoice_number using errcode = '23514'; end if;
  perform 1 from owner_invoices where combined_into_id = m.id for update;
  v := app.oim_json(m);
  if (v ->> 'processing')::boolean then raise exception 'A debit of an invoice on % is processing: wait for its result', m.invoice_number using errcode = '23514'; end if;
  v_left := coalesce(nullif(p ->> 'amount_cents', '')::bigint, (v ->> 'balance_cents')::bigint);
  if v_left is null or v_left <= 0 then raise exception 'Enter the amount received' using errcode = '22023'; end if;
  if v_left > (v ->> 'balance_cents')::bigint then
    raise exception 'The amount is more than the % owing on %', app.fmt_money((v ->> 'balance_cents')::bigint), m.invoice_number using errcode = '23514';
  end if;
  for i in select * from owner_invoices where combined_into_id = m.id and status in ('issued', 'failed', 'in_arrears', 'partially_deducted') and balance_cents > 0
            order by billing_date, invoice_number loop
    exit when v_left <= 0;
    v_take := least(v_left, i.balance_cents);
    v_r := app.record_manual_payment(p_by, jsonb_build_object('invoice', i.id, 'method', p ->> 'method', 'reference', p ->> 'reference', 'received_on', p ->> 'received_on',
      'note', concat_ws(' ', nullif(btrim(coalesce(p ->> 'note', '')), ''), 'Paid on combined invoice ' || m.invoice_number || '.'), 'amount_cents', v_take, 'receipt', 'false'));
    -- the same reference already on that invoice records nothing: refuse rather than report money as placed
    if coalesce((v_r ->> 'repeat')::boolean, false) then
      raise exception 'Reference % is already recorded on %: use the reference of this payment', p ->> 'reference', i.invoice_number using errcode = '23505';
    end if;
    v_done := v_done || jsonb_build_object('invoice_number', i.invoice_number, 'amount_cents', v_take);
    v_left := v_left - v_take;
  end loop;
  if v_left > 0 then raise exception 'Only % of the amount could be placed: check the invoices on %', app.fmt_money(coalesce(nullif(p ->> 'amount_cents', '')::bigint, 0) - v_left), m.invoice_number using errcode = '23514'; end if;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (p_by, 'owner_invoice_master_pay', 'owner_invoice_masters', m.id::text, jsonb_build_object('balance_cents', v ->> 'balance_cents'),
          jsonb_build_object('method', p ->> 'method', 'reference', p ->> 'reference', 'received_on', p ->> 'received_on', 'placed', v_done));
  return app.oim_json(m) || jsonb_build_object('placed', v_done);
end $$;

-- ---------------------------------------------------------------- the Admin lists
-- An invoice row says which master it is on.
alter function app.oi_row(owner_invoices) rename to oi_row_pre6540;
create function app.oi_row(i owner_invoices) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.oi_row_pre6540(i) || jsonb_build_object('combined_into', (select m.invoice_number from owner_invoice_masters m where m.id = i.combined_into_id))
$$;
select pg_temp.copy_grants('app.oi_row(owner_invoices)'::regprocedure, 'app.oi_row_pre6540(owner_invoices)'::regprocedure);

-- The invoice lists also carry the masters (of the owner, or every one) and how many open invoices the owner could combine.
alter function app.owner_invoices_admin(uuid, jsonb) rename to owner_invoices_admin_pre6540;
create function app.owner_invoices_admin(p_by uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.owner_invoices_admin_pre6540(p_by, p);
  v_owner uuid := nullif(p ->> 'owner_id', '')::uuid;
  v_q text := nullif(lower(btrim(coalesce(p ->> 'q', ''))), '');
begin
  return v || jsonb_build_object(
    'masters', (select coalesce(jsonb_agg(app.oim_json(m) order by m.created_at desc), '[]'::jsonb) from owner_invoice_masters m
                 where (v_owner is null or m.owner_id = v_owner) and nullif(p ->> 'application_id', '') is null
                   and (v_q is null or lower(m.invoice_number) like '%' || v_q || '%'
                        or exists (select 1 from owners o where o.id = m.owner_id and lower(o.legal_name) like '%' || v_q || '%'))),
    'combinable', case when v_owner is null then null else (select count(*) from app.oim_open(v_owner)) end);
end $$;
select pg_temp.copy_grants('app.owner_invoices_admin(uuid, jsonb)'::regprocedure, 'app.owner_invoices_admin_pre6540(uuid, jsonb)'::regprocedure);

-- ---------------------------------------------------------------- the owner portal
-- A master as the owner reads an invoice (kind combined; each line is one of their invoices). Drafts stay hidden.
create function app.owner_portal_master(p_by uuid, p_number text) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.oim_json(m) || jsonb_build_object(
           'vehicle_id', null, 'plate', null, 'period_month', null, 'billing_date', app.local_date(coalesce(m.issued_at, m.created_at)), 'retry_on', null,
           'fees_cents', (app.oim_json(m) ->> 'total_cents')::bigint, 'hst_cents', 0, 'late_fee_cents', 0, 'days_billed', null, 'days_in_month', null,
           'paid_at', null, 'payment_method', 'e_transfer', 'pending', false, 'debit', null, 'from_statement', false,
           'payable', m.status = 'issued' and (app.oim_json(m) ->> 'balance_cents')::bigint > 0,
           'owner_email', o.email, 'company_hst_number', (app.settings()).company_hst_number,
           'payments', '[]'::jsonb, 'saved_methods', '[]'::jsonb, 'manual', '[]'::jsonb, 'paid_by', null)
    from owner_invoice_masters m join owners o on o.id = m.owner_id
   where m.invoice_number = upper(btrim(p_number)) and o.id = app.portal_owner_id(p_by) and m.status <> 'draft'
$$;

alter function app.owner_portal_invoice(uuid, text) rename to owner_portal_invoice_pre6540;
create function app.owner_portal_invoice(p_by uuid, p_number text) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.owner_portal_invoice_pre6540(p_by, p_number);
begin
  if v is null then return app.owner_portal_master(p_by, p_number); end if;
  return v || jsonb_build_object('combined_into', (select m.invoice_number from owner_invoices i join owner_invoice_masters m on m.id = i.combined_into_id
                                                    where i.invoice_number = upper(btrim(p_number)) and m.status = 'issued'));
end $$;
select pg_temp.copy_grants('app.owner_portal_invoice(uuid, text)'::regprocedure, 'app.owner_portal_invoice_pre6540(uuid, text)'::regprocedure);

-- The owner's invoice list (portal home) shows their issued and void masters first.
alter function app.owner_portal_home(uuid) rename to owner_portal_home_pre6540;
create function app.owner_portal_home(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.owner_portal_home_pre6540(p_by);
  v_m jsonb;
begin
  if v is null or not (v ? 'invoices') then return v; end if;
  -- the home list sums what is due from its payable rows: a master row is not payable there, so nothing is due twice
  select jsonb_agg((app.owner_portal_master(p_by, m.invoice_number) - 'lines') || jsonb_build_object('payable', false) order by m.created_at desc) into v_m
    from owner_invoice_masters m where m.owner_id = app.portal_owner_id(p_by) and m.status <> 'draft';
  if v_m is null then return v; end if;
  return jsonb_set(v, '{invoices}', v_m || coalesce(v -> 'invoices', '[]'::jsonb));
end $$;
select pg_temp.copy_grants('app.owner_portal_home(uuid)'::regprocedure, 'app.owner_portal_home_pre6540(uuid)'::regprocedure);

-- The PDF of a master (/files/owner_invoice/<master id>): the owner of an issued master, Admin and finance; never stored.
alter function app.file_access(uuid, text, text) rename to file_access_pre6540;
create function app.file_access(p_user uuid, p_kind text, p_key text) returns boolean
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  m owner_invoice_masters;
begin
  if p_kind = 'owner_invoice' then
    select * into m from owner_invoice_masters where id = app.file_key_id(p_key);
    if m.id is not null then
      return p_user is not null and (app.user_runs_finance(p_user) or (m.status <> 'draft' and m.owner_id = app.portal_owner_id(p_user)));
    end if;
  end if;
  return app.file_access_pre6540(p_user, p_kind, p_key);
end $$;
select pg_temp.copy_grants('app.file_access(uuid, text, text)'::regprocedure, 'app.file_access_pre6540(uuid, text, text)'::regprocedure);

alter function app.pdf_facts(text, text, uuid) rename to pdf_facts_pre6540;
create function app.pdf_facts(p_kind text, p_key text, p_user uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  m owner_invoice_masters;
  o owners;
  v jsonb;
begin
  if p_kind = 'owner_invoice' then
    select * into m from owner_invoice_masters where id = app.file_key_id(p_key);
    if m.id is not null then
      select * into o from owners where id = m.owner_id;
      v := app.oim_json(m);
      return jsonb_build_object('final', m.status <> 'draft', 'store', false, 'draft', m.status = 'draft',
        'title', 'Invoice ' || m.invoice_number, 'file_name', 'carmacars-' || lower(m.invoice_number) || '.pdf', 'invoice_number', m.invoice_number,
        'kind_label', 'Combined invoice', 'subject', v ->> 'title', 'status', v ->> 'status', 'issued_at', coalesce(m.issued_at, m.created_at), 'due_on', m.due_on,
        'period_month', null, 'notes', m.notes, 'void_reason', m.void_reason, 'vehicle', v ->> 'vehicle_name', 'plate', null,
        'owner', jsonb_build_object('legal_name', o.legal_name, 'address', concat_ws(', ', o.address_line1, o.address_line2, o.city, o.province, o.postal_code), 'hst_number', o.hst_number),
        'lines', (select coalesce(jsonb_agg(jsonb_build_object('kind', 'invoice', 'description', (l ->> 'invoice_number') || ': ' || (l ->> 'what') || coalesce(', ' || (l ->> 'vehicle_name'), ''),
                     'quantity', 1, 'unit_amount_cents', (l ->> 'total_cents')::bigint, 'amount_cents', (l ->> 'total_cents')::bigint, 'hst', false, 'hst_cents', 0,
                     'note', case when (l ->> 'status') = 'void' then 'void' when (l ->> 'balance_cents')::bigint < (l ->> 'total_cents')::bigint
                                  then 'owing ' || app.fmt_money((l ->> 'balance_cents')::bigint) end)), '[]'::jsonb)
                    from jsonb_array_elements(v -> 'lines') l),
        'fees_cents', (v ->> 'total_cents')::bigint, 'hst_cents', 0, 'late_fee_cents', 0, 'total_cents', (v ->> 'total_cents')::bigint,
        'paid_cents', (v ->> 'paid_cents')::bigint, 'deducted_cents', (v ->> 'deducted_cents')::bigint, 'balance_cents', (v ->> 'balance_cents')::bigint,
        'payments', '[]'::jsonb, 'credit_for', null, 'replaces', null,
        'payee', app.owner_payee_name(), 'company', app.doc_company(), 'pay', app.invoice_pay('carmacars'));
    end if;
  end if;
  return app.pdf_facts_pre6540(p_kind, p_key, p_user);
end $$;
select pg_temp.copy_grants('app.pdf_facts(text, text, uuid)'::regprocedure, 'app.pdf_facts_pre6540(text, text, uuid)'::regprocedure);

-- ---------------------------------------------------------------- the door (Admin only)
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6540;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  q jsonb := coalesce(p, '{}'::jsonb) - '_va';
begin
  if (p_call = 'admin_do' and p_name in ('owner_invoice_combine', 'owner_invoice_master_add', 'owner_invoice_master_remove', 'owner_invoice_master_issue',
                                          'owner_invoice_master_void', 'owner_invoice_master_pay'))
     or (p_call = 'ops_read' and p_name = 'owner_invoice_master_admin') then
    perform app.door_begin(p_user, p_aal);
    return case p_name
      when 'owner_invoice_combine' then app.owner_invoice_combine(p_user, q)
      when 'owner_invoice_master_add' then app.owner_invoice_master_add(p_user, q)
      when 'owner_invoice_master_remove' then app.owner_invoice_master_remove(p_user, q)
      when 'owner_invoice_master_issue' then app.owner_invoice_master_issue(p_user, q)
      when 'owner_invoice_master_void' then app.owner_invoice_master_void(p_user, q)
      when 'owner_invoice_master_pay' then app.owner_invoice_master_pay(p_user, q)
      else app.owner_invoice_master_admin(p_user, q) end;
  end if;
  return app.door_pre6540(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6540(uuid, text, text, text, jsonb)'::regprocedure);

do $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'app'::regnamespace
            and p.proname in ('oim_what', 'oim_json', 'oim_open', 'oim_find', 'owner_invoice_master_admin', 'owner_invoice_combine', 'owner_invoice_master_add',
                              'owner_invoice_master_remove', 'owner_invoice_master_issue', 'owner_invoice_master_void', 'owner_invoice_master_pay', 'owner_portal_master',
                              'oi_row_pre6540', 'owner_invoices_admin_pre6540', 'owner_portal_invoice_pre6540', 'owner_portal_home_pre6540', 'file_access_pre6540',
                              'pdf_facts_pre6540', 'door_pre6540')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
    execute format('grant execute on function %s to service_role', r.sig);
  end loop;
end $$;
