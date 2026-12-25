-- 7448: REQ-1298 Money pages: right totals on Finance, one-tap invoices with who they are for.
-- 1. app.finance_dashboard: money and HST on invoices to anyone and to partners were missing from Money in, the twelve months and
--    the HST owed; staff pay and partner commissions sent as a payout were counted twice in the twelve months (as a payout and as
--    an expense or a commission); payouts waiting for staff and partners are returned, so free cash leaves them out.
-- 2. app.invoices_read: prefill (who an invoice from a booking or a claim is for); the totals follow the list's filter.
-- 3. app.partner_invoice_void: an invoice with a recorded payment is not voided over it.

CREATE OR REPLACE FUNCTION app.finance_dashboard(p_user uuid, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'app', 'pg_temp'
AS $function$
declare
  s program_settings := app.settings();
  v_today date := app.today();
  v_month date := coalesce(nullif(p ->> 'month', '')::date, date_trunc('month', app.today())::date);
  v_mend date;
  v_q0 date;
  v_q1 date;
  v_hst jsonb;
  v_out jsonb;
begin
  if not app.user_runs_finance(p_user) then raise exception 'Finance or an Admin sees the finance dashboard' using errcode = '42501'; end if;
  v_month := date_trunc('month', v_month)::date;
  v_mend := (v_month + interval '1 month')::date;
  v_q0 := date_trunc('quarter', v_month)::date;
  v_q1 := (v_q0 + interval '3 months')::date;

  -- HST of the quarter: collected on renter lines (rentals that ended in it), owner invoices and insurer invoices; paid on
  -- expenses and on payouts to registered owners. An Insurance Fee never carries HST.
  with hc as (
    select
      coalesce((select sum(l.hst_cents) from booking_line_items l join bookings b on b.id = l.booking_id
                 where l.voided_at is null and l.charged_to_renter and not b.is_test and not b.is_placeholder
                   and b.status::text in ('returned', 'closed') and app.local_date(b.return_at) >= v_q0 and app.local_date(b.return_at) < v_q1), 0) as renters,
      coalesce((select sum(il.hst_cents) from owner_invoice_lines il join owner_invoices oi on oi.id = il.owner_invoice_id join owners o on o.id = oi.owner_id
                 where oi.status not in ('draft', 'void') and not o.is_test and oi.billing_date >= v_q0 and oi.billing_date < v_q1
                   and il.kind not in ('insurance_fee', 'first_month_insurance', 'last_month_insurance')), 0) as owners,
      coalesce((select sum(ii.hst_cents) from insurer_invoices ii
                 where ii.status <> 'draft' and ii.sent_at is not null and app.local_date(ii.sent_at) >= v_q0 and app.local_date(ii.sent_at) < v_q1), 0) as insurers,
      -- 7448 (REQ-1298): the HST on invoices to anyone and to partners, on the invoice date
      coalesce((select sum(pi.hst_cents) from partner_invoices pi where pi.status = 'sent' and pi.issued_on >= v_q0 and pi.issued_on < v_q1), 0) as invoices,
      coalesce((select sum(ce.hst_cents) from company_expenses ce where ce.voided_at is null and ce.expense_on >= v_q0 and ce.expense_on < v_q1), 0) as on_expenses,
      coalesce((select sum(po.hst_cents) from payouts po where po.status = 'paid' and app.local_date(po.paid_at) >= v_q0 and app.local_date(po.paid_at) < v_q1), 0) as on_payouts)
  select jsonb_build_object('from', v_q0, 'to', (v_q1 - 1),
    'collected_cents', hc.renters + hc.owners + hc.insurers + hc.invoices,
    'collected', jsonb_build_object('renters', hc.renters, 'owners', hc.owners, 'insurers', hc.insurers, 'invoices', hc.invoices),
    'paid_cents', hc.on_expenses + hc.on_payouts,
    'paid', jsonb_build_object('expenses', hc.on_expenses, 'payouts', hc.on_payouts),
    'owed_cents', hc.renters + hc.owners + hc.insurers + hc.invoices - hc.on_expenses - hc.on_payouts,
    'insurance_with_hst', coalesce((select jsonb_agg(jsonb_build_object('invoice_number', oi.invoice_number, 'hst_cents', il.hst_cents) order by oi.invoice_number)
                                      from owner_invoice_lines il join owner_invoices oi on oi.id = il.owner_invoice_id
                                     where il.kind in ('insurance_fee', 'first_month_insurance', 'last_month_insurance') and il.hst_cents <> 0
                                       and oi.status not in ('draft', 'void')), '[]'::jsonb))
    into v_hst from hc;

  select jsonb_build_object(
    'owner_payouts', (select jsonb_build_object(
        'due_cents', coalesce(sum(po.amount_cents) filter (where po.status in ('draft', 'pending_approval', 'approved', 'sent')), 0),
        'due_count', count(*) filter (where po.status in ('draft', 'pending_approval', 'approved', 'sent')),
        'next_on', min(po.scheduled_for) filter (where po.status in ('draft', 'pending_approval', 'approved', 'sent')),
        'paid_month_cents', coalesce(sum(po.amount_cents) filter (where po.status = 'paid' and app.local_date(po.paid_at) >= v_month and app.local_date(po.paid_at) < v_mend), 0),
        'failed_count', count(*) filter (where po.status = 'failed'))
       from payouts po where po.payee_type = 'owner'),
    'other_payouts_month_cents', coalesce((select sum(po.amount_cents) from payouts po where po.payee_type <> 'owner' and po.status = 'paid'
                                            and app.local_date(po.paid_at) >= v_month and app.local_date(po.paid_at) < v_mend), 0),
    'other_payouts_due_cents', coalesce((select sum(po.amount_cents) from payouts po where po.payee_type <> 'owner' and po.status in ('draft', 'pending_approval', 'approved', 'sent')), 0),
    'commissions', jsonb_build_object(
        'due_cents', coalesce((select sum(c.amount_cents) from staff_commissions c where c.status = 'approved'), 0),
        'accruing_cents', coalesce((select sum(c.amount_cents) from staff_commissions c where c.status in ('accruing', 'pending_approval')), 0),
        'paid_month_cents', coalesce((select sum(x.amount_cents) from staff_commission_payouts x where x.paid_on >= v_month and x.paid_on < v_mend), 0),
        'partners_paid_month_cents', coalesce((select sum(x.amount_cents) from referral_partner_payouts x where x.paid_on >= v_month and x.paid_on < v_mend), 0)),
    'expenses_month_cents', coalesce((select sum(ce.amount_cents + ce.hst_cents) from company_expenses ce where ce.voided_at is null and ce.expense_on >= v_month and ce.expense_on < v_mend), 0),
    'refunds', jsonb_build_object(
        'paid_month_cents', coalesce((select sum(r.amount_cents) from refunds r join bookings b on b.id = r.booking_id
                                       where r.status = 'paid' and not b.is_test and app.local_date(r.paid_at) >= v_month and app.local_date(r.paid_at) < v_mend), 0),
        'owed_cents', coalesce((select sum(r.amount_cents) from refunds r join bookings b on b.id = r.booking_id where r.status in ('pending_approval', 'approved', 'processing', 'failed') and not b.is_test), 0),
        'owed_count', (select count(*) from refunds r join bookings b on b.id = r.booking_id where r.status in ('pending_approval', 'approved', 'processing', 'failed') and not b.is_test)))
    into v_out;

  return jsonb_build_object(
    'as_of', now(), 'today', v_today, 'month', v_month, 'provider', s.bank_data_provider, 'unmatched_days', s.finance_bank_unmatched_days,
    'bank', jsonb_build_object(
      'accounts', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'nickname', a.nickname, 'last4', a.account_last4, 'currency', a.currency, 'provider', a.provider,
                    'balance_cents', bb.balance_cents, 'as_of', bb.as_of, 'source', bb.source, 'days_old', v_today - bb.as_of,
                    'last_import_at', (select max(i.created_at) from bank_imports i where i.bank_account_id = a.id)) order by a.created_at)
                  from bank_accounts a
                  left join lateral (select x.* from bank_balances x where x.bank_account_id = a.id order by x.as_of desc, x.created_at desc limit 1) bb on true
                 where a.active), '[]'::jsonb),
      'total_cad_cents', coalesce((select sum(bb.balance_cents) from bank_accounts a
                  join lateral (select x.balance_cents from bank_balances x where x.bank_account_id = a.id order by x.as_of desc, x.created_at desc limit 1) bb on true
                 where a.active and a.currency = 'CAD'), 0),
      'stripe_payouts_open', coalesce((select jsonb_agg(jsonb_build_object('ref', pr.processor_payout_ref, 'paid_on', pr.paid_on, 'amount_cents', pr.amount_cents) order by pr.paid_on desc)
                  from (select * from payout_reconciliations x where x.processor = 'stripe' and x.paid_on >= v_today - 14
                          and not exists (select 1 from bank_lines l where l.status = 'matched' and l.matched_table = 'payout_reconciliations' and l.matched_id = x.id)
                        order by x.paid_on desc limit 10) pr), '[]'::jsonb)),
    'money_in', jsonb_build_object(
      'month_rentals_cents', coalesce((select sum(py.amount_cents) from payments py join bookings b on b.id = py.booking_id
                  where py.status = 'succeeded' and py.kind in ('charge', 'capture') and py.purpose not in ('deposit', 'tip', 'owner_upfront', 'owner_fees')
                    and not b.is_test and not b.is_placeholder and app.local_date(py.processed_at) >= v_month and app.local_date(py.processed_at) < v_mend), 0),
      'month_owner_fees_cents', coalesce((select sum(py.amount_cents) from payments py left join owners o on o.id = py.owner_id
                  where py.status = 'succeeded' and py.kind = 'charge' and py.purpose in ('owner_upfront', 'owner_fees') and not coalesce(o.is_test, false)
                    and app.local_date(py.processed_at) >= v_month and app.local_date(py.processed_at) < v_mend), 0),
      'month_insurers_cents', coalesce((select sum(ii.paid_cents) from insurer_invoices ii where ii.paid_at is not null
                  and app.local_date(ii.paid_at) >= v_month and app.local_date(ii.paid_at) < v_mend), 0),
      'month_invoices_cents', coalesce((select sum(ip.amount_cents) from partner_invoice_payments ip join partner_invoices pi on pi.id = ip.invoice_id
                  where ip.voided_at is null and pi.status <> 'void' and ip.received_on >= v_month and ip.received_on < v_mend), 0),
      'month_tips_cents', coalesce((select sum(t.amount_cents) from tips t where t.status = 'paid' and app.local_date(t.paid_at) >= v_month and app.local_date(t.paid_at) < v_mend), 0)),
    'deposits', (select jsonb_build_object(
        'cash_cents', coalesce(sum(greatest(0, greatest(dp.captured_cents, case when dp.method = 'charged' then dp.amount_cents else 0 end) - dp.applied_cents - dp.released_cents))
                                 filter (where dp.method <> 'card_hold' or dp.status = 'captured'), 0),
        'holds_cents', coalesce(sum(dp.amount_cents) filter (where dp.method = 'card_hold' and dp.status = 'held'), 0),
        'held_back_cents', coalesce(sum(dp.held_back_cents), 0),
        'count', count(*),
        'release_late', count(*) filter (where dp.release_due_on < v_today))
       from deposits dp join bookings b on b.id = dp.booking_id
      where dp.status in ('held', 'captured') and not b.is_test and not b.is_placeholder),
    'insurers', (select jsonb_build_object(
        'total_cents', coalesce(sum(x.balance_cents), 0), 'count', count(*),
        'buckets', jsonb_build_object(
          'd0_30', coalesce(sum(x.balance_cents) filter (where x.days <= 30), 0), 'd31_60', coalesce(sum(x.balance_cents) filter (where x.days between 31 and 60), 0),
          'd61_90', coalesce(sum(x.balance_cents) filter (where x.days between 61 and 90), 0), 'd90', coalesce(sum(x.balance_cents) filter (where x.days > 90), 0)),
        'rows', coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'invoice_number', x.invoice_number, 'insurer', x.insurer, 'booking_number', x.booking_number,
                   'claim_number', x.claim_number, 'total_cents', x.total_cents, 'balance_cents', x.balance_cents, 'sent_on', x.sent_on, 'days', x.days) order by x.days desc), '[]'::jsonb))
       from (select ii.id, ii.invoice_number, ins.name as insurer, b.booking_number, ii.claim_number, ii.total_cents, ii.balance_cents,
                    app.local_date(ii.sent_at) as sent_on, v_today - app.local_date(ii.sent_at) as days
               from insurer_invoices ii join insurers ins on ins.id = ii.insurer_id join bookings b on b.id = ii.booking_id
              where ii.status in ('sent', 'part_paid') and ii.balance_cents > 0 and not b.is_test) x),
    'renters_overdue', (select jsonb_build_object('total_cents', coalesce(sum(y.open_cents), 0), 'count', count(*),
        'rows', coalesce(jsonb_agg(jsonb_build_object('booking_number', y.booking_number, 'renter', y.renter, 'open_cents', y.open_cents, 'since', y.since, 'days', v_today - y.since) order by y.since), '[]'::jsonb))
       from (select b.booking_number, r.legal_name as renter, app.booking_balance_open(b.id) as open_cents,
                    min(bs.interest_starts_on) as since
               from booking_statements bs join bookings b on b.id = bs.booking_id join renters r on r.id = b.renter_id
              where bs.paid_at is null and bs.interest_starts_on is not null and bs.interest_starts_on <= v_today and not b.is_test and not b.is_placeholder
              group by b.id, b.booking_number, r.legal_name) y
      where y.open_cents > 0),
    'money_out', v_out,
    'hst', v_hst,
    'pnl', (select coalesce(jsonb_agg(jsonb_build_object('month', m.m,
        'in_cents', m.in_c, 'refunds_cents', m.ref_c, 'payouts_cents', m.po_c, 'commissions_cents', m.com_c, 'expenses_cents', m.exp_c,
        'net_cents', m.in_c - m.ref_c - m.po_c - m.com_c - m.exp_c, 'statement_net_cents', m.st_c) order by m.m), '[]'::jsonb)
       from (select g.m,
               coalesce((select sum(py.amount_cents) from payments py left join bookings b on b.id = py.booking_id left join owners o on o.id = py.owner_id
                          where py.status = 'succeeded' and py.kind in ('charge', 'capture') and py.purpose not in ('deposit', 'tip')
                            and not coalesce(b.is_test, false) and not coalesce(b.is_placeholder, false) and not coalesce(o.is_test, false)
                            and py.processed_at >= app.local_midnight(g.m) and py.processed_at < app.local_midnight((g.m + interval '1 month')::date)), 0)
               + coalesce((select sum(ii.paid_cents) from insurer_invoices ii where ii.paid_at >= app.local_midnight(g.m) and ii.paid_at < app.local_midnight((g.m + interval '1 month')::date)), 0)
               + coalesce((select sum(ip.amount_cents) from partner_invoice_payments ip join partner_invoices pi on pi.id = ip.invoice_id
                            where ip.voided_at is null and pi.status <> 'void' and ip.received_on >= g.m and ip.received_on < (g.m + interval '1 month')::date), 0) as in_c,
               coalesce((select sum(r.amount_cents) from refunds r join bookings b on b.id = r.booking_id where r.status = 'paid' and not b.is_test
                          and r.paid_at >= app.local_midnight(g.m) and r.paid_at < app.local_midnight((g.m + interval '1 month')::date)), 0) as ref_c,
               -- 7448: a staff pay transfer is in Expenses (the pay) and Commissions already, a partner's commission transfer in Commissions
               coalesce((select sum(po.amount_cents) from payouts po where po.status = 'paid' and po.kind not in ('staff_pay', 'partner_commission')
                          and po.paid_at >= app.local_midnight(g.m) and po.paid_at < app.local_midnight((g.m + interval '1 month')::date)), 0) as po_c,
               coalesce((select sum(x.amount_cents) from staff_commission_payouts x where x.paid_on >= g.m and x.paid_on < (g.m + interval '1 month')::date), 0)
               + coalesce((select sum(x.amount_cents) from referral_partner_payouts x where x.paid_on >= g.m and x.paid_on < (g.m + interval '1 month')::date), 0) as com_c,
               coalesce((select sum(ce.amount_cents + ce.hst_cents) from company_expenses ce where ce.voided_at is null and ce.expense_on >= g.m and ce.expense_on < (g.m + interval '1 month')::date), 0) as exp_c,
               (select csl.company_net_cents from company_statements cs join company_statement_lines csl on csl.statement_id = cs.id and csl.level = 'total'
                 where cs.statement_month = g.m limit 1) as st_c
             from (select (v_month - make_interval(months => k))::date as m from generate_series(0, 11) k) g) m),
    'reconciliation', (select jsonb_build_object('total', count(*), 'matched', count(*) filter (where status = 'matched'),
        'auto', count(*) filter (where status = 'matched' and matched_auto), 'ignored', count(*) filter (where status = 'ignored'),
        'unmatched', count(*) filter (where status = 'unmatched'),
        'unmatched_in_cents', coalesce(sum(amount_cents) filter (where status = 'unmatched' and amount_cents > 0), 0),
        'unmatched_out_cents', coalesce(-sum(amount_cents) filter (where status = 'unmatched' and amount_cents < 0), 0),
        'oldest_unmatched', min(posted_on) filter (where status = 'unmatched'))
       from bank_lines));
end $function$;

CREATE OR REPLACE FUNCTION app.invoices_read(p_by uuid, p jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'app', 'pg_temp'
AS $function$
declare
  v_renter uuid;
  v_owner uuid;
begin
  if not app.partner_invoice_may(p_by) then raise exception 'Finance or an Admin sees invoices' using errcode = '42501'; end if;
  if nullif(p ->> 'id', '') is not null then
    if not exists (select 1 from partner_invoices i where i.id::text = p ->> 'id') then raise exception 'Invoice not found' using errcode = 'P0002'; end if;
    return app.partner_invoice_json((p ->> 'id')::uuid);
  end if;
  -- 7448 (REQ-978 edit 25): the New invoice button on a booking or a claim opens the form with who it is for
  if jsonb_typeof(p -> 'prefill') = 'object' then
    select b.renter_id into v_renter from bookings b where b.booking_number = upper(btrim(p #>> '{prefill,booking}'));
    if nullif(p #>> '{prefill,claim}', '') is not null then
      select case when c.recover_from = 'owner' then null else c.renter_id end, case when c.recover_from = 'owner' then coalesce(c.owner_id, v.owner_id) end into v_renter, v_owner
        from company_claims c left join vehicles v on v.id = c.vehicle_id where c.claim_number = upper(btrim(p #>> '{prefill,claim}')) and coalesce(c.recover_from, '') <> 'insurer';
    end if;
    v_owner := coalesce(v_owner, (select o.id from owners o where o.id::text = p #>> '{prefill,owner}'));
    return coalesce((select jsonb_build_object('to_name', r.legal_name, 'to_email', r.email, 'to_phone', r.mobile,
                       'to_address', nullif(concat_ws(', ', nullif(btrim(r.address_line1), ''), nullif(btrim(r.city), ''), nullif(btrim(concat_ws(' ', r.province, r.postal_code)), '')), '')) from renters r where r.id = v_renter),
                    (select jsonb_build_object('to_name', coalesce(nullif(btrim(o.corporation_name), ''), o.legal_name), 'to_email', o.email, 'to_phone', o.phone) from owners o where o.id = v_owner), '{}'::jsonb);
  end if;
  return (with f as (
      select x.* from partner_invoices x where x.partner_id is null
         and (nullif(p ->> 'booking', '') is null or x.booking_id = (select b.id from bookings b where b.booking_number = upper(btrim(p ->> 'booking')) or b.id::text = p ->> 'booking'))
         and (nullif(p ->> 'vehicle_id', '') is null or x.vehicle_id::text = p ->> 'vehicle_id')
         and (nullif(p ->> 'owner_id', '') is null or x.owner_id::text = p ->> 'owner_id')
         and (nullif(p ->> 'claim', '') is null or x.company_claim_id = (select c.id from company_claims c where c.claim_number = upper(btrim(p ->> 'claim')) or c.id::text = p ->> 'claim')))
    select jsonb_build_object(
      'rows', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'invoice_number', i.invoice_number, 'state', app.partner_invoice_state(i), 'to_name', i.to_name,
                 'booking_number', (select b.booking_number from bookings b where b.id = i.booking_id), 'vehicle', i.vehicle,
                 'claim_number', (select c.claim_number from company_claims c where c.id = i.company_claim_id),
                 'issued_on', i.issued_on, 'due_on', i.due_on, 'total_cents', i.total_cents, 'paid_cents', i.paid_cents,
                 'balance_cents', case when i.status = 'void' then 0 else greatest(i.total_cents - i.paid_cents, 0) end, 'created_at', i.created_at) order by i.created_at desc)
         from (select y.* from partner_invoices y where y.id in (select f.id from f) order by y.created_at desc limit 300) i), '[]'::jsonb),
      -- the totals are of the same invoices the list shows (a booking's, a car's or a claim's), sent ones only
      'totals', (select jsonb_build_object('invoiced_cents', coalesce(sum(i.total_cents), 0), 'received_cents', coalesce(sum(i.paid_cents), 0),
                   'outstanding_cents', coalesce(sum(greatest(i.total_cents - i.paid_cents, 0)), 0), 'overdue', count(*) filter (where app.partner_invoice_state(i) = 'overdue'))
                   from partner_invoices i where i.status = 'sent' and i.id in (select f.id from f))));
end $function$;

CREATE OR REPLACE FUNCTION app.partner_invoice_void(p_by uuid, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app', 'pg_temp'
AS $function$
begin
  if exists (select 1 from partner_invoice_payments x where x.invoice_id::text = p ->> 'id' and x.voided_at is null
      and (x.method = 'card' or x.processor_payment_id is not null)) then
    raise exception 'This invoice was paid by card: an Admin refunds the card payment first (Admin To do), then it can be voided' using errcode = '23514';
  end if;
  -- 7448: money recorded on it would leave every total: the payment is voided first
  if exists (select 1 from partner_invoice_payments x where x.invoice_id::text = p ->> 'id' and x.voided_at is null) then
    raise exception 'This invoice has a payment recorded on it. Void the payment first, then the invoice' using errcode = '23514';
  end if;
  return app.partner_invoice_void_pre6461c(p_by, p);
end $function$;
