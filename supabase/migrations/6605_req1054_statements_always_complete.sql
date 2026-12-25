-- 6605 (REQ-1054): every owner statement is complete on its own, with no hand steps.
-- The owner (Dec 12 04:23 UTC): "make sure that it is automatically done, where every single statement includes the last
-- month's unpaid balance if it hasn't been paid out, and it includes the insurance if the insurance was never paid to us,
-- and make sure all that stuff is automatically tracked."
-- Found on the live data (Dec 12): 6483 carries an unpaid approved statement and 6484 makes an uncollected invoice a
-- statement deduction, but
--  a. a car rented before it was approved has an enrollment date (6484) and no fee terms (vehicle_fee_history is opened
--     only when an Admin approves the car, 0011), so app.generate_owner_invoice stops on "no fee terms" and the car is
--     never billed ([person 3]'s Outlander, [person 56]'s Elantra and Palisade, [person 4]'s Sonata and Ram, [person 70]'s Tucson, [person 71]'s RAV4);
--  b. an unpaid invoice is deducted only as far as that month's rental revenue goes (0025). With no rentals ([person 15]) or
--     too few, the rest was nowhere on the statement, and a balance brought forward (6483) was paid out in full while
--     invoices stayed unpaid;
--  c. a draft is built once (5 days before the payout) and never again unless an Admin presses Rebuild, so a payment,
--     a void, a new rental or a fix after that day left the draft wrong.
-- Fix:
--  1. app.vehicle_open_fee_terms: the moment a car gets an enrollment date and has no fee terms, its terms open from its
--     current schedule (the signed one first), as the approval does. Backfill for every such car, and its October to
--     December 2026 invoices are made and issued quietly (no email; the owner sees them on the statement).
--  2. After every build, each unpaid invoice the statement may collect is taken from what is left of the payout
--     (fees_deducted, approved like every other deduction). What the payout cannot cover is listed on the statement as
--     "Still owed" (line invoice_owing, amount 0: the invoice itself stays the record of the debt and is taken from the
--     next statement) and totalled in owner_statements.invoices_owing_cents.
--  3. app.job_statements_refresh, every 10 minutes: every draft statement is rebuilt; a build that changes nothing is
--     rolled back (no audit rows, no churn). An owner with an unpaid statement or an owed invoice and no statement for the
--     open month (the newest month with drafts) gets one.
-- SCHEMA_MARKER 6605. No applied migration is edited.

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- ================================================================ 0. the still-owed line
alter table owner_statement_lines drop constraint owner_statement_lines_line_type_check;
alter table owner_statement_lines add constraint owner_statement_lines_line_type_check check (line_type in (
  'rental', 'turo_trip', 'withheld', 'fees_deducted', 'owner_cost', 'refund_or_chargeback', 'arrears_moved', 'kickback_earned',
  'hst_on_payout', 'balance_brought_forward', 'later_revenue', 'flat_payment', 'referral_share', 'invoice_owing'));
alter table owner_statements add column if not exists invoices_owing_cents bigint not null default 0 check (invoices_owing_cents >= 0);
comment on column owner_statements.invoices_owing_cents is 'Unpaid owner invoices this statement could not cover (6605): shown as Still owed, taken from the next statement.';

-- the statement PDF shows it in its totals
do $$
declare
  d text := pg_get_functiondef('app.pdf_facts_0032(text, text, uuid)'::regprocedure);
  v_old text := '''balance_brought_forward_cents'', st.balance_brought_forward_cents, ''payout_cents'', st.payout_cents,';
begin
  if position(v_old in d) = 0 then raise exception '6605: the PDF totals were not found'; end if;
  execute replace(d, v_old, v_old || ' ''invoices_owing_cents'', st.invoices_owing_cents,');
end $$;

-- ================================================================ 1. fee terms open with the enrollment date
create function app.vehicle_open_fee_terms(p_vehicle uuid) returns boolean
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v vehicles;
  s vehicle_schedules;
begin
  select * into v from vehicles where id = p_vehicle;
  if v.id is null or v.enrollment_date is null or v.partner_id is not null or app.fleet_car(v.id)
     or exists (select 1 from vehicle_fee_history h where h.vehicle_id = v.id) then
    return false;
  end if;
  if v.is_shareholder_owned then
    insert into vehicle_fee_history (vehicle_id, source, insurance_fee_cents, tracker_fee_cents, revenue_share_bps, effective_from)
    values (v.id, 'shareholder', 0, 0, (app.settings(v.enrollment_date)).shareholder_company_share_bps, v.enrollment_date);
  else
    select * into s from vehicle_schedules
     where vehicle_id = v.id and superseded_by is null and withdrawn_at is null
     order by (signed_at is not null) desc, signed_at desc nulls last, created_at desc limit 1;
    if s.id is null then return false; end if;
    insert into vehicle_fee_history (vehicle_id, vehicle_schedule_id, source, insurance_fee_cents, tracker_fee_cents, revenue_share_bps, effective_from)
    values (v.id, s.id, 'signed_schedule', s.insurance_fee_cents, s.tracker_fee_cents, s.revenue_share_bps, v.enrollment_date);
  end if;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (null, 'vehicle_fee_terms_opened', 'vehicles', v.id::text, null,
          jsonb_build_object('effective_from', v.enrollment_date, 'schedule_id', s.id, 'shareholder', v.is_shareholder_owned));
  return true;
end $$;
revoke all on function app.vehicle_open_fee_terms(uuid) from public, anon, authenticated;
grant execute on function app.vehicle_open_fee_terms(uuid) to service_role;

create function app.vehicle_fee_terms_on_enroll() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.enrollment_date is not null and old.enrollment_date is null then
    perform app.vehicle_open_fee_terms(new.id);
  end if;
  return null;
end $$;
revoke all on function app.vehicle_fee_terms_on_enroll() from public, anon, authenticated;
grant execute on function app.vehicle_fee_terms_on_enroll() to service_role;
create trigger vehicles_fee_terms_on_enroll after update of enrollment_date on vehicles
  for each row execute function app.vehicle_fee_terms_on_enroll();

do $$
declare
  r record;
  m date;
  v_cars integer := 0;
  v_inv integer := 0;
  v_new uuid;
begin
  for r in select v.id from vehicles v
            where v.enrollment_date is not null and not exists (select 1 from vehicle_fee_history h where h.vehicle_id = v.id)
            order by v.created_at, v.id
  loop
    continue when not app.vehicle_open_fee_terms(r.id);
    v_cars := v_cars + 1;
    foreach m in array array[date '2026-10-01', date '2026-11-01', date '2026-12-01'] loop
      begin
        v_new := app.generate_owner_invoice(r.id, m, null);
        if v_new is not null then
          perform set_config('app.invoice_quiet', v_new::text, true);
          update owner_invoices set status = 'issued' where id = v_new and status = 'draft';
          perform set_config('app.invoice_quiet', '', true);
          v_inv := v_inv + 1;
        end if;
      exception when others then
        raise notice '6605: no invoice for car % month %: %', r.id, m, sqlerrm;
      end;
    end loop;
  end loop;
  raise notice '6605: fee terms opened for % cars, % monthly invoices issued quietly', v_cars, v_inv;
end $$;

-- ================================================================ 2. unpaid invoices: taken from the payout, the rest shown
create function app.owner_statement_take_owed(p_statement uuid) returns bigint
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  st owner_statements;
  inv record;
  v_room bigint;
  v_take bigint;
  v_taken bigint := 0;
  v_owing bigint := 0;
begin
  select * into st from owner_statements where id = p_statement;
  if st.id is null or st.status <> 'draft' then return 0; end if;
  -- REQ-1056 (6542): an owner who chose to pay the invoices first gets the full payout; nothing is taken here
  if to_jsonb(st) ->> 'invoice_choice' = 'pay_first' then return 0; end if;
  v_room := greatest(st.payout_cents, 0);
  for inv in
    select i.id, i.invoice_number, i.vehicle_id, i.kind, i.period_month,
           i.balance_cents - coalesce((select -sum(l.amount_cents) from owner_statement_lines l
                                        where l.owner_statement_id = st.id and l.owner_invoice_id = i.id
                                          and l.line_type in ('fees_deducted', 'arrears_moved')), 0) as still
      from owner_invoices i
     where i.owner_id = st.owner_id and i.balance_cents > 0
       and i.status in ('issued', 'failed', 'in_arrears', 'partially_deducted')
       and (i.collect_by = 'payout' or i.from_statement or i.status in ('in_arrears', 'partially_deducted'))
       and (i.deduct_from_payout_on is null or i.deduct_from_payout_on <= st.payout_date)
       and least(coalesce(i.issued_at::date, i.billing_date), i.billing_date) <= st.payout_date
     order by i.billing_date, i.invoice_number
  loop
    continue when inv.still <= 0;
    v_take := least(inv.still, v_room);
    if v_take > 0 then
      insert into owner_statement_lines (owner_statement_id, vehicle_id, line_type, description, owner_invoice_id, fee_cents, late_fee_cents, amount_cents)
      values (st.id, inv.vehicle_id, 'fees_deducted', 'Invoice ' || inv.invoice_number || ', unpaid, taken from this payout', inv.id, v_take, 0, -v_take);
      update owner_statement_vehicles set fees_deducted_cents = fees_deducted_cents + v_take, payable_cents = payable_cents - v_take
       where owner_statement_id = st.id and vehicle_id = inv.vehicle_id;
      v_room := v_room - v_take;
      v_taken := v_taken + v_take;
    end if;
    if inv.still > v_take then
      insert into owner_statement_lines (owner_statement_id, vehicle_id, line_type, description, owner_invoice_id, fee_cents, amount_cents)
      values (st.id, inv.vehicle_id, 'invoice_owing',
              format('Invoice %s: %s still owed, taken from your next statement', inv.invoice_number, app.fmt_money(inv.still - v_take)),
              inv.id, inv.still - v_take, 0);
      v_owing := v_owing + (inv.still - v_take);
    end if;
  end loop;
  update owner_statements
     set deductions_cents = deductions_cents + v_taken,
         vehicles_payable_cents = vehicles_payable_cents - v_taken,
         payout_cents = payout_cents - v_taken,
         invoices_owing_cents = v_owing
   where id = st.id;
  return v_taken;
end $$;
revoke all on function app.owner_statement_take_owed(uuid) from public, anon, authenticated;
grant execute on function app.owner_statement_take_owed(uuid) to service_role;

alter function app.build_owner_statement(uuid, date, uuid) rename to build_owner_statement_pre6605;
create function app.build_owner_statement(p_owner uuid, p_month date, p_by uuid default null) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_id uuid := app.build_owner_statement_pre6605(p_owner, p_month, p_by);
begin
  if v_id is not null then
    update owner_statements set invoices_owing_cents = 0 where id = v_id and status = 'draft';
    perform app.owner_statement_take_owed(v_id);
  end if;
  return v_id;
end $$;
select pg_temp.copy_grants('app.build_owner_statement(uuid, date, uuid)'::regprocedure, 'app.build_owner_statement_pre6605(uuid, date, uuid)'::regprocedure);

-- ================================================================ 3. drafts refresh on their own
-- What a statement says: its totals, vehicles and lines without row ids and build stamps.
create function app.owner_statement_fingerprint(p_statement uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object(
    's', (select to_jsonb(s) - array['id', 'built_at', 'built_by'] from owner_statements s where s.id = p_statement),
    'v', (select coalesce(jsonb_agg(x order by x::text), '[]'::jsonb)
            from (select to_jsonb(v) - array['id', 'owner_statement_id'] as x from owner_statement_vehicles v where v.owner_statement_id = p_statement) q),
    'l', (select coalesce(jsonb_agg(x order by x::text), '[]'::jsonb)
            from (select to_jsonb(l) - array['id', 'owner_statement_id'] as x from owner_statement_lines l where l.owner_statement_id = p_statement) q))
$$;
revoke all on function app.owner_statement_fingerprint(uuid) from public, anon, authenticated;
grant execute on function app.owner_statement_fingerprint(uuid) to service_role;

create function app.job_statements_refresh(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s record;
  o record;
  v_before jsonb;
  v_changed integer := 0;
  v_same integer := 0;
  v_new integer := 0;
  v_err jsonb := '{}'::jsonb;
begin
  -- every draft first: a rebuild can hand an owner's uncollected invoices to the statement (6484), which the next step reads
  for s in select st.id, st.owner_id, st.statement_month, st.statement_number from owner_statements st
            where st.status = 'draft' and coalesce(st.statement_number, '') not like 'MTD-%'
            order by st.statement_month, st.statement_number, st.id
  loop
    begin
      perform 1 from owner_statements where id = s.id and status = 'draft' for update skip locked;
      if not found then continue; end if;
      v_before := app.owner_statement_fingerprint(s.id);
      perform app.build_owner_statement(s.owner_id, s.statement_month, null);
      if app.owner_statement_fingerprint(s.id) = v_before then
        raise exception '6605_unchanged';   -- rolls the build back: nothing written
      end if;
      v_changed := v_changed + 1;
    exception when others then
      if sqlerrm = '6605_unchanged' then v_same := v_same + 1;
      else v_err := v_err || jsonb_build_object(coalesce(s.statement_number, s.id::text), sqlerrm);
      end if;
    end;
  end loop;

  -- owners a month's run left out who still have money to settle: an unpaid statement or an owed invoice
  for o in
    select distinct ow.id as owner_id, m.statement_month
      from (select statement_month, max(payout_date) as payout_date from owner_statements
             where status = 'draft' and coalesce(statement_number, '') not like 'MTD-%'
             group by statement_month order by statement_month desc limit 1) m   -- the open month only
      cross join owners ow
     where ow.status in ('lead', 'active', 'in_default', 'exited')
       and not (ow.status = 'exited' and exists (select 1 from owner_statements f where f.owner_id = ow.id and f.is_final and f.status in ('approved', 'paid')))
       and not exists (select 1 from owner_statements x where x.owner_id = ow.id and x.statement_month = m.statement_month and x.status <> 'void')
       and (exists (select 1 from app.owner_unpaid_statements(ow.id, m.statement_month))
            or exists (select 1 from owner_invoices i where i.owner_id = ow.id and i.balance_cents > 0
                         and i.status in ('issued', 'failed', 'in_arrears', 'partially_deducted')
                         and (i.collect_by = 'payout' or i.from_statement or i.status in ('in_arrears', 'partially_deducted'))
                         and i.billing_date <= m.payout_date))
  loop
    begin
      perform app.build_owner_statement(o.owner_id, o.statement_month, null);
      -- kept only when it made a statement with something on it; otherwise rolled back, so it is not tried as new each run
      if not exists (select 1 from owner_statements x where x.owner_id = o.owner_id and x.statement_month = o.statement_month
                       and x.status = 'draft' and exists (select 1 from owner_statement_lines l where l.owner_statement_id = x.id)) then
        raise exception '6605_nothing';
      end if;
      v_new := v_new + 1;
    exception when others then
      if sqlerrm <> '6605_nothing' then v_err := v_err || jsonb_build_object(o.owner_id::text, sqlerrm); end if;
    end;
  end loop;

  if v_err <> '{}'::jsonb then raise warning '6605 statements refresh: %', v_err; end if;
  return jsonb_build_object('changed', v_changed, 'unchanged', v_same, 'built', v_new, 'errors', v_err);
end $$;
revoke all on function app.job_statements_refresh(timestamptz) from public, anon, authenticated;
grant execute on function app.job_statements_refresh(timestamptz) to service_role;

do $$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    raise notice 'pg_cron is not available here: the statements refresh job is not scheduled';
    return;
  end if;
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise warning 'pg_cron could not be created in this database (%): the statements refresh job is not scheduled', sqlerrm;
    return;
  end;
  perform cron.schedule('carmacars-statements-refresh', '*/10 * * * *', $q$select app.job_statements_refresh()$q$);
end $$;

-- every draft now, so the open month is right the moment this is live
do $$ begin raise notice '6605: %', app.job_statements_refresh(); end $$;
