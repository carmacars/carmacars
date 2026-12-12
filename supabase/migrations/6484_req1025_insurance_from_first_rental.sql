-- 6484: a car's monthly Insurance Fee starts when the car starts renting (REQ-981, owner Dec 11 14:03 Toronto: "That should
-- only be applicable once a car starts ... Afterwards, it should always be $300 per month"; REQ-1025, Dec 11 19:29: "nobody
-- has been rebilled for insurance from last month or this month").
-- Cause (read only check on the live database, Dec 12): the monthly invoices are made only for a car with an enrollment
-- date, set when an Admin approves the car to go live. Since the signing gate was taken off (Abbas Dec 11: "the signing
-- should not limit the onboarding of a car"), cars rent while still onboarding, so six cars that were on rent had no
-- enrollment date and no Insurance Fee invoice for October, November or December.
--  1. A trigger on bookings: when a rental on an owner's car starts (on rent, returned or closed) and the car has no
--     enrollment date, the car's enrollment date is that rental's pickup day (Toronto). Partner cars, fleet cars,
--     shareholder and Turo-only cars are left alone (they pay no Insurance Fee).
--  2. Backfill: every such car gets the pickup day of its first rental.
--  3. Their monthly invoices for October to December 2026 are made (app.generate_owner_invoice, which applies the prepaid
--     first month) and issued quietly (app.invoice_quiet: no email; the owner is told when Abbas approves the statements).
--  4. Abbas Dec 11 20:01 Toronto: "By default, insurance should be billed upfront, but if it is not collected, then it
--     should be added to the statement as an expense, or aka like an unpaid invoice". Before, an issued invoice left on
--     bank debit that was never debited (cards and debits were off) was never deducted from any payout. Now, when a
--     statement is built, every issued invoice of the owner with nothing paid or deducted, issued on or before the payout
--     date, is moved to collect_by payout, so the statement deducts it as an expense (the existing fees_deducted lines).
-- SCHEMA_MARKER 6484. No applied migration is edited.

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

create function app.vehicle_enroll_on_first_rental() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v vehicles;
begin
  if new.status not in ('on_rent', 'returned', 'closed') or new.vehicle_id is null or new.pickup_at is null then return null; end if;
  select * into v from vehicles where id = new.vehicle_id;
  if v.id is null or v.enrollment_date is not null or v.partner_id is not null
     or v.billing_case not in ('managed', 'self_managed') or app.fleet_car(v.id) then
    return null;
  end if;
  update vehicles set enrollment_date = app.local_date(new.pickup_at) where id = v.id and enrollment_date is null;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (null, 'vehicle_enrolled_first_rental', 'vehicles', v.id::text, jsonb_build_object('enrollment_date', null),
          jsonb_build_object('enrollment_date', app.local_date(new.pickup_at), 'booking_id', new.id));
  return null;
end $$;
revoke all on function app.vehicle_enroll_on_first_rental() from public, anon, authenticated;
grant execute on function app.vehicle_enroll_on_first_rental() to service_role;
create trigger bookings_enroll_first_rental after insert or update of status on bookings
  for each row execute function app.vehicle_enroll_on_first_rental();

do $$
declare
  r record;
  m date;
  v_cars integer := 0;
  v_inv integer := 0;
  v_new uuid;
begin
  for r in
    select v.id, (select min(app.local_date(b.pickup_at)) from bookings b
                   where b.vehicle_id = v.id and b.status in ('on_rent', 'returned', 'closed') and b.pickup_at is not null) as first_day
      from vehicles v
     where v.enrollment_date is null and v.partner_id is null and v.billing_case in ('managed', 'self_managed')
       and not app.fleet_car(v.id)
  loop
    continue when r.first_day is null;
    update vehicles set enrollment_date = r.first_day where id = r.id;
    insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
    values (null, 'vehicle_enrolled_first_rental', 'vehicles', r.id::text, jsonb_build_object('enrollment_date', null),
            jsonb_build_object('enrollment_date', r.first_day, 'migration', '6484'));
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
        raise notice '6484: no invoice for car % month %: %', r.id, m, sqlerrm;
      end;
    end loop;
  end loop;
  raise notice '6484: % cars enrolled from their first rental, % monthly invoices issued quietly', v_cars, v_inv;
end $$;

-- ================================================================ 4. uncollected insurance is an expense on the statement
create function app.owner_uncollected_to_payout(p_owner uuid, p_payout_on date) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r record;
  n integer := 0;
begin
  for r in select i.id, i.invoice_number, i.collect_by, i.deduct_from_payout_on from owner_invoices i
            where i.owner_id = p_owner and i.status = 'issued' and i.kind in ('monthly', 'upfront', 'custom', 'tracker_install')
              and coalesce(i.paid_cents, 0) = 0 and coalesce(i.deducted_cents, 0) = 0 and i.balance_cents > 0
              and least(i.issued_at::date, i.billing_date) <= p_payout_on
              -- billed up front: a bank debit scheduled after the payout date is left to run
              and (i.billing_date <= p_payout_on or i.debit_on is null)
              and i.collect_by is distinct from 'payout'   -- a "deduct from payouts starting" date an Admin set is kept
              and not coalesce(i.from_statement, false)    -- already taken from the statement (0204)
              and not exists (select 1 from owners o where o.id = i.owner_id and o.fees_paid_from = 'statement')
  loop
    update owner_invoices set collect_by = 'payout', debit_on = null, retry_on = null where id = r.id;
    insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
    values (null, 'owner_invoice_uncollected_to_payout', 'owner_invoices', r.id::text,
            jsonb_build_object('collect_by', r.collect_by, 'deduct_from_payout_on', r.deduct_from_payout_on),
            jsonb_build_object('collect_by', 'payout', 'invoice_number', r.invoice_number, 'payout_on', p_payout_on));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function app.owner_uncollected_to_payout(uuid, date) from public, anon, authenticated;
grant execute on function app.owner_uncollected_to_payout(uuid, date) to service_role;

alter function app.build_owner_statement(uuid, date, uuid) rename to build_owner_statement_pre6484;
create function app.build_owner_statement(p_owner uuid, p_month date, p_by uuid default null) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  perform app.owner_uncollected_to_payout(p_owner, app.payout_date(app.month_start(p_month)));
  return app.build_owner_statement_pre6484(p_owner, p_month, p_by);
end $$;
select pg_temp.copy_grants('app.build_owner_statement(uuid, date, uuid)'::regprocedure, 'app.build_owner_statement_pre6484(uuid, date, uuid)'::regprocedure);

-- ================================================================ 5. October paid by hand outside the website
-- Abbas Dec 11 20:05 Toronto: the only October payout made was a manual RBC direct deposit of $1,036.56 on Nov 23 (the
-- October statement ST-1008 is $1,134.00). It is recorded as paid for that amount and date; the $97.44 left is brought
-- forward onto the next statement by 6483. The payout's own notice is not sent again (it was paid three weeks ago):
-- the row is changed with triggers off and the audit row written here.
do $$
declare
  p payouts;
begin
  select py.* into p from payouts py join owner_statements s on s.id = py.owner_statement_id
   where s.statement_number = 'ST-1008' and py.status = 'approved' and py.amount_cents = 113400;
  if p.id is null then raise notice '6484: ST-1008 payout not found as approved $1,134.00, left as it is'; return; end if;
  set local session_replication_role = replica;
  update payouts set amount_cents = 103656, status = 'paid', paid_at = timestamptz '2026-11-23 12:00 America/Toronto',
         reference = 'RBC direct deposit, paid by hand Nov 23 (not through the website)' where id = p.id;
  set local session_replication_role = origin;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (null, 'payout_paid_outside', 'payouts', p.id::text,
          jsonb_build_object('status', p.status, 'amount_cents', p.amount_cents),
          jsonb_build_object('status', 'paid', 'amount_cents', 103656, 'paid_on', '2026-11-23', 'migration', '6484'));
end $$;
