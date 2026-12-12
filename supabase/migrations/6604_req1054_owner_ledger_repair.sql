-- 6604 (REQ-1054): owner ledger repair from the ground-up rebuild of every owner's statements (Dec 12 2026).
-- The owner (Dec 12 04:20 UTC): "they had balances from before and insurance payments from before, and you're not
-- recording them properly ... I see a bunch of invoices that are just not done properly, and like just weird ass amounts."
-- Quiet: nothing here emails or texts an owner or a renter. The open drafts are rebuilt at the end (6603 refresh).
--  1. The prepaid first month covers a car's first day (Oct 31) and all of November. Six one-day leftover November
--     invoices (INV-1163, 1175, 1177, 1171, 1174, 1158, $9.68 to $11.29) were voided on Dec 12 through the Admin
--     connector; a void gives the prepaid credit back, which a later month would have used again. The credit stays used.
--  2. Salah's Yukon: its November invoice INV-1178 was voided on Dec 11 as a double of the one-day October invoice
--     (INV-1166), so the prepaid month that covers November was used on December instead (INV-1191, $9.68 to pay).
--     INV-1191 is voided quietly, the prepaid month counts as used, and December is billed in full, issued quietly.
--  3. Mahad kept the cash for CC-10004 (Ariyan, Malibu, Oct 12 to Nov 11). The owner (Dec 12 04:26 and 04:36 UTC): "he
--     already took cash for that one ... you should take it off of his balance"; the amount is $1,400 flat (his choice on
--     the decision card, 04:38 UTC). A new deduction kind owner_kept_cash takes it from his next statement.
-- SCHEMA_MARKER 6604. No applied migration is edited.

-- ================================================================ 1. the voided one-day leftovers keep their prepaid credit used
do $$
declare
  r record;
  n integer := 0;
begin
  for r in select l.vehicle_prepaid_id, -l.amount_cents as amt, i.invoice_number
             from owner_invoices i join owner_invoice_lines l on l.owner_invoice_id = i.id and l.kind = 'prepaid_credit'
            where i.invoice_number in ('INV-1163', 'INV-1175', 'INV-1177', 'INV-1171', 'INV-1174', 'INV-1158')
              and i.status = 'void' and l.vehicle_prepaid_id is not null
  loop
    update vehicle_prepaids set applied_cents = least(applied_cents + r.amt, amount_cents - refunded_cents)
     where id = r.vehicle_prepaid_id;
    n := n + 1;
  end loop;
  raise notice '6604: prepaid credit kept used for % voided one-day invoices', n;
end $$;

-- ================================================================ 2. Salah's Yukon: November covered by the prepaid month, December in full
do $$
declare
  i owner_invoices;
  v_new uuid;
begin
  select * into i from owner_invoices where invoice_number = 'INV-1191';
  if i.id is null or i.status not in ('draft', 'issued') or i.paid_cents > 0 or i.deducted_cents > 0 then
    raise notice '6604: INV-1191 not open and untouched (%), left as it is', coalesce(i.status, 'missing');
    return;
  end if;
  update owner_debit_attempts set status = 'canceled', skip_reason = 'invoice voided: REQ-1054 rebuild'
   where owner_invoice_id = i.id and status = 'scheduled';
  update owner_invoices set status = 'void', voided_at = now(), debit_on = null,
         void_reason = 'REQ-1054 owner rebuild: the prepaid first month covered November, so December is billed in full on a new invoice.'
   where id = i.id;
  -- the prepaid first month is used up (Oct 31 and November)
  update vehicle_prepaids set applied_cents = amount_cents - refunded_cents
   where vehicle_id = i.vehicle_id and kind = 'first_month_insurance';
  v_new := app.generate_owner_invoice(i.vehicle_id, date '2026-12-01', null);
  if v_new is not null then
    perform set_config('app.invoice_quiet', v_new::text, true);
    update owner_invoices set status = 'issued' where id = v_new and status = 'draft';
    perform set_config('app.invoice_quiet', '', true);
  end if;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (null, 'owner_invoice_void', 'owner_invoices', i.id::text, jsonb_build_object('status', i.status),
          jsonb_build_object('reason', 'REQ-1054 Yukon December billed in full', 'replacement', v_new, 'migration', '6604'));
end $$;

-- ================================================================ 3. cash an owner kept from a renter
alter table owner_deductions drop constraint owner_deductions_kind_check;
alter table owner_deductions add constraint owner_deductions_kind_check check (kind in (
  'plate_renewal', 'owner_booking_toll', 'owner_booking_ticket', 'lender_handover_cost', 'claim_shortfall',
  'owner_booking_deductible', 'retransfer_fee', 'refund_share', 'chargeback_share', 'kickback_reversal', 'agreed_in_writing',
  'staff_commission_adjustment', 'maintenance', 'booking_expense', 'owner_kept_cash'));

do $$
declare
  b bookings;
begin
  select * into b from bookings where booking_number = 'CC-10004';
  if b.id is null then raise notice '6604: CC-10004 not here, no deduction'; return; end if;
  if exists (select 1 from owner_deductions d where d.booking_id = b.id and d.kind = 'owner_kept_cash') then return; end if;
  insert into owner_deductions (owner_id, vehicle_id, kind, description, amount_cents, hst_cents, incurred_on, booking_id)
  values (b.owner_id, b.vehicle_id, 'owner_kept_cash',
          'Cash the renter paid for ' || b.booking_number || ' (Oct 12), kept by the owner', 140000, 0, date '2026-11-11', b.id);
end $$;

do $$ begin raise notice '6604: %', app.job_statements_refresh(); end $$;
