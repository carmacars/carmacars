-- 6461 (REQ-978, Mahad doc 2 edits 25, 26 and 28, Dec 11 2026). SCHEMA_MARKER 6461.
-- Edit 25, invoices to anyone: "Create invoice button always one click away and on any booking, car, owner or claim; no
--   booking needed. Fields: who for, line items (description, quantity, price, tax), due date, notes, optional link to
--   booking/car/claim. Send by email, share link or PDF, take payment online via Airwallex link; record payment, mark paid,
--   void, shows in money views. Invoices name only 18122211 Canada Inc., CarmaCars logo and brand colours."
--   Built once (REQ-791) on the invoice system partner invoices already use (0547: lines, HST, numbering, PDF, email,
--   reminders, payments, void): an invoice with no partner is an invoice to anyone (to_name, to_email, to_phone, to_address)
--   with its own number series (INV-), its links (booking, car, owner, renter, claim) and its email (customer_invoice).
--   Partner lists and the kickback report keep only partner invoices. A sent invoice opens at /pay/invoice/<token>: the PDF,
--   and Pay by card (Airwallex) while card payments are on; the card payment records itself on the invoice.
-- Edit 26, claims: "Admin section for claims CarmaCars handles (repairs, damage), company/admin only. Each claim: car, date,
--   type, description, status, handler, estimates, photos, invoices, receipts and costs, notes. Optionally tie to rental,
--   renter or owner. Track what we paid, expect to recover, recovered (from renter, insurer or owner)." company_claims and
--   company_claim_items. An insurer claim (0008, from an incident) can be linked; it keeps its own rules. Recovered counts
--   the recovery lines and what was paid on invoices linked to the claim. Admins, Finance and Fleet only.
-- Edit 28, Airwallex pay links: each link on a booking shows sent, opened, paid, expired, cancelled or failed (the Money tab
--   read now carries opened_at and completed_at); Resend is in the web layer (cancel, then the same link again).
-- No applied migration is edited: functions are wrapped (_pre6461) or patched in place.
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
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6461: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. company claims (edit 26)
create sequence if not exists company_claim_seq start 1001;
create table if not exists company_claims (
  id                      uuid primary key default gen_random_uuid(),
  claim_number            text not null unique default ('CLM-' || nextval('company_claim_seq')),
  vehicle_id              uuid not null references vehicles (id),
  occurred_on             date not null,
  kind                    text not null check (kind in ('repair', 'damage', 'accident', 'theft', 'vandalism', 'mechanical', 'glass', 'towing', 'other')),
  description             text not null check (char_length(btrim(description)) between 3 and 2000),
  status                  text not null default 'open' check (status in ('open', 'estimating', 'in_repair', 'waiting_recovery', 'closed', 'written_off')),
  handler_id              uuid references users (id) on delete set null,
  booking_id              uuid references bookings (id) on delete set null,
  renter_id               uuid references renters (id) on delete set null,
  owner_id                uuid references owners (id) on delete set null,
  insurer_claim_id        uuid references claims (id) on delete set null,
  insurer_ref             text check (char_length(insurer_ref) <= 80),
  expected_recovery_cents bigint not null default 0 check (expected_recovery_cents >= 0),
  recover_from            text not null default 'none' check (recover_from in ('none', 'renter', 'insurer', 'owner', 'several')),
  closed_at               timestamptz,
  created_by              uuid references users (id) on delete set null,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);
create index if not exists company_claims_vehicle_idx on company_claims (vehicle_id, occurred_on desc);
create index if not exists company_claims_booking_idx on company_claims (booking_id) where booking_id is not null;
comment on table company_claims is 'REQ-978 (6461, Mahad doc 2 edit 26): claims CarmaCars handles (repairs, damage). Company only: never shown to renters or owners. Written only by app.company_claim_save.';

create table if not exists company_claim_items (
  id               uuid primary key default gen_random_uuid(),
  claim_id         uuid not null references company_claims (id),
  kind             text not null check (kind in ('estimate', 'invoice', 'receipt', 'cost', 'recovery', 'photo', 'note')),
  amount_cents     bigint check (amount_cents is null or amount_cents > 0),
  from_party       text check (from_party in ('renter', 'insurer', 'owner', 'other')),
  on_date          date not null default app.today(),
  description      text check (char_length(description) <= 1000),
  vendor           text check (char_length(vendor) <= 160),
  document_id      uuid references documents (id),
  expense_entry_id uuid,
  voided_at        timestamptz,
  void_reason      text check (char_length(void_reason) <= 300),
  created_by       uuid references users (id) on delete set null,
  created_at       timestamptz not null default now(),
  check ((kind in ('estimate', 'invoice', 'receipt', 'cost', 'recovery')) = (amount_cents is not null)),
  check ((kind = 'recovery') = (from_party is not null)),
  check (kind <> 'photo' or document_id is not null),
  check (kind <> 'note' or description is not null),
  check ((voided_at is null) = (void_reason is null))
);
create index if not exists company_claim_items_claim_idx on company_claim_items (claim_id, on_date);
comment on table company_claim_items is 'REQ-978 (6461): what a company claim holds: estimates, repair invoices, receipts and other costs (what we paid), recoveries (from the renter, the insurer or the owner), photos and notes.';

do $$
declare t text;
begin
  foreach t in array array['company_claims', 'company_claim_items'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy admin_all on %I for all to authenticated using (app.is_admin()) with check (app.is_admin())', t);
    execute format('create trigger audit_%s after insert or update or delete on %I for each row execute function app.audit_row()', t, t);
    execute format('revoke all on %I from public, anon, authenticated', t);
    execute format('grant all on %I to service_role', t);
  end loop;
end $$;

create or replace function app.company_claim_may(p_by uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.user_is_admin(p_by) or app.user_va_has(p_by, 'finance', 'fleet')
$$;

-- a file the server stored under claims/<year>/<caller>/<uuid>, filed as a document
create or replace function app.company_claim_file(p_by uuid, f jsonb, p_kind text, p_title text, p_vehicle uuid) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v uuid;
begin
  if f is null or jsonb_typeof(f) <> 'object' or nullif(f ->> 'path', '') is null then return null; end if;
  if (f ->> 'path') !~ ('^claims/(' || extract(year from app.today())::int || '|' || (extract(year from app.today())::int - 1) || ')/' || p_by::text || '/[0-9a-f-]{36}\.(jpg|png|pdf)$') then
    raise exception 'Unknown claim file' using errcode = '22023';
  end if;
  if exists (select 1 from documents d where d.storage_bucket = 'documents' and d.storage_path = f ->> 'path') then raise exception 'This file is already filed' using errcode = '23505'; end if;
  insert into documents (kind, title, storage_bucket, storage_path, mime_type, sha256, retention, uploaded_by)
  values (case p_kind when 'estimate' then 'repair_estimate' when 'invoice' then 'repair_invoice' when 'receipt' then 'receipt' else 'other' end::document_kind,
          left(p_title, 200), 'documents', f ->> 'path', nullif(f ->> 'mime', ''), nullif(f ->> 'sha256', ''), 'records_7y', p_by)
  returning id into v;
  return v;
end $$;

-- the claim made or changed: p {id, vehicle_id, occurred_on, kind, description, status, handler_id, booking, renter_id,
-- owner_id, insurer_claim, insurer_ref, expected_recovery_cents, recover_from}
create or replace function app.company_claim_save(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  c company_claims;
  v_b bookings;
  v_car uuid;
  v_status text;
begin
  if not app.company_claim_may(p_by) then raise exception 'An Admin, Finance or Fleet handles claims' using errcode = '42501'; end if;
  if nullif(p ->> 'id', '') is not null then
    select * into c from company_claims where id::text = p ->> 'id' or claim_number = upper(btrim(p ->> 'id')) for update;
    if c.id is null then raise exception 'Claim not found' using errcode = 'P0002'; end if;
  end if;
  if nullif(btrim(coalesce(p ->> 'booking', '')), '') is not null then
    select * into v_b from bookings where id::text = p ->> 'booking' or booking_number = upper(btrim(p ->> 'booking'));
    if v_b.id is null then raise exception 'Booking % not found', p ->> 'booking' using errcode = 'P0002'; end if;
  end if;
  v_car := coalesce(nullif(p ->> 'vehicle_id', '')::uuid, v_b.vehicle_id, c.vehicle_id);
  if v_car is null or not exists (select 1 from vehicles v where v.id = v_car) then raise exception 'Choose the car' using errcode = '22023'; end if;
  v_status := coalesce(nullif(p ->> 'status', ''), c.status, 'open');
  if c.id is null and char_length(btrim(coalesce(p ->> 'description', ''))) < 3 then raise exception 'Describe what happened' using errcode = '22023'; end if;
  if v_status not in ('open', 'estimating', 'in_repair', 'waiting_recovery', 'closed', 'written_off') then raise exception 'Choose the status' using errcode = '22023'; end if;
  if c.id is null then
    insert into company_claims (vehicle_id, occurred_on, kind, description, created_by)
    values (v_car, coalesce(nullif(p ->> 'occurred_on', '')::date, app.today()), coalesce(nullif(p ->> 'kind', ''), 'repair'), coalesce(btrim(p ->> 'description'), ''), p_by)
    returning * into c;
  end if;
  update company_claims set
    vehicle_id = v_car,
    occurred_on = coalesce(nullif(p ->> 'occurred_on', '')::date, c.occurred_on),
    kind = coalesce(nullif(p ->> 'kind', ''), c.kind),
    description = coalesce(nullif(btrim(coalesce(p ->> 'description', '')), ''), c.description),
    status = v_status,
    handler_id = case when p ? 'handler_id' then nullif(p ->> 'handler_id', '')::uuid else coalesce(c.handler_id, p_by) end,
    booking_id = case when p ? 'booking' then v_b.id else c.booking_id end,
    renter_id = case when p ? 'renter_id' then nullif(p ->> 'renter_id', '')::uuid when p ? 'booking' then coalesce(v_b.renter_id, c.renter_id) else c.renter_id end,
    owner_id = case when p ? 'owner_id' then nullif(p ->> 'owner_id', '')::uuid else coalesce(c.owner_id, (select v.owner_id from vehicles v where v.id = v_car)) end,
    insurer_claim_id = case when p ? 'insurer_claim' then (select x.id from claims x where x.id::text = p ->> 'insurer_claim' or x.claim_number = upper(btrim(coalesce(p ->> 'insurer_claim', '')))) else c.insurer_claim_id end,
    insurer_ref = case when p ? 'insurer_ref' then nullif(left(btrim(coalesce(p ->> 'insurer_ref', '')), 80), '') else c.insurer_ref end,
    expected_recovery_cents = coalesce(nullif(p ->> 'expected_recovery_cents', '')::bigint, c.expected_recovery_cents),
    recover_from = coalesce(nullif(p ->> 'recover_from', ''), c.recover_from),
    closed_at = case when v_status in ('closed', 'written_off') then coalesce(c.closed_at, now()) else null end,
    updated_at = now()
   where id = c.id returning * into c;
  if c.handler_id is not null and not app.is_staff(c.handler_id) then raise exception 'The handler is a staff member' using errcode = '22023'; end if;
  if p ? 'insurer_claim' and nullif(btrim(coalesce(p ->> 'insurer_claim', '')), '') is not null and c.insurer_claim_id is null then
    raise exception 'Insurer claim % not found', p ->> 'insurer_claim' using errcode = 'P0002';
  end if;
  return app.company_claim_json(c.id);
end $$;

-- a line on a claim: p {claim, kind, amount_cents, from_party, on_date, description, vendor, file {path, mime, sha256}};
-- or p {claim, void_item, reason}
create or replace function app.company_claim_item(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  c company_claims;
  v_kind text := nullif(p ->> 'kind', '');
  v_doc uuid;
  v_amount bigint := nullif(p ->> 'amount_cents', '')::bigint;
begin
  if not app.company_claim_may(p_by) then raise exception 'An Admin, Finance or Fleet handles claims' using errcode = '42501'; end if;
  select * into c from company_claims where id::text = p ->> 'claim' or claim_number = upper(btrim(coalesce(p ->> 'claim', ''))) for update;
  if c.id is null then raise exception 'Claim not found' using errcode = 'P0002'; end if;
  if nullif(p ->> 'void_item', '') is not null then
    if nullif(btrim(coalesce(p ->> 'reason', '')), '') is null then raise exception 'Give the reason' using errcode = '22023'; end if;
    update company_claim_items set voided_at = now(), void_reason = left(btrim(p ->> 'reason'), 300) where id::text = p ->> 'void_item' and claim_id = c.id and voided_at is null;
    if not found then raise exception 'Line not found or already void' using errcode = '23514'; end if;
    return app.company_claim_json(c.id);
  end if;
  if v_kind not in ('estimate', 'invoice', 'receipt', 'cost', 'recovery', 'photo', 'note') then
    raise exception 'An estimate, an invoice, a receipt, another cost, money recovered, a photo or a note' using errcode = '22023';
  end if;
  if v_kind in ('estimate', 'invoice', 'receipt', 'cost', 'recovery') and coalesce(v_amount, 0) <= 0 then raise exception 'Enter the amount' using errcode = '22023'; end if;
  if v_kind = 'recovery' and coalesce(p ->> 'from_party', '') not in ('renter', 'insurer', 'owner', 'other') then
    raise exception 'Recovered from the renter, the insurer, the owner or someone else' using errcode = '22023';
  end if;
  if v_kind = 'note' and nullif(btrim(coalesce(p ->> 'description', '')), '') is null then raise exception 'Write the note' using errcode = '22023'; end if;
  if coalesce(nullif(p ->> 'on_date', '')::date, app.today()) > app.today() then raise exception 'The date cannot be in the future' using errcode = '22023'; end if;
  v_doc := app.company_claim_file(p_by, p -> 'file', v_kind, format('Claim %s: %s', c.claim_number, coalesce(nullif(btrim(p ->> 'description'), ''), v_kind)), c.vehicle_id);
  if v_kind = 'photo' and v_doc is null then raise exception 'Add the photo' using errcode = '22023'; end if;
  insert into company_claim_items (claim_id, kind, amount_cents, from_party, on_date, description, vendor, document_id, created_by)
  values (c.id, v_kind, case when v_kind in ('photo', 'note') then null else v_amount end, case when v_kind = 'recovery' then p ->> 'from_party' end,
          coalesce(nullif(p ->> 'on_date', '')::date, app.today()), nullif(left(btrim(coalesce(p ->> 'description', '')), 1000), ''),
          nullif(left(btrim(coalesce(p ->> 'vendor', '')), 160), ''), v_doc, p_by);
  update company_claims set updated_at = now(), status = case when status = 'open' and v_kind = 'estimate' then 'estimating' else status end where id = c.id;
  return app.company_claim_json(c.id);
end $$;

-- money on general invoices linked to a claim (an invoice to the renter, the insurer or the owner for the repair)
create or replace function app.company_claim_invoiced(p_claim uuid) returns table (invoiced_cents bigint, paid_cents bigint)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(sum(i.total_cents), 0)::bigint, coalesce(sum(i.paid_cents), 0)::bigint from partner_invoices i where i.company_claim_id = p_claim and i.status = 'sent'
$$;

create or replace function app.company_claim_totals(p_claim uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object(
    'estimated_cents', coalesce(sum(x.amount_cents) filter (where x.kind = 'estimate'), 0),
    'paid_cents', coalesce(sum(x.amount_cents) filter (where x.kind in ('invoice', 'receipt', 'cost')), 0),
    'recovered_lines_cents', coalesce(sum(x.amount_cents) filter (where x.kind = 'recovery'), 0),
    'invoiced_cents', (select invoiced_cents from app.company_claim_invoiced(p_claim)),
    'recovered_cents', coalesce(sum(x.amount_cents) filter (where x.kind = 'recovery'), 0) + (select paid_cents from app.company_claim_invoiced(p_claim)),
    'by_party', jsonb_build_object(
      'renter', coalesce(sum(x.amount_cents) filter (where x.kind = 'recovery' and x.from_party = 'renter'), 0),
      'insurer', coalesce(sum(x.amount_cents) filter (where x.kind = 'recovery' and x.from_party = 'insurer'), 0),
      'owner', coalesce(sum(x.amount_cents) filter (where x.kind = 'recovery' and x.from_party = 'owner'), 0),
      'other', coalesce(sum(x.amount_cents) filter (where x.kind = 'recovery' and x.from_party = 'other'), 0)))
    from company_claim_items x where x.claim_id = p_claim and x.voided_at is null
$$;

create or replace function app.company_claim_json(p_id uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select to_jsonb(c) || app.company_claim_totals(c.id) || jsonb_build_object(
      'vehicle_name', app.vehicle_name(c.vehicle_id), 'plate', (select v.plate from vehicles v where v.id = c.vehicle_id),
      'handler', (select u.full_name from users u where u.id = c.handler_id),
      'booking_number', (select b.booking_number from bookings b where b.id = c.booking_id),
      'renter_name', (select r.legal_name from renters r where r.id = c.renter_id),
      'owner_name', (select coalesce(nullif(btrim(o.corporation_name), ''), o.legal_name) from owners o where o.id = c.owner_id),
      'insurer_claim_number', (select x.claim_number from claims x where x.id = c.insurer_claim_id),
      'items', coalesce((select jsonb_agg(to_jsonb(x) || jsonb_build_object('by', (select u.full_name from users u where u.id = x.created_by)) order by x.on_date, x.created_at)
                           from company_claim_items x where x.claim_id = c.id), '[]'::jsonb),
      'invoices', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'invoice_number', i.invoice_number, 'to_name', i.to_name, 'state', app.partner_invoice_state(i),
                              'total_cents', i.total_cents, 'paid_cents', i.paid_cents) order by i.created_at) from partner_invoices i where i.company_claim_id = c.id), '[]'::jsonb))
    from company_claims c where c.id = p_id
$$;

-- the list (filters: status open|closed|all, vehicle, booking, q) or one claim (id or number)
create or replace function app.company_claims_read(p_by uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_id uuid;
  v_status text := coalesce(nullif(p ->> 'status', ''), 'open');
begin
  if not app.company_claim_may(p_by) then raise exception 'An Admin, Finance or Fleet sees claims' using errcode = '42501'; end if;
  if nullif(p ->> 'id', '') is not null then
    select id into v_id from company_claims where id::text = p ->> 'id' or claim_number = upper(btrim(p ->> 'id'));
    if v_id is null then raise exception 'Claim not found' using errcode = 'P0002'; end if;
    return app.company_claim_json(v_id);
  end if;
  return jsonb_build_object(
    'rows', coalesce((select jsonb_agg(to_jsonb(c) || app.company_claim_totals(c.id) || jsonb_build_object('vehicle_name', app.vehicle_name(c.vehicle_id),
               'handler', (select u.full_name from users u where u.id = c.handler_id), 'booking_number', (select b.booking_number from bookings b where b.id = c.booking_id))
             order by c.occurred_on desc, c.created_at desc)
       from company_claims c
      where (v_status = 'all' or (v_status = 'open' and c.status not in ('closed', 'written_off')) or (v_status = 'closed' and c.status in ('closed', 'written_off')))
        and (nullif(p ->> 'vehicle_id', '') is null or c.vehicle_id::text = p ->> 'vehicle_id')
        and (nullif(p ->> 'booking', '') is null or c.booking_id = (select b.id from bookings b where b.booking_number = upper(btrim(p ->> 'booking')) or b.id::text = p ->> 'booking'))), '[]'::jsonb),
    'cars', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'name', app.vehicle_name(v.id), 'plate', v.plate) order by v.make, v.model, v.plate)
       from vehicles v where not coalesce(v.is_sample, false) and v.status::text not in ('archived', 'removed', 'sold')), '[]'::jsonb),
    'staff', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'name', u.full_name) order by u.full_name) from users u where app.is_staff(u.id) and u.full_name is not null and u.status = 'active'), '[]'::jsonb));
end $$;

-- ================================================================ 2. invoices to anyone (edit 25), on the partner invoice tables
alter table partner_invoices alter column partner_id drop not null;
alter table partner_invoices
  add column if not exists to_name text check (char_length(to_name) <= 160),
  add column if not exists to_email text check (char_length(to_email) <= 200),
  add column if not exists to_phone text check (char_length(to_phone) <= 40),
  add column if not exists to_address text check (char_length(to_address) <= 300),
  add column if not exists owner_id uuid references owners (id) on delete set null,
  add column if not exists renter_id uuid references renters (id) on delete set null,
  add column if not exists company_claim_id uuid references company_claims (id) on delete set null,
  add column if not exists card_intent_id text;
alter table partner_invoices drop constraint if exists partner_invoices_kind_check;
alter table partner_invoices add constraint partner_invoices_kind_check check (kind in ('repair', 'towing', 'storage', 'other', 'general'));
alter table partner_invoices add constraint partner_invoices_to_check check (partner_id is not null or (kind = 'general' and nullif(btrim(to_name), '') is not null));
create index if not exists partner_invoices_general_idx on partner_invoices (created_at desc) where partner_id is null;
create index if not exists partner_invoices_company_claim_idx on partner_invoices (company_claim_id) where company_claim_id is not null;
comment on column partner_invoices.to_name is 'REQ-978 (6461): an invoice to anyone (no partner): who it is for. A partner invoice keeps its partner.';
create sequence if not exists general_invoice_seq start 1001;

alter table partner_invoice_payments drop constraint if exists partner_invoice_payments_method_check;
alter table partner_invoice_payments add constraint partner_invoice_payments_method_check check (method in ('cheque', 'e_transfer', 'cash', 'bank_transfer', 'card', 'other'));
alter table partner_invoice_payments add column if not exists processor_payment_id text unique;

-- the invoice's JSON: no partner means the invoice's own To (the PDF and the email read the same "partner" object)
select pg_temp.patch_fn('app.partner_invoice_json_pre0581(uuid)'::regprocedure,
  $o$from partner_invoices i join referral_partners p on p.id = i.partner_id$o$, $n$from partner_invoices i left join referral_partners p on p.id = i.partner_id$n$);
select pg_temp.patch_fn('app.partner_invoice_json_pre0581(uuid)'::regprocedure,
  $o$'partner', jsonb_build_object('business_name', p.business_name, 'contact_name', p.contact_name, 'email', coalesce(p.billing_email, p.email),$o$,
  $n$'partner', jsonb_build_object('business_name', coalesce(p.business_name, i.to_name), 'contact_name', p.contact_name, 'email', coalesce(p.billing_email, p.email, i.to_email),$n$);
alter function app.partner_invoice_json(uuid) rename to partner_invoice_json_pre6461;
create function app.partner_invoice_json(p_id uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when i.partner_id is null
              then jsonb_set(j, '{partner,address}', to_jsonb(coalesce(i.to_address, '')))
              else j end
         || jsonb_build_object('general', i.partner_id is null, 'to_name', i.to_name, 'to_email', i.to_email, 'to_phone', i.to_phone, 'to_address', i.to_address,
              'owner_id', i.owner_id, 'renter_id', i.renter_id, 'company_claim_id', i.company_claim_id,
              'owner_name', (select coalesce(nullif(btrim(o.corporation_name), ''), o.legal_name) from owners o where o.id = i.owner_id),
              'company_claim_number', (select c.claim_number from company_claims c where c.id = i.company_claim_id),
              'vehicle_name', case when i.vehicle_id is not null then app.vehicle_name(i.vehicle_id) end,
              'cards_on', app.card_payments_on())
    from partner_invoices i cross join lateral (select app.partner_invoice_json_pre6461(i.id) j) x
   where i.id = p_id
$$;
select pg_temp.copy_grants('app.partner_invoice_json(uuid)'::regprocedure, 'app.partner_invoice_json_pre6461(uuid)'::regprocedure);

-- a payment by bank transfer or another way too (a card payment records itself: server_invoice_card_paid)
select pg_temp.patch_fn('app.partner_invoice_pay(uuid, jsonb)'::regprocedure,
  $o$if p ->> 'method' not in ('cheque', 'e_transfer', 'cash') then raise exception 'Cheque, e-Transfer or cash' using errcode = '22023'; end if;$o$,
  $n$if p ->> 'method' not in ('cheque', 'e_transfer', 'cash', 'bank_transfer', 'other') then raise exception 'Cheque, e-Transfer, cash, bank transfer or another way' using errcode = '22023'; end if;
    if p ->> 'method' = 'other' and nullif(btrim(coalesce(p ->> 'note', '')), '') is null then raise exception 'Say how it was paid in the note' using errcode = '22023'; end if;$n$);

-- the kickback report counts partner invoices only
select pg_temp.patch_fn('app.kickback_rows(date, date)'::regprocedure,
  $o$join referral_partners rp on rp.id = i.partner_id$o$, $n$join referral_partners rp on rp.id = i.partner_id and i.partner_id is not null$n$);

-- a draft made or changed: p {id, to_name, to_email, to_phone, to_address, booking, vehicle_id, owner_id, renter_id, claim,
-- due_on, notes, lines [{description, quantity, unit_cents, hst}]}
create or replace function app.invoice_save(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  i partner_invoices;
  v_b bookings;
  l jsonb;
  n integer := 0;
  v_claim uuid;
  v_email text := nullif(lower(btrim(coalesce(p ->> 'to_email', ''))), '');
begin
  if not app.partner_invoice_may(p_by) then raise exception 'Finance or an Admin writes invoices' using errcode = '42501'; end if;
  if nullif(p ->> 'id', '') is not null then
    select * into i from partner_invoices where id = (p ->> 'id')::uuid for update;
    if i.id is null or i.partner_id is not null then raise exception 'Invoice not found' using errcode = 'P0002'; end if;
    if i.status <> 'draft' then raise exception 'Invoice % is %: only a draft is changed (void it and make a new one)', i.invoice_number, i.status using errcode = '23514'; end if;
  end if;
  if nullif(btrim(coalesce(p ->> 'to_name', '')), '') is null then raise exception 'Who is it for: enter the name' using errcode = '22023'; end if;
  if v_email is not null and v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then raise exception 'Check the email address' using errcode = '22023'; end if;
  if nullif(btrim(coalesce(p ->> 'booking', '')), '') is not null then
    select * into v_b from bookings where id::text = p ->> 'booking' or booking_number = upper(btrim(p ->> 'booking'));
    if v_b.id is null then raise exception 'Booking % not found', p ->> 'booking' using errcode = 'P0002'; end if;
  end if;
  if nullif(btrim(coalesce(p ->> 'claim', '')), '') is not null then
    select c.id into v_claim from company_claims c where c.id::text = p ->> 'claim' or c.claim_number = upper(btrim(p ->> 'claim'));
    if v_claim is null then raise exception 'Claim % not found', p ->> 'claim' using errcode = 'P0002'; end if;
  end if;
  if jsonb_typeof(p -> 'lines') is distinct from 'array' or jsonb_array_length(p -> 'lines') = 0 then raise exception 'Add at least one line' using errcode = '22023'; end if;
  if i.id is null then
    insert into partner_invoices (partner_id, kind, to_name, created_by) values (null, 'general', btrim(p ->> 'to_name'), p_by) returning * into i;
  end if;
  update partner_invoices set
    to_name = left(btrim(p ->> 'to_name'), 160), to_email = left(v_email, 200),
    to_phone = nullif(left(btrim(coalesce(p ->> 'to_phone', '')), 40), ''), to_address = nullif(left(btrim(coalesce(p ->> 'to_address', '')), 300), ''),
    booking_id = v_b.id, renter_id = coalesce(nullif(p ->> 'renter_id', '')::uuid, v_b.renter_id),
    vehicle_id = coalesce(nullif(p ->> 'vehicle_id', '')::uuid, v_b.vehicle_id, (select c.vehicle_id from company_claims c where c.id = v_claim)),
    owner_id = nullif(p ->> 'owner_id', '')::uuid, company_claim_id = v_claim,
    due_on = nullif(p ->> 'due_on', '')::date, notes = nullif(left(btrim(coalesce(p ->> 'notes', '')), 2000), ''),
    vehicle = case when coalesce(nullif(p ->> 'vehicle_id', '')::uuid, v_b.vehicle_id) is not null then app.vehicle_name(coalesce(nullif(p ->> 'vehicle_id', '')::uuid, v_b.vehicle_id)) end,
    renter_name = null, updated_at = now()
   where id = i.id returning * into i;
  delete from partner_invoice_lines where invoice_id = i.id;
  for l in select * from jsonb_array_elements(p -> 'lines') loop
    n := n + 1;
    if nullif(btrim(coalesce(l ->> 'description', '')), '') is null then raise exception 'Line %: describe it', n using errcode = '22023'; end if;
    if coalesce(nullif(l ->> 'quantity', '')::numeric, 1) <= 0 then raise exception 'Line %: the quantity is more than 0', n using errcode = '22023'; end if;
    insert into partner_invoice_lines (invoice_id, sort, description, quantity, unit_cents, hst)
    values (i.id, n, left(btrim(l ->> 'description'), 300), coalesce(nullif(l ->> 'quantity', '')::numeric, 1), coalesce(nullif(l ->> 'unit_cents', '')::bigint, 0), coalesce((l ->> 'hst')::boolean, true));
  end loop;
  perform app.partner_invoice_totals(i.id);
  return app.partner_invoice_json(i.id);
end $$;

-- the email (catalogue customer_invoice): the PDF and the pay page
create or replace function app.invoice_email(p_id uuid, p_to text, p_why text) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  j jsonb := app.partner_invoice_json(p_id);
  v_id uuid;
  v_base text := rtrim(coalesce((app.settings()).notify_base_url, 'https://carmacars.ca'), '/');
begin
  insert into notification_outbox (code, category, priority, audience, to_address, to_name, entity, entity_id, payload, missing_variables, dedupe_key, status, send_after)
  values ('customer_invoice', 'transactional', 2, 'partner', p_to, j ->> 'to_name', 'partner_invoice', p_id,
    jsonb_build_object('invoice_number', j ->> 'invoice_number', 'first_name', coalesce(nullif(split_part(btrim(j ->> 'to_name'), ' ', 1), ''), 'there'),
      'invoice_total', app.fmt_money((j ->> 'total_cents')::bigint), 'invoice_balance', app.fmt_money((j ->> 'balance_cents')::bigint),
      'due_on', to_char((j ->> 'due_on')::date, 'Mon FMDD, YYYY'), 'payee', j -> 'company' ->> 'payee', 'etransfer', coalesce(j -> 'company' ->> 'etransfer', ''),
      'pdf_url', v_base || '/api/partner-invoice/' || (j ->> 'view_token'), 'pay_url', v_base || '/pay/invoice/' || (j ->> 'view_token'),
      'is_reminder', p_why <> 'invoice',
      'reminder_line', case p_why when 'before' then 'A reminder: this invoice is due soon.' when 'after' then 'This invoice is past its due date.' else '' end),
    '{}'::text[], 'customer_invoice:' || p_id || ':' || p_why || ':' || extract(epoch from now())::bigint, 'queued', now())
  returning id into v_id;
  return v_id;
exception when others then
  raise exception 'The email could not be queued: %', sqlerrm using errcode = '23514';
end $$;

-- sent: numbered INV- on the first send, the due date set; p {id, to, email (false: number it only, for a link or the PDF)}
create or replace function app.invoice_send(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  i partner_invoices;
  v_to text;
  v_email boolean := coalesce((p ->> 'email')::boolean, true);
begin
  if not app.partner_invoice_may(p_by) then raise exception 'Finance or an Admin sends invoices' using errcode = '42501'; end if;
  select * into i from partner_invoices where id = (p ->> 'id')::uuid for update;
  if i.id is null or i.partner_id is not null then raise exception 'Invoice not found' using errcode = 'P0002'; end if;
  if i.status = 'void' then raise exception 'This invoice is void' using errcode = '23514'; end if;
  if i.total_cents <= 0 then raise exception 'The invoice has no amount yet' using errcode = '23514'; end if;
  v_to := lower(coalesce(nullif(btrim(p ->> 'to'), ''), i.to_email));
  if v_email and (v_to is null or v_to !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') then
    raise exception 'There is no email for %: add it, or use Get the link to share it another way', i.to_name using errcode = '22023';
  end if;
  if i.status = 'draft' then
    update partner_invoices set status = 'sent', invoice_number = coalesce(invoice_number, 'INV-' || lpad(nextval('general_invoice_seq')::text, 6, '0')),
           issued_on = app.today(), due_on = coalesce(due_on, app.today() + (app.settings()).partner_invoice_due_days)
     where id = i.id returning * into i;
  end if;
  if v_email then
    perform app.invoice_email(i.id, v_to, 'invoice');
    update partner_invoices set sent_at = now(), sent_to = v_to, sends = sends + 1 where id = i.id;
  end if;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'invoice_send', 'partner_invoices', i.id::text, jsonb_build_object('invoice_number', i.invoice_number, 'emailed_to', case when v_email then v_to end));
  return app.partner_invoice_json(i.id);
end $$;

-- one reminder before and one after the due date, as partner invoices (0547): general invoices by their own email
select pg_temp.patch_fn('app.partner_invoice_reminders(timestamptz)'::regprocedure,
  $o$from partner_invoices i where i.status = 'sent'$o$, $n$from partner_invoices i where i.status = 'sent' and i.partner_id is not null$n$);
create or replace function app.invoice_reminders(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r record;
  n integer := 0;
  v_today date := app.local_date(p_now);
begin
  for r in select i.id, i.sent_to, i.due_on, i.remind_before_days, i.remind_after_days, i.reminded_before_at, i.reminded_after_at
             from partner_invoices i where i.status = 'sent' and i.partner_id is null and i.sent_to is not null and i.due_on is not null and i.paid_cents < i.total_cents loop
    if r.remind_before_days > 0 and r.reminded_before_at is null and v_today >= r.due_on - r.remind_before_days and v_today < r.due_on then
      perform app.invoice_email(r.id, r.sent_to, 'before');
      update partner_invoices set reminded_before_at = p_now where id = r.id; n := n + 1;
    elsif r.remind_after_days > 0 and r.reminded_after_at is null and v_today >= r.due_on + r.remind_after_days then
      perform app.invoice_email(r.id, r.sent_to, 'after');
      update partner_invoices set reminded_after_at = p_now where id = r.id; n := n + 1;
    end if;
  end loop;
  return n;
end $$;
alter function app.notify_booking_staff(timestamptz) rename to notify_booking_staff_pre6461;
create function app.notify_booking_staff(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v integer := app.notify_booking_staff_pre6461(p_now);
begin
  begin
    v := v + app.invoice_reminders(p_now);
  exception when others then
    raise warning '6461 invoice_reminders: %', sqlerrm;
  end;
  return v;
end $$;
select pg_temp.copy_grants('app.notify_booking_staff(timestamptz)'::regprocedure, 'app.notify_booking_staff_pre6461(timestamptz)'::regprocedure);

-- the list: general invoices (filters: booking, vehicle_id, owner_id, claim, state), or one by id
create or replace function app.invoices_read(p_by uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if not app.partner_invoice_may(p_by) then raise exception 'Finance or an Admin sees invoices' using errcode = '42501'; end if;
  if nullif(p ->> 'id', '') is not null then
    if not exists (select 1 from partner_invoices i where i.id::text = p ->> 'id') then raise exception 'Invoice not found' using errcode = 'P0002'; end if;
    return app.partner_invoice_json((p ->> 'id')::uuid);
  end if;
  return jsonb_build_object(
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'invoice_number', i.invoice_number, 'state', app.partner_invoice_state(i), 'to_name', i.to_name,
               'booking_number', (select b.booking_number from bookings b where b.id = i.booking_id), 'vehicle', i.vehicle,
               'claim_number', (select c.claim_number from company_claims c where c.id = i.company_claim_id),
               'issued_on', i.issued_on, 'due_on', i.due_on, 'total_cents', i.total_cents, 'paid_cents', i.paid_cents,
               'balance_cents', case when i.status = 'void' then 0 else greatest(i.total_cents - i.paid_cents, 0) end, 'created_at', i.created_at) order by i.created_at desc)
       from (select * from partner_invoices x where x.partner_id is null
               and (nullif(p ->> 'booking', '') is null or x.booking_id = (select b.id from bookings b where b.booking_number = upper(btrim(p ->> 'booking')) or b.id::text = p ->> 'booking'))
               and (nullif(p ->> 'vehicle_id', '') is null or x.vehicle_id::text = p ->> 'vehicle_id')
               and (nullif(p ->> 'owner_id', '') is null or x.owner_id::text = p ->> 'owner_id')
               and (nullif(p ->> 'claim', '') is null or x.company_claim_id = (select c.id from company_claims c where c.claim_number = upper(btrim(p ->> 'claim')) or c.id::text = p ->> 'claim'))
             order by x.created_at desc limit 300) i), '[]'::jsonb),
    'totals', (select jsonb_build_object('invoiced_cents', coalesce(sum(i.total_cents), 0), 'received_cents', coalesce(sum(i.paid_cents), 0),
                 'outstanding_cents', coalesce(sum(greatest(i.total_cents - i.paid_cents, 0)), 0), 'overdue', count(*) filter (where app.partner_invoice_state(i) = 'overdue'))
                 from partner_invoices i where i.status = 'sent' and i.partner_id is null));
end $$;

-- ================================================================ 3. paid online (the pay page, edit 25 + 28)
create or replace function public.server_invoice_by_token(p_token uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.partner_invoice_json(i.id) from partner_invoices i where i.view_token = p_token and i.status = 'sent'
$$;
create or replace function public.server_invoice_card_intent(p_token uuid, p_intent text) returns void
language sql security definer set search_path = public, app, pg_temp as $$
  update partner_invoices set card_intent_id = p_intent where view_token = p_token and status = 'sent'
$$;
-- the processor's payment, read again by the server: p {id (invoice), intent_id, amount_cents, currency, status, card_text}
create or replace function public.server_invoice_card_paid(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  i partner_invoices;
  v_amount bigint := nullif(p ->> 'amount_cents', '')::bigint;
begin
  select * into i from partner_invoices where id::text = p ->> 'id' for update;
  if i.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found', 'message', 'Invoice not found.'); end if;
  if exists (select 1 from partner_invoice_payments x where x.processor_payment_id = p ->> 'intent_id') then
    return jsonb_build_object('ok', true, 'already', true, 'invoice_number', i.invoice_number);
  end if;
  if coalesce(p ->> 'status', '') <> 'succeeded' then return jsonb_build_object('ok', false, 'reason', 'not_paid', 'message', 'The card was not approved. Nothing was charged.'); end if;
  if lower(coalesce(p ->> 'currency', '')) <> 'cad' then return jsonb_build_object('ok', false, 'reason', 'currency', 'message', 'The payment is not in Canadian dollars.'); end if;
  if i.status <> 'sent' then return jsonb_build_object('ok', false, 'reason', 'not_open', 'message', 'This invoice is not open.'); end if;
  if v_amount is null or v_amount <= 0 or v_amount > greatest(i.total_cents - i.paid_cents, 0) then
    return jsonb_build_object('ok', false, 'reason', 'amount_mismatch', 'message', 'The amount does not match what is owed.');
  end if;
  insert into partner_invoice_payments (invoice_id, method, amount_cents, received_on, reference, note, processor_payment_id)
  values (i.id, 'card', v_amount, app.today(), left(p ->> 'intent_id', 120), left(nullif(p ->> 'card_text', ''), 500), p ->> 'intent_id');
  perform app.partner_invoice_totals(i.id);
  insert into audit_log (action, entity_table, entity_id, after)
  values ('invoice_card_paid', 'partner_invoices', i.id::text, jsonb_build_object('intent_id', p ->> 'intent_id', 'amount_cents', v_amount));
  return jsonb_build_object('ok', true, 'invoice_number', i.invoice_number);
end $$;
revoke all on function public.server_invoice_by_token(uuid), public.server_invoice_card_intent(uuid, text), public.server_invoice_card_paid(jsonb) from public, anon, authenticated;
grant execute on function public.server_invoice_by_token(uuid), public.server_invoice_card_intent(uuid, text), public.server_invoice_card_paid(jsonb) to service_role;

-- money taken by card goes back only by an Admin refund (money out is an Admin To do): voiding the card payment or the
-- invoice it paid would leave the customer's money with us and could bill them twice. Refund first, then void.
alter function app.partner_invoice_pay(uuid, jsonb) rename to partner_invoice_pay_pre6461c;
create function app.partner_invoice_pay(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if nullif(p ->> 'void_payment', '') is not null and exists (select 1 from partner_invoice_payments x
      where x.id::text = p ->> 'void_payment' and x.voided_at is null and (x.method = 'card' or x.processor_payment_id is not null)) then
    raise exception 'A card payment is not voided here: an Admin refunds it (Admin To do), then the invoice shows it' using errcode = '23514';
  end if;
  return app.partner_invoice_pay_pre6461c(p_by, p);
end $$;
select pg_temp.copy_grants('app.partner_invoice_pay(uuid, jsonb)'::regprocedure, 'app.partner_invoice_pay_pre6461c(uuid, jsonb)'::regprocedure);
alter function app.partner_invoice_void(uuid, jsonb) rename to partner_invoice_void_pre6461c;
create function app.partner_invoice_void(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if exists (select 1 from partner_invoice_payments x where x.invoice_id::text = p ->> 'id' and x.voided_at is null
      and (x.method = 'card' or x.processor_payment_id is not null)) then
    raise exception 'This invoice was paid by card: an Admin refunds the card payment first (Admin To do), then it can be voided' using errcode = '23514';
  end if;
  return app.partner_invoice_void_pre6461c(p_by, p);
end $$;
select pg_temp.copy_grants('app.partner_invoice_void(uuid, jsonb)'::regprocedure, 'app.partner_invoice_void_pre6461c(uuid, jsonb)'::regprocedure);

-- ================================================================ 4. pay link status on the Money tab (edit 28)
alter function app.booking_money(uuid, jsonb) rename to booking_money_pre6461;
create function app.booking_money(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb := app.booking_money_pre6461(p_by, p);
begin
  if v is null or jsonb_typeof(v -> 'requests') is distinct from 'array' then return v; end if;
  return jsonb_set(v, '{requests}', coalesce((select jsonb_agg(x || jsonb_build_object('opened_at', q.opened_at, 'completed_at', q.completed_at,
      'expired', q.status = 'open' and q.expires_at < now()) order by o)
    from jsonb_array_elements(v -> 'requests') with ordinality e(x, o) left join payment_requests q on q.id::text = x ->> 'id'), '[]'::jsonb));
end $$;
select pg_temp.copy_grants('app.booking_money(uuid, jsonb)'::regprocedure, 'app.booking_money_pre6461(uuid, jsonb)'::regprocedure);

-- ================================================================ 5. the door
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6461;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb := coalesce(p, '{}'::jsonb) - '_va';
begin
  if p_call in ('ops_do', 'admin_do', 'va_do') and p_name in ('company_claim_save', 'company_claim_item', 'invoice_save', 'invoice_send') then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return case p_name when 'company_claim_save' then app.company_claim_save(p_user, v) when 'company_claim_item' then app.company_claim_item(p_user, v)
                       when 'invoice_save' then app.invoice_save(p_user, v) else app.invoice_send(p_user, v) end;
  end if;
  if p_call in ('ops_read', 'admin_read', 'va_read') and p_name in ('company_claims', 'invoices') then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return case p_name when 'company_claims' then app.company_claims_read(p_user, v) else app.invoices_read(p_user, v) end;
  end if;
  return app.door_pre6461(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6461(uuid, text, text, text, jsonb)'::regprocedure);

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'app'::regnamespace
            and p.proname in ('company_claim_may', 'company_claim_file', 'company_claim_save', 'company_claim_item', 'company_claim_invoiced', 'company_claim_totals',
                              'company_claim_json', 'company_claims_read', 'invoice_save', 'invoice_email', 'invoice_send', 'invoice_reminders', 'invoices_read') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- join paths (99_r35sec indexes check)
create index if not exists partner_invoices_renter_idx on partner_invoices (renter_id) where renter_id is not null;
create index if not exists partner_invoices_owner_idx on partner_invoices (owner_id) where owner_id is not null;
create index if not exists company_claims_renter_idx on company_claims (renter_id) where renter_id is not null;
create index if not exists company_claims_owner_idx on company_claims (owner_id) where owner_id is not null;
create index if not exists company_claims_insurer_claim_idx on company_claims (insurer_claim_id) where insurer_claim_id is not null;
create index if not exists company_claims_created_by_idx on company_claims (created_by);
create index if not exists company_claims_handler_idx on company_claims (handler_id) where handler_id is not null;
create index if not exists company_claim_items_document_idx on company_claim_items (document_id) where document_id is not null;
create index if not exists company_claim_items_created_by_idx on company_claim_items (created_by);
