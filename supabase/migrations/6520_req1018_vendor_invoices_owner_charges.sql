-- 6520 (REQ-1018, Abbas Dec 12 2026). SCHEMA_MARKER 6520.
-- Vendor invoices we paid, sorted to the car and its owner, and charged to the owner on our own invoice with a markup.
-- Abbas: "a lot of these invoices we're going to be upcharging and keeping a margin on with the owners ... auto sort invoices
-- into which vehicle it belongs to and which owner it belongs to ... we don't want to inform owners or show owners any of the
-- invoices that we are paying. We want to only have them see the invoice that we are charging them."
-- 1. vendor_invoices: one invoice or receipt CarmaCars paid (from the connector, the WhatsApp bot, the receipt capture, or an
--    expense already logged). Its file is a document on no car and no owner, so no owner portal lists it.
-- 2. app.vendor_invoice_match: the car from a VIN, a plate (on the invoice date, through the plate history), the end of a VIN,
--    a plate or VIN written in the text, or the make and model (unique, or narrowed by year or colour). Anything else waits in
--    the review queue (Admin, Finance and Fleet: Expenses > Vendor invoices to sort) with the likely cars and one To do.
-- 3. Filed: a company expense on the car (CarmaCars paid the vendor). A program owner's car also gets a line on the car's open
--    "Car costs" owner invoice, a DRAFT: the cost before HST plus the markup (Program setting owner_rebill_markup_bps, 15% by
--    default; government fees (registration, plates, tax) and tolls and fines at cost; a shareholder's own car at cost), HST on
--    it when the vendor charged HST or there is a markup. The line names what was done, never the vendor. Drafts send nothing:
--    an Admin issues the invoice when ready. A partner's car (01 Motors, Sauga City) and a company car get no owner charge.
--    Insurer rentals are not touched.
-- 4. Receipt capture "the owner pays" now does the same (company expense + owner charge on the draft), instead of an owner
--    deduction with the receipt on the owner's portal and the owner_car_cost_added email.
-- 5. Connector tools: submit_vendor_invoice (file plus amount, previewed then confirmed), list_vendor_invoices,
--    sort_vendor_invoice. The WhatsApp bot (server_whatsapp_vendor_invoice) takes a photo or PDF from an Admin, Finance or
--    Fleet number.
-- Wraps (_pre6520); edits no applied migration.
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

-- ================================================================ 1. the setting and the table
alter table program_settings
  add column if not exists owner_rebill_markup_bps integer not null default 1500 check (owner_rebill_markup_bps between 0 and 10000);
comment on column program_settings.owner_rebill_markup_bps is 'REQ-1018 (6520): markup on a vendor invoice CarmaCars paid for an owner''s car, charged to the owner on our own owner invoice (hundredths of a percent: 1500 is 15%). Government fees, tolls and fines and a shareholder''s own car are charged at cost.';
select set_config('app.settings_gen', gen_random_uuid()::text, true);

create table vendor_invoices (
  id                    uuid primary key default gen_random_uuid(),
  source                text not null check (source in ('connector', 'whatsapp', 'capture', 'admin')),
  submitted_by          uuid not null references users (id),
  vendor                text check (char_length(vendor) <= 160),
  invoice_number        text check (char_length(invoice_number) <= 80),
  invoice_on            date not null,
  amount_cents          bigint check (amount_cents > 0),
  hst_cents             bigint not null default 0 check (hst_cents >= 0),
  category              text references company_expense_categories (code),
  description           text check (char_length(description) <= 500),
  hints                 jsonb not null default '{}'::jsonb,
  match                 jsonb not null default '{}'::jsonb,
  document_id           uuid references documents (id),
  sha256                text check (sha256 ~ '^[0-9a-f]{64}$'),
  status                text not null default 'review' check (status in ('review', 'filed', 'discarded')),
  note                  text check (char_length(note) <= 300),
  vehicle_id            uuid references vehicles (id),
  owner_id              uuid references owners (id),
  company_expense_id    uuid references company_expenses (id),
  created_expense       boolean not null default false,
  charge_owner          boolean not null default false,
  markup_bps            integer check (markup_bps between 0 and 10000),
  markup_chosen         boolean not null default false,
  charge_cents          bigint,
  owner_invoice_id      uuid references owner_invoices (id),
  owner_invoice_line_id uuid references owner_invoice_lines (id) on delete set null,
  filed_by              uuid references users (id),
  filed_at              timestamptz,
  created_at            timestamptz not null default now(),
  check (status <> 'filed' or (amount_cents is not null and category is not null and company_expense_id is not null))
);
comment on table vendor_invoices is 'REQ-1018 (6520): vendor invoices CarmaCars paid, sorted to a car and its owner; a program owner is charged on our own draft owner invoice with a markup. Never shown to owners: the file is a document on no car and no owner.';
create index vendor_invoices_review_idx on vendor_invoices (created_at desc) where status = 'review';
create index vendor_invoices_vehicle_idx on vendor_invoices (vehicle_id) where vehicle_id is not null;
create index vendor_invoices_owner_idx on vendor_invoices (owner_id) where owner_id is not null;
create index vendor_invoices_submitted_by_idx on vendor_invoices (submitted_by);
create index vendor_invoices_filed_by_idx on vendor_invoices (filed_by) where filed_by is not null;
create index vendor_invoices_category_idx on vendor_invoices (category) where category is not null;
create index vendor_invoices_document_idx on vendor_invoices (document_id) where document_id is not null;
create index vendor_invoices_expense_idx on vendor_invoices (company_expense_id) where company_expense_id is not null;
create index vendor_invoices_oi_idx on vendor_invoices (owner_invoice_id) where owner_invoice_id is not null;
create index vendor_invoices_oil_idx on vendor_invoices (owner_invoice_line_id) where owner_invoice_line_id is not null;
-- the same file or the same vendor's invoice number twice is one invoice
create unique index vendor_invoices_same_file on vendor_invoices (sha256) where sha256 is not null and status <> 'discarded';
create unique index vendor_invoices_same_number on vendor_invoices (lower(btrim(vendor)), lower(btrim(invoice_number)))
  where vendor is not null and invoice_number is not null and status <> 'discarded';
create unique index vendor_invoices_one_expense on vendor_invoices (company_expense_id) where company_expense_id is not null and status <> 'discarded';
alter table vendor_invoices enable row level security;
revoke all on vendor_invoices from public, anon, authenticated;
grant all on vendor_invoices to service_role;
create policy admin_all on vendor_invoices for all to authenticated using (app.is_admin()) with check (app.is_admin());
create trigger audit_vendor_invoices after insert or update or delete on vendor_invoices for each row execute function app.audit_row();

insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description) values
  ('vendor_invoice_review', 'finance', 'Sort the vendor invoices no car was found for', 'normal', 'business_days', 1,
   'REQ-1018 (6520): a vendor invoice we paid could not be matched to one car for sure. Expenses > Vendor invoices to sort: pick the car (and the amount if it is missing), then File. The owner charge goes on a draft owner invoice.')
on conflict (task_type) do nothing;

-- ================================================================ 2. which car
create function app.vendor_invoice_match(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_on date := coalesce(nullif(p ->> 'invoice_on', '')::date, app.today());
  v_vin text := upper(regexp_replace(coalesce(p ->> 'vin', ''), '[^A-Za-z0-9]', '', 'g'));
  v_plate text := app.norm_plate(nullif(btrim(coalesce(p ->> 'plate', '')), ''));
  v_words text[] := array(select w from regexp_split_to_table(upper(regexp_replace(concat_ws(' ', p ->> 'car', p ->> 'text', p ->> 'description'), '[^A-Za-z0-9]', ' ', 'g')), '\s+') w where w <> '');
  v_flat text := upper(regexp_replace(concat_ws(' ', p ->> 'car', p ->> 'text', p ->> 'description'), '[^A-Za-z0-9]', '', 'g'));
  v_car uuid;
  v_how text;
  n integer;
  v_cands uuid[];
begin
  if nullif(p ->> 'vehicle_id', '') is not null then
    select v.id into v_car from vehicles v where v.id::text = p ->> 'vehicle_id';
    if v_car is null then raise exception 'Car not found' using errcode = 'P0002'; end if;
    v_how := 'chosen';
  end if;
  if v_car is null and length(v_vin) = 17 then
    select count(*), min(v.id::text)::uuid into n, v_car from vehicles v where upper(v.vin) = v_vin and not coalesce(v.is_sample, false);
    if n = 1 then v_how := 'vin'; else v_car := null; end if;
  end if;
  if v_car is null and v_plate is not null then
    select x.vehicle_id into v_car from app.resolve_toll_vehicle(v_plate, null, v_on) x;
    if v_car is not null then v_how := 'plate'; end if;
  end if;
  if v_car is null and length(v_vin) between 6 and 16 then
    select count(*), min(v.id::text)::uuid into n, v_car from vehicles v where upper(v.vin) like '%' || v_vin and not coalesce(v.is_sample, false);
    if n = 1 then v_how := 'vin_end'; else v_car := null; end if;
  end if;
  -- a plate or a VIN written anywhere in the text (a caption, the invoice's text)
  if v_car is null and length(v_flat) >= 5 then
    select count(*), min(v.id::text)::uuid into n, v_car from vehicles v
     where not coalesce(v.is_sample, false) and v.retired_at is null
       and ((length(coalesce(app.norm_plate(v.plate), '')) >= 5 and position(app.norm_plate(v.plate) in v_flat) > 0) or position(upper(v.vin) in v_flat) > 0);
    if n = 1 then v_how := 'text'; else v_car := null; end if;
  end if;
  -- the make and model: one car in the fleet, or one once the year or the colour is counted
  if v_car is null and cardinality(v_words) > 0 then
    v_cands := array(select v.id from vehicles v
      where not coalesce(v.is_sample, false) and v.retired_at is null
        and upper(split_part(v.make, ' ', 1)) = any (v_words) and upper(split_part(v.model, ' ', 1)) = any (v_words)
      order by v.id);
    if cardinality(v_cands) > 1 then
      v_cands := coalesce(nullif(array(select v.id from vehicles v where v.id = any (v_cands)
                   and (v.year::text = any (v_words) or upper(coalesce(v.colour, '')) = any (v_words)) order by v.id), '{}'), v_cands);
    end if;
    -- the make and model alone only suggests the car: a person confirms it before an owner is charged
  end if;
  if v_car is not null then
    return jsonb_build_object('sure', true, 'vehicle_id', v_car, 'how', v_how, 'vehicle_name', app.vehicle_name(v_car),
                              'plate', (select v.plate from vehicles v where v.id = v_car), 'candidates', '[]'::jsonb);
  end if;
  return jsonb_build_object('sure', false, 'vehicle_id', null, 'how', null,
    'candidates', coalesce((select jsonb_agg(jsonb_build_object('vehicle_id', v.id, 'vehicle_name', app.vehicle_name(v.id), 'plate', v.plate))
                              from (select v.id, v.plate from vehicles v where v.id = any (coalesce(v_cands, '{}')) order by v.id limit 5) v), '[]'::jsonb));
end $$;

-- ================================================================ 3. what the owner is charged
create function app.vendor_invoice_charge(p_vehicle uuid, p_category text, p_amount bigint, p_hst bigint, p_markup integer default null, p_charge boolean default null) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v vehicles;
  v_why text;
  v_bps integer;
  v_charge bigint;
  v_hst boolean;
begin
  select * into v from vehicles where id = p_vehicle;
  v_why := case when v.id is null then 'no car'
                when v.supply_type = 'partner' then 'a partner''s car: never charged to an owner'
                when v.supply_type <> 'program_owner' or v.owner_id is null then 'a company car: no owner to charge'
                when app.fleet_no_fees(v.owner_id, v.id) then 'a fleet lease car: record it as an upkeep cost on the lease' end;
  if v_why is null and p_charge is false then v_why := 'not charged to the owner (chosen)'; end if;
  if v_why is not null then return jsonb_build_object('charge_owner', false, 'why', v_why); end if;
  v_bps := coalesce(p_markup, case
    when v.is_shareholder_owned then 0
    when p_category = 'maint_registration' or exists (select 1 from company_expense_categories c where c.code = p_category and c.receipt_group = 'tolls_fines') then 0
    else (app.settings()).owner_rebill_markup_bps end);
  if v_bps < 0 or v_bps > 10000 then raise exception 'The markup is 0 to 100%%' using errcode = '22023'; end if;
  if p_amount is null then return jsonb_build_object('charge_owner', true, 'owner_id', v.owner_id, 'markup_bps', v_bps, 'why', 'the amount is missing'); end if;
  v_charge := round(p_amount * (10000 + v_bps) / 10000.0)::bigint;
  v_hst := coalesce(p_hst, 0) > 0 or v_bps > 0;
  return jsonb_build_object('charge_owner', true, 'owner_id', v.owner_id,
    'owner_name', (select coalesce(nullif(btrim(o.corporation_name), ''), o.legal_name) from owners o where o.id = v.owner_id),
    'markup_bps', v_bps, 'charge_cents', v_charge, 'hst', v_hst, 'hst_cents', case when v_hst then public.calc_hst(v_charge, (app.settings()).hst_bps) else 0 end,
    'shareholder', v.is_shareholder_owned);
end $$;

-- what the owner reads on the line: what was done and when, never the vendor
create function app.vendor_invoice_line_text(r vendor_invoices) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select left(concat_ws(', ',
    coalesce(nullif(btrim(regexp_replace(coalesce(r.description, ''),
        case when length(btrim(coalesce(r.vendor, ''))) >= 3 then '\m' || regexp_replace(btrim(r.vendor), '([^A-Za-z0-9 ])', '\\\1', 'g') || '\M' else '\A\Z' end, '', 'gi')), ''),
      (select c.label from company_expense_categories c where c.code = r.category)),
    to_char(r.invoice_on, 'Mon FMDD, YYYY')), 200)
$$;

-- take a line off its draft (a re-sort or a discard); refused once the invoice was issued
create function app.vendor_invoice_unline(r vendor_invoices) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare i owner_invoices;
begin
  if r.owner_invoice_id is null then return; end if;
  select * into i from owner_invoices where id = r.owner_invoice_id for update;
  if i.status <> 'draft' then
    raise exception 'The owner was already invoiced on %: void that invoice (or issue a credit note) first', i.invoice_number using errcode = '23514';
  end if;
  delete from owner_invoice_lines where id = r.owner_invoice_line_id;
  if not exists (select 1 from owner_invoice_lines l where l.owner_invoice_id = i.id) then
    update owner_invoices set status = 'void', void_reason = 'Emptied: its car costs were sorted again', voided_at = now() where id = i.id;
  end if;
  update vendor_invoices set owner_invoice_id = null, owner_invoice_line_id = null, charge_cents = null where id = r.id;
end $$;

-- file one: the company expense on the car and, for a program owner's car, the line on the car's draft "Car costs" invoice
create function app.vendor_invoice_file(p_by uuid, p_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r vendor_invoices;
  c jsonb;
  v_inv uuid;
  v_line uuid;
  v_ce uuid;
  v_sort integer;
begin
  select * into r from vendor_invoices where id = p_id for update;
  if r.vehicle_id is null then raise exception 'Choose the car' using errcode = '22023'; end if;
  if r.amount_cents is null then raise exception 'Type the amount before HST' using errcode = '22023'; end if;
  if r.category is null then raise exception 'Choose the category' using errcode = '22023'; end if;
  c := app.vendor_invoice_charge(r.vehicle_id, r.category, r.amount_cents, r.hst_cents,
         case when nullif(p ->> 'markup_bps', '') is not null then (p ->> 'markup_bps')::integer end,
         case when jsonb_typeof(p -> 'charge_owner') = 'boolean' then (p ->> 'charge_owner')::boolean end);
  -- CarmaCars paid the vendor: the company expense (on the car, never on the owner)
  if r.company_expense_id is null then
    insert into company_expenses (expense_on, category, description, amount_cents, hst_cents, vehicle_id, owner_id, document_id, paid_with, created_by)
    values (r.invoice_on, r.category, left(concat_ws(': ', nullif(btrim(r.vendor), ''), coalesce(nullif(btrim(r.description), ''), (select x.label from company_expense_categories x where x.code = r.category)))
              || case when r.invoice_number is not null then ' (invoice ' || r.invoice_number || ')' else '' end, 500),
            r.amount_cents, r.hst_cents, r.vehicle_id, null, r.document_id, 'company', p_by)
    returning id into v_ce;
    update vendor_invoices set created_expense = true where id = r.id;
  else
    update company_expenses set vehicle_id = r.vehicle_id, owner_id = null where id = r.company_expense_id;
    v_ce := r.company_expense_id;
  end if;
  if (c ->> 'charge_owner')::boolean then
    -- the car's open draft of car costs, made by this flow; else a new one
    select i.id into v_inv from owner_invoices i
     where i.vehicle_id = r.vehicle_id and i.owner_id = (c ->> 'owner_id')::uuid and i.status = 'draft' and i.kind = 'custom'
       and exists (select 1 from vendor_invoices x where x.owner_invoice_id = i.id)
     order by i.created_at desc limit 1 for update;
    if v_inv is null then
      insert into owner_invoices (owner_id, vehicle_id, kind, billing_date, payment_method, status, created_by, title, notes)
      values ((c ->> 'owner_id')::uuid, r.vehicle_id, 'custom', app.today(), 'card', 'draft', p_by, 'Car costs',
              'Costs CarmaCars paid for your car, as listed.')
      returning id into v_inv;
    end if;
    select coalesce(max(l.sort_order), 0) + 1 into v_sort from owner_invoice_lines l where l.owner_invoice_id = v_inv;
    insert into owner_invoice_lines (owner_invoice_id, kind, description, amount_cents, hst_applies, hst_cents, quantity, unit_amount_cents, sort_order)
    values (v_inv, 'custom', app.vendor_invoice_line_text(r), (c ->> 'charge_cents')::bigint, (c ->> 'hst')::boolean, (c ->> 'hst_cents')::bigint, 1, (c ->> 'charge_cents')::bigint, v_sort)
    returning id into v_line;
  end if;
  update vendor_invoices set status = 'filed', company_expense_id = v_ce, owner_id = case when (c ->> 'charge_owner')::boolean then (c ->> 'owner_id')::uuid end,
         charge_owner = (c ->> 'charge_owner')::boolean, markup_bps = (c ->> 'markup_bps')::integer, markup_chosen = nullif(p ->> 'markup_bps', '') is not null, charge_cents = (c ->> 'charge_cents')::bigint,
         owner_invoice_id = v_inv, owner_invoice_line_id = v_line, filed_by = p_by, filed_at = now(),
         note = case when not (c ->> 'charge_owner')::boolean then left(c ->> 'why', 300) end
   where id = r.id;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'vendor_invoice_file', 'vendor_invoices', r.id::text, c || jsonb_build_object('vehicle_id', r.vehicle_id, 'company_expense_id', v_ce, 'owner_invoice_id', v_inv));
  perform app.vendor_invoice_task_sync();
  return app.vendor_invoice_json(r.id);
end $$;

-- one To do while anything waits for a car; closed when the queue is empty
create function app.vendor_invoice_task_sync() returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer;
begin
  select count(*) into n from vendor_invoices where status = 'review';
  if n > 0 then
    perform app.raise_task('vendor_invoice_review', 'Sort the vendor invoices no car was found for',
      'Expenses > Vendor invoices to sort: pick the car (and the amount if it is missing), then File. The owner charge goes on a draft owner invoice; nothing is sent to the owner.',
      p_dedupe := 'vendor_invoice_review');
  else
    update tasks set status = 'done', completed_at = now() where dedupe_key = 'vendor_invoice_review' and status in ('open', 'in_progress', 'waiting');
  end if;
end $$;

create function app.vendor_invoice_json(p_id uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('id', r.id, 'status', r.status, 'source', r.source, 'vendor', r.vendor, 'invoice_number', r.invoice_number, 'invoice_on', r.invoice_on,
    'amount_cents', r.amount_cents, 'hst_cents', r.hst_cents, 'category', r.category,
    'category_label', (select c.label from company_expense_categories c where c.code = r.category), 'description', r.description,
    'vehicle_id', r.vehicle_id, 'vehicle_name', app.vehicle_name(r.vehicle_id), 'plate', (select v.plate from vehicles v where v.id = r.vehicle_id),
    'matched_by', r.match ->> 'how', 'candidates', coalesce(r.match -> 'candidates', '[]'::jsonb),
    'owner_id', r.owner_id, 'owner_name', (select coalesce(nullif(btrim(o.corporation_name), ''), o.legal_name) from owners o where o.id = r.owner_id),
    'charge_owner', r.charge_owner, 'markup_bps', r.markup_bps, 'charge_cents', r.charge_cents,
    'charge_hst_cents', (select l.hst_cents from owner_invoice_lines l where l.id = r.owner_invoice_line_id),
    'owner_invoice_id', r.owner_invoice_id, 'owner_invoice_number', (select i.invoice_number from owner_invoices i where i.id = r.owner_invoice_id),
    'owner_invoice_status', (select i.status from owner_invoices i where i.id = r.owner_invoice_id),
    'company_expense_id', r.company_expense_id, 'note', r.note, 'has_file', r.document_id is not null, 'document_id', r.document_id,
    'by', (select u.full_name from users u where u.id = r.submitted_by), 'created_at', r.created_at, 'filed_at', r.filed_at,
    'admin_path', '/admin/expenses#vendor-invoices')
  from vendor_invoices r where r.id = p_id
$$;

-- ================================================================ 4. taking one in
-- p: {source, vendor, invoice_number, invoice_on, amount_cents, hst_cents, category, description, plate, vin, car, text,
--     vehicle_id, charge_owner, markup_bps, expense_id (an expense already logged), file {path, mime, sha256}}
-- dry: answer what would happen and write nothing (the connector's preview)
create function app.vendor_invoice_take(p_by uuid, p jsonb, p_dry boolean default false) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_src text := coalesce(nullif(p ->> 'source', ''), 'admin');
  v_on date;
  v_amount bigint;
  v_hst bigint;
  v_cat text := nullif(btrim(coalesce(p ->> 'category', '')), '');
  v_vendor text := nullif(left(btrim(coalesce(p ->> 'vendor', '')), 160), '');
  v_num text := nullif(left(btrim(coalesce(p ->> 'invoice_number', '')), 80), '');
  ce company_expenses;
  m jsonb;
  c jsonb;
  v_doc uuid;
  v_id uuid;
  v_sha text := nullif(p #>> '{file,sha256}', '');
  v_dupe text;
begin
  if not app.expense_may_log(p_by) then raise exception 'An Admin, Finance or Fleet sends vendor invoices' using errcode = '42501'; end if;
  if v_src not in ('connector', 'whatsapp', 'capture', 'admin') then raise exception 'Unknown source' using errcode = '22023'; end if;
  begin
    v_on := coalesce(nullif(p ->> 'invoice_on', '')::date, app.today());
    v_amount := nullif(p ->> 'amount_cents', '')::numeric::bigint;
    v_hst := coalesce(nullif(p ->> 'hst_cents', '')::numeric::bigint, 0);
  exception when others then raise exception 'invoice_on is a date; amount_cents and hst_cents are whole cents' using errcode = '22023';
  end;
  -- an expense already logged (the connector's add_expense, the Expenses page): its amount, date, car and category
  if nullif(p ->> 'expense_id', '') is not null then
    select * into ce from company_expenses where id::text = p ->> 'expense_id';
    if ce.id is null then raise exception 'Expense not found' using errcode = 'P0002'; end if;
    if ce.voided_at is not null then raise exception 'That expense is void' using errcode = '23514'; end if;
    if exists (select 1 from vendor_invoices x where x.company_expense_id = ce.id and x.status <> 'discarded') then
      raise exception 'That expense is already sorted to an owner' using errcode = '23505';
    end if;
    v_on := ce.expense_on; v_amount := ce.amount_cents; v_hst := ce.hst_cents; v_cat := coalesce(v_cat, ce.category);
  end if;
  if v_amount is not null and v_amount <= 0 then raise exception 'amount_cents: the amount before HST, above zero' using errcode = '22023'; end if;
  if v_hst < 0 or (v_amount is not null and v_hst > v_amount) then raise exception 'The HST is more than the amount: check the invoice' using errcode = '22023'; end if;
  if v_on > app.today() then raise exception 'The invoice date is in the future' using errcode = '22023'; end if;
  if v_cat is null and v_src <> 'whatsapp' then v_cat := 'other'; end if;
  if v_cat is not null and not exists (select 1 from company_expense_categories x where x.code = v_cat and x.is_active) then
    raise exception 'Unknown category %: list_expenses shows the codes in use', v_cat using errcode = '22023';
  end if;
  if v_sha is not null and exists (select 1 from vendor_invoices x where x.sha256 = v_sha and x.status <> 'discarded') then
    v_dupe := 'This file was sent before';
  elsif v_vendor is not null and v_num is not null and exists (select 1 from vendor_invoices x where lower(btrim(x.vendor)) = lower(v_vendor) and lower(btrim(x.invoice_number)) = lower(v_num) and x.status <> 'discarded') then
    v_dupe := format('%s invoice %s was sent before', v_vendor, v_num);
  end if;
  if v_dupe is not null then
    if p_dry then return jsonb_build_object('duplicate', true, 'will_do', v_dupe || ': nothing will be added.'); end if;
    return jsonb_build_object('duplicate', true, 'message', v_dupe,
      'existing', app.vendor_invoice_json((select x.id from vendor_invoices x where x.status <> 'discarded' and ((v_sha is not null and x.sha256 = v_sha)
                                             or (lower(btrim(x.vendor)) = lower(coalesce(v_vendor, '')) and lower(btrim(x.invoice_number)) = lower(coalesce(v_num, '')))) limit 1)));
  end if;
  m := app.vendor_invoice_match(jsonb_build_object('vehicle_id', coalesce(nullif(p ->> 'vehicle_id', ''), ce.vehicle_id::text), 'vin', p ->> 'vin', 'plate', p ->> 'plate',
         'car', p ->> 'car', 'text', p ->> 'text', 'description', p ->> 'description', 'invoice_on', v_on));
  if p_dry then
    c := case when (m ->> 'sure')::boolean then app.vendor_invoice_charge((m ->> 'vehicle_id')::uuid, v_cat, v_amount, v_hst,
            case when nullif(p ->> 'markup_bps', '') is not null then (p ->> 'markup_bps')::integer end,
            case when jsonb_typeof(p -> 'charge_owner') = 'boolean' then (p ->> 'charge_owner')::boolean end) end;
    return jsonb_build_object('match', m, 'charge', c, 'amount_cents', v_amount, 'hst_cents', v_hst, 'category', v_cat, 'invoice_on', v_on,
      'will_do', case
        when not (m ->> 'sure')::boolean then format('No single car matched%s: the invoice waits in Expenses > Vendor invoices to sort for a person to pick the car.',
               case when jsonb_array_length(m -> 'candidates') > 0 then ' (likely: ' || (select string_agg(x ->> 'vehicle_name' || coalesce(' ' || (x ->> 'plate'), ''), ', ') from jsonb_array_elements(m -> 'candidates') x) || ')' else '' end)
        when v_amount is null then format('Matched to the %s (%s). The amount is missing: it waits in Vendor invoices to sort.', m ->> 'vehicle_name', m ->> 'how')
        when (c ->> 'charge_owner')::boolean then format('Matched to the %s (by %s). %s as a company expense on the car. Owner %s is charged %s + HST %s (markup %s%%) on a DRAFT "Car costs" owner invoice: nothing is sent to the owner, who never sees the vendor''s invoice.',
               m ->> 'vehicle_name', m ->> 'how', case when ce.id is not null then 'The logged expense stays' else 'Logs ' || app.fmt_money(v_amount + v_hst) end, c ->> 'owner_name',
               app.fmt_money((c ->> 'charge_cents')::bigint), app.fmt_money((c ->> 'hst_cents')::bigint), trim(to_char((c ->> 'markup_bps')::numeric / 100, 'FM990.99'), '.'))
        else format('Matched to the %s (by %s). %s as a company expense on the car; no owner charge (%s).', m ->> 'vehicle_name', m ->> 'how',
               case when ce.id is not null then 'The logged expense stays' else 'Logs ' || app.fmt_money(v_amount + v_hst) end, c ->> 'why') end);
  end if;
  if nullif(p #>> '{file,path}', '') is not null then
    if p #>> '{file,path}' !~ '^vendor-invoices/[0-9]{4}/[0-9a-f-]{36}\.(jpg|png|pdf)$' then raise exception 'Unknown invoice file' using errcode = '22023'; end if;
    if coalesce(p #>> '{file,mime}', '') not in ('image/jpeg', 'image/png', 'application/pdf') then raise exception 'The invoice is a PDF, JPEG or PNG' using errcode = '22023'; end if;
    -- a document on no car and no owner: no owner portal lists it
    insert into documents (kind, title, storage_bucket, storage_path, mime_type, sha256, retention, uploaded_by)
    values ('receipt', left(concat_ws(' ', 'Vendor invoice', v_vendor, v_num), 200), 'documents', p #>> '{file,path}', p #>> '{file,mime}', v_sha, 'records_7y', p_by)
    returning id into v_doc;
  end if;
  insert into vendor_invoices (source, submitted_by, vendor, invoice_number, invoice_on, amount_cents, hst_cents, category, description, hints, match,
                               document_id, sha256, vehicle_id, company_expense_id)
  values (v_src, p_by, v_vendor, v_num, v_on, v_amount, v_hst, v_cat, nullif(left(btrim(coalesce(p ->> 'description', ce.description, '')), 500), ''),
          jsonb_strip_nulls(jsonb_build_object('plate', p ->> 'plate', 'vin', p ->> 'vin', 'car', p ->> 'car', 'text', left(p ->> 'text', 2000))), m,
          coalesce(v_doc, ce.document_id), v_sha, (m ->> 'vehicle_id')::uuid, ce.id)
  returning id into v_id;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'vendor_invoice_take', 'vendor_invoices', v_id::text, jsonb_build_object('source', v_src, 'match', m, 'amount_cents', v_amount));
  if (m ->> 'sure')::boolean and v_amount is not null and v_cat is not null then
    return app.vendor_invoice_file(p_by, v_id, p);
  end if;
  perform app.vendor_invoice_task_sync();
  return app.vendor_invoice_json(v_id);
end $$;

-- ================================================================ 5. sorting one by hand (Admin, Finance, Fleet)
-- p {id, vehicle_id | plate, amount_cents, hst_cents, category, description, invoice_on, charge_owner, markup_bps} or {id, discard: true, reason}
create function app.vendor_invoice_sort(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r vendor_invoices;
  m jsonb;
begin
  if not app.expense_may_log(p_by) then raise exception 'An Admin, Finance or Fleet sorts vendor invoices' using errcode = '42501'; end if;
  select * into r from vendor_invoices where id::text = p ->> 'id' for update;
  if r.id is null then raise exception 'Vendor invoice not found' using errcode = 'P0002'; end if;
  if r.status = 'discarded' then raise exception 'That vendor invoice was set aside' using errcode = '23514'; end if;
  if r.status = 'filed' then
    perform app.vendor_invoice_unline(r);
    select * into r from vendor_invoices where id = r.id;
  end if;
  if coalesce((p ->> 'discard')::boolean, false) then
    if length(btrim(coalesce(p ->> 'reason', ''))) < 3 then raise exception 'Say why it is set aside' using errcode = '22023'; end if;
    -- only an expense this flow made is voided; one logged before (capture, add_expense) stays: the vendor was paid
    if r.company_expense_id is not null and r.created_expense then
      update company_expenses set voided_at = now(), void_reason = left('Vendor invoice set aside: ' || btrim(p ->> 'reason'), 300)
       where id = r.company_expense_id and voided_at is null;
    end if;
    update vendor_invoices set status = 'discarded', note = left(btrim(p ->> 'reason'), 300), filed_by = p_by, filed_at = now() where id = r.id;
    insert into audit_log (actor_user_id, action, entity_table, entity_id, after) values (p_by, 'vendor_invoice_discard', 'vendor_invoices', r.id::text, jsonb_build_object('reason', p ->> 'reason'));
    perform app.vendor_invoice_task_sync();
    return app.vendor_invoice_json(r.id);
  end if;
  if nullif(p ->> 'vehicle_id', '') is not null or nullif(p ->> 'plate', '') is not null then
    m := app.vendor_invoice_match(jsonb_build_object('vehicle_id', p ->> 'vehicle_id', 'plate', p ->> 'plate', 'invoice_on', r.invoice_on));
    if not (m ->> 'sure')::boolean then raise exception 'No car has plate %', p ->> 'plate' using errcode = 'P0002'; end if;
    update vendor_invoices set vehicle_id = (m ->> 'vehicle_id')::uuid, match = m where id = r.id;
  end if;
  update vendor_invoices set
    amount_cents = coalesce(nullif(p ->> 'amount_cents', '')::numeric::bigint, amount_cents),
    hst_cents = coalesce(nullif(p ->> 'hst_cents', '')::numeric::bigint, hst_cents),
    category = coalesce(nullif(p ->> 'category', ''), category, 'other'),
    description = coalesce(nullif(left(btrim(coalesce(p ->> 'description', '')), 500), ''), description),
    invoice_on = coalesce(nullif(p ->> 'invoice_on', '')::date, invoice_on)
   where id = r.id returning * into r;
  if r.amount_cents is null or r.amount_cents <= 0 then raise exception 'Type the amount before HST' using errcode = '22023'; end if;
  if r.hst_cents > r.amount_cents then raise exception 'The HST is more than the amount' using errcode = '22023'; end if;
  if r.company_expense_id is not null then
    update company_expenses set amount_cents = r.amount_cents, hst_cents = r.hst_cents, category = r.category, expense_on = r.invoice_on
     where id = r.company_expense_id and (amount_cents, hst_cents, category, expense_on) is distinct from (r.amount_cents, r.hst_cents, r.category, r.invoice_on);
  end if;
  -- a move keeps the markup and the charge choice made before, unless new ones are given
  return app.vendor_invoice_file(p_by, r.id, jsonb_strip_nulls(jsonb_build_object(
           'charge_owner', coalesce(p -> 'charge_owner', case when r.status = 'filed' and r.note = 'not charged to the owner (chosen)' then 'false'::jsonb end),
           'markup_bps', coalesce(case when nullif(p ->> 'markup_pct', '') is not null then round((p ->> 'markup_pct')::numeric * 100)::integer else nullif(p ->> 'markup_bps', '')::integer end,
                                  case when r.status = 'filed' and r.markup_chosen then r.markup_bps end))));
end $$;

-- the queue and the latest filed (p {status: review | filed | discarded | all, id, limit})
create function app.vendor_invoices_list(p_by uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v_status text := coalesce(nullif(p ->> 'status', ''), 'review');
begin
  if not app.expense_may_log(p_by) then raise exception 'An Admin, Finance or Fleet sees vendor invoices' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(app.vendor_invoice_json(x.id) order by x.created_at desc) from (
    select r.id, r.created_at from vendor_invoices r
     where (nullif(p ->> 'id', '') is null or r.id::text = p ->> 'id')
       and (v_status = 'all' or r.status = v_status)
     order by r.created_at desc limit least(greatest(coalesce(nullif(p ->> 'limit', '')::integer, 50), 1), 200)) x), '[]'::jsonb);
end $$;

-- ================================================================ 6. receipt capture: "the owner pays" is our own charge now
alter function app.expense_log(uuid, jsonb) rename to expense_log_pre6520;
create function app.expense_log(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v vehicles;
  v_owner boolean;
  r jsonb;
  e expense_entries;
  x jsonb;
begin
  if not app.expense_may_log(p_by) then raise exception 'An Admin, Finance or Fleet logs expenses' using errcode = '42501'; end if;
  select * into v from vehicles where id::text = nullif(p ->> 'vehicle_id', '');
  v_owner := coalesce(nullif(p ->> 'payer', ''), case when v.supply_type = 'program_owner' and v.owner_id is not null then 'owner' else 'company' end) = 'owner';
  if v_owner and (v.id is null or v.owner_id is null or v.supply_type <> 'program_owner') then
    raise exception 'Only a car with a program owner is charged to an owner: choose the car, or CarmaCars pays' using errcode = '23514';
  end if;
  -- CarmaCars pays the vendor; the owner gets our own charge (never the receipt, never an email now)
  r := app.expense_log_pre6520(p_by, p || jsonb_build_object('payer', 'company'));
  if not v_owner or coalesce((r ->> 'replayed')::boolean, false) then return r; end if;
  select * into e from expense_entries where id = (r ->> 'id')::uuid;
  x := app.vendor_invoice_take(p_by, jsonb_build_object('source', 'capture', 'expense_id', e.company_expense_id, 'vehicle_id', e.vehicle_id, 'vendor', e.vendor,
         'description', e.description, 'category', e.category, 'markup_bps', p -> 'markup_bps'));
  return r || jsonb_build_object('owner_charge', jsonb_build_object('invoice_number', x ->> 'owner_invoice_number', 'charge_cents', x -> 'charge_cents',
                                                                    'hst_cents', x -> 'charge_hst_cents', 'markup_bps', x -> 'markup_bps', 'owner_name', x ->> 'owner_name'));
end $$;
select pg_temp.copy_grants('app.expense_log(uuid, jsonb)'::regprocedure, 'app.expense_log_pre6520(uuid, jsonb)'::regprocedure);

-- ================================================================ 7. the WhatsApp bot
-- p {from (the sender's number), text (the caption), amount_cents, hst_cents, file {path, mime, sha256}, message_ref}
create function public.server_whatsapp_vendor_invoice(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_user uuid := app.receipt_sender(p ->> 'from');
  r jsonb;
begin
  if v_user is null or not app.expense_may_log(v_user) then return jsonb_build_object('ok', false, 'reason', 'unknown_sender'); end if;
  if p ? 'check' then return jsonb_build_object('ok', true, 'user_id', v_user); end if;
  perform app.door_begin(v_user, 'aal1');
  r := app.vendor_invoice_take(v_user, (p - 'from' - 'message_ref' - 'check') || jsonb_build_object('source', 'whatsapp'));
  return jsonb_build_object('ok', true, 'result', r);
end $$;
revoke all on function public.server_whatsapp_vendor_invoice(jsonb) from public, anon, authenticated;
grant execute on function public.server_whatsapp_vendor_invoice(jsonb) to service_role;

-- ================================================================ 8. the connector
alter function app.api_call(text, text, jsonb, text) rename to api_call_pre6520;
create function app.api_call(p_hash text, p_tool text, p_args jsonb, p_client text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a jsonb := case when jsonb_typeof(p_args) = 'object' then p_args else '{}'::jsonb end;
  chk jsonb;
  k api_keys;
  v_args jsonb;
  v_confirm boolean;
  pv api_previews;
  v_plan jsonb;
  v_result jsonb;
  v_read boolean := p_tool = 'list_vendor_invoices';
begin
  if p_tool not in ('submit_vendor_invoice', 'list_vendor_invoices', 'sort_vendor_invoice') then return app.api_call_pre6520(p_hash, p_tool, p_args, p_client); end if;
  v_args := a - 'confirm' - 'preview_id' - 'file_base64'
            || case when a ? 'file_base64' then jsonb_build_object('file_sha256', encode(sha256(convert_to(coalesce(a ->> 'file_base64', ''), 'UTF8')), 'hex'),
                                                                  'file_chars', length(coalesce(a ->> 'file_base64', ''))) else '{}'::jsonb end
            || case when a ? 'markup_pct' then jsonb_build_object('markup_bps', round((a ->> 'markup_pct')::numeric * 100)::integer) else '{}'::jsonb end;
  chk := app.api_key_check(p_hash, case when v_read then 'admin:read' else 'admin:write' end, p_tool, v_args, p_client);
  if not (chk ->> 'ok')::boolean then return chk; end if;
  k := jsonb_populate_record(null::api_keys, chk -> 'key');
  perform app.door_begin(k.user_id, 'aal2');
  v_confirm := coalesce((a ->> 'confirm')::boolean, false);
  begin
    if v_read then
      v_result := jsonb_build_object('items', app.vendor_invoices_list(k.user_id, v_args));
    elsif p_tool = 'submit_vendor_invoice' and coalesce((v_args ->> 'file_chars')::integer, 0) = 0 and nullif(v_args ->> 'expense_id', '') is null then
      raise exception 'file_base64: the invoice (PDF, JPEG or PNG), base64; or expense_id for an expense already logged' using errcode = '22023';
    elsif not v_confirm then
      v_plan := case when p_tool = 'submit_vendor_invoice' then app.vendor_invoice_take(k.user_id, v_args - 'file_sha256' - 'file_chars' - 'markup_pct', true)
                     else jsonb_build_object('before', app.vendor_invoice_json((select r.id from vendor_invoices r where r.id::text = v_args ->> 'id')),
                                             'will_do', case when coalesce((v_args ->> 'discard')::boolean, false) then 'Set this vendor invoice aside (its owner charge comes off the draft).'
                                                             else 'File it on the car given (its owner charge moves to that car''s draft owner invoice), with the amounts given.' end) end;
      if p_tool = 'sort_vendor_invoice' and v_plan -> 'before' = 'null'::jsonb then raise exception 'Vendor invoice not found' using errcode = 'P0002'; end if;
      insert into api_previews (key_id, user_id, tool, args, before, after) values (k.id, k.user_id, p_tool, v_args, v_plan, null) returning * into pv;
      v_result := v_plan || jsonb_build_object('preview', true, 'preview_id', pv.id, 'tool', p_tool, 'expires_at', pv.created_at + interval '10 minutes',
        'next', 'Nothing was changed. To do it, call this tool again with exactly the same arguments plus "confirm": true and "preview_id": "' || pv.id || '".');
    else
      select * into pv from api_previews where id = nullif(a ->> 'preview_id', '')::uuid for update;
      if pv.id is null or pv.key_id <> k.id or pv.tool <> p_tool then raise exception 'Preview first: call without confirm, then confirm with its preview_id' using errcode = '22023'; end if;
      if pv.used_at is not null then raise exception 'This preview was already used: preview again' using errcode = '22023'; end if;
      if pv.created_at < now() - interval '10 minutes' then raise exception 'This preview is more than 10 minutes old: preview again' using errcode = '22023'; end if;
      if pv.args is distinct from v_args then raise exception 'The arguments differ from the preview: preview again with these' using errcode = '22023'; end if;
      update api_previews set used_at = now() where id = pv.id;
      if p_tool = 'sort_vendor_invoice' then
        v_result := jsonb_build_object('done', true, 'result', app.vendor_invoice_sort(k.user_id, v_args));
      elsif coalesce((v_args ->> 'file_chars')::integer, 0) > 0 then
        -- the web layer stores the bytes it holds (checked against the fingerprint), then records them with server_api_vendor_invoice_record
        v_result := jsonb_build_object('run', 'vendor_invoice', 'actor', k.user_id, 'params', v_args);
      else
        v_result := jsonb_build_object('done', true, 'result', app.vendor_invoice_take(k.user_id, (v_args - 'file_sha256' - 'file_chars') || jsonb_build_object('source', 'connector')));
      end if;
    end if;
  exception when others then
    insert into api_calls (key_id, user_id, tool, target, args, ok, error, client) values (k.id, k.user_id, p_tool, p_tool, v_args, false, left(sqlerrm, 500), left(p_client, 64));
    return jsonb_build_object('ok', false, 'status', case sqlstate when 'P0002' then 404 when '42501' then 403 else 400 end, 'error', regexp_replace(sqlerrm, '^.*?ERROR:\s*', ''));
  end;
  insert into api_calls (key_id, user_id, tool, target, args, ok, client)
  values (k.id, k.user_id, case when v_confirm or v_read then p_tool else p_tool || ':preview' end, coalesce(v_args ->> 'id', v_args ->> 'invoice_number', p_tool), v_args, true, left(p_client, 64));
  return jsonb_build_object('ok', true, 'result', v_result);
end $$;
select pg_temp.copy_grants('app.api_call(text, text, jsonb, text)'::regprocedure, 'app.api_call_pre6520(text, text, jsonb, text)'::regprocedure);

-- the web layer stored the file of a confirmed submit_vendor_invoice: take the invoice in (the key and the preview checked again, once)
create function public.server_api_vendor_invoice_record(p_hash text, p_preview uuid, p_path text, p_mime text, p_sha text, p_client text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  k api_keys;
  pv api_previews;
  r jsonb;
begin
  select * into k from api_keys where key_hash = p_hash and revoked_at is null;
  select * into pv from api_previews where id = p_preview;
  if k.id is null or pv.id is null or pv.key_id <> k.id or pv.tool <> 'submit_vendor_invoice' or pv.used_at is null or pv.used_at < now() - interval '5 minutes' then
    raise exception 'Not a confirmed vendor invoice' using errcode = '42501';
  end if;
  if exists (select 1 from api_calls x where x.key_id = k.id and x.tool = 'submit_vendor_invoice:stored' and x.target = p_preview::text) then raise exception 'Already stored' using errcode = '23505'; end if;
  perform app.door_begin(k.user_id, 'aal2');
  r := app.vendor_invoice_take(k.user_id, (pv.args - 'file_sha256' - 'file_chars')
         || jsonb_build_object('source', 'connector', 'file', jsonb_build_object('path', p_path, 'mime', p_mime, 'sha256', p_sha)));
  insert into api_calls (key_id, user_id, tool, target, args, after, ok, client)
  values (k.id, k.user_id, 'submit_vendor_invoice:stored', p_preview::text, pv.args, r, true, left(p_client, 64));
  return jsonb_build_object('done', true, 'result', r);
end $$;
revoke all on function public.server_api_vendor_invoice_record(text, uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.server_api_vendor_invoice_record(text, uuid, text, text, text, text) to service_role;

-- ================================================================ 9. the door
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6520;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb := coalesce(p, '{}'::jsonb) - '_va';
begin
  if p_call in ('ops_do', 'admin_do', 'va_do') and p_name = 'vendor_invoice_sort' then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return app.vendor_invoice_sort(p_user, v);
  end if;
  if p_call in ('ops_read', 'admin_read', 'va_read') and p_name = 'vendor_invoices' then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return app.vendor_invoices_list(p_user, v);
  end if;
  return app.door_pre6520(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6520(uuid, text, text, text, jsonb)'::regprocedure);

revoke all on function app.expense_log_pre6520(uuid, jsonb), app.api_call_pre6520(text, text, jsonb, text), app.door_pre6520(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function app.expense_log_pre6520(uuid, jsonb), app.api_call_pre6520(text, text, jsonb, text), app.door_pre6520(uuid, text, text, text, jsonb) to service_role;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'app'::regnamespace
            and p.proname in ('vendor_invoice_match', 'vendor_invoice_charge', 'vendor_invoice_line_text', 'vendor_invoice_unline', 'vendor_invoice_file',
                              'vendor_invoice_task_sync', 'vendor_invoice_json', 'vendor_invoice_take', 'vendor_invoice_sort', 'vendor_invoices_list') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
