-- 99: release 48 RW (3270, 3271, 6266): the charges of an owner-use booking billed to the owner by themselves (Airwallex
-- bank debit the same day, invoice due now, then the statement at whichever comes first of 7 days and the cut-off), and
-- the Late Fee of 5% of the unpaid insurance. Fixtures start with "zrm"; every address is example.test.
select test.suite('99 r48 RW: owner-use charges billed to the owner, the Late Fee on unpaid insurance (3270, 3271, 3272)');

select test.mk_user('zrm_admin', 'admin');
select test.mk_renter('zrm_r');
select test.mk_owner('zrm_card');
select test.mk_owner('zrm_pad');
select test.mk_owner('zrm_none');
select test.mk_vehicle('ZRMC', 'zrm_card', p_enrolled => date '2026-01-01');
select test.mk_vehicle('ZRMP', 'zrm_pad', p_enrolled => date '2026-01-01');
select test.mk_vehicle('ZRMN', 'zrm_none', p_enrolled => date '2026-01-01');
insert into owner_payment_methods (id, owner_id, kind, last4, brand_or_bank, status) values
  (test.id('opm:zrm_card'), test.id('owner:zrm_card'), 'card', '4242', 'Visa', 'active'),
  (test.id('opm:zrm_card_pad'), test.id('owner:zrm_card'), 'pre_authorized_debit', '1111', 'TD', 'active'),
  (test.id('opm:zrm_pad'), test.id('owner:zrm_pad'), 'pre_authorized_debit', '6789', 'RBC', 'active');
insert into owner_payment_method_secrets (owner_payment_method_id, processor_customer_id, processor_method_id, processor_mandate_id) values
  (test.id('opm:zrm_card'), 'cus_zrm_card', 'pm_zrm_card', null),
  (test.id('opm:zrm_card_pad'), 'cus_zrm_card', 'pm_zrm_card_pad', 'mandate_zrm_card'),
  (test.id('opm:zrm_pad'), 'cus_zrm_pad', 'cst_zrm_pad', 'cst_zrm_pad');
update program_settings set owner_debit_enabled = true, fee_evidence_gate = false where id = (app.settings()).id;
-- The cut-off must not fall inside the 7 day window of the dates below, whatever day CI runs: pin it about 14 days ahead.
update program_settings set statement_cutoff_day = ((extract(day from (now() at time zone 'America/Toronto'))::int + 13) % 28) + 1 where id = (app.settings()).id;

select test.mk_booking('ZRM-C', 'ZRMC', 'zrm_r', '2026-11-01 10:00', '2026-11-03 10:00', 'returned', null, 'owner');
select test.mk_booking('ZRM-P', 'ZRMP', 'zrm_r', '2026-11-01 10:00', '2026-11-03 10:00', 'returned', null, 'owner');
select test.mk_booking('ZRM-N', 'ZRMN', 'zrm_r', '2026-11-01 10:00', '2026-11-03 10:00', 'returned', null, 'owner');
select test.mk_booking('ZRM-N2', 'ZRMN', 'zrm_r', '2026-11-05 10:00', '2026-11-06 10:00', 'returned', null, 'owner');
select test.mk_booking('ZRM-N3', 'ZRMN', 'zrm_r', '2026-11-08 10:00', '2026-11-09 10:00', 'returned', null, 'owner');
select test.mk_booking('ZRM-N4', 'ZRMN', 'zrm_r', '2026-11-10 10:00', '2026-11-11 10:00', 'returned', null, 'owner');
update bookings set owner_id = v.owner_id from vehicles v where v.id = bookings.vehicle_id and bookings.booking_number like 'ZRM-%' and bookings.owner_id is null;

create function pg_temp.rw_line(p_number text, p_type text, p_amount bigint) returns uuid language plpgsql as $$
declare v_id uuid;
begin
  insert into booking_line_items (booking_id, charge_type, description, quantity, unit_amount_cents, amount_cents, hst_applies, hst_cents, revenue_class, charged_to_renter, stage)
  select test.id('booking:' || p_number), f.code, f.label, 1, p_amount, p_amount, f.hst_applies, case when f.hst_applies then public.calc_hst(p_amount) else 0 end,
         f.revenue_class, true, 'after_return' from fee_types f where f.code = p_type
  returning id into v_id;
  if v_id is null then raise exception 'unknown fee %', p_type; end if;
  return v_id;
end $$;
create function pg_temp.rw_inv(p_number text) returns owner_invoices language sql as $$
  select i.* from owner_invoices i where i.owner_use_booking_id = test.id('booking:' || p_number) order by i.created_at desc limit 1
$$;

-- ================================================================ A. a card on file: charged at once
select pg_temp.rw_line('ZRM-C', 'fuel', 6500);
select pg_temp.rw_line('ZRM-C', 'toll_amount', 1840);
select test.eq('A nothing is put on a renter statement for an owner-use booking', app.issue_booking_statement(test.id('booking:ZRM-C'), test.id('zrm_admin')), null::uuid);
select test.eq('A that call billed the owner instead: one invoice, issued and due the same day',
  (select i.status || ' ' || (i.due_on = i.billing_date)::text || ' ' || i.kind from pg_temp.rw_inv('ZRM-C') i), 'issued true custom');
select test.eq('A both charges are lines of the invoice, with HST as on the booking',
  (select count(*) || ' ' || sum(amount_cents) || ' ' || sum(hst_cents) from owner_invoice_lines where owner_invoice_id = (pg_temp.rw_inv('ZRM-C')).id),
  (select '2 8340 ' || sum(hst_cents) from booking_line_items where booking_id = test.id('booking:ZRM-C')));
select test.eq('A the booking lines carry the invoice and no statement',
  (select count(*) filter (where owner_invoice_id = (pg_temp.rw_inv('ZRM-C')).id and statement_id is null) from booking_line_items where booking_id = test.id('booking:ZRM-C')), 2::bigint);
-- 6266: a Stripe-era card and a Stripe-era debit on file are never used (Stripe closed, REQ-689): due now with the pay link
select test.eq('A a Stripe card or debit on file is not charged: no attempt',
  (select count(*) from owner_debit_attempts a where a.owner_invoice_id = (pg_temp.rw_inv('ZRM-C')).id), 0::bigint);
select test.eq('A the invoice is due now with the pay link', (pg_temp.rw_inv('ZRM-C')).owner_use_state, 'pay_now');
select test.ok('A the first notice claims no failed attempt', (select bool_and(payload ->> 'charge_how' like 'Please pay invoice%') from app_events where code = 'owner_use_charges' and entity_id = (pg_temp.rw_inv('ZRM-C')).id));
select test.eq('A the owner is told once, with each charge and the pay link',
  (select count(*) || ' ' || bool_and(payload ->> 'state' = 'pay_now' and (payload ->> 'pay_now')::boolean and jsonb_array_length(payload -> 'charge_lines') = 2) from app_events
    where code = 'owner_use_charges' and entity_id = (pg_temp.rw_inv('ZRM-C')).id), '1 true');
select test.eq('A the "invoice issued" email of a hand-made invoice is not sent as well',
  (select count(*) from app_events where code = 'owner_invoice_issued' and entity_id = (pg_temp.rw_inv('ZRM-C')).id), 0::bigint);
select test.eq('A billing again adds nothing', (app.owner_use_bill(test.id('booking:ZRM-C')) ->> 'billed')::int, 0);
select test.eq('A the job running again bills nothing twice: one invoice for the booking',
  (select count(*) from (select app.job_owner_use_charges(now() + interval '20 minutes')) j, owner_invoices i where i.owner_use_booking_id = test.id('booking:ZRM-C')), 1::bigint);
select test.throws('A staff cannot charge the driver''s card for the fees as well',
  format('select app.card_charge_begin(%L, %L)', test.id('zrm_admin'), jsonb_build_object('booking', 'ZRM-C', 'covers', 'fees', 'amount_cents', 8340)), '%billed to the owner%');
select test.throws('A nor send the driver a pay link for them',
  format('select app.payreq_create(%L, %L)', test.id('zrm_admin'), jsonb_build_object('booking', 'ZRM-C', 'kind', 'charge', 'covers', 'later', 'reason', 'fuel', 'token_sha256', repeat('a', 64))), '%billed to the owner%');
select test.eq('A charge_after_rental never charges a renter for an owner-use booking',
  app.charge_after_rental(test.id('booking:ZRM-C'), test.id('zrm_admin')) ? 'owner_use', true);

-- ================================================================ B. an Airwallex bank debit: the same day; it fails; due now; reminders
select pg_temp.rw_line('ZRM-P', 'cleaning', 7500);
select test.eq('B the job bills a charge once it has settled', (app.job_owner_use_charges(now() + interval '20 minutes') ->> 'billed')::int >= 1, true);
select test.eq('B the Airwallex pre-authorized debit starts the same day, not on the 15th',
  (select a.method_kind || ' ' || a.immediate || ' ' || a.processor_mandate_id || ' ' || (a.debit_on = i.billing_date) || ' ' || i.owner_use_state
     from pg_temp.rw_inv('ZRM-P') i join owner_debit_attempts a on a.owner_invoice_id = i.id), 'pre_authorized_debit true cst_zrm_pad true debit');
select app.owner_debit_claim(now(), 25);
select test.eq('B the bank returns it: no retry, the invoice is due now',
  app.owner_debit_fail((select a.id from owner_debit_attempts a where a.owner_invoice_id = (pg_temp.rw_inv('ZRM-P')).id), 'insufficient_funds', 'Insufficient funds') ->> 'invoice_status', 'issued');
select test.eq('B no Late Fee and no second attempt for an owner-use charge',
  (select count(*) from owner_invoice_lines where owner_invoice_id = (pg_temp.rw_inv('ZRM-P')).id and kind = 'late_fee')
  + (select count(*) from owner_debit_attempts where owner_invoice_id = (pg_temp.rw_inv('ZRM-P')).id and status = 'scheduled'), 0::bigint);
select test.ok('B the owner is told the debit did not go through', (select bool_or(payload ->> 'charge_how' like 'The automatic bank debit did not go through.%') from app_events where code = 'owner_use_charges' and entity_id = (pg_temp.rw_inv('ZRM-P')).id));
select test.eq('B the owner gets the pay link and Admins the exception',
  (select (pg_temp.rw_inv('ZRM-P')).owner_use_state || ' ' || count(*) filter (where e.code = 'owner_use_charges' and e.payload ->> 'state' = 'pay_now' and (e.payload ->> 'pay_now')::boolean)
          || ' ' || count(*) filter (where e.code = 'staff_owner_debit_exception')
     from app_events e where e.created_at >= now() - interval '5 minutes'
      and (e.entity_id = (pg_temp.rw_inv('ZRM-P')).id or e.entity_id in (select a.id from owner_debit_attempts a where a.owner_invoice_id = (pg_temp.rw_inv('ZRM-P')).id))),
  'pay_now 1 1');
select app.job_owner_use_charges(now() + interval '2 days 1 hour');
select test.eq('B a reminder after the reminder days: one for this invoice (other invoices of earlier tests may be reminded by the same run)', (pg_temp.rw_inv('ZRM-P')).owner_use_reminders, 1);
select test.eq('B the reminder is its own email',
  (select count(*) from app_events where code = 'owner_use_charges' and entity_id = (pg_temp.rw_inv('ZRM-P')).id and payload ->> 'state' = 'reminder'), 1::bigint);
select test.eq('B not again the same hour', (app.job_owner_use_charges(now() + interval '2 days 2 hours') ->> 'reminded')::int, 0);

-- ================================================================ C. no method on file: due now; damage up to the deductible
select pg_temp.rw_line('ZRM-N', 'damage_at_cost', 300000);
select pg_temp.rw_line('ZRM-N', 'ticket_amount', 12000);
select test.eq('C no method on file: an invoice due now with the pay link', app.owner_use_bill(test.id('booking:ZRM-N'), null, timestamptz '2035-03-10 15:00+00') ->> 'collect', 'pay_now');
select test.eq('C damage is billed up to the deductible, the ticket in full',
  (select string_agg(amount_cents::text, ',' order by sort_order) from owner_invoice_lines where owner_invoice_id = (pg_temp.rw_inv('ZRM-N')).id), '250000,12000');
select test.ok('C the capped line says so', (select note like 'Damage is billed up to the $2,500.00 deductible%' from owner_invoice_lines where owner_invoice_id = (pg_temp.rw_inv('ZRM-N')).id and sort_order = 1));
select test.eq('C no attempt is made without a method', (select count(*) from owner_debit_attempts where owner_invoice_id = (pg_temp.rw_inv('ZRM-N')).id), 0::bigint);
select pg_temp.rw_line('ZRM-N', 'damage_at_cost', 50000);
select test.eq('C more damage on the same booking is over the deductible: nothing more is invoiced',
  (app.owner_use_bill(test.id('booking:ZRM-N'), null, timestamptz '2035-03-10 16:00+00') ->> 'billed')::int, 0);

-- ================================================================ D. whichever comes first: 7 days, or the statement cut-off (the 7th)
-- D uses fixed dates, so it needs the cut-off on the 7th, not the day pinned above
update program_settings set statement_cutoff_day = 7 where id = (app.settings()).id;
select test.eq('D issued Nov 20: 7 days (Nov 27) come before the cut-off of Dec 7', app.owner_use_deduct_on(date '2026-11-20'), date '2026-11-27');
select test.eq('D issued Dec 3: the cut-off of Dec 7 comes before the 7 days (Dec 10)', app.owner_use_deduct_on(date '2026-12-03'), date '2026-12-07');
select test.eq('D issued on the cut-off day itself: that day''s statement takes it', app.owner_use_deduct_on(date '2026-12-07'), date '2026-12-07');
-- issued Mar 10, 2035 (C): 7 days first (Mar 17; the next cut-off is Apr 7)
select test.eq('D 7 days first: not on day 6', app.owner_use_fallback(test.id('owner:zrm_none'), timestamptz '2035-03-16 15:00+00'), 0);
select test.eq('D 7 days first: on day 7 it goes to the statement', app.owner_use_fallback(test.id('owner:zrm_none'), timestamptz '2035-03-17 15:00+00'), 1);
select test.eq('D it is now deducted from the next statement and the owner is told',
  (select i.collect_by || ' ' || i.owner_use_state || ' ' || i.owner_use_fallback_on || ' ' ||
          (select count(*) from app_events e where e.code = 'owner_use_charges' and e.entity_id = i.id and e.payload ->> 'state' = 'deducting')
     from pg_temp.rw_inv('ZRM-N') i), 'payout deducting 2035-03-17 1');
select test.eq('D the statements take an invoice handed to them (collect_by payout, issued)',
  (select count(*) from owner_invoices i where i.id = (pg_temp.rw_inv('ZRM-N')).id and i.collect_by = 'payout' and i.status in ('issued', 'failed')), 1::bigint);
-- issued Apr 5, 2035: the cut-off of Apr 7 comes first
select pg_temp.rw_line('ZRM-N2', 'fuel', 4000);
select app.owner_use_bill(test.id('booking:ZRM-N2'), null, timestamptz '2035-04-05 15:00+00');
select test.eq('D cut-off first: not the day before', app.owner_use_fallback(test.id('owner:zrm_none'), timestamptz '2035-04-06 15:00+00'), 0);
select test.eq('D cut-off first: on the 7th, after 2 days, it goes to that statement', app.owner_use_fallback(test.id('owner:zrm_none'), timestamptz '2035-04-07 15:00+00'), 1);
select test.eq('D cut-off first: recorded', (pg_temp.rw_inv('ZRM-N2')).collect_by || ' ' || (pg_temp.rw_inv('ZRM-N2')).owner_use_fallback_on, 'payout 2035-04-07');
-- paid in time: never deducted
select pg_temp.rw_line('ZRM-N3', 'fuel', 3000);
select app.owner_use_bill(test.id('booking:ZRM-N3'), null, timestamptz '2035-05-10 15:00+00');
select app.record_owner_invoice_payment((pg_temp.rw_inv('ZRM-N3')).id, jsonb_build_object('amount_cents', (pg_temp.rw_inv('ZRM-N3')).balance_cents, 'method', 'card', 'status', 'succeeded', 'processor', jsonb_build_object('name', 'stripe', 'payment_id', 'pi_zrm_n3')), test.id('zrm_admin'));
select test.eq('D an invoice paid from the link is never handed to the statement',
  app.owner_use_fallback(test.id('owner:zrm_none'), timestamptz '2035-06-30 15:00+00') || ' ' || (pg_temp.rw_inv('ZRM-N3')).status, '0 paid');

update program_settings set statement_cutoff_day = ((extract(day from (now() at time zone 'America/Toronto'))::int + 13) % 28) + 1 where id = (app.settings()).id;
-- ================================================================ E. the evidence rules apply as usual; the charge functions accept an Owner Booking
update program_settings set fee_evidence_gate = true where id = (app.settings()).id;
select test.lives('E an Admin can add a fee to an owner-use booking',
  format($$select app.booking_fees_change(%L, jsonb_build_object('booking', 'ZRM-N4', 'reason', 'Smoking in the car',
    'lines', jsonb_build_array(jsonb_build_object('op', 'add', 'fee', 'smoking', 'amount_cents', 30000, 'note', 'Smelled of smoke at the return'))))$$, test.id('zrm_admin')));
select test.eq('E the fee waits for its evidence',
  (select evidence_status from booking_line_items where booking_id = test.id('booking:ZRM-N4') and charge_type = 'smoking' and voided_at is null), 'needs_evidence');
select test.eq('E a charge without its evidence is not billed to the owner',
  (select (x ->> 'billed') || ' ' || (x ->> 'waiting_for_evidence') from app.owner_use_bill(test.id('booking:ZRM-N4')) x), '0 1');
select app.fee_evidence_override(test.id('zrm_admin'), jsonb_build_object('line',
  (select id from booking_line_items where booking_id = test.id('booking:ZRM-N4') and charge_type = 'smoking' and voided_at is null), 'reason', 'The field report describes the smell and the ash'));
select test.eq('E with the evidence settled it is billed', (app.owner_use_bill(test.id('booking:ZRM-N4')) ->> 'billed')::int, 1);
select test.ok('E the invoice line carries the evidence it rests on',
  (select note like 'Evidence:%approved by an Admin%' from owner_invoice_lines where owner_invoice_id = (pg_temp.rw_inv('ZRM-N4')).id));
update program_settings set owner_use_bill = false where id = (app.settings()).id;
select test.throws('E switched off, an Owner Booking has no fees as before',
  format($$select app.booking_fees_change(%L, jsonb_build_object('booking', 'ZRM-N4', 'reason', 'Cleaning after the trip',
    'lines', jsonb_build_array(jsonb_build_object('op', 'add', 'fee', 'cleaning', 'amount_cents', 7500, 'note', 'Crumbs'))))$$, test.id('zrm_admin')), 'owner booking has no fees');
update program_settings set owner_use_bill = true where id = (app.settings()).id;
select test.eq('E the email is in the catalogue as a charge notice nobody can switch off',
  (select c.pref_type || ' ' || t.locked from notification_catalogue c join notify_types t on t.code = c.pref_type where c.code = 'owner_use_charges'), 'charges true');

-- ================================================================ F. the Late Fee: 5% of the unpaid insurance
create function pg_temp.rw_monthly(p_label text, p_vehicle text, p_month date, p_insurance bigint, p_tracker bigint) returns uuid language plpgsql as $$
declare v_id uuid := test.id('oinv:' || p_label);
begin
  insert into owner_invoices (id, owner_id, vehicle_id, kind, period_month, billing_date, status)
  select v_id, v.owner_id, v.id, 'monthly', p_month, p_month + 14, 'draft' from vehicles v where v.id = test.id('vehicle:' || p_vehicle);
  if p_insurance > 0 then
    insert into owner_invoice_lines (owner_invoice_id, kind, description, amount_cents, hst_applies) values (v_id, 'insurance_fee', 'Insurance Fee', p_insurance, false);
  end if;
  if p_tracker > 0 then
    insert into owner_invoice_lines (owner_invoice_id, kind, description, amount_cents, hst_applies, hst_cents) values (v_id, 'tracker_fee', 'Tracker Fee', p_tracker, true, public.calc_hst(p_tracker));
  end if;
  perform set_config('app.invoice_quiet', v_id::text, true);
  update owner_invoices set status = 'issued' where id = v_id;
  perform set_config('app.invoice_quiet', '', true);
  return v_id;
end $$;
select test.eq('F the setting: 5%, with HST on the fee', (select owner_insurance_late_fee_bps || ' ' || owner_insurance_late_fee_hst || ' ' || owner_insurance_late_reminder_days from app.settings()), '500 true 3');
select pg_temp.rw_monthly('zrm_m1', 'ZRMN', date '2035-08-01', 45000, 2500);
select test.eq('F nothing 4 days before the due date (the 15th)', (app.job_owner_insurance_late(timestamptz '2035-08-11 15:00+00') ->> 'reminded')::int, 0);
select test.eq('F the reminder 3 days before', (app.job_owner_insurance_late(timestamptz '2035-08-12 15:00+00') ->> 'reminded')::int, 1);
select test.eq('F the reminder names the fee that would be added',
  (select count(*) || ' ' || bool_and(not (payload ->> 'applied')::boolean and payload ->> 'late_fee_amount' = '$22.50') from app_events
    where code = 'owner_insurance_late_fee' and entity_id = test.id('oinv:zrm_m1')), '1 true');
select test.eq('F reminded once', (app.job_owner_insurance_late(timestamptz '2035-08-13 15:00+00') ->> 'reminded')::int, 0);
select test.eq('F not on the due date', (app.job_owner_insurance_late(timestamptz '2035-08-15 15:00+00') ->> 'applied')::int, 0);
select test.eq('F the day after the due date the Late Fee is added', (app.job_owner_insurance_late(timestamptz '2035-08-16 15:00+00') ->> 'applied')::int, 1);
select test.eq('F it is 5% of the unpaid insurance ($450.00), with HST on the fee, as its own line',
  (select amount_cents || ' ' || hst_cents || ' ' || hst_applies || ' ' || description from owner_invoice_lines where owner_invoice_id = test.id('oinv:zrm_m1') and kind = 'late_fee'),
  '2250 293 true Late Fee: 5% of the unpaid insurance ($450.00)');
select test.eq('F the insurance itself has no HST', (select hst_cents from owner_invoice_lines where owner_invoice_id = test.id('oinv:zrm_m1') and kind = 'insurance_fee'), 0::bigint);
select test.eq('F the invoice: the Late Fee apart from the fees, and both go to the next statement',
  (select late_fee_cents || ' ' || collect_by || ' ' || status from owner_invoices where id = test.id('oinv:zrm_m1')), '2250 payout issued');
select test.eq('F the owner is told when it is applied',
  (select count(*) from app_events where code = 'owner_insurance_late_fee' and entity_id = test.id('oinv:zrm_m1') and (payload ->> 'applied')::boolean), 1::bigint);
select test.eq('F never twice', (app.job_owner_insurance_late(timestamptz '2035-08-20 15:00+00') ->> 'applied')::int || ' ' || app.owner_late_fee_add(test.id('oinv:zrm_m1')), '0 0');
-- a failed debit (the status the bank's return sets) adds the same fee
select pg_temp.rw_monthly('zrm_m2', 'ZRMP', date '2035-08-01', 45000, 0);
update owner_invoices set status = 'processing' where id = test.id('oinv:zrm_m2');
update owner_invoices set status = 'failed' where id = test.id('oinv:zrm_m2');
select test.eq('F a failed debit: 5% of the unpaid insurance, not the flat $50',
  (select string_agg(amount_cents::text, ',') from owner_invoice_lines where owner_invoice_id = test.id('oinv:zrm_m2') and kind = 'late_fee'), '2250');
-- part paid: 5% of what is still unpaid
select pg_temp.rw_monthly('zrm_m3', 'ZRMC', date '2035-08-01', 40000, 0);
select app.record_owner_invoice_payment(test.id('oinv:zrm_m3'), jsonb_build_object('amount_cents', 30000, 'method', 'card', 'status', 'succeeded', 'processor', jsonb_build_object('name', 'stripe', 'payment_id', 'pi_zrm_m3')), test.id('zrm_admin'));
select test.eq('F part paid: the fee is on the part not paid', app.owner_invoice_unpaid_insurance(test.id('oinv:zrm_m3')), 10000::bigint);
-- HST switched off by the accountant
-- every settings row: the one in force in 2035 is not the one in force today when earlier tests added dated rows
update program_settings set owner_insurance_late_fee_hst = false;
select app.owner_late_fee_add(test.id('oinv:zrm_m3'));
select test.eq('F with HST off the fee has none', (select amount_cents || ' ' || hst_cents from owner_invoice_lines where owner_invoice_id = test.id('oinv:zrm_m3') and kind = 'late_fee'), '500 0');
update program_settings set owner_insurance_late_fee_hst = true;
-- an invoice with no insurance keeps the flat Late Fee; an owner-use invoice never gets one
select pg_temp.rw_monthly('zrm_m4', 'ZRMC', date '2035-09-01', 0, 2500);
select test.eq('F no insurance on the invoice: the flat Late Fee', app.owner_late_fee_add(test.id('oinv:zrm_m4')), 5000::bigint);
select test.eq('F the job leaves an invoice without insurance and owner-use invoices alone',
  (select count(*) from owner_invoice_lines l join owner_invoices i on i.id = l.owner_invoice_id where l.kind = 'late_fee' and i.owner_use_booking_id is not null), 0::bigint);
select test.ok('F the statement shows the unpaid amount and the Late Fee as two lines',
  pg_get_functiondef('app.owner_statement_take_fees(uuid)'::regprocedure) like '%''Late Fee, invoice '' || inv.invoice_number%'
  and pg_get_functiondef('app.build_owner_statement_0025(uuid, date, uuid)'::regprocedure) like '%''Late Fee, invoice '' || inv.invoice_number%');
select test.ok('F the rule the owner reads says 5% of the unpaid insurance', app.owner_late_fee_rule() like '%5% of the unpaid insurance%two lines%');
select test.eq('F the updated owner agreement is published to accept, without signing again',
  (select requires_acceptance::text || ' ' || (body like '%5%% of the unpaid Insurance Fee%')::text from terms_versions where doc_key = 'owner_agreement' and version = 'owner-v4-r48rw'), 'true true');

-- ================================================================ G. the tolls, tickets and claim deductible of an Owner Booking (owner deductions) are due at once too
insert into owner_deductions (owner_id, vehicle_id, kind, description, amount_cents, incurred_on, booking_id) values
  (test.id('owner:zrm_none'), test.id('vehicle:ZRMN'), 'owner_booking_toll', 'Booking ZRM-N4: 407 ETR toll', 1840, date '2026-11-10', test.id('booking:ZRM-N4')),
  (test.id('owner:zrm_none'), test.id('vehicle:ZRMN'), 'owner_booking_deductible', 'Booking ZRM-N4, claim CL-1: deductible on an Owner Booking', 250000, date '2026-11-10', test.id('booking:ZRM-N4'));
select test.eq('G the toll and the deductible go on an invoice of the owner-use booking', (app.owner_use_bill(test.id('booking:ZRM-N4')) ->> 'billed')::int, 2);
select test.eq('G they are marked invoiced, so no statement deducts them a second time',
  (select string_agg(d.status || ':' || (d.owner_invoice_id = (pg_temp.rw_inv('ZRM-N4')).id), ',' order by d.amount_cents) from owner_deductions d where d.booking_id = test.id('booking:ZRM-N4')),
  'invoiced:true,invoiced:true');
select test.eq('G the invoice lines: the toll and the deductible in full (the deductible is the cap)',
  (select string_agg(amount_cents::text, ',' order by amount_cents) from owner_invoice_lines where owner_invoice_id = (pg_temp.rw_inv('ZRM-N4')).id), '1840,250000');

-- ================================================================ H. the booking's Money tab shows the charges billed to the owner (3272)
select test.eq('H an Owner Booking''s Money tab carries its owner invoice, how it is collected and its lines',
  (select (m #>> '{owner_use,owner_use}') || ' ' || jsonb_array_length(m #> '{owner_use,invoices}') || ' ' || (m #>> '{owner_use,invoices,0,state}')
          || ' ' || (jsonb_array_length(m #> '{owner_use,invoices,0,lines}') > 0)::text
     from (select app.booking_money(test.id('zrm_admin'), '{"booking": "ZRM-P"}') m) x),
  'true 1 pay_now true');
select test.eq('H after 7 days the Money tab says the invoice is deducted from the next statement',
  app.booking_money(test.id('zrm_admin'), '{"booking": "ZRM-N"}') #>> '{owner_use,invoices,0,state}', 'deducting');
select test.ok('H it says when an unpaid invoice is deducted', (app.booking_money(test.id('zrm_admin'), '{"booking": "ZRM-P"}') #>> '{owner_use,invoices,0,deduct_after}') is not null);
select test.mk_booking('ZRM-R', 'ZRMC', 'zrm_r', '2027-02-01 10:00', '2027-02-03 10:00', 'closed');
select test.ok('H a renter booking has no owner-use block', not (app.booking_money(test.id('zrm_admin'), '{"booking": "ZRM-R"}') ? 'owner_use'));

-- ================================================================ I. the first month is charged once per car (REQ-981, 6480)
-- The upfront invoice is deducted from payouts (never paid): issued is enough to fund the prepaid months, so the
-- enrollment month and the next month use the prepaid first month and nothing is billed twice.
select test.mk_owner('zrm_fm');
select test.mk_vehicle('ZRMF', 'zrm_fm', 'managed', 30000, 0, 3000, date '2026-10-31');
select app.issue_upfront_invoice(test.id('vehicle:ZRMF'));
update owner_invoices set status = 'issued' where vehicle_id = test.id('vehicle:ZRMF') and kind = 'upfront';
select test.eq('I an issued upfront invoice (not paid) funds the prepaid first and last month',
  (select string_agg(kind || ':' || amount_cents, ' ' order by kind) from vehicle_prepaids where vehicle_id = test.id('vehicle:ZRMF')),
  'first_month_insurance:30000 last_month_insurance:30000');
select app.generate_owner_invoice(test.id('vehicle:ZRMF'), date '2026-10-01');
select app.generate_owner_invoice(test.id('vehicle:ZRMF'), date '2026-11-01');
-- REQ-1260 (7355): Oct 31 is the batch of Oct 15; the prepaid first month pays October and November is a full month
select test.eq('I October (the batch of Oct 15) is paid by the prepaid first month; November is a full $300',
  (select string_agg(to_char(i.period_month, 'MM') || ':' || (select sum(l.amount_cents) from owner_invoice_lines l where l.owner_invoice_id = i.id), ' ' order by i.period_month)
     from owner_invoices i where i.vehicle_id = test.id('vehicle:ZRMF') and i.kind = 'monthly' and i.status <> 'void'), '10:0 11:30000');
select app.generate_owner_invoice(test.id('vehicle:ZRMF'), date '2026-12-01');
select test.eq('I December is the plain monthly Insurance Fee', (select sum(l.amount_cents) from owner_invoice_lines l join owner_invoices i on i.id = l.owner_invoice_id
  where i.vehicle_id = test.id('vehicle:ZRMF') and i.kind = 'monthly' and i.period_month = date '2026-12-01'), 30000::numeric);
-- the repair: a monthly invoice made while no prepaid month existed gets the credit it missed, once
select test.mk_owner('zrm_fm2');
select test.mk_vehicle('ZRMG', 'zrm_fm2', 'managed', 30000, 0, 3000, date '2026-11-01');
select app.issue_upfront_invoice(test.id('vehicle:ZRMG'));
select app.generate_owner_invoice_pre6480(test.id('vehicle:ZRMG'), date '2026-11-01');
update owner_invoices set status = 'issued' where vehicle_id = test.id('vehicle:ZRMG');
delete from vehicle_prepaids where vehicle_id = test.id('vehicle:ZRMG');
select test.eq('I before the repair November is billed in full', (select sum(l.amount_cents) from owner_invoice_lines l join owner_invoices i on i.id = l.owner_invoice_id
  where i.vehicle_id = test.id('vehicle:ZRMG') and i.kind = 'monthly'), 30000::numeric);
select app.req981_apply_missed_first_month(test.id('vehicle:ZRMG'));
select app.req981_apply_missed_first_month(test.id('vehicle:ZRMG'));
select test.eq('I the repair credits the prepaid first month once: November owes $0 and the prepaid first month is used',
  (select m.total_cents || '/' || p.remaining_cents from owner_invoices m, vehicle_prepaids p
    where m.vehicle_id = test.id('vehicle:ZRMG') and m.kind = 'monthly' and p.vehicle_id = m.vehicle_id and p.kind = 'first_month_insurance'), '0/0');
-- void: an unused prepaid month goes with the upfront invoice that made it
select test.mk_owner('zrm_fm3');
select test.mk_vehicle('ZRMH', 'zrm_fm3', 'managed', 30000, 0, 3000, date '2026-12-01');
select app.issue_upfront_invoice(test.id('vehicle:ZRMH'));
update owner_invoices set status = 'issued' where vehicle_id = test.id('vehicle:ZRMH') and kind = 'upfront';
update owner_invoices set status = 'void' where vehicle_id = test.id('vehicle:ZRMH') and kind = 'upfront';
select test.eq('I a voided upfront invoice takes back the prepaid months nothing used', (select count(*) from vehicle_prepaids where vehicle_id = test.id('vehicle:ZRMH')), 0::bigint);

-- J. REQ-1023 (6540): a separate invoice for each charge, combined into one master invoice with one click. The master holds
-- no money: one payment on it is spread over its invoices, voiding it leaves every invoice standing alone.
select test.mk_owner('zrm_cmb');
select test.mk_owner('zrm_cmb2');
select test.mk_vehicle('ZRMJ', 'zrm_cmb', p_enrolled => date '2026-10-01');
select test.mk_vehicle('ZRMK', 'zrm_cmb', p_enrolled => date '2026-10-01');
select test.mk_vehicle('ZRML', 'zrm_cmb2', p_enrolled => date '2026-10-01');
create function pg_temp.cmb_inv(p_label text, p_vehicle text, p_amount bigint, p_billed date) returns uuid language plpgsql as $$
declare v_id uuid := test.id('oi:' || p_label);
begin
  insert into owner_invoices (id, owner_id, vehicle_id, kind, title, billing_date)
  select v_id, v.owner_id, v.id, 'custom', 'Charge ' || p_label, p_billed from vehicles v where v.id = test.id('vehicle:' || p_vehicle);
  insert into owner_invoice_lines (owner_invoice_id, kind, description, amount_cents, hst_applies, hst_cents) values (v_id, 'custom', 'Charge ' || p_label, p_amount, true, public.calc_hst(p_amount));
  return v_id;
end $$;
select pg_temp.cmb_inv('j1', 'ZRMJ', 10000, date '2026-11-15');
select pg_temp.cmb_inv('j2', 'ZRMK', 20000, date '2026-11-15');
select pg_temp.cmb_inv('j3', 'ZRMJ', 5000, date '2026-12-15');
select pg_temp.cmb_inv('jx', 'ZRML', 7000, date '2026-12-15');
update owner_invoices set status = 'issued' where id in (test.id('oi:j1'), test.id('oi:j2'));
select test.throws('J a staff member who is not an Admin cannot combine',
  format('select app.owner_invoice_combine(%L, %L)', test.id('zrm_cmb2'), jsonb_build_object('owner_id', test.id('owner:zrm_cmb'))), 'Admin');
select test.throws('J invoices of two owners are never combined',
  format('select app.owner_invoice_combine(%L, %L)', test.id('zrm_admin'), jsonb_build_object('ids', jsonb_build_array(test.id('oi:j1'), test.id('oi:jx')))), 'one owner');
create temp table zrm_m as select app.owner_invoice_combine(test.id('zrm_admin'), jsonb_build_object('owner_id', test.id('owner:zrm_cmb'))) v;
select test.eq('J one click combines every open and draft invoice of the owner: 3 lines, the total of the 3 (HST in each)',
  (select (v ->> 'line_count') || '/' || (v ->> 'total_cents') || '/' || (v ->> 'status') from zrm_m), '3/' || (35000 + public.calc_hst(10000) + public.calc_hst(20000) + public.calc_hst(5000)) || '/draft');
select test.eq('J each original is marked as covered by the master; the other owner''s invoice is not',
  (select (string_agg(invoice_number, ',' order by billing_date, invoice_number) = (select string_agg(l ->> 'invoice_number', ',') from zrm_m, jsonb_array_elements(v -> 'lines') l))::text
     || '/' || count(*) from owner_invoices where combined_into_id = (select (v ->> 'id')::uuid from zrm_m)), 'true/3');
select test.eq('J the originals keep their own amounts and status (the master holds no money)',
  (select string_agg(status || ':' || total_cents, ',' order by billing_date, invoice_number) from owner_invoices where owner_id = test.id('owner:zrm_cmb')),
  'issued:' || (10000 + public.calc_hst(10000)) || ',issued:' || (20000 + public.calc_hst(20000)) || ',draft:' || (5000 + public.calc_hst(5000)));
select test.throws('J an invoice already on a master is not combined again',
  format('select app.owner_invoice_combine(%L, %L)', test.id('zrm_admin'), jsonb_build_object('ids', jsonb_build_array(test.id('oi:j1'), test.id('oi:j3')))), 'not already on');
select test.eq('J a draft master is hidden from the owner', public.owner_portal_invoice((select user_id from owners where id = test.id('owner:zrm_cmb')), (select v ->> 'invoice_number' from zrm_m)) is null, true);
select app.owner_invoice_master_issue(test.id('zrm_admin'), jsonb_build_object('id', (select v ->> 'id' from zrm_m)));
select test.eq('J issuing the master issues its draft quietly, with no email to the owner',
  (select status from owner_invoices where id = test.id('oi:j3')) || '/' ||
  (select count(*) from notification_outbox o where o.owner_id = test.id('owner:zrm_cmb') and o.code in ('owner_invoice_issued', 'owner_fee_invoice', 'owner_upfront_invoice')), 'issued/0');
select test.eq('J the owner reads the master like an invoice: kind combined, 3 lines, payable',
  (select (x ->> 'kind') || '/' || jsonb_array_length(x -> 'lines') || '/' || (x ->> 'payable')
     from (select public.owner_portal_invoice((select user_id from owners where id = test.id('owner:zrm_cmb')), (select v ->> 'invoice_number' from zrm_m)) x) q), 'combined/3/true');
select test.eq('J another owner cannot read it', public.owner_portal_invoice((select user_id from owners where id = test.id('owner:zrm_cmb2')), (select v ->> 'invoice_number' from zrm_m)) is null, true);
select test.throws('J a payment over what is owing is refused',
  format('select app.owner_invoice_master_pay(%L, %L)', test.id('zrm_admin'), jsonb_build_object('id', (select v ->> 'id' from zrm_m), 'method', 'e_transfer', 'reference', 'CMBREF1',
    'amount_cents', 999999)), 'more than');
-- part payment: the oldest invoice first
select app.owner_invoice_master_pay(test.id('zrm_admin'), jsonb_build_object('id', (select v ->> 'id' from zrm_m), 'method', 'e_transfer', 'reference', 'CMBREF1',
  'amount_cents', 10000 + public.calc_hst(10000) + 500));
select test.eq('J one part payment settles the oldest invoice and puts the rest on the next, with no receipt email',
  (select string_agg(status || ':' || paid_cents, ',' order by billing_date, invoice_number) from owner_invoices where owner_id = test.id('owner:zrm_cmb')) || '/' ||
  (select count(*) from notification_outbox o where o.owner_id = test.id('owner:zrm_cmb') and o.code = 'owner_payment_recorded'),
  'paid:' || (10000 + public.calc_hst(10000)) || ',issued:500,issued:0/0');
select app.owner_invoice_master_pay(test.id('zrm_admin'), jsonb_build_object('id', (select v ->> 'id' from zrm_m), 'method', 'e_transfer', 'reference', 'CMBREF2'));
select test.eq('J paying the rest settles every invoice and the master reads paid',
  (select count(*) filter (where status = 'paid') || '/' || (app.owner_invoice_master_admin(test.id('zrm_admin'), jsonb_build_object('id', (select v ->> 'id' from zrm_m))) ->> 'status')
     from owner_invoices where owner_id = test.id('owner:zrm_cmb')), '3/paid');
-- void restores the originals
select pg_temp.cmb_inv('j4', 'ZRMJ', 1000, date '2026-12-20');
select pg_temp.cmb_inv('j5', 'ZRMK', 2000, date '2026-12-20');
create temp table zrm_m2 as select app.owner_invoice_combine(test.id('zrm_admin'), jsonb_build_object('owner_id', test.id('owner:zrm_cmb'))) v;
select app.owner_invoice_master_remove(test.id('zrm_admin'), jsonb_build_object('id', (select v ->> 'id' from zrm_m2), 'invoice', test.id('oi:j5')));
select test.eq('J removing a line leaves that invoice standing alone', (select combined_into_id is null from owner_invoices where id = test.id('oi:j5')), true);
select test.throws('J a void needs a reason', format('select app.owner_invoice_master_void(%L, %L)', test.id('zrm_admin'), jsonb_build_object('id', (select v ->> 'id' from zrm_m2))), 'reason');
select app.owner_invoice_master_void(test.id('zrm_admin'), jsonb_build_object('id', (select v ->> 'id' from zrm_m2), 'reason', 'Combined by mistake'));
select test.eq('J voiding the master restores every original, unchanged',
  (select count(*) filter (where combined_into_id is null) || '/' || string_agg(status, ',') from owner_invoices where id in (test.id('oi:j4'), test.id('oi:j5'))), '2/draft,draft');
select test.eq('J 6541 the connector tools are the master actions and show the master by number',
  (select string_agg(app.api_action(t) ->> 'name', ',' order by t) from unnest(array['combine_owner_invoices', 'pay_combined_invoice', 'void_combined_invoice']) t)
    || '/' || (app.api_target('combined_invoice', jsonb_build_object('id', (select v ->> 'invoice_number' from zrm_m2))) ->> 'status'),
  'owner_invoice_combine,owner_invoice_master_pay,owner_invoice_master_void/void');
-- 6541: the owner combines their own open invoices (never a draft) and can split again only what they combined
select pg_temp.cmb_inv('jy', 'ZRML', 3000, date '2026-12-20');
update owner_invoices set status = 'issued' where id = test.id('oi:jy');
select test.throws('J an owner with one open invoice (a draft does not count) cannot combine',
  format('select public.server_owner_invoice_combine(%L, %L)', (select user_id from owners where id = test.id('owner:zrm_cmb2')), '{"action":"combine"}'), '1 open invoice');
update owner_invoices set status = 'issued' where id = test.id('oi:jx');
select test.eq('J the owner home says 2 can be combined', (public.owner_portal_home((select user_id from owners where id = test.id('owner:zrm_cmb2'))) ->> 'combinable'), '2');
create temp table zrm_m3 as select public.server_owner_invoice_combine((select user_id from owners where id = test.id('owner:zrm_cmb2')), '{"action":"combine"}') v;
select test.eq('J the owner''s combine is issued at once with 2 lines, they can split it, and no email',
  (select (v ->> 'status') || '/' || (v ->> 'line_count') from zrm_m3) || '/'
    || (public.owner_portal_invoice((select user_id from owners where id = test.id('owner:zrm_cmb2')), (select v ->> 'invoice_number' from zrm_m3)) ->> 'can_split') || '/'
    || (select count(*) from notification_outbox o where o.owner_id = test.id('owner:zrm_cmb2')), 'issued/2/true/0');
select test.throws('J an owner cannot split a combined invoice Admin made',
  format('select public.server_owner_invoice_combine(%L, %L)', (select user_id from owners where id = test.id('owner:zrm_cmb')), jsonb_build_object('action', 'split', 'id', (select v ->> 'invoice_number' from zrm_m))), 'call us');
select test.throws('J an owner cannot split another owner''s combined invoice',
  format('select public.server_owner_invoice_combine(%L, %L)', (select user_id from owners where id = test.id('owner:zrm_cmb')), jsonb_build_object('action', 'split', 'id', (select v ->> 'invoice_number' from zrm_m3))), 'not found');
select public.server_owner_invoice_combine((select user_id from owners where id = test.id('owner:zrm_cmb2')), jsonb_build_object('action', 'split', 'id', (select v ->> 'invoice_number' from zrm_m3)));
select test.eq('J the owner''s split voids it and both invoices stand alone, still issued',
  (select status from owner_invoice_masters where id = (select (v ->> 'id')::uuid from zrm_m3)) || '/'
    || (select count(*) filter (where combined_into_id is null) || ':' || string_agg(distinct status, ',') from owner_invoices where id in (test.id('oi:jx'), test.id('oi:jy'))), 'void/2:issued');

-- 6482: an upfront invoice typed by hand with custom lines named "First month's Insurance Fee" still funds the prepaid months
select test.mk_owner('zrm_fm4');
select test.mk_vehicle('ZRMI', 'zrm_fm4', 'managed', 30000, 0, 3000, date '2026-11-01');
insert into owner_invoices (owner_id, vehicle_id, kind, billing_date, status)
values (test.id('owner:zrm_fm4'), test.id('vehicle:ZRMI'), 'upfront', date '2026-11-01', 'draft');
insert into owner_invoice_lines (owner_invoice_id, kind, description, amount_cents, hst_applies, hst_cents)
select i.id, 'custom', x.d, 30000, false, 0 from owner_invoices i, (values ('First month''s Insurance Fee'), ('Last month''s Insurance Fee')) x(d)
 where i.vehicle_id = test.id('vehicle:ZRMI') and i.kind = 'upfront';
update owner_invoices set status = 'issued' where vehicle_id = test.id('vehicle:ZRMI') and kind = 'upfront';
select test.eq('I typed custom first and last month lines are saved as the prepaid months',
  (select string_agg(kind || ':' || amount_cents, ' ' order by kind) from vehicle_prepaids where vehicle_id = test.id('vehicle:ZRMI')),
  'first_month_insurance:30000 last_month_insurance:30000');
-- 6484: a car that starts renting with no enrollment date is enrolled from that rental's pickup day, so its Insurance Fee starts
select test.mk_owner('zrm_fm5');
select test.mk_vehicle('ZRMQ', 'zrm_fm5', 'managed', 30000, 0, 3000, date '2026-11-01');
update vehicles set enrollment_date = null where id = test.id('vehicle:ZRMQ');
select test.mk_renter('zrm_r5', false);
select test.mk_booking('ZRM-R5', 'ZRMQ', 'zrm_r5', '2026-11-20 10:00', '2026-11-25 10:00', 'on_rent', 30000);
select test.eq('I a car on its first rental is enrolled from the pickup day', (select enrollment_date from vehicles where id = test.id('vehicle:ZRMQ')), date '2026-11-20');
select test.ok('I and its November Insurance Fee invoice can be made', app.generate_owner_invoice(test.id('vehicle:ZRMQ'), date '2026-11-01') is not null);
-- 6484: insurance billed up front and not collected is an expense on the statement
update owner_invoices set status = 'issued', billing_date = date '2026-11-15' where vehicle_id = test.id('vehicle:ZRMQ') and kind = 'monthly' and period_month = date '2026-11-01';
select app.build_owner_statement(test.id('owner:zrm_fm5'), date '2026-11-01');
select test.ok('I an uncollected Insurance Fee invoice on bank debit is deducted on the statement',
  exists (select 1 from owner_statement_lines l join owner_statements s on s.id = l.owner_statement_id
           join owner_invoices i on i.id = l.owner_invoice_id
          where s.owner_id = test.id('owner:zrm_fm5') and i.vehicle_id = test.id('vehicle:ZRMQ') and i.period_month = date '2026-11-01'
            and l.line_type in ('fees_deducted', 'arrears_moved')));
-- 6613: the owner chooses to take the payout with the invoices subtracted (default) or to pay the invoices first
create temp table zrm_pc as select (select user_id from owners where id = test.id('owner:zrm_fm5')) u,
  (select id from owner_invoices where vehicle_id = test.id('vehicle:ZRMQ') and kind = 'monthly' and period_month = date '2026-11-01') inv,
  (select id from owner_statements where owner_id = test.id('owner:zrm_fm5') and statement_month = date '2026-11-01') st;
create function pg_temp.zrm_ded() returns bigint language sql as $$
  select count(*) from owner_statement_lines l where l.owner_statement_id = (select st from zrm_pc) and l.owner_invoice_id = (select inv from zrm_pc) and l.line_type in ('fees_deducted', 'arrears_moved') $$;
select test.eq('K the default is deduct: the invoice is taken off the payout', (public.owner_portal_home((select u from zrm_pc)) #>> '{payout_choice,choice}') || '/' || (pg_temp.zrm_ded() > 0), 'deduct/true');
select test.throws('K the choice is deduct or pay_first', format('select public.server_owner_payout_choice(%L, %L)', (select u from zrm_pc), 'later'), 'deduct or pay_first');
create temp table zrm_pc_before as select deduct_from_payout_on d, collect_by c from owner_invoices where id = (select inv from zrm_pc);
select public.server_owner_payout_choice((select u from zrm_pc), 'pay_first');
select test.eq('K pay first: the draft is rebuilt at once without the invoice, marked pay_first; the invoice keeps its own dates',
  pg_temp.zrm_ded() || '/' || (select invoice_choice from owner_statements where id = (select st from zrm_pc)) || '/'
    || ((select (deduct_from_payout_on is not distinct from (select d from zrm_pc_before)) and collect_by = (select c from zrm_pc_before) from owner_invoices where id = (select inv from zrm_pc)))::text,
  '0/pay_first/true');
insert into payouts (id, payee_type, owner_id, kind, owner_statement_id, amount_cents, scheduled_for, status)
values (test.id('payout:zrm_pc'), 'owner', test.id('owner:zrm_fm5'), 'owner_statement', (select st from zrm_pc), 100, date '2026-12-10', 'pending_approval');
select test.throws('K the payout waits while the owner''s invoice is open',
  format('select app.payout_approve_in_call(%L, %L, null)', test.id('zrm_admin'), test.id('payout:zrm_pc')), 'Waiting for the owner');
select app.door(test.id('zrm_admin'), 'aal2', 'admin_do', 'owner_payout_choice', jsonb_build_object('owner_id', test.id('owner:zrm_fm5'), 'choice', 'deduct'));
select test.eq('K Admin sets deduct: the invoice is deducted again and the statement no longer waits', pg_temp.zrm_ded() > 0 and (select invoice_choice from owner_statements where id = (select st from zrm_pc)) = 'deduct', true);
select test.throws('K then the payout only needs the Admin call', format('select app.payout_approve_in_call(%L, %L, null)', test.id('zrm_admin'), test.id('payout:zrm_pc')), 'Admin call');
-- 7454: the rest of a partly paid invoice comes off the payout once the owner (or an Admin for them) picked deduct
create temp table zrm_pp as select (select inv from zrm_pc) inv, (select total_cents from owner_invoices where id = (select inv from zrm_pc)) total;
update owner_invoices set status = 'issued', paid_cents = 10000, collect_by = 'bank_debit' where id = (select inv from zrm_pp);
update owners set payout_invoice_choice_at = null where id = test.id('owner:zrm_fm5');
select test.eq('K partly paid, nobody picked: left open as before', app.owner_uncollected_to_payout(test.id('owner:zrm_fm5'), date '2026-12-10'), 0);
update owners set payout_invoice_choice_at = now() where id = test.id('owner:zrm_fm5');
select test.eq('K partly paid, deduct picked: moved to the payout', app.owner_uncollected_to_payout(test.id('owner:zrm_fm5'), date '2026-12-10'), 1);
select app.build_owner_statement(test.id('owner:zrm_fm5'), date '2026-11-01');
select test.eq('K the statement takes the balance, not the total',
  (select sum(l.fee_cents) from owner_statement_lines l where l.owner_statement_id = (select st from zrm_pc) and l.owner_invoice_id = (select inv from zrm_pp)),
  (select total - 10000 from zrm_pp));
select test.eq('K the connector tool is the door action', app.api_action('set_owner_payout_choice') ->> 'name', 'owner_payout_choice');

-- 7455: the owner's own request is in its bookings while it waits; a renter's request is not
select test.mk_renter('zrm_fm5_as_renter', false);
update renters set user_id = (select u from zrm_pc), is_owner_account = true where id = test.id('renter:zrm_fm5_as_renter');
select test.mk_booking('ZRM-RQ1', 'ZRMQ', 'zrm_fm5_as_renter', '2027-03-01 10:00', '2027-03-03 10:00', 'requested', null, 'owner');
select test.mk_booking('ZRM-RQ2', 'ZRMQ', 'zrm_r5', '2027-03-05 10:00', '2027-03-07 10:00', 'requested', 30000);
select test.eq('K the owner sees its own request, not a renter''s',
  (select string_agg(x ->> 'booking_number', ',') from jsonb_array_elements(public.owner_portal_bookings((select u from zrm_pc), '2027-03-01', '2027-03-08')) x), 'ZRM-RQ1');
-- ================================================================ K. per-car monthly earnings (REQ-974, 7530)
-- Every dollar of a car's month ties to a booking or a cost record; insurance replacements are company income, never the owner's;
-- a regular owner never sees the protection plan or what the renter was charged; only Admin or Finance read the company view.
select test.mk_user('zce_cs', 'va', 'cs');
select test.mk_owner('zce_o');
select test.mk_owner('zce_sh', p_shareholder => true);
select test.mk_vehicle('ZCEA', 'zce_o', p_enrolled => date '2026-09-01');
select test.mk_vehicle('ZCEB', 'zce_sh', p_enrolled => date '2026-09-01', p_shareholder => true);
select test.mk_booking('ZCE-OCT', 'ZCEA', 'zrm_r', '2026-10-18 10:00', '2026-10-20 10:00', 'returned', 20000);
select test.mk_booking('ZCE-1', 'ZCEA', 'zrm_r', '2026-11-02 10:00', '2026-11-05 10:00', 'returned', 30000);
select test.mk_line('ZCE-1', 'coverage_sold', 5000);
select test.mk_line('ZCE-1', 'delivery', 4000);
select test.mk_booking('ZCE-INS', 'ZCEA', 'zrm_r', '2026-11-10 10:00', '2026-11-12 10:00', 'returned', 20000);
insert into insurers (id, name) values (test.id('insurer:zce'), 'ZCE Insurer');
update bookings set bill_to = 'insurer', insurer_id = test.id('insurer:zce'), blocks_calendar = false,
       blocks_calendar_changed_by = test.id('zrm_admin'), blocks_calendar_reason = 'Insurer rental, dates not final' where id = test.id('booking:ZCE-INS');
select test.mk_booking('ZCE-SH', 'ZCEB', 'zrm_r', '2026-11-03 10:00', '2026-11-04 10:00', 'returned', 15000);
select test.mk_line('ZCE-SH', 'coverage_sold', 2500);
update bookings set owner_id = v.owner_id from vehicles v where v.id = bookings.vehicle_id and bookings.booking_number like 'ZCE-%';
select app.compute_booking_split(id) from bookings where booking_number like 'ZCE-%';
insert into company_expenses (expense_on, category, description, amount_cents, vehicle_id) values (date '2026-11-15', 'maint_oil', 'ZCE oil change', 7000, test.id('vehicle:ZCEA'));
insert into vehicle_repair_costs (vehicle_id, spent_on, vendor_name, description, amount_cents, paid_by) values
  (test.id('vehicle:ZCEA'), date '2026-11-16', 'ZCE Garage', 'Bumper', 3000, 'company'),
  (test.id('vehicle:ZCEA'), date '2026-11-16', 'ZCE Garage', 'Owner paid this one', 9900, 'owner');
create temp table zce_car as select app.car_earnings_read(test.id('zrm_admin'), jsonb_build_object('vehicle', test.id('vehicle:ZCEA'), 'month', '2026-11')) v;
create temp table zce_l as select (l ->> 'kind') k, l ->> 'line' line, (l ->> 'cents')::bigint c, l ->> 'booking_number' bn, l ->> 'source' src, l ->> 'source_id' sid
  from zce_car, jsonb_array_elements(v -> 'lines') l;
select test.throws('K only an Admin or Finance reads car earnings',
  format('select app.car_earnings_read(%L, %L)', test.id('zce_cs'), jsonb_build_object('month', '2026-11')), 'Admin or Finance');
select test.eq('K money in by line: rental, protection plan, delivery and the insurer rental as insurance replacement income',
  (select string_agg(line || ':' || c, ' ' order by line) from (select line, sum(c) c from zce_l where k = 'in' group by line) x),
  'delivery:4000 insurance_replacement:20000 protection:5000 rental:30000');
select test.eq('K money out: the owner''s share of ZCE-1 (the split), the expense, the repair CarmaCars paid (not the owner''s)',
  (select string_agg(line || ':' || c, ' ' order by line) from (select line, sum(c) c from zce_l where k = 'out' group by line) x),
  'expenses:7000 owner_share:' || (select owner_payout_cents from booking_splits where booking_id = test.id('booking:ZCE-1')) || ' repairs:3000');
select test.eq('K the insurer rental pays the owner nothing',
  (select coalesce(sum(c), 0) from zce_l where line = 'owner_share' and bn = 'ZCE-INS'), 0::numeric);
select test.eq('K every line ties to a booking or a record', (select count(*) from zce_l where coalesce(bn, sid) is null), 0::bigint);
select test.eq('K the running total since the car was added includes October',
  (select (s ->> 'cents')::bigint from zce_car, jsonb_array_elements(v -> 'since') s where s ->> 'line' = 'rental'), 50000::bigint);
select test.eq('K every car of the month: ZCEA money in and kept (in less out)',
  (select (c ->> 'in_cents') || '/' || (c ->> 'kept_cents') from jsonb_array_elements(app.car_earnings_read(test.id('zrm_admin'), jsonb_build_object('month', '2026-11')) -> 'cars') c
    where c ->> 'vehicle_id' = test.id('vehicle:ZCEA')::text),
  '59000/' || (59000 - 10000 - (select owner_payout_cents from booking_splits where booking_id = test.id('booking:ZCE-1'))));
-- a refund comes off money in, before HST, once; a rental not ended with no split yet is a memo; tax and cash the owner kept are not income
select test.mk_booking('ZCE-REF', 'ZCEA', 'zrm_r', '2026-12-02 10:00', '2026-12-04 10:00', 'cancelled', 10000);
insert into refunds (booking_id, reason, amount_cents, status, approved_by, approved_at, paid_at)
values (test.id('booking:ZCE-REF'), 'cancellation', 11300, 'paid', test.id('zrm_admin'), now(), now());
select test.mk_booking('ZCE-OUT', 'ZCEA', 'zrm_r', '2026-12-10 10:00', '2026-12-12 10:00', 'confirmed', 20000);
delete from booking_splits where booking_id = test.id('booking:ZCE-OUT');
insert into owner_deductions (owner_id, vehicle_id, kind, description, amount_cents, hst_cents, incurred_on, booking_id) values
  (test.id('owner:zce_o'), test.id('vehicle:ZCEA'), 'plate_renewal', 'ZCE plate', 11300, 1300, date '2026-12-05', null),
  (test.id('owner:zce_o'), test.id('vehicle:ZCEA'), 'owner_kept_cash', 'ZCE cash', 50000, 0, date '2026-12-05', test.id('booking:ZCE-1'));
select test.eq('K December: the refund cancels the rental, the plate is before HST, the rental not ended waits as a memo, the cash the owner kept is not counted again',
  (select string_agg(line || ':' || c, ' ' order by line) from (select line, sum(cents) c from app.car_money_lines(date '2026-12-01', date '2026-12-31', test.id('vehicle:ZCEA'))
     where kind = 'in' or line in ('not_ended', 'owing') group by line) x), 'not_ended:20000 owner_charges:10000 refunded:-10000 rental:10000');
-- a second payment returned: the first still covers the rental, so nothing comes off
update refunds set reason = 'duplicate' where booking_id = test.id('booking:ZCE-REF');
insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, processed_at)
select id, renter_id, 'booking_total', 'charge', 'card', 11300, 'succeeded', now() from bookings where booking_number = 'ZCE-REF';
select test.eq('K a duplicate payment returned takes nothing off the rental',
  (select coalesce(sum(cents), 0) from app.car_money_lines(date '2026-12-01', date '2026-12-31', test.id('vehicle:ZCEA')) where line = 'refunded'), 0::numeric);
-- the owner's own view
create temp table zce_o as select public.owner_portal_car_earnings((select user_id from owners where id = test.id('owner:zce_o')), date '2026-11-01') v;
select test.eq('K a regular owner: ZCE-1 only (no insurer rental), only the groups of their revenue (no protection plan, no delivery), no charged amount, their share',
  (select string_agg(b ->> 'booking_number', ',') || '/' || bool_or(v::text ~ '(protection|coverage|delivery|charged_cents|paid_cents)')::text || '/' || max(c -> 'month' ->> 'owner_payout_cents')
     from zce_o, jsonb_array_elements(v -> 'cars') c, jsonb_array_elements(c -> 'bookings') b where c ->> 'vehicle_id' = test.id('vehicle:ZCEA')::text),
  'ZCE-1/false/' || (select owner_payout_cents from booking_splits where booking_id = test.id('booking:ZCE-1')));
select test.eq('K a shareholder owner sees the protection plan and what the renter was charged',
  (select (b -> 'groups' ->> 'protection') || '/' || (b ->> 'charged_cents')
     from jsonb_array_elements(public.owner_portal_car_earnings((select user_id from owners where id = test.id('owner:zce_sh')), date '2026-11-01') -> 'cars') c,
          jsonb_array_elements(c -> 'bookings') b where b ->> 'booking_number' = 'ZCE-SH'), '2500/17500');
select test.throws('K an owner cannot read another owner''s car',
  format('select app.owner_car_earnings(%L, %L, %L)', (select user_id from owners where id = test.id('owner:zce_o')), date '2026-11-01', test.id('vehicle:ZCEB')), 'Car not found');
-- the owner Dec 11: an insurer rental marked to show on the owner's statement shows in the owner's earnings too (same flag)
update bookings set owner_visibility = 'shown', blocks_calendar = true, blocks_calendar_changed_by = test.id('zrm_admin'),
       blocks_calendar_reason = 'Shown to the owner' where id = test.id('booking:ZCE-INS');
select app.compute_booking_split(test.id('booking:ZCE-INS'));
select test.eq('K an insurer rental shown to the owner is in the owner''s earnings, and a rental with an owner share for CarmaCars',
  (select string_agg(b ->> 'booking_number', ',' order by b ->> 'booking_number')
     from jsonb_array_elements(public.owner_portal_car_earnings((select user_id from owners where id = test.id('owner:zce_o')), date '2026-11-01') -> 'cars') c,
          jsonb_array_elements(c -> 'bookings') b)
  || '/' || (select string_agg(distinct l ->> 'line', ',' order by l ->> 'line')
     from jsonb_array_elements(app.car_earnings_read(test.id('zrm_admin'), jsonb_build_object('vehicle', test.id('vehicle:ZCEA'), 'month', '2026-11')) -> 'lines') l
     where l ->> 'booking_number' = 'ZCE-INS' and l ->> 'kind' <> 'memo'),
  'ZCE-1,ZCE-INS/owner_share,rental');

-- ================================================================ G. REQ-928 (6610): a card saved on Airwallex, charged by an Admin from the To do, once
select test.mk_owner('zrm_awx');
select test.mk_vehicle('ZRMW', 'zrm_awx', p_enrolled => date '2026-01-01');
select test.mk_booking('ZRM-W', 'ZRMW', 'zrm_r', '2026-11-12 10:00', '2026-11-13 10:00', 'returned', null, 'owner');
select test.mk_booking('ZRM-W2', 'ZRMW', 'zrm_r', '2026-11-14 10:00', '2026-11-15 10:00', 'returned', null, 'owner');
update bookings set owner_id = test.id('owner:zrm_awx') where booking_number in ('ZRM-W', 'ZRM-W2');
update program_settings set fee_evidence_gate = false where id = (app.settings()).id;  -- the evidence gate has its own tests (E)
select test.throws('G a card the owner did not confirm is not saved',
  format('select public.server_owner_card_save(%L, %L)', test.id('zrm_awx'), '{"status":"failed","consent_id":"cst_zrm_w0","customer_id":"cus_zrm_w"}'), '%not confirmed%');
select public.server_owner_card_save(test.id('zrm_awx'), '{"status":"succeeded","consent_id":"cst_zrm_w0","customer_id":"cus_zrm_w","brand":"visa","last4":"1111","intent_id":"int_zrm_w0"}');
select public.server_owner_card_save(test.id('zrm_awx'), '{"status":"succeeded","consent_id":"cst_zrm_w","customer_id":"cus_zrm_w","brand":"visa","last4":"4242","intent_id":"int_zrm_w"}');
select test.eq('G one card on file: the newest, on Airwallex; the earlier one revoked',
  (app.owner_card(test.id('owner:zrm_awx')) ->> 'consent_id') || ' ' || (select count(*) filter (where status = 'active') || '/' || count(*) from owner_payment_methods where owner_id = test.id('owner:zrm_awx') and kind = 'card'),
  'cst_zrm_w 1/2');
select test.eq('G a card of the closed Stripe account is never the card on file', app.owner_card(test.id('owner:zrm_card')), null::jsonb);
select pg_temp.rw_line('ZRM-W', 'fuel', 5000);
select test.eq('G an owner-use invoice goes to the card on file', app.owner_use_bill(test.id('booking:ZRM-W'), null, timestamptz '2035-06-10 15:00+00') ->> 'collect', 'card');
select test.eq('G nothing is charged by itself: one Admin To do, no attempt yet',
  (select count(*) from tasks where task_type = 'owner_card_charge' and related_id = (pg_temp.rw_inv('ZRM-W')).id and status = 'open') || ' '
  || (select count(*) from owner_debit_attempts where owner_invoice_id = (pg_temp.rw_inv('ZRM-W')).id), '1 0');
select test.throws('G only an Admin charges the card',
  format('select app.owner_card_charge_begin(%L, %L)', test.id('zrm_awx'), jsonb_build_object('invoice', (pg_temp.rw_inv('ZRM-W')).invoice_number)), '%Only an Admin%');
create temp table zrm_b1 as select app.owner_card_charge_begin(test.id('zrm_admin'), jsonb_build_object('invoice', (pg_temp.rw_inv('ZRM-W')).invoice_number)) as b;
select test.eq('G begin hands the web the consent, the customer and the balance',
  (select (b ->> 'consent_id') || ' ' || (b ->> 'customer_id') || ' ' || ((b ->> 'amount_cents')::bigint = (pg_temp.rw_inv('ZRM-W')).balance_cents) from zrm_b1), 'cst_zrm_w cus_zrm_w true');
select test.eq('G a second press is the same attempt and key, never a second charge',
  (select (x ->> 'attempt_id') = (b ->> 'attempt_id') and (x ->> 'idempotency_key') = (b ->> 'idempotency_key') and (x ->> 'repeat')::boolean
     from zrm_b1, app.owner_card_charge_begin(test.id('zrm_admin'), jsonb_build_object('invoice', (pg_temp.rw_inv('ZRM-W')).invoice_number)) x), true);
select app.owner_card_charge_finish(jsonb_build_object('attempt_id', b ->> 'attempt_id', 'status', 'succeeded', 'intent_id', 'int_zrm_c1', 'amount_cents', b ->> 'amount_cents', 'brand', 'visa', 'last4', '4242')) from zrm_b1;
select test.eq('G charged: the invoice is paid, the attempt succeeded, the To do done',
  (select i.status || ' ' || a.status || ' ' || (select t.status from tasks t where t.task_type = 'owner_card_charge' and t.related_id = i.id)
     from pg_temp.rw_inv('ZRM-W') i join owner_debit_attempts a on a.owner_invoice_id = i.id), 'paid succeeded done');
select test.eq('G the webhook after the tap records nothing twice',
  (select (app.owner_card_charge_finish(jsonb_build_object('attempt_id', b ->> 'attempt_id', 'status', 'succeeded', 'intent_id', 'int_zrm_c1')) ->> 'repeat') || ' '
          || (select count(*) from payments where owner_invoice_id = (pg_temp.rw_inv('ZRM-W')).id) from zrm_b1), 'true 1');
select test.throws('G a paid invoice has nothing to charge',
  format('select app.owner_card_charge_begin(%L, %L)', test.id('zrm_admin'), jsonb_build_object('invoice', (pg_temp.rw_inv('ZRM-W')).invoice_number)), '%nothing to charge%');
select pg_temp.rw_line('ZRM-W2', 'cleaning', 7500);
select app.owner_use_bill(test.id('booking:ZRM-W2'), null, timestamptz '2035-06-11 15:00+00');
select app.owner_card_charge_finish(jsonb_build_object('attempt_id', x ->> 'attempt_id', 'status', 'failed', 'intent_id', 'int_zrm_c2', 'error', 'Your card was declined.'))
  from app.owner_card_charge_begin(test.id('zrm_admin'), jsonb_build_object('invoice', (pg_temp.rw_inv('ZRM-W2')).invoice_number)) x;
select test.eq('G declined: the owner pays from the link, the To do closes, nothing is recorded as paid',
  (select i.owner_use_state || ' ' || i.status || ' ' || (select t.status from tasks t where t.task_type = 'owner_card_charge' and t.related_id = i.id)
          || ' ' || (select count(*) from payments p where p.owner_invoice_id = i.id and p.status = 'succeeded') from pg_temp.rw_inv('ZRM-W2') i), 'pay_now issued cancelled 0');
select app.owner_card_charge_finish(jsonb_build_object('attempt_id', a.id, 'status', 'succeeded', 'intent_id', 'int_zrm_c2', 'brand', 'visa', 'last4', '4242'))
  from owner_debit_attempts a where a.owner_invoice_id = (pg_temp.rw_inv('ZRM-W2')).id;
select test.eq('G a success of the same payment after a decline (two presses, the webhook) is recorded, never lost',
  (select i.status || ' ' || (select t.status from tasks t where t.task_type = 'owner_card_charge' and t.related_id = i.id) from pg_temp.rw_inv('ZRM-W2') i), 'paid done');
update program_settings set card_payments = false where id = (app.settings()).id;
select test.throws('G cards off (the Airwallex switch): nothing is charged',
  format('select app.owner_card_charge_begin(%L, %L)', test.id('zrm_admin'), jsonb_build_object('invoice', (pg_temp.rw_inv('ZRM-W2')).invoice_number)), '%Card payments are off%');
update program_settings set card_payments = true where id = (app.settings()).id;
update program_settings set fee_evidence_gate = true where id = (app.settings()).id;


-- ================================================================ L. every statement is complete by itself (REQ-1054, 6605)
-- a car rented before its approval gets its fee terms from its schedule, so its Insurance Fee is billed
select test.mk_owner('zrl_a');
select test.mk_vehicle('ZRLA', 'zrl_a', 'managed', 30000, 0, 3000, date '2026-11-01');
delete from vehicle_fee_history where vehicle_id = test.id('vehicle:ZRLA');
update vehicles set enrollment_date = null where id = test.id('vehicle:ZRLA');
select test.mk_renter('zrl_r', false);
select test.mk_booking('ZRL-A', 'ZRLA', 'zrl_r', '2026-11-20 10:00', '2026-11-25 10:00', 'on_rent', 30000);
select test.eq('L a car with no fee terms gets them from its schedule on its first rental',
  (select insurance_fee_cents || '/' || effective_from from vehicle_fee_history where vehicle_id = test.id('vehicle:ZRLA')), '30000/2026-11-20');
select test.ok('L and its Insurance Fee invoice is made', app.generate_owner_invoice(test.id('vehicle:ZRLA'), date '2026-12-01') is not null);

-- an owner with no rentals: the unpaid Insurance Fee is on the statement as still owed
select test.mk_owner('zrl_b');
select test.mk_vehicle('ZRLB', 'zrl_b', 'managed', 30000, 0, 3000, date '2026-09-01');
select app.generate_owner_invoice(test.id('vehicle:ZRLB'), date '2026-11-01');
update owner_invoices set status = 'issued', billing_date = date '2026-11-15' where vehicle_id = test.id('vehicle:ZRLB') and period_month = date '2026-11-01';
create temp table zrl_b_st as select app.build_owner_statement(test.id('owner:zrl_b'), date '2026-11-01') as id;
select test.eq('L no revenue: the unpaid invoice shows as still owed, nothing is paid out',
  (select payout_cents || '/' || invoices_owing_cents from owner_statements where id = (select id from zrl_b_st)),
  '0/' || (select balance_cents from owner_invoices where vehicle_id = test.id('vehicle:ZRLB') and period_month = date '2026-11-01'));
select test.eq('L one still-owed line names the invoice',
  (select count(*)::int from owner_statement_lines l join owner_invoices i on i.id = l.owner_invoice_id
    where l.owner_statement_id = (select id from zrl_b_st) and l.line_type = 'invoice_owing' and l.amount_cents = 0 and l.fee_cents = i.balance_cents), 1);

-- an unpaid payout brought forward pays the unpaid insurance first
select test.mk_user('zrl_admin', 'admin');
select test.mk_owner('zrl_c');
select test.mk_vehicle('ZRLC', 'zrl_c', 'managed', 30000, 0, 3000, date '2026-09-01');
select test.mk_booking('ZRL-C', 'ZRLC', 'zrl_r', '2026-10-12 10:00', '2026-10-15 10:00', 'returned', 30000);
update bookings set owner_id = test.id('owner:zrl_c') where id = test.id('booking:ZRL-C') and owner_id is null;
select app.approve_owner_statement(app.build_owner_statement(test.id('owner:zrl_c'), date '2026-10-01'), test.id('zrl_admin'));
select app.generate_owner_invoice(test.id('vehicle:ZRLC'), date '2026-11-01');
update owner_invoices set status = 'issued', billing_date = date '2026-11-15' where vehicle_id = test.id('vehicle:ZRLC') and period_month = date '2026-11-01';
create temp table zrl_c_st as select app.build_owner_statement(test.id('owner:zrl_c'), date '2026-11-01') as id;
create temp table zrl_c_k as select
  (select payout_cents from owner_statements where owner_id = test.id('owner:zrl_c') and statement_month = date '2026-10-01') as bf,
  (select balance_cents from owner_invoices where vehicle_id = test.id('vehicle:ZRLC') and period_month = date '2026-11-01') as owed;
select test.ok('L the October payout is brought forward', exists (select 1 from owner_statement_lines where owner_statement_id = (select id from zrl_c_st) and line_type = 'balance_brought_forward'));
select test.eq('L the brought forward payout pays the unpaid invoice first; the rest is still owed',
  (select payout_cents || '/' || invoices_owing_cents from owner_statements where id = (select id from zrl_c_st)),
  (select greatest(bf - owed, 0) || '/' || greatest(owed - bf, 0) from zrl_c_k));
select app.approve_owner_statement((select id from zrl_c_st), test.id('zrl_admin'));
select test.eq('L approving deducts what was taken from the invoice',
  (select deducted_cents from owner_invoices where vehicle_id = test.id('vehicle:ZRLC') and period_month = date '2026-11-01'), (select least(bf, owed) from zrl_c_k));

-- drafts refresh on their own: a change shows at the next run, and a run with nothing new writes nothing
update owner_invoices set status = 'void', voided_at = now(), void_reason = 'test' where vehicle_id = test.id('vehicle:ZRLB') and period_month = date '2026-11-01';
select app.job_statements_refresh();
select test.eq('L the refresh rebuilt the draft: the voided invoice is no longer owed',
  (select invoices_owing_cents from owner_statements where id = (select id from zrl_b_st)), 0::bigint);
select app.job_statements_refresh();   -- a statement built in a run can change another draft once more; then it is settled
create temp table zrl_audit as select count(*) as n from audit_log;
select test.eq('L a refresh with nothing new changes no statement', (app.job_statements_refresh() ->> 'changed')::int, 0);
select test.eq('L and writes no audit rows', (select count(*) from audit_log), (select n from zrl_audit));

-- ================================================================ M. statements and owner payouts need no hand step (REQ-1061, 6626)
select test.mk_owner('zrm_o');
update owners set payout_invoice_choice_at = now() where id = test.id('owner:zrm_o');  -- 6690: every owner picks first
update owners set address_line1 = '1 Test St', city = 'Toronto', province = 'ON', postal_code = 'M1M 1M1' where id = test.id('owner:zrm_o');
insert into owner_private_details (owner_id, licence_number, date_of_birth) values (test.id('owner:zrm_o'), 'T1234-56789-01234', date '1990-01-01');
select test.mk_vehicle('ZRMO', 'zrm_o', 'managed', 30000, 0, 3000, date '2026-09-01');
select test.mk_booking('ZRM-O', 'ZRMO', 'zrl_r', '2026-10-12 10:00', '2026-10-15 10:00', 'returned', 40000);
update bookings set owner_id = test.id('owner:zrm_o') where id = test.id('booking:ZRM-O') and owner_id is null;
select test.eq('M without a verified bank account the owner still has to give one', app.owner_payout_blockers(test.id('owner:zrm_o')), array['bank']);
create temp table zrm_st as select app.build_owner_statement(test.id('owner:zrm_o'), date '2026-10-01') as id;
select test.eq('M a clean statement has no problems', jsonb_array_length(app.owner_statement_problems((select id from zrm_st))), 0);
select app.job_statements_finalize((date '2026-11-11' + time '10:00') at time zone 'America/Toronto');
select test.eq('M on its payout date a clean statement approves itself', (select status from owner_statements where id = (select id from zrm_st)), 'approved');
select test.eq('M its payout waits while the owner has no bank account',
  (select count(*)::int from payouts where owner_statement_id = (select id from zrm_st) and call_approved_at is not null), 0);
-- 6690: that "add your bank details" email carries every value its template needs (payee_name failed live Dec 12)
select test.eq('M the bank-details email has every template value',
  (select count(*)::text || '/' || coalesce((select string_agg(v ->> 'name', ',') from notification_outbox o2
     join notification_catalogue c on c.code = o2.code, jsonb_array_elements(c.variables) v
    where o2.code = 'owner_payout_bank_needed' and o2.to_address = 'zrm_o@example.test'
      and not coalesce((v ->> 'global')::boolean, false) and not o2.payload ? (v ->> 'name')), '')
     from notification_outbox o where o.code = 'owner_payout_bank_needed' and o.to_address = 'zrm_o@example.test'), '1/');
insert into owner_payout_accounts (owner_id, method, account_holder, institution_no, transit_no, account_no, account_last4, verified_at)
values (test.id('owner:zrm_o'), 'bank_transfer', 'Zrm O', '001', '00011', '7654321', '4321', (date '2026-11-11' + time '10:00') at time zone 'America/Toronto');
select app.job_statements_finalize((date '2026-11-11' + time '10:10') at time zone 'America/Toronto');
select test.eq('M once the owner is ready the payout is released to be sent, once',
  (select count(*)::int from payouts where owner_statement_id = (select id from zrm_st) and status = 'approved' and call_approved_at is not null), 1);

-- a statement with a problem is held and the Admins get a To do
select test.mk_booking('ZRM6-2', 'ZRMO', 'zrl_r', '2026-11-28 10:00', '2026-11-30 10:00', 'returned', 20000);
update bookings set owner_id = test.id('owner:zrm_o') where id = test.id('booking:ZRM6-2') and owner_id is null;
create temp table zrm_st2 as select app.build_owner_statement(test.id('owner:zrm_o'), date '2026-11-01') as id;
delete from owner_statement_lines where owner_statement_id = (select id from zrm_st2) and booking_id = test.id('booking:ZRM6-2');
select test.ok('M a rental left off the statement is a problem',
  app.owner_statement_problems((select id from zrm_st2)) @> '[{"code": "missing_rental"}]');
select app.job_statements_finalize((date '2026-12-11' + time '10:00') at time zone 'America/Toronto');
select test.eq('M a statement with a problem stays a draft', (select status from owner_statements where id = (select id from zrm_st2)), 'draft');
select test.ok('M and the Admins get a To do', exists (select 1 from tasks where dedupe_key = 'owner_statement_problem:' || (select id from zrm_st2)));
-- 6750 (owner Dec 13: "These shouldn't be manual taps for any owner, ever."): a car whose terms are not in force yet (no
-- signed Vehicle Schedule, no fee terms) never holds the statement
select test.mk_vehicle('ZRPD', 'zrm_o', 'managed', 28400, 0, 3000, date '2026-11-01');
delete from vehicle_fee_history where vehicle_id = test.id('vehicle:ZRPD');
update vehicle_schedules set signed_at = null where vehicle_id = test.id('vehicle:ZRPD');
select test.ok('M a car with its Schedule A not signed yet does not hold the statement',
  not (app.owner_statement_problems((select id from zrm_st2)) @> '[{"code": "no_fee_terms"}]'));
update vehicle_schedules set signed_at = now() where vehicle_id = test.id('vehicle:ZRPD');
select test.ok('M a car with a signed Schedule A and no fee terms still holds it',
  app.owner_statement_problems((select id from zrm_st2)) @> '[{"code": "no_fee_terms"}]');
delete from vehicle_schedules where vehicle_id = test.id('vehicle:ZRPD');
delete from rate_cards where vehicle_id = test.id('vehicle:ZRPD');
delete from vehicles where id = test.id('vehicle:ZRPD');
-- M an owner with an open invoice gets no payout until they pick the invoice option (owner Dec 12 10:22 UTC)
select test.mk_owner('zrm_ch');
select test.mk_vehicle('ZRCH', 'zrm_ch', 'managed', 30000, 0, 3000, date '2026-11-01');
insert into owner_invoices (owner_id, vehicle_id, kind, billing_date, status)
values (test.id('owner:zrm_ch'), test.id('vehicle:ZRCH'), 'upfront', date '2026-11-01', 'draft');
insert into owner_invoice_lines (owner_invoice_id, kind, description, amount_cents, hst_applies, hst_cents)
select i.id, 'custom', 'Plate fee', 6690, false, 0 from owner_invoices i where i.vehicle_id = test.id('vehicle:ZRCH');
update owner_invoices set status = 'issued' where vehicle_id = test.id('vehicle:ZRCH');
select test.ok('M an open invoice and no option picked holds the payout', 'invoice_choice' = any (app.owner_payout_blockers(test.id('owner:zrm_ch'))));
select app.owner_payout_notice('owner_payout_choice_needed', test.id('owner:zrm_ch'), 'owner_statement', test.id('zrm_ch_st'));
select app.owner_payout_notice('owner_payout_choice_needed', test.id('owner:zrm_ch'), 'owner_statement', test.id('zrm_ch_st'));
select app.owner_payout_notice('owner_payout_waiting_invoices', test.id('owner:zrm_ch'), 'payout', test.id('zrm_ch_po'), jsonb_build_object('invoice_numbers', 'INV-1'));
select test.eq('M a pay-first owner is told once which invoices the payout waits for',
  (select count(*)::text || '/' || max(payload ->> 'invoice_numbers') from notification_outbox where code = 'owner_payout_waiting_invoices' and entity_id = test.id('zrm_ch_po')), '1/INV-1');
select test.eq('M the owner is asked once, by email, to pick an option (no amount in it)',
  (select count(*)::text || '/' || bool_and(not (payload ? 'payout_amount'))::text from notification_outbox where code = 'owner_payout_choice_needed' and entity_id = test.id('zrm_ch_st')), '1/true');
select app.owner_payout_choice_set(app.system_admin(), test.id('owner:zrm_ch'), 'deduct');
select test.ok('M pressing the option already shown records the choice', not ('invoice_choice' = any (app.owner_payout_blockers(test.id('owner:zrm_ch')))));
-- M 6690: every owner picks first, open invoices or not; the Admin mirror names each owner of a per-owner notice
select test.mk_owner('zrm_nc');
select test.ok('M no open invoices and no option picked still holds the payout', 'invoice_choice' = any (app.owner_payout_blockers(test.id('owner:zrm_nc'))));
-- 6740: the portal lists each step the payout waits for, the agreement step one row per document, each with a link
select test.ok('M payout_waiting_on lists the invoice option with its link',
  exists (select 1 from jsonb_array_elements(app.owner_payout_waiting_on(test.id('owner:zrm_nc'))) x
           where x ->> 'code' = 'invoice_choice' and x ->> 'href' = '/owner/money?tab=invoices'));
select test.ok('M payout_waiting_on has a row for every blocker',
  (select count(distinct x ->> 'code') from jsonb_array_elements(app.owner_payout_waiting_on(test.id('owner:zrm_nc'))) x)
  = cardinality(app.owner_payout_blockers(test.id('owner:zrm_nc'))));
insert into notification_outbox (code, category, priority, audience, to_address, to_name, entity, entity_id, payload, dedupe_key) values
  ('owner_statement_ready', 'transactional', 1, 'owner', 'zm1@zrm-owner-6690.ca', 'Zm One', 'owner_statement', gen_random_uuid(), '{"statement_month": "November"}', 'zrm6608:1'),
  ('owner_statement_ready', 'transactional', 1, 'owner', 'zm2@zrm-owner-6690.ca', 'Zm Two', 'owner_statement', gen_random_uuid(), '{"statement_month": "November"}', 'zrm6608:2');
select test.eq('M each owner''s own statement email is mirrored with their name, never "All owners"',
  (select string_agg(e.payload ->> 'alert_title', ' | ' order by e.payload ->> 'alert_title') from app_events e
    where e.payload ->> 'alert_title' like 'Sent to %: Your November statement is ready' and e.created_at >= now() - interval '1 minute'
      and (e.payload ->> 'alert_title' like '%Zm %' or e.payload ->> 'alert_title' like '%All owners%')),
  'Sent to Zm One: Your November statement is ready | Sent to Zm Two: Your November statement is ready');
-- M the self-check names a lease payment owed with no statement of the month
set session_replication_role = replica;
insert into vehicle_owner_arrangements (id, vehicle_id, owner_id, kind, monthly_cents, starts_on)
values (test.id('zrm_arr'), test.id('vehicle:ZRCH'), test.id('owner:zrm_ch'), 'flat_monthly', 58000, date '2026-12-01');
insert into owner_credits (owner_id, vehicle_id, kind, description, amount_cents, incurred_on, status, flat_arrangement_id, flat_month)
values (test.id('owner:zrm_ch'), test.id('vehicle:ZRCH'), 'flat_monthly', 'Lease payment, December 2026', 58000, date '2026-12-01', 'open', test.id('zrm_arr'), date '2026-12-01');
set session_replication_role = default;
select app.job_statements_selfcheck((date '2027-01-08' + time '10:00') at time zone 'America/Toronto');
select test.ok('M the self-check lists a lease payment with no statement',
  exists (select 1 from tasks where dedupe_key = 'owner_statement_selfcheck:2026-12' and detail like '%lease or flat monthly payment is owed%'));
-- N an extension entered as an Other charge is rental: the owner gets their share (REQ-1135, 6746)
insert into booking_line_items (booking_id, charge_type, description, quantity, unit_amount_cents, amount_cents, hst_applies, hst_cents, revenue_class, charged_to_renter, stage)
values (test.id('booking:ZRM-N4'), 'custom_fee', 'Rate adjustment: $925 per 14 days', 1, 18484, 18484, true, 2403, 'company_only', true, 'booking'),
       (test.id('booking:ZRM-N4'), 'custom_fee', 'Winter tire fee', 1, 57000, 57000, true, 7410, 'company_only', true, 'booking');
select test.eq('N an extension or rate adjustment line is owner revenue, any other charge stays the company''s',
  (select string_agg(description || '=' || revenue_class, ', ' order by description) from booking_line_items
    where booking_id = test.id('booking:ZRM-N4') and charge_type = 'custom_fee'),
  'Rate adjustment: $925 per 14 days=owner_revenue, Winter tire fee=company_only');
delete from booking_line_items where booking_id = test.id('booking:ZRM-N4') and charge_type = 'custom_fee';
-- O insurance by the 15th (REQ-1260, 7355): the prepaid first month pays the batch month only, every later month is a full
-- month; a voided past month is not remade (REQ-1261); a shareholder's payout waits only on a bank account (REQ-1262, 7356)
select test.mk_owner('zrm_ins');
select test.mk_vehicle('ZROI', 'zrm_ins', p_enrolled => date '2026-10-22', p_insurance => 28400);
select test.mk_vehicle('ZROJ', 'zrm_ins', p_enrolled => date '2026-10-10', p_insurance => 28400);
insert into vehicle_prepaids (vehicle_id, owner_id, kind, amount_cents) values
  (test.id('vehicle:ZROI'), test.id('owner:zrm_ins'), 'first_month_insurance', 42600),
  (test.id('vehicle:ZROI'), test.id('owner:zrm_ins'), 'last_month_insurance', 28400),
  (test.id('vehicle:ZROJ'), test.id('owner:zrm_ins'), 'first_month_insurance', 28400);
select app.generate_owner_invoice(test.id('vehicle:' || c), m) from unnest(array['ZROI', 'ZROJ']) c,
       unnest(array[date '2026-09-01', date '2026-10-01', date '2026-11-01', date '2026-12-01']) m;
select test.eq('O (Insurance Fee less prepaid, a car) a start on Oct 22 is the Oct 15 batch: October paid by the prepaid, November and December a full $284; Oct 10 is the Sep 15 batch: October a full month',
  (select string_agg(v.plate || ':' || to_char(i.period_month, 'MM') || '=' || (select sum(l.amount_cents) from owner_invoice_lines l
            where l.owner_invoice_id = i.id and l.kind in ('insurance_fee', 'prepaid_credit')), ',' order by v.plate, i.period_month)
     from owner_invoices i join (values ('ZROI'), ('ZROJ')) v (plate) on test.id('vehicle:' || v.plate) = i.vehicle_id where i.kind = 'monthly' and i.status <> 'void'),
  'ZROI:10=0,ZROI:11=28400,ZROI:12=28400,ZROJ:10=28400,ZROJ:11=28400,ZROJ:12=28400');
select test.eq('O the prepaid first month is drawn for the first month only; the last month is untouched',
  (select string_agg(v.plate || ':' || p.kind || '=' || p.applied_cents, ',' order by v.plate, p.kind) from vehicle_prepaids p join (values ('ZROI'), ('ZROJ')) v (plate) on test.id('vehicle:' || v.plate) = p.vehicle_id),
  'ZROI:first_month_insurance=28400,ZROI:last_month_insurance=0,ZROJ:first_month_insurance=28400');
select app.owner_invoice_void(test.id('zrm_admin'), jsonb_build_object('id', i.id, 'reason', 'test void'))
  from owner_invoices i where i.vehicle_id = test.id('vehicle:ZROJ') and i.period_month = date '2026-11-01';
select test.ok('O a voided past month is not made again by the run',
  app.generate_owner_invoice(test.id('vehicle:ZROJ'), date '2026-11-01') is null);
update owners set is_shareholder = true where id = test.id('owner:zrm_ins');
select test.eq('O a shareholder owner''s payout waits only on a bank account', app.owner_payout_blockers(test.id('owner:zrm_ins')), array['bank']);
update owners set is_shareholder = false where id = test.id('owner:zrm_ins');
-- O 7369: what the prepaid first month already paid is read from live invoices; a stale counter that still counts credits
-- on bills voided since (live Dec 22: October got a day's credit) no longer shrinks the first month's credit
select set_config('app.owner_line_correction', 'on', false);
update owner_invoice_lines l set amount_cents = -916 from owner_invoices i
 where i.id = l.owner_invoice_id and i.vehicle_id = test.id('vehicle:ZROI') and i.period_month = date '2026-10-01' and l.kind = 'prepaid_credit';
update vehicle_prepaids set applied_cents = 42600 where vehicle_id = test.id('vehicle:ZROI') and kind = 'first_month_insurance';
select app.owner_invoice_first_month(i.id) from owner_invoices i
 where i.vehicle_id = test.id('vehicle:ZROI') and i.period_month = date '2026-10-01' and i.status <> 'void';
select set_config('app.owner_line_correction', '', false);
select test.eq('O the first month is paid in full by the prepaid even when its counter counted voided bills',
  (select sum(l.amount_cents)::text || '/' || (select applied_cents from vehicle_prepaids where vehicle_id = test.id('vehicle:ZROI') and kind = 'first_month_insurance')
     from owner_invoice_lines l join owner_invoices i on i.id = l.owner_invoice_id
    where i.vehicle_id = test.id('vehicle:ZROI') and i.period_month = date '2026-10-01' and i.status <> 'void' and l.kind in ('insurance_fee', 'prepaid_credit')),
  '0/28400');
-- O 7369: a reissue that gives back part of an invoice another statement also took part of leaves it partly deducted
-- (live: ST-1021 and ST-1022 were refused "owner_invoice cannot go from deducted to partially_deducted")
select test.ok('O an invoice can go from deducted back to partially deducted',
  exists (select 1 from status_transitions where entity = 'owner_invoice' and from_status = 'deducted' and to_status = 'partially_deducted'));
-- O 7369: reissuing a statement that brought an unpaid payout forward brings it forward once, never also as the balance
-- carried (live Dec 22: three owners each had October twice)
insert into owner_statements (id, statement_number, owner_id, statement_month, payout_date, status, owner_revenue_cents, payout_cents, approved_by)
values (test.id('st:zrm_bf1'), 'ST-ZRMBF1', test.id('owner:zrm_ins'), date '2027-02-01', date '2027-03-10', 'approved', 10000, 10000, test.id('zrm_admin'));
select app.build_owner_statement(test.id('owner:zrm_ins'), date '2027-03-01', test.id('zrm_admin'));
update owner_statements set status = 'approved', approved_by = test.id('zrm_admin') where owner_id = test.id('owner:zrm_ins') and statement_month = date '2027-03-01' and status = 'draft';
select app.reissue_owner_statement(s.id, test.id('zrm_admin'), 'test reissue') from owner_statements s
 where s.owner_id = test.id('owner:zrm_ins') and s.statement_month = date '2027-03-01' and s.status = 'approved';
select test.eq('O a reissued statement brings the unpaid payout forward once',
  (select count(*)::text || '/' || sum(l.amount_cents) from owner_statement_lines l join owner_statements s on s.id = l.owner_statement_id
    where s.owner_id = test.id('owner:zrm_ins') and s.statement_month = date '2027-03-01' and s.status = 'draft' and l.line_type = 'balance_brought_forward'),
  '1/10000');
set session_replication_role = replica;
update owner_statements set status = 'void' where owner_id = test.id('owner:zrm_ins') and statement_month in (date '2027-02-01', date '2027-03-01');
update owners set balance_carried_forward_cents = 0 where id = test.id('owner:zrm_ins');
set session_replication_role = default;
-- O 7376 (REQ-1273): a statement that is wrong in any of the ways the Dec 22 review found is never approved by itself
insert into owner_statements (id, statement_number, owner_id, statement_month, payout_date, status, owner_revenue_cents, payout_cents)
values (test.id('st:zrm_chk'), 'ST-ZRMCHK', test.id('owner:zrm_ins'), date '2027-04-01', date '2027-05-10', 'draft', 6000, 6000);
insert into owner_statement_lines (owner_statement_id, line_type, description, amount_cents, brought_forward_statement_id)
values (test.id('st:zrm_chk'), 'balance_brought_forward', 'Unpaid payout from ST-ZRMBF1, brought forward', 6000, test.id('st:zrm_bf1'));
select test.eq('O a statement whose lines add up passes every payout check', app.owner_statement_checks(test.id('st:zrm_chk')), '[]'::jsonb);
update owner_statement_lines set amount_cents = 5000 where owner_statement_id = test.id('st:zrm_chk');
insert into owner_statement_lines (owner_statement_id, line_type, description, amount_cents)
values (test.id('st:zrm_chk'), 'balance_brought_forward', 'Balance brought forward', 1000);
insert into owner_statement_lines (owner_statement_id, line_type, description, owner_invoice_id, fee_cents, amount_cents)
select test.id('st:zrm_chk'), 'fees_deducted', 'Invoice ' || i.invoice_number, i.id, i.total_cents + 100, -(i.total_cents + 100)
  from owner_invoices i where i.vehicle_id = test.id('vehicle:ZROI') and i.period_month = date '2026-12-01' and i.status <> 'void';
set session_replication_role = replica;
update booking_splits set owner_statement_id = test.id('st:zrm_chk'), company_share_bps = 9500
 where booking_id = (select s.booking_id from booking_splits s join vehicles v on v.id = s.vehicle_id
                      where not v.is_shareholder_owned and not s.booking_share_override and s.status <> 'reversed' order by s.booking_id limit 1);
set session_replication_role = default;
select test.eq('O lines that do not add up, a payout carried twice, an invoice taken off for more than it is and a fee above the terms each hold the payout',
  (select string_agg(distinct p ->> 'code', ',') from jsonb_array_elements(app.owner_statement_checks(test.id('st:zrm_chk'))) p),
  'carried_twice,fee_above_terms,invoice_taken_twice,lines_dont_add');
select test.ok('O the held statement names what is wrong in words', app.owner_statement_problem(test.id('st:zrm_chk')) like '%brought forward%');
-- REQ-1273: the insurance check too: an invoice that bills another Insurance Fee than the terms and the REQ-1260 rules give holds the payout
delete from owner_statement_lines where owner_statement_id = test.id('st:zrm_chk');
insert into owner_statement_lines (owner_statement_id, line_type, description, owner_invoice_id, fee_cents, amount_cents)
select test.id('st:zrm_chk'), 'fees_deducted', 'Invoice ' || i.invoice_number, i.id, i.total_cents, -i.total_cents
  from owner_invoices i where i.vehicle_id = test.id('vehicle:ZROI') and i.period_month = date '2026-12-01' and i.status <> 'void';
set session_replication_role = replica;
update booking_splits set owner_statement_id = null where owner_statement_id = test.id('st:zrm_chk');
update owner_statements set owner_revenue_cents = 6000 + (select -amount_cents from owner_statement_lines where owner_statement_id = test.id('st:zrm_chk')) where id = test.id('st:zrm_chk');
insert into owner_statement_lines (owner_statement_id, line_type, description, amount_cents, brought_forward_statement_id)
select test.id('st:zrm_chk'), 'balance_brought_forward', 'Unpaid payout from ST-ZRMBF1, brought forward', owner_revenue_cents, test.id('st:zrm_bf1') from owner_statements where id = test.id('st:zrm_chk');
set session_replication_role = default;
select test.eq('O with the insurance the terms give, the insurance check lets the payout go', app.owner_statement_checks(test.id('st:zrm_chk')), '[]'::jsonb);
select set_config('app.owner_line_correction', 'on', false);
update owner_invoice_lines l set amount_cents = l.amount_cents + 5000 from owner_invoices i
 where i.id = l.owner_invoice_id and i.vehicle_id = test.id('vehicle:ZROI') and i.period_month = date '2026-12-01' and i.status <> 'void' and l.kind = 'insurance_fee';
select test.eq('O insurance billed above the terms holds the payout, and nothing else does',
  (select string_agg(p ->> 'code', ',') from jsonb_array_elements(app.owner_statement_checks(test.id('st:zrm_chk'))) p), 'insurance_rule');
select test.ok('O the hold names the invoice and both amounts', app.owner_statement_problem(test.id('st:zrm_chk')) like '%: billed $359.00 before HST, the terms give $309.00%', app.owner_statement_problem(test.id('st:zrm_chk')));
select test.ok('O so the run does not approve it', app.owner_statement_problems(test.id('st:zrm_chk'))::text like '%insurance_rule%');
update owner_invoice_lines l set amount_cents = l.amount_cents - 5000 from owner_invoices i
 where i.id = l.owner_invoice_id and i.vehicle_id = test.id('vehicle:ZROI') and i.period_month = date '2026-12-01' and i.status <> 'void' and l.kind = 'insurance_fee';
select set_config('app.owner_line_correction', '', false);
set session_replication_role = replica;
update owner_statements set status = 'void' where id = test.id('st:zrm_chk');
set session_replication_role = default;
-- O the payout run chart (REQ-1263, 7357): a held statement sends nothing; Approve this run makes the payouts, and the
-- chart's total is exactly what they add up to
insert into owner_statements (id, statement_number, owner_id, statement_month, payout_date, status, owner_revenue_cents, payout_cents, held_at)
values (test.id('st:zrm_run'), 'ST-ZRMRUN', test.id('owner:zrm_ins'), date '2027-05-01', date '2027-06-10', 'draft', 41500, 41500, now());
update program_settings set payouts_held_at = now() where id = (app.settings()).id;
select test.eq('O a held run sends nothing to Airwallex', jsonb_array_length(app.server_payouts_due() -> 'send'), 0);
select test.eq('O the held statement shows as held on the chart',
  (select x ->> 'statement_status' from jsonb_array_elements(app.payout_run_chart(test.id('zrm_admin'), date '2027-05-01') -> 'owners') x
    where x ->> 'statement_number' = 'ST-ZRMRUN'), 'held');
select app.payout_run_approve(test.id('zrm_admin'));
select test.eq('O the chart total equals the sum of the payouts the run made',
  (select (c ->> 'owners_cents')::bigint from app.payout_run_chart(test.id('zrm_admin'), date '2027-05-01') c),
  (select coalesce(sum(p.amount_cents), 0)::bigint from payouts p join owner_statements s on s.id = p.owner_statement_id
    where s.statement_month = date '2027-05-01' and p.status not in ('cancelled', 'failed', 'merged')));
select test.ok('O approving the run lifts the hold', (app.settings()).payouts_held_at is null);
-- the cutoff above moves with the day of the month: put it back so no later file reads it (Dec 18: it left 4 and broke 99_r35g)
update program_settings set statement_cutoff_day = 7 where id = (app.settings()).id;

-- ================================================================ P the one approval through the connector (REQ-1284, 7411)
-- Every other statement, pay run and payout is set aside for this section and put back after it.
create temp table zrp_s as select id, status, held_at from owner_statements;
create temp table zrp_r as select id, status, payouts_held_at from field_pay_runs;
create temp table zrp_p as select id, status from payouts;
create temp table zrp_ar as select role, user_id from agent_roles;
set session_replication_role = replica;
update owner_statements set held_at = null, status = case when status = 'draft' or statement_month = date '2026-11-01' then 'void' else status end;
update field_pay_runs set status = 'void', void_reason = coalesce(void_reason, 'zrp'), payouts_held_at = null where status = 'approved';
update payouts set status = 'cancelled' where status in ('draft', 'pending_approval', 'approved');
set session_replication_role = default;
select test.mk_owner('zrp_o');
select test.mk_user('zrp_f', 'field');
insert into owner_statements (id, statement_number, owner_id, statement_month, payout_date, status, owner_revenue_cents, payout_cents, held_at)
values (test.id('st:zrp'), 'ST-ZRP', test.id('owner:zrp_o'), date '2026-11-01', date '2026-12-10', 'draft', 41500, 41500, now());
insert into field_pay_runs (id, period_start, period_end, status, payouts_held_at) values (test.id('zrp_run'), date '2019-11-01', date '2019-11-30', 'approved', now());
insert into field_spends (id, staff_id, kind, spent_on, description, amount_cents, hst_cents, paid_with) values (test.id('zrp_sp'), test.id('zrp_f'), 'gas', date '2026-11-20', 'Zrp tank', 2100, 100, 'own');
update staff_reimbursements set status = 'owed', amount_cents = 4200, decided_at = now() where field_spend_id = test.id('zrp_sp');
set session_replication_role = replica;
update field_spends set hst_cents = 2100 where id = test.id('zrp_sp');
set session_replication_role = default;
insert into field_pay_lines (id, run_id, staff_id, rate_cents, wage_cents, reimbursement_cents, reimbursement_ids, gross_cents, currency, statement_number)
values (test.id('zrp_l'), test.id('zrp_run'), test.id('zrp_f'), 2000, 20000, 4200, array(select id from staff_reimbursements where field_spend_id = test.id('zrp_sp')), 24200, 'CAD', 'PS-ZRP-1');
select app.staff_payouts_build(test.id('zrm_admin'));
-- an owner whose statement is already approved and whose payout waits, as on the live run
select test.mk_owner('zrp_a');
insert into owner_statements (id, statement_number, owner_id, statement_month, payout_date, status, owner_revenue_cents, payout_cents)
values (test.id('st:zrpa'), 'ST-ZRPA', test.id('owner:zrp_a'), date '2026-11-01', date '2026-12-10', 'draft', 1000, 1000);
select app.approve_owner_statement(test.id('st:zrpa'), test.id('zrm_admin'));
update program_settings set payouts_held_at = now() where id = (app.settings()).id;
select app.api_key_create(test.id('zrm_admin'), test.id('zrm_admin'), 'zrp key', array['admin:read', 'admin:write'], encode(sha256('zrp-key'::bytea), 'hex'), 'cc_live_zrp');
create function test.zrp(p jsonb) returns jsonb language sql as $$
  select app.api_call(encode(sha256('zrp-key'::bytea), 'hex'), 'payout_run_release_once', '{"approval": "The owner, test card"}'::jsonb || p) $$;
create function test.zrp_total() returns bigint language sql as $$
  select 42500 + net_cents - 2100 from field_pay_lines where id = test.id('zrp_l') $$;
-- everything the release touches, to see that a preview or a refusal changed none of it
create function test.zrp_state() returns text language sql as $$
  select concat_ws('|', (select status || (held_at is not null) from owner_statements where id = test.id('st:zrp')), (app.settings()).payouts_held_at is not null,
    (select payouts_held_at is not null from field_pay_runs where id = test.id('zrp_run')), (select hst_cents from field_spends where id = test.id('zrp_sp')),
    (select string_agg(status || amount_cents, ',' order by id) from payouts where staff_user_id = test.id('zrp_f') or owner_id in (test.id('owner:zrp_o'), test.id('owner:zrp_a'))),
    (select count(*) from audit_log where action in ('payout_run_approve', 'payout_run_release_once', 'staff_expense_settled')), (select count(*) from app_events), (select count(*) from notification_outbox)) $$;
create temp table zrp_t as select test.zrp_total() as cents, test.zrp_state() as state;

select test.ok('P another total is refused, a cent off', test.zrp(jsonb_build_object('total_cents', (select cents + 1 from zrp_t))) ->> 'error' like 'The run comes to %');
select test.eq('P no total is refused', test.zrp('{}') ->> 'error', 'total_cents: the total that was approved, in cents');
select test.eq('P who approved it is needed', test.zrp(jsonb_build_object('total_cents', (select cents from zrp_t), 'approval', 'x')) ->> 'error', 'approval: who approved this run, when and where');
select test.eq('P no confirm without a preview', test.zrp(jsonb_build_object('total_cents', (select cents from zrp_t), 'confirm', true)) ->> 'error', 'Preview first: call without confirm, then confirm with its preview_id');
create temp table zrp_v as select test.zrp(jsonb_build_object('total_cents', (select cents from zrp_t))) -> 'result' as v;
select test.eq('P the preview lists the three payees, the total and the expense at the amount once',
  (select concat_ws('|', jsonb_array_length(v #> '{run,payees}'), v #>> '{run,total_cents}', v #>> '{run,expenses,0,corrected_cents}', v #>> '{run,statements}') from zrp_v),
  (select '3|' || cents || '|2100|["ST-ZRP"]' from zrp_t));
select test.eq('P the refusals and the preview changed nothing', test.zrp_state(), (select state from zrp_t));
create function test.zrp_go() returns jsonb language sql as $$
  select test.zrp(jsonb_build_object('total_cents', (select cents from zrp_t), 'confirm', true, 'preview_id', (select v ->> 'preview_id' from zrp_v))) $$;
select test.eq('P confirming with another argument is refused',
  test.zrp(jsonb_build_object('total_cents', (select cents + 1 from zrp_t), 'confirm', true, 'preview_id', (select v ->> 'preview_id' from zrp_v))) ->> 'error',
  'The arguments differ from the preview: preview again with these');
-- the total stays the same, a payee does not: 100 moves from one to the other
update owner_statements set payout_cents = 41400 where id = test.id('st:zrp');
update field_pay_lines set adjustment_cents = 0, reimbursement_cents = 4300, gross_cents = gross_cents + 100 where id = test.id('zrp_l');
select test.eq('P the same total split another way is refused', test.zrp_go() ->> 'error', 'The run changed since the preview: preview again');
update owner_statements set payout_cents = 41500 where id = test.id('st:zrp');
update field_pay_lines set reimbursement_cents = 4200, gross_cents = gross_cents - 100 where id = test.id('zrp_l');
update api_previews set created_at = now() - interval '11 minutes' where id = (select (v ->> 'preview_id')::uuid from zrp_v);
select test.eq('P a preview older than 10 minutes is refused', test.zrp_go() ->> 'error', 'This preview is more than 10 minutes old: preview again');
update api_previews set created_at = now() where id = (select (v ->> 'preview_id')::uuid from zrp_v);
-- a payout that is not what its row on the page says
set session_replication_role = replica;
update payouts set amount_cents = 1100 where owner_id = test.id('owner:zrp_a');
set session_replication_role = default;
select test.eq('P a payout that differs from the page is refused', test.zrp_go() ->> 'error', '1 payouts differ from the page: nothing was approved');
set session_replication_role = replica;
update payouts set amount_cents = 1000 where owner_id = test.id('owner:zrp_a');
set session_replication_role = default;
-- the same person on two pay lines
insert into field_pay_runs (id, period_start, period_end, status, payouts_held_at) values (test.id('zrp_run2'), date '2019-10-01', date '2019-10-31', 'approved', now());
insert into field_pay_lines (id, run_id, staff_id, rate_cents, wage_cents, gross_cents, currency, statement_number)
values (test.id('zrp_l2'), test.id('zrp_run2'), test.id('zrp_f'), 2000, 10000, 10000, 'CAD', 'PS-ZRP-2');
select test.eq('P a payee listed twice is refused', test.zrp(jsonb_build_object('total_cents', (select test.zrp_total() + net_cents from field_pay_lines where id = test.id('zrp_l2')))) ->> 'error',
  'A payee is in the run twice: nothing was approved');
delete from field_pay_lines where id = test.id('zrp_l2');
delete from field_pay_runs where id = test.id('zrp_run2');
-- a payout outside the run
set session_replication_role = replica;
create temp table zrp_x as select id from payouts where id in (select id from zrp_p) and awx_transfer_id is null and status = 'cancelled' limit 1;
update payouts set status = 'pending_approval' where id = (select id from zrp_x);
set session_replication_role = default;
select test.eq('P there is a payout outside the run for the next check', (select count(*) from zrp_x), 1::bigint);
select test.eq('P a payout outside the run stops it', test.zrp_go() ->> 'error', '1 payouts outside this run wait to be sent and would go with it: nothing was approved');
set session_replication_role = replica;
update payouts set status = 'cancelled' where id = (select id from zrp_x);
update owner_statements set statement_month = date '2026-10-01' where id = test.id('st:zrp');
set session_replication_role = default;
select test.eq('P a run of another month is refused', test.zrp_go() ->> 'error', 'A held statement is of another month: this approval covers November 2026 only');
set session_replication_role = replica;
update owner_statements set statement_month = date '2026-11-01' where id = test.id('st:zrp');
set session_replication_role = default;
update program_settings set payouts_held_at = null where id = (app.settings()).id;
select test.eq('P a run that is not held is refused', test.zrp_go() ->> 'error', 'The payout run is not held: there is nothing to approve');
update program_settings set payouts_held_at = now() where id = (app.settings()).id;
update agent_roles set user_id = test.id('zrm_admin') where role = 'finance';
select test.ok('P an agent key is refused by the guard, preview too', app.agent_guard(encode(sha256('zrp-key'::bytea), 'hex'), 'payout_run_release_once', false) like 'This tool is not allowed for an agent%');
select test.eq('P and by the release itself', test.zrp_go() ->> 'error', 'An agent never releases a payout run');
update agent_roles a set user_id = r.user_id from zrp_ar r where a.role = r.role;
select test.throws('P only an Admin', format('select app.payout_run_release_once(%L, date ''2026-11-01'', 1, null, false)', test.id('zrp_f')), 'Admin');
select test.eq('P none of the refusals changed anything', test.zrp_state(), (select state from zrp_t));
select test.eq('P the confirm approves the run it previewed', (select concat_ws('|', r ->> 'ok', r #>> '{result,done}', r #>> '{result,result,statements_approved}') from test.zrp_go() r), 'true|true|1');
select test.eq('P the hold is off, the expense is owed once, and the payouts are the ones previewed',
  (select concat_ws('|', (app.settings()).payouts_held_at is null, (select payouts_held_at is null from field_pay_runs where id = test.id('zrp_run')),
     (select amount_cents from staff_reimbursements where field_spend_id = test.id('zrp_sp')),
     (select sum(amount_cents) from payouts where (staff_user_id = test.id('zrp_f') or owner_id in (test.id('owner:zrp_o'), test.id('owner:zrp_a'))) and status in ('pending_approval', 'approved')))),
  (select 't|t|2100|' || cents from zrp_t));
-- 7420: on Dec 23 the released owner payouts were refused with "This payout has nothing it pays for": only the daily build tied them
select test.eq('P each released owner payout is tied to its statement for its amount, with no build in between',
  (select count(*) from payouts p join payout_sources s on s.payout_id = p.id and s.source = 'owner_statement' and s.source_id = p.owner_statement_id and s.released_at is null and s.amount_cents = p.amount_cents
    where p.owner_id in (test.id('owner:zrp_o'), test.id('owner:zrp_a')) and p.status in ('pending_approval', 'approved')), 2::bigint);
-- the repair ties the approved run's payouts and no other: here one of the run, one of another month, one made after the approval
create temp table zrp_u as select p.id, p.owner_id, p.status from payouts p where p.owner_id in (test.id('owner:zrp_o'), test.id('owner:zrp_a')) and p.status in ('pending_approval', 'approved');
set session_replication_role = replica;
delete from payout_sources where payout_id in (select id from zrp_u);
update payouts set status = 'approved', approved_by = test.id('zrm_admin'), approved_at = now() where id in (select id from zrp_u);
update payouts set created_at = clock_timestamp() + interval '1 hour' where owner_id = test.id('owner:zrp_a') and id in (select id from zrp_u);
insert into owner_statements (id, statement_number, owner_id, statement_month, payout_date, status, owner_revenue_cents, payout_cents, approved_by, approved_at)
values (test.id('st:zrpx'), 'ST-ZRPX', test.id('owner:zrp_a'), date '2019-03-01', date '2019-04-10', 'approved', 700, 700, test.id('zrm_admin'), now());
insert into payouts (payee_type, owner_id, kind, owner_statement_id, amount_cents, hst_cents, method, scheduled_for, status, approved_by, approved_at, created_at)
values ('owner', test.id('owner:zrp_a'), 'owner_statement', test.id('st:zrpx'), 700, 0, 'bank_transfer', date '2019-04-10', 'approved', test.id('zrm_admin'), now(), now() - interval '1 day');
set session_replication_role = default;
select test.eq('P the repair ties one payout', app.payout_tie_released_run(date '2026-11-01'), 1);
select test.eq('P and it is the one of the approved run', (select string_agg(st.statement_number, ',') from payout_sources s join owner_statements st on st.id = s.source_id
   where s.source = 'owner_statement' and s.released_at is null and st.owner_id in (test.id('owner:zrp_o'), test.id('owner:zrp_a'))), 'ST-ZRP');
select test.eq('P run again it does nothing', app.payout_tie_released_run(date '2026-11-01'), 0);
set session_replication_role = replica;
delete from payouts where owner_statement_id = test.id('st:zrpx');
delete from owner_statements where id = test.id('st:zrpx');
update payouts p set status = u.status, created_at = now() from zrp_u u where p.id = u.id;
set session_replication_role = default;
insert into owner_payout_accounts (owner_id, method, account_holder, institution_no, transit_no, account_no, account_last4, is_current, verified_at)
values (test.id('owner:zrp_o'), 'bank_transfer', 'Zrp Owner', '004', '12345', 'v1.aaaa.bbbb', '1234', true, now());
update owners set payout_invoice_choice_at = now() where id = test.id('owner:zrp_o');
create temp table zrp_on as select id, payouts_airwallex_on as was from program_settings where id = (app.settings()).id;
update program_settings set payouts_airwallex_on = true where id = (app.settings()).id;
update payouts set status = 'approved', approved_by = test.id('zrm_admin'), approved_at = now(), call_approved_by = test.id('zrm_admin'), call_approved_at = now(), scheduled_for = least(scheduled_for, app.today())
 where owner_id = test.id('owner:zrp_o') and status in ('pending_approval', 'approved');
select test.eq('P and the send step takes it', (select r ->> 'ok' || '|' || (r ->> 'amount_cents') from payouts p, public.server_payout_claim(p.id) r where p.owner_id = test.id('owner:zrp_o') and p.status = 'approved'), 'true|41500');
select app.payout_run_build(test.id('zrm_admin'));
select test.eq('P a later build adds no second payout or tie', (select count(*) || '|' || count(s.id) from payouts p left join payout_sources s on s.payout_id = p.id and s.released_at is null
   where p.owner_id in (test.id('owner:zrp_o'), test.id('owner:zrp_a')) and p.status in ('pending_approval', 'approved')), '2|2');
update program_settings s set payouts_airwallex_on = z.was from zrp_on z where s.id = z.id;
select test.eq('P the log says who approved it and the figures',
  (select concat_ws('|', a.after ->> 'approval', a.before ->> 'total_cents') from audit_log a where a.action = 'payout_run_release_once'), (select 'The owner, test card|' || cents from zrp_t));
select test.eq('P the same preview confirms once', test.zrp_go() ->> 'error', 'This preview was already used: preview again');
update program_settings set payouts_held_at = now() where id = (app.settings()).id;
select test.ok('P it works once: a second preview is refused even when the run is held again', test.zrp(jsonb_build_object('total_cents', (select cents from zrp_t))) ->> 'error' like 'This approval was for one run and was already used%');
update program_settings set payouts_held_at = null where id = (app.settings()).id;
set session_replication_role = replica;
-- every payout made since this section began, the ones the build made for other fixtures too
update payouts set status = 'cancelled' where id not in (select id from zrp_p);
update payout_sources set released_at = now() where released_at is null and payout_id not in (select id from zrp_p);
update owner_statements set status = 'void', held_at = null where id in (test.id('st:zrp'), test.id('st:zrpa'));
update field_pay_runs set status = 'void', void_reason = 'zrp' where id = test.id('zrp_run');
-- nothing is owed to the fixture's person any more: a later pay run would try to pay it back (99_r35c_payroll in reverse order)
delete from staff_reimbursements where field_spend_id = test.id('zrp_sp');
delete from field_spends where id = test.id('zrp_sp');
update owner_statements s set status = z.status, held_at = z.held_at from zrp_s z where s.id = z.id;
update field_pay_runs s set status = z.status, payouts_held_at = z.payouts_held_at from zrp_r z where s.id = z.id;
update payouts s set status = z.status from zrp_p z where s.id = z.id;
set session_replication_role = default;
