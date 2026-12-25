-- 6606 (REQ-1055): owner ledger repair from the ground-up rebuild of every owner's statements (Dec 12 2026).
-- The owner (Dec 12 04:20 UTC): "they had balances from before and insurance payments from before, and you're not
-- recording them properly ... I see a bunch of invoices that are just not done properly, and like just weird ass amounts."
-- Quiet: nothing here emails or texts an owner or a renter. The open drafts are rebuilt at the end (6605 refresh).
--  1. The prepaid first month covers a car's first day (Oct 31) and all of November. Six one-day leftover November
--     invoices (INV-1163, 1175, 1177, 1171, 1174, 1158, $9.68 to $11.29) were voided on Dec 12 through the Admin
--     connector; a void gives the prepaid credit back, which a later month would have used again. The credit stays used.
--  2. [person 56]'s Yukon: its November invoice INV-1178 was voided on Dec 11 as a double of the one-day October invoice
--     (INV-1166), so the prepaid month that covers November was used on December instead (INV-1191, $9.68 to pay).
--     INV-1191 is voided quietly, the prepaid month counts as used, and December is billed in full, issued quietly.
--  3. Mahad kept the cash for CC-10004 ([person 11], Malibu, Oct 12 to Nov 11). The owner (Dec 12 04:26 and 04:36 UTC): "he
--     already took cash for that one ... you should take it off of his balance"; the amount is $1,400 flat (his choice on
--     the decision card, 04:38 UTC). A new deduction kind owner_kept_cash takes it from his next statement.
--  4. The $350 e-Transfer of Oct 15 sent by [person 35] was [person 5]'s insurance payment (the owner, Dec 12, relayed by the
--     coordinator: "apply it to INV-1190"). Recorded on INV-1190 as a payment received outside the processor, no receipt,
--     silent (app.silent), so no one is emailed or texted.
--  5. [person 3]'s Outlander: insurance is $300 a month, not $350 (the owner, Dec 12: "make his insurance 300 a month so his
--     e-transfer covers his invoice"; terms changed through the connector, schedule VS-1037). His upfront invoice INV-1128
--     billed first and last month at $350 and was recorded as $700 paid; he sent $600. Its two lines, the payment recorded
--     and the two prepaid months become $300 each (the 0873 correction pattern), so it stays paid at $600.
--     [person 71]'s three upfront invoices (INV-1129 to 1131, $759 each recorded) get the same rule: KV Enterprise's $2,100 of
--     Oct 15 paid them, $700 each (first and last month at $350, any other line removed).
--  6. [person 70]'s INV-1218 billed first and last month at $350; his signed schedule says $300: the two lines become $300.
--  7. [person 15]'s INV-1052 ($600 first and last month) was paid from AVNTS's $1,000 of Oct 16: recorded silently.
-- SCHEMA_MARKER 6606. No applied migration is edited.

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
  raise notice '6606: prepaid credit kept used for % voided one-day invoices', n;
end $$;

-- ================================================================ 2. [person 56]'s Yukon: November covered by the prepaid month, December in full
do $$
declare
  i owner_invoices;
  v_new uuid;
begin
  select * into i from owner_invoices where invoice_number = 'INV-1191';
  if i.id is null or i.status not in ('draft', 'issued') or i.paid_cents > 0 or i.deducted_cents > 0 then
    raise notice '6606: INV-1191 not open and untouched (%), left as it is', coalesce(i.status, 'missing');
    return;
  end if;
  update owner_debit_attempts set status = 'canceled', skip_reason = 'invoice voided: REQ-1055 rebuild'
   where owner_invoice_id = i.id and status = 'scheduled';
  update owner_invoices set status = 'void', voided_at = now(), debit_on = null,
         void_reason = 'REQ-1055 owner rebuild: the prepaid first month covered November, so December is billed in full on a new invoice.'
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
          jsonb_build_object('reason', 'REQ-1055 Yukon December billed in full', 'replacement', v_new, 'migration', '6606'));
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
  if b.id is null then raise notice '6606: CC-10004 not here, no deduction'; return; end if;
  if exists (select 1 from owner_deductions d where d.booking_id = b.id and d.kind = 'owner_kept_cash') then return; end if;
  insert into owner_deductions (owner_id, vehicle_id, kind, description, amount_cents, hst_cents, incurred_on, booking_id)
  values (b.owner_id, b.vehicle_id, 'owner_kept_cash',
          'Cash the renter paid for ' || b.booking_number || ' (Oct 12), kept by the owner', 140000, 0, date '2026-11-11', b.id);
end $$;

-- ================================================================ 4. [person 5]'s $350 e-Transfer of Oct 15 on INV-1190
do $$
declare
  i owner_invoices;
  v_by uuid;
begin
  select * into i from owner_invoices where invoice_number = 'INV-1190';
  if i.id is null or i.status not in ('issued', 'failed', 'in_arrears', 'partially_deducted') or i.balance_cents <= 0 then
    raise notice '6606: INV-1190 not open (%), payment not recorded', coalesce(i.status, 'missing');
    return;
  end if;
  select r.user_id into v_by from user_roles r join users u on u.id = r.user_id
   where r.role = 'admin' and u.status = 'active' order by u.created_at limit 1;
  if v_by is null then raise notice '6606: no active Admin, payment not recorded'; return; end if;
  perform set_config('app.silent', 'on', true);
  raise notice '6606: INV-1190 %', app.record_manual_payment(v_by, jsonb_build_object(
    'invoice', i.id, 'method', 'e_transfer', 'amount_cents', least(35000, i.balance_cents), 'received_on', '2026-10-15',
    'reference', 'C1AUtw9b6eeg', 'receipt', false,
    'note', 'REQ-1055: e-Transfer sent for the owner''s insurance (owner confirmed Dec 12)'));
  perform set_config('app.silent', '', true);
end $$;

-- ================================================================ 5. first and last month invoices match the e-Transfer received
-- [person 3] INV-1128: $700 recorded, $600 received, two months at $300. [person 71] INV-1129 to 1131: $759 each recorded, $2,100
-- received from KV Enterprise on Oct 15 = $700 each, two months at $350 (same rule, coordinator Dec 12 07:43 UTC).
-- Each invoice: its first and last month lines take the month amount, any other line is removed, the one payment recorded
-- for it is lowered to the new total, and the car's two prepaid months take the month amount. Silent, audited.
create function pg_temp.req1055_upfront_to(p_number text, p_month bigint, p_old_total bigint, p_reason text) returns void
language plpgsql as $$
declare
  i owner_invoices;
  v_pay uuid;
  v_new bigint := 2 * p_month;
begin
  select * into i from owner_invoices where invoice_number = p_number;
  if i.id is null or i.kind <> 'upfront' or i.total_cents <> p_old_total or i.paid_cents <> p_old_total or i.deducted_cents <> 0
     or (select count(*) from owner_invoice_lines l where l.owner_invoice_id = i.id
          and l.kind in ('first_month_insurance', 'last_month_insurance')) <> 2 then
    raise notice '6606: % is not the % upfront paid in full with two month lines, left as it is', p_number, app.fmt_money(p_old_total);
    return;
  end if;
  select mp.payment_id into v_pay from manual_payments mp
   where mp.owner_invoice_id = i.id and mp.voided_at is null and mp.amount_cents = p_old_total limit 1;
  if v_pay is not null then
    update manual_payments set amount_cents = v_new,
           note = concat_ws(' ', nullif(note, ''), '(6606: ' || p_reason || ')')
     where owner_invoice_id = i.id and payment_id = v_pay;
  else
    select p.id into v_pay from payments p
     where p.owner_invoice_id = i.id and p.status = 'succeeded' and p.kind = 'charge' and p.amount_cents = p_old_total limit 1;
  end if;
  if v_pay is null then raise notice '6606: % has no single payment of its total, left as it is', p_number; return; end if;
  update payments set amount_cents = v_new where id = v_pay;
  update owner_invoices set paid_cents = v_new where id = i.id;
  perform set_config('app.owner_line_correction', 'on', true);
  delete from owner_invoice_lines where owner_invoice_id = i.id and kind not in ('first_month_insurance', 'last_month_insurance');
  update owner_invoice_lines set amount_cents = p_month, hst_applies = false, hst_cents = 0 where owner_invoice_id = i.id;
  perform set_config('app.owner_line_correction', '', true);
  update vehicle_prepaids set amount_cents = p_month, hst_cents = 0, applied_cents = least(applied_cents, p_month)
   where vehicle_id = i.vehicle_id and kind in ('first_month_insurance', 'last_month_insurance');
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (null, 'owner_invoice_corrected', 'owner_invoices', i.id::text,
          jsonb_build_object('invoice', p_number, 'total_cents', p_old_total, 'paid_cents', p_old_total),
          jsonb_build_object('total_cents', v_new, 'paid_cents', v_new, 'reason', 'REQ-1055 ' || p_reason, 'migration', '6606'));
end $$;

do $$
begin
  perform set_config('app.silent', 'on', true);
  perform pg_temp.req1055_upfront_to('INV-1128', 30000, 70000, 'insurance is $300 a month, the owner sent $600');
  perform pg_temp.req1055_upfront_to('INV-1129', 35000, 75900, 'first and last month $700, paid by the $2,100 e-Transfer of Oct 15');
  perform pg_temp.req1055_upfront_to('INV-1130', 35000, 75900, 'first and last month $700, paid by the $2,100 e-Transfer of Oct 15');
  perform pg_temp.req1055_upfront_to('INV-1131', 35000, 75900, 'first and last month $700, paid by the $2,100 e-Transfer of Oct 15');
  perform set_config('app.silent', '', true);
end $$;

-- ================================================================ 6. [person 70]'s Tucson: first and last month at his signed $300
-- INV-1218 (Dec 12) billed the first and last month at $350 each; his signed schedule VS-1020 says $300 a month. Nothing is
-- paid or deducted on it, so the two lines become $300 (total $1,062.67). Silent, audited.
do $$
declare
  i owner_invoices;
begin
  select * into i from owner_invoices where invoice_number = 'INV-1218';
  if i.id is null or i.total_cents <> 116267 or i.paid_cents <> 0 or i.deducted_cents <> 0 or i.status not in ('draft', 'issued') then
    raise notice '6606: INV-1218 is not the unpaid $1,162.67 invoice, left as it is';
    return;
  end if;
  perform set_config('app.owner_line_correction', 'on', true);
  update owner_invoice_lines set amount_cents = 30000
   where owner_invoice_id = i.id and amount_cents = 35000
     and (description ilike 'first month''s insurance fee%' or description ilike 'last month''s insurance fee%');
  perform set_config('app.owner_line_correction', '', true);
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (null, 'owner_invoice_corrected', 'owner_invoices', i.id::text, jsonb_build_object('invoice', 'INV-1218', 'total_cents', 116267),
          jsonb_build_object('total_cents', (select total_cents from owner_invoices where id = i.id),
                             'reason', 'REQ-1055 first and last month at the signed $300', 'migration', '6606'));
end $$;

-- ================================================================ 7. [person 15]'s first and last month paid by AVNTS
-- AVNTS AUTO GROUP's $1,000 e-Transfer of Oct 16: $600 paid [person 15]'s INV-1052 (its lines say "Paid by AVNTS"); the other
-- $400 was miscellaneous, not owner money (the owner, Dec 12). Recorded silently, no receipt.
do $$
declare
  i owner_invoices;
  v_by uuid;
begin
  select * into i from owner_invoices where invoice_number = 'INV-1052';
  if i.id is null or i.status not in ('issued', 'failed', 'in_arrears', 'partially_deducted') or i.balance_cents <> 60000 then
    raise notice '6606: INV-1052 not open at $600 (%), payment not recorded', coalesce(i.status, 'missing');
    return;
  end if;
  select r.user_id into v_by from user_roles r join users u on u.id = r.user_id
   where r.role = 'admin' and u.status = 'active' order by u.created_at limit 1;
  if v_by is null then raise notice '6606: no active Admin, payment not recorded'; return; end if;
  perform set_config('app.silent', 'on', true);
  raise notice '6606: INV-1052 %', app.record_manual_payment(v_by, jsonb_build_object(
    'invoice', i.id, 'method', 'e_transfer', 'amount_cents', 60000, 'received_on', '2026-10-16',
    'reference', 'C1A7Jyq69QR9', 'receipt', false,
    'note', 'REQ-1055: $600 of the $1,000 e-Transfer from AVNTS AUTO GROUP (owner confirmed Dec 12; the other $400 is unrelated)'));
  perform set_config('app.silent', '', true);
end $$;

do $$ begin raise notice '6606: %', app.job_statements_refresh(); end $$;
