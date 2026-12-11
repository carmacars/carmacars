-- 6462 (REQ-977, Mahad doc 2 edits 20 and 27, Dec 11 2026). SCHEMA_MARKER 6462.
-- Edit 20: receipts say who spent, how it was paid and whether to reimburse; they tie to a car, a booking or a company claim (6461);
--   staff correct what the photo read gave (the photo and the first read are kept); Admin sees each month by person, category and car
--   with the reimbursements owed to each person. Fixes a gap: a receipt paid with someone's own money never created a reimbursement.
-- Edit 27: on the sync day each month (Program setting, the 1st by default) a To do and an email to the Admins: "Sync the month's
--   company account transactions to the site", with the count of unmatched payments (6460); Mark synced; a missed month shows a warning.
-- Builds on 5143 (expense_log), 3720 (staff_reimbursements, reimbursement_paid) and 6460/6461. Wraps (_pre6462) or patches; edits no
-- applied migration.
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
  if position(p_old in d) = 0 then raise exception '6462: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. receipt categories (Mahad's list)
alter table company_expense_categories add column if not exists receipt_group text
  check (receipt_group in ('fuel', 'car_wash', 'repairs_parts', 'tires', 'towing', 'parking', 'tolls_fines', 'supplies', 'delivery', 'other'));
comment on column company_expense_categories.receipt_group is 'REQ-977 (6462): the receipt group of Mahad''s list (fuel, car wash, repairs and parts, tires, towing, parking, tolls and fines, supplies, delivery, other) that the monthly receipt view adds up by.';
insert into company_expense_categories (code, label, gl_account, is_active) values
  ('field_towing', 'Towing', '5100', true),
  ('field_supplies', 'Supplies (office, cleaning, car kits)', '5200', true),
  ('field_delivery', 'Delivery and courier', '5200', true)
on conflict (code) do nothing;
update company_expense_categories set receipt_group = case
    when code = 'field_fuel' then 'fuel'
    when code = 'field_cleaning' then 'car_wash'
    when code in ('field_parts', 'repair_absorbed', 'maint_battery', 'maint_brakes', 'maint_inspection', 'maint_oil', 'maint_service', 'maint_registration') then 'repairs_parts'
    when code in ('maint_tires', 'maint_tire_service') then 'tires'
    when code = 'field_towing' then 'towing'
    when code = 'field_parking' then 'parking'
    when code = 'toll_ticket_absorbed' then 'tolls_fines'
    when code = 'field_supplies' then 'supplies'
    when code = 'field_delivery' then 'delivery'
    else 'other' end
 where receipt_group is null;

create function app.receipt_group_label(p text) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select case p when 'fuel' then 'Fuel' when 'car_wash' then 'Car wash' when 'repairs_parts' then 'Repairs and parts' when 'tires' then 'Tires'
                when 'towing' then 'Towing' when 'parking' then 'Parking' when 'tolls_fines' then 'Tolls and fines' when 'supplies' then 'Supplies'
                when 'delivery' then 'Delivery' else 'Other' end
$$;

-- ================================================================ 2. who spent, how paid, reimburse, ties
alter table expense_entries
  add column if not exists spent_by         uuid references users (id),
  add column if not exists paid_how         text check (paid_how in ('own', 'company_card', 'cash')),
  add column if not exists reimburse        boolean not null default false,
  add column if not exists reimbursement_id uuid references staff_reimbursements (id),
  add column if not exists booking_id       uuid references bookings (id) on delete set null,
  add column if not exists company_claim_id uuid references company_claims (id) on delete set null,
  add column if not exists original         jsonb,
  add column if not exists fixed_by         uuid references users (id),
  add column if not exists fixed_at         timestamptz;
create index if not exists expense_entries_spent_idx on expense_entries (spent_by, expense_on);
create index if not exists expense_entries_on_idx on expense_entries (expense_on);
create index if not exists expense_entries_booking_idx on expense_entries (booking_id) where booking_id is not null;
create index if not exists expense_entries_claim_idx on expense_entries (company_claim_id) where company_claim_id is not null;
create index if not exists expense_entries_reimb_idx on expense_entries (reimbursement_id) where reimbursement_id is not null;
create index if not exists expense_entries_fixed_by_idx on expense_entries (fixed_by) where fixed_by is not null;
comment on column expense_entries.spent_by is 'REQ-977 (6462): who spent the money (a staff member or a company owner); null on rows before 6462 means the person who logged it.';
comment on column expense_entries.paid_how is 'REQ-977 (6462): own money, the company card or cash. paid_with (5143) stays own or company.';
comment on column expense_entries.original is 'REQ-977 (6462): the values as first logged (the photo read), kept when someone corrects the receipt.';
update expense_entries set paid_how = case when paid_with = 'own' then 'own' else 'company_card' end where paid_how is null;

-- ================================================================ 3. logging a receipt: the wrapper
alter function app.expense_log(uuid, jsonb) rename to expense_log_pre6462;
create function app.expense_log(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_spent uuid;
  v_how text := nullif(p ->> 'paid_how', '');
  v_reimb boolean;
  v_booking uuid;
  v_claim uuid;
  r jsonb;
  e expense_entries;
  v_ri uuid;
  v_status text;
begin
  if not app.expense_may_log(p_by) then raise exception 'An Admin, Finance or Fleet logs expenses' using errcode = '42501'; end if;
  begin v_spent := coalesce(nullif(p ->> 'spent_by', '')::uuid, p_by); exception when others then raise exception 'Choose who spent the money' using errcode = '22023'; end;
  if v_spent <> p_by then
    if not app.user_runs_finance(p_by) then raise exception 'Only Finance or an Admin logs a receipt for someone else' using errcode = '42501'; end if;
    if not exists (select 1 from users u where u.id = v_spent and u.status = 'active' and (app.is_staff(u.id) or app.user_is_admin(u.id))) then
      raise exception 'Choose a staff member or an Admin as who spent the money' using errcode = '22023';
    end if;
  end if;
  v_how := coalesce(v_how, case when p ->> 'paid_with' = 'own' then 'own' else 'company_card' end);
  if v_how not in ('own', 'company_card', 'cash') then raise exception 'How was it paid: own money, the company card or cash' using errcode = '22023'; end if;
  -- only money out of someone's own pocket is paid back; by default it is
  v_reimb := v_how = 'own' and coalesce(nullif(p ->> 'reimburse', '')::boolean, true);
  if nullif(p ->> 'booking_number', '') is not null or nullif(p ->> 'booking_id', '') is not null then
    select b.id into v_booking from bookings b
     where b.id = case when coalesce(p ->> 'booking_id', '') ~ '^[0-9a-f-]{36}$' then (p ->> 'booking_id')::uuid end
        or upper(b.booking_number) = upper(btrim(p ->> 'booking_number'));
    if v_booking is null then raise exception 'Booking % not found', coalesce(p ->> 'booking_number', '') using errcode = 'P0002'; end if;
  end if;
  if nullif(p ->> 'company_claim_id', '') is not null then
    select c.id into v_claim from company_claims c where c.id = (p ->> 'company_claim_id')::uuid;
    if v_claim is null then raise exception 'Claim not found' using errcode = 'P0002'; end if;
  end if;

  r := app.expense_log_pre6462(p_by, p || jsonb_build_object('paid_with', case when v_how = 'own' then 'own' else 'company' end));
  if coalesce((r ->> 'replayed')::boolean, false) then return r; end if;

  select * into e from expense_entries where id = (r ->> 'id')::uuid;
  if e.company_expense_id is not null and v_how = 'own' then
    update company_expenses set staff_user_id = v_spent where id = e.company_expense_id;
  end if;
  if v_reimb and e.payer = 'company' then
    -- logged by Finance or an Admin: owed; logged by the spender: pending, for Finance to approve
    v_status := case when app.user_runs_finance(p_by) then 'owed' else 'pending' end;
    insert into staff_reimbursements (staff_id, company_expense_id, amount_cents, description, status)
    values (v_spent, e.company_expense_id, e.amount_cents + e.hst_cents, left('Receipt: ' || e.description, 500), v_status)
    returning id into v_ri;
  end if;
  update expense_entries set spent_by = v_spent, paid_how = v_how, reimburse = v_reimb and e.payer = 'company', reimbursement_id = v_ri,
         booking_id = v_booking, company_claim_id = v_claim,
         original = jsonb_build_object('expense_on', e.expense_on, 'vendor', e.vendor, 'category', e.category, 'amount_cents', e.amount_cents, 'hst_cents', e.hst_cents, 'description', e.description)
   where id = e.id;
  if v_claim is not null then
    insert into company_claim_items (claim_id, kind, amount_cents, on_date, description, vendor, document_id, expense_entry_id, created_by)
    values (v_claim, 'receipt', e.amount_cents + e.hst_cents, e.expense_on, left(e.description, 1000), e.vendor,
            (select ph.document_id from expense_entry_photos ph where ph.entry_id = e.id order by ph.sort limit 1), e.id, p_by);
  end if;
  return r || jsonb_build_object('spent_by', v_spent, 'paid_how', v_how, 'reimburse', v_ri is not null, 'reimbursement_status', v_status,
                                 'booking_id', v_booking, 'company_claim_id', v_claim);
end $$;
select pg_temp.copy_grants('app.expense_log(uuid, jsonb)'::regprocedure, 'app.expense_log_pre6462(uuid, jsonb)'::regprocedure);

-- ================================================================ 4. correcting a receipt (the photo and the first read stay)
create function app.expense_fix(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  e expense_entries;
  n expense_entries;
  ce company_expenses;
  ri staff_reimbursements;
  v_fin boolean := app.user_runs_finance(p_by);
  v_amount bigint;
  v_hst bigint;
  v_on date;
  v_cat text;
  v_vehicle uuid;
  v_owner uuid;
  v_booking uuid;
  v_claim uuid;
  v_spent uuid;
  v_how text;
  v_reimb boolean;
begin
  if not app.expense_may_log(p_by) then raise exception 'An Admin, Finance or Fleet logs expenses' using errcode = '42501'; end if;
  select * into e from expense_entries where id = (p ->> 'id')::uuid for update;
  if e.id is null then raise exception 'Receipt not found' using errcode = 'P0002'; end if;
  if not v_fin and p_by not in (e.created_by, coalesce(e.spent_by, e.created_by)) then
    raise exception 'Only Finance, an Admin or the person who logged it corrects a receipt' using errcode = '42501';
  end if;
  select * into ce from company_expenses where id = e.company_expense_id;
  if ce.voided_at is not null then raise exception 'This expense is void' using errcode = '23514'; end if;
  select * into ri from staff_reimbursements where id = e.reimbursement_id;

  begin
    v_amount := coalesce(nullif(p ->> 'amount_cents', '')::numeric::bigint, e.amount_cents);
    v_hst := coalesce(nullif(p ->> 'hst_cents', '')::numeric::bigint, e.hst_cents);
    v_on := coalesce(nullif(p ->> 'expense_on', '')::date, e.expense_on);
  exception when others then raise exception 'Type the date, the amount and the tax as on the receipt' using errcode = '22023';
  end;
  if v_amount <= 0 then raise exception 'Type the amount before tax' using errcode = '22023'; end if;
  if v_hst < 0 or v_hst > v_amount then raise exception 'The tax is more than the amount: check the receipt' using errcode = '22023'; end if;
  if v_on > app.today() then raise exception 'The receipt date is in the future' using errcode = '22023'; end if;
  v_cat := coalesce(nullif(btrim(coalesce(p ->> 'category', '')), ''), e.category);
  if not exists (select 1 from company_expense_categories c where c.code = v_cat and (c.is_active or c.code = e.category)) then
    raise exception 'Choose the category' using errcode = '22023';
  end if;
  v_vehicle := case when p ? 'vehicle_id' then nullif(p ->> 'vehicle_id', '')::uuid else e.vehicle_id end;
  if e.payer = 'owner' and (v_amount <> e.amount_cents or v_hst <> e.hst_cents or v_on <> e.expense_on or v_vehicle is distinct from e.vehicle_id) then
    raise exception 'This cost is on the owner''s statement: change the amount, date or car there (Owner money)' using errcode = '23514';
  end if;
  if v_vehicle is not null then
    select v.owner_id into v_owner from vehicles v where v.id = v_vehicle;
    if not found then raise exception 'Car not found' using errcode = 'P0002'; end if;
  end if;
  v_booking := e.booking_id;
  if p ? 'booking_number' then
    if nullif(btrim(p ->> 'booking_number'), '') is null then v_booking := null;
    else
      select b.id into v_booking from bookings b where upper(b.booking_number) = upper(btrim(p ->> 'booking_number'));
      if v_booking is null then raise exception 'Booking % not found', p ->> 'booking_number' using errcode = 'P0002'; end if;
    end if;
  end if;
  v_claim := case when p ? 'company_claim_id' then nullif(p ->> 'company_claim_id', '')::uuid else e.company_claim_id end;
  if v_claim is not null and not exists (select 1 from company_claims c where c.id = v_claim) then raise exception 'Claim not found' using errcode = 'P0002'; end if;
  v_spent := coalesce(nullif(p ->> 'spent_by', '')::uuid, e.spent_by, e.created_by);
  if v_spent is distinct from coalesce(e.spent_by, e.created_by) then
    if not v_fin then raise exception 'Only Finance or an Admin changes who spent the money' using errcode = '42501'; end if;
    if not exists (select 1 from users u where u.id = v_spent and u.status = 'active' and (app.is_staff(u.id) or app.user_is_admin(u.id))) then
      raise exception 'Choose a staff member or an Admin as who spent the money' using errcode = '22023';
    end if;
  end if;
  v_how := coalesce(nullif(p ->> 'paid_how', ''), e.paid_how, 'company_card');
  if v_how not in ('own', 'company_card', 'cash') then raise exception 'How was it paid: own money, the company card or cash' using errcode = '22023'; end if;
  if e.payer = 'owner' and v_how = 'own' then raise exception 'A cost on the owner''s statement is paid by CarmaCars first' using errcode = '23514'; end if;
  v_reimb := e.payer = 'company' and v_how = 'own' and coalesce(nullif(p ->> 'reimburse', '')::boolean, case when v_how = e.paid_how then e.reimburse else true end);

  -- what is already paid back stays as it was
  if ri.status = 'paid' and (v_amount + v_hst <> ri.amount_cents or not v_reimb or v_spent <> ri.staff_id) then
    raise exception 'This receipt was already paid back: the amount, who spent and Reimburse can no longer change' using errcode = '23514';
  end if;

  update expense_entries set expense_on = v_on, vendor = case when p ? 'vendor' then left(nullif(btrim(p ->> 'vendor'), ''), 160) else vendor end,
         category = v_cat, description = coalesce(left(nullif(btrim(p ->> 'description'), ''), 500), description), amount_cents = v_amount, hst_cents = v_hst,
         vehicle_id = v_vehicle, owner_id = case when payer = 'company' then v_owner else owner_id end,
         booking_id = v_booking, company_claim_id = v_claim, spent_by = v_spent, paid_how = v_how, reimburse = v_reimb,
         paid_with = case when payer = 'company' and v_how = 'own' then 'own' else 'company' end,
         original = coalesce(original, jsonb_build_object('expense_on', e.expense_on, 'vendor', e.vendor, 'category', e.category, 'amount_cents', e.amount_cents,
                                                          'hst_cents', e.hst_cents, 'description', e.description)),
         fixed_by = p_by, fixed_at = now()
   where id = e.id returning * into n;
  if n.description is null or char_length(n.description) < 2 then raise exception 'Describe the expense' using errcode = '22023'; end if;
  if n.company_expense_id is not null then
    update company_expenses set expense_on = n.expense_on, category = n.category, description = n.description, amount_cents = n.amount_cents, hst_cents = n.hst_cents,
           vehicle_id = n.vehicle_id, owner_id = n.owner_id, paid_with = n.paid_with, staff_user_id = case when n.paid_how = 'own' then n.spent_by end
     where id = n.company_expense_id;
  elsif n.owner_deduction_id is not null then
    update owner_deductions set description = n.description where id = n.owner_deduction_id;
  end if;

  -- the reimbursement follows the receipt
  if ri.id is not null and ri.status in ('pending', 'owed') then
    if v_reimb then
      -- a changed amount that Finance already approved goes back to Finance unless Finance or an Admin made the change
      update staff_reimbursements set amount_cents = n.amount_cents + n.hst_cents, staff_id = n.spent_by, description = left('Receipt: ' || n.description, 500),
             status = case when not v_fin and status = 'owed' and amount_cents <> n.amount_cents + n.hst_cents then 'pending' else status end
       where id = ri.id;
    else
      update staff_reimbursements set status = 'declined', decline_reason = 'Not paid back: the receipt was corrected', decided_by = p_by, decided_at = now() where id = ri.id;
      update expense_entries set reimbursement_id = null where id = n.id;
    end if;
  -- a payback Finance declined is asked again only by Finance or an Admin
  elsif v_reimb and (ri.id is null or (ri.status = 'declined' and v_fin)) then
    insert into staff_reimbursements (staff_id, company_expense_id, amount_cents, description, status)
    values (n.spent_by, n.company_expense_id, n.amount_cents + n.hst_cents, left('Receipt: ' || n.description, 500), case when v_fin then 'owed' else 'pending' end)
    returning id into ri.id;
    update expense_entries set reimbursement_id = ri.id where id = n.id;
  end if;

  -- the claim's receipt line follows too
  update company_claim_items set voided_at = now(), void_reason = 'The receipt was corrected'
   where expense_entry_id = n.id and voided_at is null and (claim_id is distinct from n.company_claim_id or amount_cents <> n.amount_cents + n.hst_cents);
  if n.company_claim_id is not null and not exists (select 1 from company_claim_items i where i.expense_entry_id = n.id and i.voided_at is null) then
    insert into company_claim_items (claim_id, kind, amount_cents, on_date, description, vendor, document_id, expense_entry_id, created_by)
    values (n.company_claim_id, 'receipt', n.amount_cents + n.hst_cents, n.expense_on, left(n.description, 1000), n.vendor,
            (select ph.document_id from expense_entry_photos ph where ph.entry_id = n.id order by ph.sort limit 1), n.id, p_by);
  end if;

  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (p_by, 'expense_fix', 'expense_entries', n.id::text, to_jsonb(e) - 'read', to_jsonb(n) - 'read');
  return jsonb_build_object('id', n.id, 'ok', true);
end $$;

-- ================================================================ 5. what the capture screen and the list show
alter function app.expense_context(uuid) rename to expense_context_pre6462;
create function app.expense_context(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v jsonb := app.expense_context_pre6462(p_by);
begin
  return v || jsonb_build_object(
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('code', c.code, 'label', c.label, 'group', c.receipt_group, 'group_label', app.receipt_group_label(c.receipt_group))
                     order by app.receipt_group_label(c.receipt_group), c.label), '[]'::jsonb)
                     from company_expense_categories c where c.is_active and c.code not in ('staff_benefit', 'owner_reward', 'staff', 'software', 'marketing', 'processing_fees', 'fleet_insurance')),
    'me', p_by,
    'finance', app.user_runs_finance(p_by),
    'people', case when app.user_runs_finance(p_by) then
       (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', coalesce(u.full_name, u.email)) order by u.full_name), '[]'::jsonb)
          from users u where u.status = 'active' and (app.is_staff(u.id) or app.user_is_admin(u.id)))
       else (select jsonb_build_array(jsonb_build_object('id', u.id, 'name', coalesce(u.full_name, u.email))) from users u where u.id = p_by) end,
    'claims', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'number', c.claim_number, 'vehicle_id', c.vehicle_id, 'name', c.claim_number || ': ' || coalesce(app.vehicle_name(c.vehicle_id), ''))
                 order by c.created_at desc), '[]'::jsonb)
                 from company_claims c where c.status not in ('closed', 'written_off')));
end $$;
select pg_temp.copy_grants('app.expense_context(uuid)'::regprocedure, 'app.expense_context_pre6462(uuid)'::regprocedure);

alter function app.expense_entries_json(uuid, integer) rename to expense_entries_json_pre6462;
create function app.expense_entries_json(p_by uuid, p_limit integer default 30) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  return (select coalesce(jsonb_agg(x.j || jsonb_build_object(
            'spent_by', coalesce(e.spent_by, e.created_by), 'spent_by_name', (select u.full_name from users u where u.id = coalesce(e.spent_by, e.created_by)),
            'paid_how', e.paid_how, 'reimburse', e.reimburse,
            'reimbursement_status', (select r.status from staff_reimbursements r where r.id = e.reimbursement_id),
            'booking_number', (select b.booking_number from bookings b where b.id = e.booking_id),
            'company_claim_id', e.company_claim_id, 'claim_number', (select c.claim_number from company_claims c where c.id = e.company_claim_id),
            'original', e.original, 'fixed_at', e.fixed_at,
            'may_fix', app.user_runs_finance(p_by) or p_by in (e.created_by, coalesce(e.spent_by, e.created_by))) order by x.o), '[]'::jsonb)
            from jsonb_array_elements(app.expense_entries_json_pre6462(p_by, p_limit)) with ordinality x(j, o)
            join expense_entries e on e.id = (x.j ->> 'id')::uuid);
end $$;
select pg_temp.copy_grants('app.expense_entries_json(uuid, integer)'::regprocedure, 'app.expense_entries_json_pre6462(uuid, integer)'::regprocedure);

-- ================================================================ 6. the month: by person, category and car, and what is owed
create function app.expense_month(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_from date;
  v_to date;
begin
  if not app.user_runs_finance(p_by) then raise exception 'Finance or an Admin sees the month''s receipts' using errcode = '42501'; end if;
  begin
    v_from := coalesce(to_date(nullif(p ->> 'month', ''), 'YYYY-MM'), date_trunc('month', app.today())::date);
  exception when others then raise exception 'Choose the month' using errcode = '22023';
  end;
  v_to := (v_from + interval '1 month')::date;
  return (with e as (
      select x.*, coalesce(x.spent_by, x.created_by) as who, x.amount_cents + x.hst_cents as total, c.receipt_group as grp
        from expense_entries x
        join company_expense_categories c on c.code = x.category
        left join company_expenses ce on ce.id = x.company_expense_id
       where x.expense_on >= v_from and x.expense_on < v_to and ce.voided_at is null)
    select jsonb_build_object(
      'month', to_char(v_from, 'YYYY-MM'), 'month_label', to_char(v_from, 'FMMonth YYYY'),
      'count', (select count(*) from e), 'total_cents', coalesce((select sum(total) from e), 0), 'hst_cents', coalesce((select sum(hst_cents) from e), 0),
      'by_person', coalesce((select jsonb_agg(jsonb_build_object('user_id', q.who, 'name', (select coalesce(u.full_name, u.email) from users u where u.id = q.who),
                    'count', q.n, 'total_cents', q.t, 'own_cents', q.own, 'reimburse_cents', q.rb) order by q.t desc)
          from (select who, count(*) n, sum(total) t, coalesce(sum(total) filter (where paid_how = 'own'), 0) own,
                       coalesce(sum(total) filter (where reimburse), 0) rb from e group by who) q), '[]'::jsonb),
      'by_category', coalesce((select jsonb_agg(jsonb_build_object('group', q.grp, 'label', app.receipt_group_label(q.grp), 'count', q.n, 'total_cents', q.t) order by q.t desc)
          from (select grp, count(*) n, sum(total) t from e group by grp) q), '[]'::jsonb),
      'by_car', coalesce((select jsonb_agg(jsonb_build_object('vehicle_id', q.vehicle_id, 'name', coalesce(app.vehicle_name(q.vehicle_id), 'No car'), 'count', q.n, 'total_cents', q.t) order by q.t desc)
          from (select vehicle_id, count(*) n, sum(total) t from e group by vehicle_id) q), '[]'::jsonb),
      'by_paid_how', coalesce((select jsonb_object_agg(coalesce(q.paid_how, 'company_card'), q.t) from (select paid_how, sum(total) t from e group by paid_how) q), '{}'::jsonb),
      -- what is owed to each person now, whatever month it was spent in
      'owing', coalesce((select jsonb_agg(jsonb_build_object('staff_id', q.staff_id, 'name', (select coalesce(u.full_name, u.email) from users u where u.id = q.staff_id),
                    'owed_cents', q.owed, 'pending_cents', q.pending) order by q.owed desc)
          from (select r.staff_id, coalesce(sum(r.amount_cents) filter (where r.status = 'owed'), 0) owed, coalesce(sum(r.amount_cents) filter (where r.status = 'pending'), 0) pending
                  from staff_reimbursements r where r.status in ('owed', 'pending') group by r.staff_id) q), '[]'::jsonb),
      'entries', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'expense_on', e.expense_on, 'vendor', e.vendor, 'description', e.description,
                    'group_label', app.receipt_group_label(e.grp), 'total_cents', e.total, 'hst_cents', e.hst_cents, 'payer', e.payer, 'paid_how', e.paid_how,
                    'reimburse', e.reimburse, 'reimbursement_status', (select r.status from staff_reimbursements r where r.id = e.reimbursement_id),
                    'who', (select u.full_name from users u where u.id = e.who), 'vehicle_name', app.vehicle_name(e.vehicle_id),
                    'booking_number', (select b.booking_number from bookings b where b.id = e.booking_id),
                    'claim_number', (select c.claim_number from company_claims c where c.id = e.company_claim_id),
                    'photo', (select ph.document_id from expense_entry_photos ph where ph.entry_id = e.id order by ph.sort limit 1)) order by e.expense_on desc, e.created_at desc)
          from e), '[]'::jsonb)));
end $$;

-- ================================================================ 7. the monthly money sync (edit 27)
alter table program_settings
  add column if not exists money_sync_day smallint not null default 1 check (money_sync_day between 1 and 28);
comment on column program_settings.money_sync_day is 'REQ-977 (6462, Mahad doc 2 edit 27): the day each month the site asks the Admins to sync the month''s company account transactions (To do and email).';
select set_config('app.settings_gen', gen_random_uuid()::text, true);

create table if not exists money_syncs (
  id         uuid primary key default gen_random_uuid(),
  month      date not null unique check (extract(day from month) = 1),
  task_id    uuid references tasks (id) on delete set null,
  raised_at  timestamptz not null default now(),
  done_at    timestamptz,
  done_by    uuid references users (id) on delete set null,
  note       text check (char_length(note) <= 500),
  check ((done_at is null) = (done_by is null))
);
create index if not exists money_syncs_task_idx on money_syncs (task_id) where task_id is not null;
create index if not exists money_syncs_done_by_idx on money_syncs (done_by) where done_by is not null;
comment on table money_syncs is 'REQ-977 (6462): one row per month to sync (the month before the sync day): when the To do went out and who marked it synced.';
alter table money_syncs enable row level security;
drop policy if exists admin_all on money_syncs;
create policy admin_all on money_syncs for select to authenticated using (app.is_admin());
revoke all on money_syncs from anon, authenticated;
grant all on money_syncs to service_role;
drop trigger if exists audit_money_syncs on money_syncs;
create trigger audit_money_syncs after insert or update or delete on money_syncs for each row execute function app.audit_row();

insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description) values
  ('money_sync', 'admin', 'Sync the month''s company account transactions to the site', 'high', 'end_of_day', null,
   'REQ-977 (6462, Mahad doc 2 edit 27): on the sync day each month. Import the bank lines and Airwallex payouts, match every unmatched payment (Finance > Unmatched), log missing receipts, then Mark synced.')
on conflict (task_type) do nothing;

-- p_now: the job's clock. Raises the month once: To do and email.
create function app.money_sync_tick(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_today date := (p_now at time zone 'America/Toronto')::date;
  v_month date := (date_trunc('month', (p_now at time zone 'America/Toronto')::date) - interval '1 month')::date;
  v_id uuid;
  v_task uuid;
  v_unmatched integer;
  v_receipts integer;
  v_missed text;
begin
  if extract(day from v_today) < coalesce((app.settings()).money_sync_day, 1) then return 0; end if;
  insert into money_syncs (month) values (v_month) on conflict (month) do nothing returning id into v_id;
  if v_id is null then return 0; end if;
  v_unmatched := app.money_in_unmatched_count();
  select count(*) into v_receipts from expense_entries e where e.expense_on >= v_month and e.expense_on < (v_month + interval '1 month')::date;
  select string_agg(to_char(m.month, 'FMMonth YYYY'), ', ' order by m.month) into v_missed
    from money_syncs m left join tasks t on t.id = m.task_id
   where m.month < v_month and m.done_at is null and coalesce(t.status::text, '') <> 'done';
  v_task := app.raise_task('money_sync', format('Sync %s company account transactions to the site', to_char(v_month, 'FMMonth YYYY')),
    format('Sync the month''s company account transactions to the site. %s payments are not matched to a booking yet: Finance > Unmatched (/admin/finance?tab=unmatched). Import the bank lines and the Airwallex payouts, log missing receipts, then Mark synced.%s',
           v_unmatched, case when v_missed is not null then ' Not synced yet: ' || v_missed || '.' else '' end),
    p_related_table := 'money_syncs', p_related_id := v_id, p_dedupe := 'money_sync:' || to_char(v_month, 'YYYY-MM'));
  update money_syncs set task_id = v_task where id = v_id;
  perform app.ntf_emit('admin_money_sync_due', 'money_sync', v_id, to_char(v_month, 'YYYY-MM'),
    jsonb_build_object('sync_month', to_char(v_month, 'FMMonth YYYY'), 'unmatched_count', v_unmatched::text, 'receipts_count', v_receipts::text,
                       'missed_text', case when v_missed is not null then 'Not marked synced yet: ' || v_missed || '.' else '' end));
  return 1;
end $$;

-- Mark synced, p {month: 'YYYY-MM', note}; also closes its To do
create function app.money_sync_done(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  m money_syncs;
  v_month date;
begin
  if not app.user_runs_finance(p_by) then raise exception 'Finance or an Admin marks the month synced' using errcode = '42501'; end if;
  begin v_month := to_date(p ->> 'month', 'YYYY-MM'); exception when others then raise exception 'Choose the month' using errcode = '22023'; end;
  select * into m from money_syncs where month = v_month for update;
  if m.id is null then raise exception 'There is no sync for that month' using errcode = 'P0002'; end if;
  if m.done_at is not null then return jsonb_build_object('ok', true, 'already', true); end if;
  update money_syncs set done_at = now(), done_by = p_by, note = left(nullif(btrim(p ->> 'note'), ''), 500) where id = m.id;
  -- the To do is on the Admin queue; Finance closes it by marking the month (complete_task would refuse their queue)
  update tasks set status = 'done', completed_at = now(), completed_by = p_by, completion_note = 'Marked synced', wake_at = null
   where id = m.task_id and status not in ('done', 'cancelled');
  return jsonb_build_object('ok', true);
end $$;

-- the dashboard card: this month's state, missed months, the unmatched count
create function app.money_sync_state(p_by uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if not app.user_runs_finance(p_by) then raise exception 'Finance or an Admin sees the money sync' using errcode = '42501'; end if;
  return (with s as (
      select m.month, m.raised_at, m.task_id, coalesce(m.done_at, case when t.status::text = 'done' then t.completed_at end) as done_at,
             (select u.full_name from users u where u.id = coalesce(m.done_by, t.completed_by)) as done_by
        from money_syncs m left join tasks t on t.id = m.task_id)
    select jsonb_build_object(
      'sync_day', (app.settings()).money_sync_day,
      'unmatched', app.money_in_unmatched_count(),
      'latest', (select jsonb_build_object('month', to_char(s.month, 'YYYY-MM'), 'label', to_char(s.month, 'FMMonth YYYY'), 'raised_at', s.raised_at,
                         'done_at', s.done_at, 'done_by', s.done_by) from s order by s.month desc limit 1),
      -- a month still open when a later month was raised is missed
      'missed', coalesce((select jsonb_agg(jsonb_build_object('month', to_char(s.month, 'YYYY-MM'), 'label', to_char(s.month, 'FMMonth YYYY')) order by s.month)
                   from s where s.done_at is null and s.month < (select max(month) from money_syncs)), '[]'::jsonb)));
end $$;

-- the sync email goes out at once, not in the daily digest (5051)
select pg_temp.patch_fn('app.admin_email_now(text, jsonb, uuid)'::regprocedure,
  $o$'staff_resignation_received', 'staff_resignation_withdrawn') then$o$,
  $n$'staff_resignation_received', 'staff_resignation_withdrawn', 'admin_money_sync_due') then$n$);

do $$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    raise notice 'pg_cron is not available here: the monthly money sync is not scheduled';
    return;
  end if;
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise warning 'pg_cron could not be created in this database (%): the monthly money sync is not scheduled', sqlerrm;
    return;
  end;
  -- daily at 14:00 UTC (9 or 10 am Toronto); the tick raises each month once, on or after the sync day
  perform cron.schedule('carmacars-money-sync', '0 14 * * *', $q$select app.money_sync_tick(now())$q$);
end $$;

-- CATALOGUE 6462 START (generated by supabase/seed/6462_gen_catalogue.mjs; do not edit by hand)
insert into notification_catalogue (code, audience, also_sent_to, category, is_digest, digest_slot, from_address, reply_to,
    subject, preheader, timing, trigger_text, replaces_template, link_path, variables, template_html, template_text) values
  ('customer_invoice', 'partner', '{}'::text[], 'transactional', false, null, 'CarmaCars <billing@carmacars.ca>', 'billing@carmacars.ca', '{{reminder_line}} Invoice {{invoice_number}} from CarmaCars: {{invoice_total}}', 'Due {{due_on}}. Pay by card online, e-Transfer or cheque.', 'When Finance or an Admin sends it; the reminders on their days', 'REQ-978 (6461, Mahad doc 2 edit 25): an invoice to anyone (a person or a company, with or without a booking) is sent from Finance > Invoices > New invoice (Send by email), sent again, or reminded once before and once after its due date. The links open the invoice PDF and the page that pays it by card (when card payments are on).', null, null, '[{"name":"company_address","type":"string","global":true},{"name":"contact_email","type":"string","global":true},{"name":"due_on","type":"string"},{"name":"etransfer","type":"string"},{"name":"first_name","type":"string"},{"name":"instagram_url","type":"url","global":true},{"name":"invoice_balance","type":"string"},{"name":"invoice_number","type":"string"},{"name":"invoice_total","type":"string"},{"name":"is_reminder","type":"boolean"},{"name":"opening_hours","type":"string","global":true},{"name":"pay_url","type":"url"},{"name":"payee","type":"string"},{"name":"pdf_url","type":"url"},{"name":"reminder_line","type":"string"},{"name":"reply_time","type":"string","global":true},{"name":"support_phone","type":"string","global":true},{"name":"tiktok_url","type":"url","global":true}]'::jsonb, 'templates/customer_invoice.html', 'templates/customer_invoice.txt'),
  ('admin_money_sync_due', 'staff_admin', '{}'::text[], 'transactional', false, null, 'CarmaCars <billing@carmacars.ca>', 'contact@carmacars.ca', 'Sync {{sync_month}} company account transactions to the site', '{{unmatched_count}} payments are not matched to a booking yet.', 'Once a month, on the sync day, about 9 am Toronto', 'REQ-977 (6462, Mahad doc 2 edit 27): on the sync day each month (Admin > Settings > Program, "Monthly money sync day", the 1st by default) the site raises the To do "Sync the month''s company account transactions to the site" and emails each Admin. Once a month; the To do stays until someone marks the month synced.', null, '/admin/finance?tab=unmatched', '[{"name":"company_address","type":"string","global":true},{"name":"missed_text","type":"string"},{"name":"receipts_count","type":"string"},{"name":"sync_month","type":"string"},{"name":"unmatched_count","type":"string"}]'::jsonb, 'templates/admin_money_sync_due.html', 'templates/admin_money_sync_due.txt')
on conflict (code) do update set
  audience = excluded.audience, also_sent_to = excluded.also_sent_to, category = excluded.category,
  is_digest = excluded.is_digest, digest_slot = excluded.digest_slot, from_address = excluded.from_address,
  reply_to = excluded.reply_to, subject = excluded.subject, preheader = excluded.preheader, timing = excluded.timing,
  trigger_text = excluded.trigger_text, replaces_template = excluded.replaces_template, link_path = excluded.link_path,
  variables = excluded.variables, template_html = excluded.template_html, template_text = excluded.template_text,
  in_catalogue = true, updated_at = now();
select app.notification_catalogue_refresh();
-- CATALOGUE 6462 END
update notification_catalogue set emitted_by = case code
    when 'customer_invoice' then 'app.invoice_email (6461): an invoice to anyone sent from Finance > Invoices, or its reminder (app.invoice_reminders)'
    else 'app.money_sync_tick (6462), daily job carmacars-money-sync: once a month on the sync day' end,
  no_text = true, updated_at = now()
 where code in ('customer_invoice', 'admin_money_sync_due');

-- ================================================================ 8. the door
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6462;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb := coalesce(p, '{}'::jsonb) - '_va';
begin
  if p_call in ('ops_do', 'admin_do', 'va_do') and p_name in ('expense_fix', 'money_sync_done') then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return case p_name when 'expense_fix' then app.expense_fix(p_user, v) else app.money_sync_done(p_user, v) end;
  end if;
  if p_call in ('ops_read', 'admin_read', 'va_read') and p_name in ('expense_month', 'money_sync') then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return case p_name when 'expense_month' then app.expense_month(p_user, v) else app.money_sync_state(p_user, v) end;
  end if;
  return app.door_pre6462(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6462(uuid, text, text, text, jsonb)'::regprocedure);

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'app'::regnamespace
            and p.proname in ('expense_fix', 'expense_month', 'money_sync_tick', 'money_sync_done', 'money_sync_state', 'receipt_group_label') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
