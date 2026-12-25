-- 7361 (REQ-1260, REQ-1261, REQ-1061; owner Dec 21 2026: "Make sure outstanding invoices are put against payouts" (21:12 UTC),
-- "Include the dec15 insurance amount into this dec10 payout btw since nobody paid it" (21:12), "No the 2.5 is up front to
-- cover first 1 and last 1.5. Each month, he owes a full month" (21:22), "just build the run urself and do the deductions
-- properly" (21:09)). One-time repair on the live data, after 7355 (the rule), 7356 (shareholders) and 7357 (the chart and the hold). Read on the live
-- database Dec 21: no owner chose pay first, no bank debit is in flight, no November owner payout was sent.
--  0. First months decided Dec 21 (coordinator's chart to the owner): [person 3]'s Outlander and [person 57]'s Elantra start in October
--     (their September rentals were kept off the statements); [person 71]'s RAV4 first and last month INV-1180 ($700) is issued.
--  1. INV-1222 (a draft made by hand on Dec 12 for [person 13]'s December; INV-1431 is that month's bill) is voided. The November
--     drafts the Dec 15 run made (INV-1424, 1425, 1430, 1436, 1441, 1452, 1462) are owed under the rule and are issued.
--  2. Every monthly invoice from September to December 2026 not paid or void follows 7355's rule (first month paid by the
--     prepaid, every later month a full month); an invoice that cannot (money already taken off a paid statement) is named
--     in a notice and left. The prepaid first month counts as used once its month has passed (one month's Insurance Fee;
--     [person 4]'s extra half month stays prepaid for his last months).
--  3. A month after the first with no bill ([person 4]'s Sonata: its terms wait for the Schedule A signature, so the run skipped
--     it) is made, at the car's one-month fee if the run still cannot; every draft month with money on it is issued quietly.
--  4. The open invoices of the owners whose Dec 10 statement is reissued are collected from the payout (bank debit is not
--     running), and each of those statements is reissued: the payout that failed is cancelled, the statement is built again
--     with every open invoice billed up to Dec 21 taken off it (owner: the Dec 15 insurance goes on this payout) and held:
--     a draft no owner sees, shown on Owner money > This run, approved only when an Admin approves the run (7357). Every
--     other November draft is held the same way. [person 4]'s CC-10008 share and referral catch-up are in his rebuilt statement.
-- SCHEMA_MARKER 7361. No applied migration is edited.

do $$
declare
  v_admin uuid := app.system_admin();
  r record;
  v_new uuid;
  v_id uuid;
  v_skipped text := '';
  v_statements text[] := array['ST-1020', 'ST-1021', 'ST-1022', 'ST-1024', 'ST-1027', 'ST-1031'];
  v_owners uuid[];
begin
  -- a fresh database (CI) has none of these: nothing to repair
  if v_admin is null or not exists (select 1 from owner_statements where statement_number = any (v_statements) and status = 'approved') then
    raise notice '7361: no Dec 10 statements to repair here';
    return;
  end if;

  select array_agg(distinct owner_id) into v_owners from owner_statements where statement_number = any (v_statements) and status = 'approved';

  -- 0. the first months decided Dec 21: [person 3]'s Outlander and [person 57]'s Elantra start in October (their September rentals
  --    were kept off the statements, owner Dec 12), and [person 71]'s RAV4 first and last month (INV-1180) is charged
  update vehicles set insurance_first_month = date '2026-10-01'
   where (owner_id = 'c0f92065-ac6f-477f-a7d4-8c3caf47e04c' and model ilike 'Outlander%')
      or (owner_id = '4390af3a-e080-4922-bdac-9c953879a709' and model ilike 'Elantra%');
  for r in select i.id from owner_invoices i where i.invoice_number = 'INV-1180' and i.status = 'draft' and i.kind = 'upfront' loop
    perform app.owner_invoice_issue(v_admin, jsonb_build_object('id', r.id, 'quiet', true));
  end loop;

  -- 1. the hand-made duplicate of [person 13]'s December (INV-1431 is that month's bill)
  for r in select i.id from owner_invoices i where i.invoice_number = 'INV-1222' and i.status = 'draft' loop
    perform app.owner_invoice_void(v_admin, jsonb_build_object('id', r.id,
      'reason', 'One bill a month (REQ-1261): December is billed on INV-1431'));
  end loop;

  -- 2. the first-month rule on every open monthly invoice of the period (an issued invoice's lines are locked by 0873's guard:
  --    this one-time correction lets them through, as 0873 and 0874 did, and nothing else)
  perform set_config('app.owner_line_correction', 'on', true);
  for r in select i.id, i.invoice_number from owner_invoices i join vehicles v on v.id = i.vehicle_id
            where i.kind = 'monthly' and i.status not in ('void', 'paid', 'processing', 'retry_processing')
              and i.period_month between date '2026-09-01' and date '2026-12-01' and not v.is_shareholder_owned
            order by i.vehicle_id, i.period_month loop
    begin
      perform app.owner_invoice_first_month(r.id);
      update owner_invoices set status = 'partially_deducted'
       where id = r.id and status = 'deducted' and deducted_cents > 0 and balance_cents > 0;
    exception when others then
      v_skipped := v_skipped || r.invoice_number || ' (' || sqlerrm || ') ';
    end;
  end loop;
  perform set_config('app.owner_line_correction', '', true);
  if v_skipped <> '' then raise notice '7361: left as they are: %', v_skipped; end if;
  update vehicle_prepaids p
     set applied_cents = least(p.amount_cents - p.refunded_cents,
           coalesce((select max(l.amount_cents) from owner_invoice_lines l join owner_invoices i on i.id = l.owner_invoice_id
                      where i.vehicle_id = p.vehicle_id and i.kind = 'monthly' and i.status <> 'void' and l.kind = 'insurance_fee'
                        and i.days_billed = i.days_in_month),
                    (select min(x.amount_cents) from vehicle_prepaids x where x.vehicle_id = p.vehicle_id)))
   where p.kind = 'first_month_insurance' and app.insurance_batch_month(p.vehicle_id) < app.month_start(app.today());

  -- 3. a month after the first one with no bill at all ([person 4]'s Sonata: its terms wait for the Schedule A signature, so the
  --    run skipped it), for these owners; then every draft month with money on it is issued quietly
  for r in select v.id, m::date as m from vehicles v
             cross join generate_series(date '2026-09-01', date '2026-12-01', interval '1 month') m
            where v.owner_id = any (v_owners) and not v.is_shareholder_owned and v.billing_case in ('managed', 'self_managed')
              and m::date > app.insurance_batch_month(v.id)
              and not exists (select 1 from owner_invoices i where i.vehicle_id = v.id and i.kind = 'monthly' and i.period_month = m::date)
              and exists (select 1 from owner_invoices i where i.vehicle_id = v.id and i.kind = 'upfront' and i.status not in ('draft', 'void')) loop
    begin
      v_id := app.generate_owner_invoice(r.id, r.m, v_admin);
    exception when others then
      -- the run cannot make it while the car's terms wait for a signature: the month is billed at the car's Insurance Fee
      raise notice '7361: % for car % made by hand (%)', r.m, r.id, sqlerrm;
      insert into owner_invoices (owner_id, vehicle_id, kind, period_month, days_billed, days_in_month, billing_date, status, created_by)
      select v.owner_id, v.id, 'monthly', r.m, app.days_in_month(r.m), app.days_in_month(r.m), app.today(), 'draft', v_admin from vehicles v where v.id = r.id
      returning id into v_id;
      insert into owner_invoice_lines (owner_invoice_id, kind, description, amount_cents, hst_applies, hst_cents)
      select v_id, 'insurance_fee', format('Insurance Fee, %s (a full month from the 15th)', to_char(r.m, 'FMMonth YYYY')), min(p.amount_cents), false, 0
        from vehicle_prepaids p where p.vehicle_id = r.id;
    end;
  end loop;
  for r in select i.id from owner_invoices i join vehicles v on v.id = i.vehicle_id
            where i.status = 'draft' and i.kind = 'monthly' and i.period_month between date '2026-09-01' and date '2026-12-01'
              and i.total_cents > 0 and not v.is_shareholder_owned loop
    perform app.owner_invoice_issue(v_admin, jsonb_build_object('id', r.id, 'quiet', true));
  end loop;

  -- 4. reissue the Dec 10 statements with every open invoice taken off
  update owner_invoices i set collect_by = 'payout'
   where i.owner_id = any (v_owners) and i.collect_by = 'bank_debit' and i.balance_cents > 0
     and i.status in ('issued', 'failed', 'in_arrears', 'partially_deducted')
     and not exists (select 1 from owner_debit_attempts a where a.owner_invoice_id = i.id and a.status in ('scheduled', 'submitting', 'processing'));
  for r in select st.id, st.statement_number from owner_statements st
            where st.statement_number = any (v_statements) and st.status = 'approved'
              and not exists (select 1 from payouts p where p.owner_statement_id = st.id and p.status in ('sent', 'paid'))
            order by st.statement_number loop
    begin
      v_new := app.reissue_owner_statement(r.id, v_admin,
        'REQ-1260: insurance a full month after the first month; open invoices up to Dec 21 taken off (owner Dec 21)');
      -- the Dec 12 and Dec 15 invoices go on this payout too (owner: "Include the dec15 insurance amount into this dec10 payout")
      delete from owner_statement_lines where owner_statement_id = v_new and line_type = 'invoice_owing';
      update owner_statements set payout_date = date '2026-12-21' where id = v_new;
      perform app.owner_statement_take_owed(v_new);
      update owner_statements set payout_date = date '2026-12-10', held_at = now() where id = v_new;
      raise notice '7361: % reissued as %, payout %', r.statement_number,
        (select statement_number from owner_statements where id = v_new), (select payout_cents from owner_statements where id = v_new);
    exception when others then
      raise notice '7361: % not reissued: %', r.statement_number, sqlerrm;
    end;
  end loop;
  -- every other draft of the month waits for the same approval (owner ST-1033, [person 15], [person 17])
  update owner_statements set held_at = now()
   where status = 'draft' and held_at is null and statement_month = date '2026-11-01' and coalesce(statement_number, '') not like 'MTD-%';
end $$;
