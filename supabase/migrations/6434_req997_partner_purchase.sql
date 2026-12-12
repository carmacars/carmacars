-- 6434 (REQ-997, Abbas Dec 11 2026): partner cars we buy and re-rent. For 01 Motors and Sauga City Rentals we ask their rate by
-- hand and rent the car out at a higher price: they are not owners in the program, so no booking split share, no owner statement
-- and no payout. Staff write down on each booking what we pay the partner; that cost is a company expense (Partner car rental cost)
-- and the profit is what the renter is charged less the cost, per booking and in the partner profit report.
-- A partner on this basis has partners.payout_basis = 'purchase'. 01 Motors' draft statement ST-1028 ($240) and Sauga City's draft
-- ST-1029 ($0) are voided by this migration and nothing is sent to either partner.
-- No applied migration is edited: functions are wrapped (renamed _pre6434) or patched with pg_temp.patch_fn.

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
  if position(p_old in d) = 0 then raise exception '6434: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. the basis, the cost on the booking, the expense category
alter table partners drop constraint if exists partners_payout_basis_check;
alter table partners add constraint partners_payout_basis_check check (payout_basis in ('renter_price', 'partner_rate', 'purchase'));
comment on column partners.payout_basis is 'renter_price: CarmaCars keeps the commission of what the renter paid (0046). partner_rate: the partner is owed its listed rental less the kickback (0361). purchase (6434): we buy the partner''s car for each booking at the rate staff write down on the booking, re-rent it, and keep all of what the renter pays; the cost is a company expense; no owner statement or payout.';

alter table bookings
  add column if not exists partner_cost_cents bigint check (partner_cost_cents between 0 and 10000000),
  add column if not exists partner_cost_note text check (char_length(partner_cost_note) <= 500),
  add column if not exists partner_cost_set_by uuid references users (id),
  add column if not exists partner_cost_set_at timestamptz,
  add column if not exists partner_cost_expense_id uuid references company_expenses (id);
comment on column bookings.partner_cost_cents is '6434: what CarmaCars pays the partner for this booking of a car on the purchase basis (before HST), written down by staff; recorded as a company expense';
create index if not exists bookings_partner_cost_expense_idx on bookings (partner_cost_expense_id) where partner_cost_expense_id is not null;

insert into gl_accounts (code, name, account_type, note) values
  ('5020', 'Partner car rental costs', 'expense', 'added in 6434: what CarmaCars pays partner rental companies for the cars it re-rents')
on conflict (code) do nothing;
insert into company_expense_categories (code, label, gl_account) values ('partner_rental_cost', 'Partner car rental cost (what we pay the partner)', '5020')
on conflict (code) do nothing;

insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description) values
  ('partner_cost_missing', 'finance', 'Partner cost to write down', 'normal', 'opening_minutes', 480,
   'A booking of a partner car we buy and re-rent has no cost yet. Write down what we pay the partner on the booking (Money, Partner cost) so the expense and the profit are right (6434, REQ-997)')
on conflict (task_type) do nothing;

-- ================================================================ 2. reads
create function app.partner_purchase(p_vehicle uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce((select v.supply_type = 'partner' and p.payout_basis = 'purchase' from vehicles v join partners p on p.id = v.partner_id where v.id = p_vehicle), false)
$$;

-- what the renter is charged before HST (the split's rental, kilometres and company-only charges; the booking's subtotal before the
-- split exists), what we pay the partner, and the difference
create function app.booking_partner_money(p_booking uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when app.partner_purchase(b.vehicle_id) then jsonb_build_object(
      'basis', 'purchase',
      'charge_cents', x.charge,
      'cost_cents', b.partner_cost_cents,
      'profit_cents', x.charge - b.partner_cost_cents,
      'margin_bps', case when x.charge > 0 and b.partner_cost_cents is not null then round((x.charge - b.partner_cost_cents)::numeric * 10000 / x.charge)::integer end,
      'cost_note', b.partner_cost_note, 'cost_set_at', b.partner_cost_set_at,
      'cost_set_by', (select coalesce(u.full_name, u.email) from users u where u.id = b.partner_cost_set_by),
      'listed_cents', b.partner_sheet_rental_cents,
      'partner', (select p.business_name from vehicles v join partners p on p.id = v.partner_id where v.id = b.vehicle_id)) end
    from bookings b
    cross join lateral (select coalesce(nullif((select sum(s.rental_charge_cents + s.mileage_overage_cents + s.company_only_cents) from booking_splits s
                                          where s.booking_id = b.id and s.status <> 'reversed'), 0),
                                        b.subtotal_at_booking_cents, b.rental_charge_cents, 0)::bigint as charge) x
   where b.id = p_booking
$$;

-- ================================================================ 3. no share, no statement
alter function app.compute_booking_split(uuid) rename to compute_booking_split_pre6434;
create function app.compute_booking_split(p_booking uuid) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  perform app.compute_booking_split_pre6434(p_booking);
  -- a car we buy from the partner: CarmaCars keeps all of it and the split never reaches an owner statement (as 2480 does for a
  -- booking that does not count for the owner)
  if exists (select 1 from bookings b where b.id = p_booking and b.booking_type::text <> 'owner' and app.partner_purchase(b.vehicle_id)) then
    update booking_splits
       set owner_revenue_cents = owner_revenue_cents + owner_expense_cents, owner_expense_cents = 0, booking_share_override = true,
           company_share_bps = 10000, company_share_cents = owner_revenue_cents + owner_expense_cents, owner_payout_cents = 0,
           partner_rate_basis = false, partner_sheet_cents = null, partner_kickback_cents = 0, kickback_cents = 0,
           payout_month = date '9999-12-01'
     where booking_id = p_booking and owner_statement_id is null;
  end if;
end $$;
select pg_temp.copy_grants('app.compute_booking_split(uuid)'::regprocedure, 'app.compute_booking_split_pre6434(uuid)'::regprocedure);

-- a partner on the purchase basis gets no owner statement: the monthly run and every rebuild skip it
alter function app.build_owner_statement(uuid, date, uuid) rename to build_owner_statement_pre6434;
create function app.build_owner_statement(p_owner uuid, p_month date, p_by uuid default null) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if exists (select 1 from partners p join owners o on o.id = p.owner_id where o.id = p_owner and o.kind = 'partner' and p.payout_basis = 'purchase') then
    -- no statement, from the monthly job and from an Admin's rebuild of every draft alike (a refusal would stop their loops)
    return null;
  end if;
  return app.build_owner_statement_pre6434(p_owner, p_month, p_by);
end $$;
select pg_temp.copy_grants('app.build_owner_statement(uuid, date, uuid)'::regprocedure, 'app.build_owner_statement_pre6434(uuid, date, uuid)'::regprocedure);

-- Admin's pricing card may choose the new basis
select pg_temp.patch_fn('app.partner_pricing_save(uuid, jsonb)'::regprocedure,
  $o$not in ('renter_price', 'partner_rate')$o$, $n$not in ('renter_price', 'partner_rate', 'purchase')$n$);

-- ================================================================ 4. staff write down the cost
-- who writes the cost and sees the profit: an Admin, or staff with the Finance function (it records a company expense)
create function app.partner_cost_may(p_by uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select p_by is not null and (app.user_is_admin(p_by) or coalesce(app.user_va_has(p_by, 'finance'), false))
$$;

-- a month the company statement has closed
create function app.partner_cost_month_closed(p_on date) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from company_statements s where s.statement_month = app.month_start(p_on) and s.status = 'final')
$$;

create function app.partner_cost_set(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  pr partners;
  v_cost bigint;
  v_note text := nullif(btrim(coalesce(p ->> 'note', '')), '');
  v_exp uuid;
  v_on date;
begin
  if not app.partner_cost_may(p_by) then raise exception 'Only an Admin or Finance writes the partner cost' using errcode = '42501'; end if;
  select * into b from bookings where id = nullif(p ->> 'booking', '')::uuid or booking_number = nullif(p ->> 'booking_number', '') limit 1 for update;
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  if not app.partner_purchase(b.vehicle_id) then raise exception 'This booking is not on a partner car we buy and re-rent' using errcode = '23514'; end if;
  if b.booking_type::text = 'owner' then raise exception 'An owner''s own booking has no partner cost' using errcode = '23514'; end if;
  if b.status::text not in ('confirmed', 'on_rent', 'returned', 'closed') then raise exception 'Only a confirmed booking has a partner cost' using errcode = '23514'; end if;
  -- paid already through an owner statement (before the partner moved to this basis): a cost would count it twice
  if exists (select 1 from booking_splits sp join owner_statements st on st.id = sp.owner_statement_id
              where sp.booking_id = b.id and st.status in ('approved', 'paid')) then
    raise exception 'This booking was paid to the partner on an owner statement: it has no separate partner cost' using errcode = '23514';
  end if;
  begin v_cost := round((p ->> 'cost_cents')::numeric)::bigint; exception when others then v_cost := null; end;
  if v_cost is null or v_cost < 0 or v_cost > 10000000 then raise exception 'Enter what we pay the partner, before HST' using errcode = '22023'; end if;
  if char_length(coalesce(v_note, '')) > 500 then raise exception 'The note is too long' using errcode = '22023'; end if;
  select p2.* into pr from partners p2 join vehicles v on v.partner_id = p2.id where v.id = b.vehicle_id;
  -- the expense before it is replaced (voided); in a month the company statement already closed it stays, and the change is refused
  if b.partner_cost_expense_id is not null and exists (select 1 from company_expenses e where e.id = b.partner_cost_expense_id and e.voided_at is null and app.partner_cost_month_closed(e.expense_on)) then
    raise exception 'The cost is in a month the company statement closed: record the difference in Money, Expenses' using errcode = '23514';
  end if;
  if b.partner_cost_expense_id is not null then
    update company_expenses set voided_at = now(), void_reason = format('Replaced: the partner cost of %s changed', b.booking_number)
     where id = b.partner_cost_expense_id and voided_at is null;
  end if;
  if v_cost > 0 then
    v_on := app.local_date(b.pickup_at);
    if app.partner_cost_month_closed(v_on) then v_on := app.today(); end if;
    insert into company_expenses (expense_on, category, description, amount_cents, hst_cents, vehicle_id, owner_id, created_by, paid_with)
    values (v_on, 'partner_rental_cost', left(format('What we pay %s for the %s, %s', pr.business_name, app.vehicle_name(b.vehicle_id), b.booking_number), 300),
            v_cost, 0, b.vehicle_id, pr.owner_id, p_by, 'company')
    returning id into v_exp;
  end if;
  update bookings set partner_cost_cents = v_cost, partner_cost_note = v_note, partner_cost_set_by = p_by, partner_cost_set_at = now(),
         partner_cost_expense_id = v_exp
   where id = b.id;
  update tasks set status = 'done', completed_at = now(), completed_by = p_by, completion_note = 'Partner cost written down'
   where booking_id = b.id and task_type = 'partner_cost_missing' and status in ('open', 'in_progress', 'waiting');
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (p_by, 'partner_cost_set', 'bookings', b.id::text, jsonb_build_object('cost_cents', b.partner_cost_cents, 'expense_id', b.partner_cost_expense_id),
          jsonb_build_object('cost_cents', v_cost, 'expense_id', v_exp, 'note', v_note));
  return app.booking_partner_money(b.id);
end $$;

-- a confirmed booking of such a car without its cost: Finance writes it down
create function app.partner_cost_due() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.status = 'confirmed' and (tg_op = 'INSERT' or old.status is distinct from 'confirmed') and new.booking_type::text <> 'owner'
     and new.partner_cost_cents is null and app.partner_purchase(new.vehicle_id) then
    perform app.raise_task(p_type => 'partner_cost_missing', p_queue => 'finance', p_booking => new.id, p_vehicle => new.vehicle_id,
      p_title => format('%s: write down what we pay the partner', new.booking_number),
      p_detail => concat('Ask the partner its rate for these dates if it is not agreed yet, then enter it on the booking (Money, Partner cost).',
                         case when new.partner_sheet_rental_cents is not null then format(' Their listed rate comes to %s.', app.fmt_money(new.partner_sheet_rental_cents)) end),
      p_dedupe => 'partner-cost:' || new.id);
  end if;
  -- a booking that ends without the rental (cancelled, no-show, declined, expired): its cost comes off, unless its month is closed
  -- (then Finance is told to record the refund or the difference)
  if tg_op = 'UPDATE' and new.status::text in ('cancelled', 'no_show', 'declined', 'expired') and old.status is distinct from new.status and new.partner_cost_expense_id is not null then
    if exists (select 1 from company_expenses e where e.id = new.partner_cost_expense_id and e.voided_at is null and app.partner_cost_month_closed(e.expense_on)) then
      perform app.raise_task(p_type => 'partner_cost_missing', p_queue => 'finance', p_booking => new.id, p_vehicle => new.vehicle_id,
        p_title => format('%s ended without the rental: the partner cost is in a closed month', new.booking_number),
        p_detail => 'Record what the partner refunds, or the difference, in Money, Expenses.', p_dedupe => 'partner-cost-ended:' || new.id);
    else
      update company_expenses set voided_at = now(), void_reason = format('The booking %s ended without the rental', new.booking_number)
       where id = new.partner_cost_expense_id and voided_at is null;
    end if;
    update tasks set status = 'done', completed_at = now(), completion_note = 'The booking ended without the rental'
     where booking_id = new.id and task_type = 'partner_cost_missing' and dedupe_key = 'partner-cost:' || new.id and status in ('open', 'in_progress', 'waiting');
  end if;
  return new;
end $$;
create trigger bookings_partner_cost_due after insert or update of status on bookings for each row execute function app.partner_cost_due();

-- ================================================================ 5. the profit report (Admin and Finance)
create function app.partner_profit_report(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_from date := coalesce(nullif(p ->> 'from', '')::date, app.month_start(app.today()));
  v_to date := coalesce(nullif(p ->> 'to', '')::date, (app.month_start(app.today()) + interval '1 month' - interval '1 day')::date);
  v_partner uuid := nullif(p ->> 'partner_id', '')::uuid;
  v_rows jsonb;
begin
  perform app.assert_admin(p_by);
  if v_to < v_from or v_to > v_from + 400 then raise exception 'Choose up to about a year' using errcode = '22023'; end if;
  select coalesce(jsonb_agg(r order by r ->> 'pickup_at'), '[]'::jsonb) into v_rows from (
    select jsonb_build_object('booking_id', b.id, 'booking_number', b.booking_number, 'status', b.status, 'vehicle', app.vehicle_name(b.vehicle_id),
             'pickup_at', b.pickup_at, 'return_at', b.return_at) || app.booking_partner_money(b.id) r
      from bookings b join vehicles v on v.id = b.vehicle_id join partners pr on pr.id = v.partner_id
     where pr.payout_basis = 'purchase' and v.supply_type = 'partner' and (v_partner is null or pr.id = v_partner)
       and b.booking_type::text <> 'owner' and b.status in ('confirmed', 'on_rent', 'returned', 'closed')
       and app.local_date(b.pickup_at) between v_from and v_to) s;
  return jsonb_build_object('from', v_from, 'to', v_to, 'rows', v_rows,
    'charge_cents', (select coalesce(sum((x ->> 'charge_cents')::bigint), 0) from jsonb_array_elements(v_rows) x),
    'cost_cents', (select coalesce(sum((x ->> 'cost_cents')::bigint), 0) from jsonb_array_elements(v_rows) x),
    'profit_cents', (select coalesce(sum((x ->> 'profit_cents')::bigint), 0) from jsonb_array_elements(v_rows) x),
    'cost_missing', (select count(*) from jsonb_array_elements(v_rows) x where x ->> 'cost_cents' is null));
end $$;

-- ================================================================ 6. the door
create or replace function app.partner_section_names() returns text[]
language sql immutable as $$
  select array['partners', 'partner', 'partner_save', 'partner_car_save', 'partner_billing_save', 'partner_pricing_save', 'partner_payout_verify',
               'partner_payout_account', 'partner_agreement_facts', 'partner_signup', 'chauffeur_vehicle_save', 'profit_cars', 'referral_partners', 'referral_partner',
               'referral_earnings', 'referral_partner_save', 'referral_partner_decide', 'referral_partner_credit', 'referral_partner_payout', 'referral_partner_link_new',
               'referral_earning_approve', 'referral_earning_reverse', 'partner_invoices', 'partner_invoice_car', 'partner_invoice_pay', 'partner_invoice_send',
               'partner_invoice_void',
               -- 6433
               'partner_invite_create', 'partner_invite_revoke', 'partner_price_decide', 'partner_car_review', 'partner_requirements_save', 'partner_requirements_clear',
               'partner_policy_save', 'partner_policy_verify', 'partner_policy_remove',
               -- 6434
               'partner_profit', 'partner_cost_set', 'partner_booking_money']
$$;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6434;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  p_ jsonb := coalesce(p, '{}'::jsonb) - '_va';
  v jsonb;
  v_fin boolean;
begin
  if p_call in ('ops_do', 'admin_do') and p_name = 'partner_cost_set' then
    perform app.door_begin(p_user, p_aal);
    return app.partner_cost_set(p_user, p_);
  end if;
  if p_call in ('ops_read', 'admin_read') and p_name = 'partner_booking_money' then
    perform app.door_begin(p_user, p_aal);
    if not app.partner_cost_may(p_user) then raise exception 'Not permitted' using errcode = '42501'; end if;
    return app.booking_partner_money(coalesce(nullif(p_ ->> 'booking', '')::uuid, (select b.id from bookings b where b.booking_number = p_ ->> 'booking_number')));
  end if;
  if p_call in ('ops_read', 'admin_read') and p_name = 'partner_profit' then
    perform app.door_begin(p_user, p_aal);
    v_fin := not app.user_is_admin(p_user) and app.user_va_has(p_user, 'finance');
    if v_fin then perform app.va_delegate(p_user); perform app.staff_view(p_user); end if;
    v := app.partner_profit_report(p_user, p_);
    if v_fin then perform app.staff_view(null); perform set_config('app.door_va', '', true); end if;
    return v;
  end if;
  if p_name = 'statement_build' and exists (select 1 from partners pr where pr.owner_id = nullif(p_ ->> 'owner', '')::uuid and pr.payout_basis = 'purchase') then
    raise exception 'This partner is paid per booking (the cost on each booking), so it has no owner statement' using errcode = '23514';
  end if;
  return app.door_pre6434(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6434(uuid, text, text, text, jsonb)'::regprocedure);

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname = any (array['partner_purchase', 'booking_partner_money', 'partner_cost_set', 'partner_cost_due', 'partner_cost_may', 'partner_cost_month_closed',
                    'partner_profit_report', 'door_pre6434', 'compute_booking_split_pre6434', 'build_owner_statement_pre6434'])
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- ================================================================ 7. 01 Motors and Sauga City Rentals move to the purchase basis
-- Their draft statements are voided (never sent), the splits on them are freed and recomputed with no owner payout, and each
-- confirmed or later booking of their cars without a cost gets the Finance To do. Approved statements stay as they are.
do $$
declare
  v_owners uuid[];
  r record;
begin
  update partners set payout_basis = 'purchase' where lower(business_name) in ('01 motors', 'sauga city rentals');
  select array_agg(owner_id) into v_owners from partners where payout_basis = 'purchase';
  if v_owners is null then return; end if;
  update booking_splits s set owner_statement_id = null
   where s.owner_statement_id in (select st.id from owner_statements st where st.owner_id = any (v_owners) and st.status = 'draft');
  update owner_statements set status = 'void', voided_at = now(),
         void_reason = 'The partner moved to the purchase basis (6434): we pay it the cost written on each booking, not by statement'
   where owner_id = any (v_owners) and status = 'draft';
  for r in select b.id, b.booking_number, b.vehicle_id, b.partner_sheet_rental_cents, b.status from bookings b join vehicles v on v.id = b.vehicle_id
            where v.owner_id = any (v_owners) and v.supply_type = 'partner' and b.booking_type::text <> 'owner'
              and b.status in ('confirmed', 'on_rent', 'returned', 'closed')
              and exists (select 1 from booking_splits s where s.booking_id = b.id and s.owner_statement_id is null) loop
    perform app.compute_booking_split(r.id);
  end loop;
  for r in select b.id, b.booking_number, b.vehicle_id, b.partner_sheet_rental_cents from bookings b join vehicles v on v.id = b.vehicle_id
            where v.owner_id = any (v_owners) and v.supply_type = 'partner' and b.booking_type::text <> 'owner'
              and b.status in ('confirmed', 'on_rent', 'returned', 'closed') and b.partner_cost_cents is null
              and b.pickup_at > timestamptz '2026-10-01 00:00:00-04'
              and not exists (select 1 from booking_splits sp join owner_statements st on st.id = sp.owner_statement_id
                               where sp.booking_id = b.id and st.status in ('approved', 'paid')) loop
    perform app.raise_task(p_type => 'partner_cost_missing', p_queue => 'finance', p_booking => r.id, p_vehicle => r.vehicle_id,
      p_title => format('%s: write down what we pay the partner', r.booking_number),
      p_detail => concat('This partner is now on the purchase basis (we buy its car and re-rent it). Enter what we pay it for this booking (Money, Partner cost).',
                         case when r.partner_sheet_rental_cents is not null then format(' Their listed rate came to %s.', app.fmt_money(r.partner_sheet_rental_cents)) end),
      p_dedupe => 'partner-cost:' || r.id);
  end loop;
end $$;
