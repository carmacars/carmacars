-- 6481: REQ-981 follow-up. After 6480 went live, the first and last month that an Admin recorded as paid (Admin > Today,
-- "Record the first and last month paid", Nov 8) still gave no "Prepaid first month" credit on those cars' monthly
-- invoices: the repair in 6480 found no prepaid month left to use. A prepaid row can be stale in two ways the code allows:
--  a. it was made from an upfront invoice that was later voided, so the paid replacement could not make its own (one row
--     per car and kind), and its amount and source are the voided invoice's;
--  b. its applied_cents counts credit lines that no longer exist on a live invoice (a voided invoice whose credit was not
--     released, or a line removed by a correction).
-- This resyncs every prepaid row with the facts, then runs the 6480 repair again:
--  1. applied_cents = the prepaid credit lines that point at it on invoices that are not void (never above the amount).
--  2. A row whose source invoice is void or a draft takes the car's live upfront invoice (any status but draft and void):
--     its source, amount and HST become that invoice's line for the same kind; a refund never paid out is cleared.
--  3. app.ensure_vehicle_prepaids for every car with a live upfront invoice, then app.req981_apply_missed_first_month().
-- Every changed row is written to the audit log, and the counts are raised as a notice for the deploy log.
-- SCHEMA_MARKER 6481. No applied migration is edited.

do $$
declare
  r record;
  v_applied bigint;
  v_n_applied integer := 0;
  v_n_source integer := 0;
  v_n_new integer := 0;
  v_out jsonb;
begin
  -- 2. a prepaid row left from a voided or draft upfront takes the car's live upfront invoice
  for r in
    select p.id, p.kind, p.amount_cents, p.applied_cents, p.refunded_cents, p.refunded_at, p.source_invoice_id, u.id as live_id, u.invoice_number as live_no,
           (select sum(l.amount_cents) from owner_invoice_lines l where l.owner_invoice_id = u.id and l.kind = p.kind) as live_amount,
           (select sum(l.hst_cents) from owner_invoice_lines l where l.owner_invoice_id = u.id and l.kind = p.kind) as live_hst
      from vehicle_prepaids p
      left join owner_invoices s on s.id = p.source_invoice_id
      join lateral (select x.id, x.invoice_number from owner_invoices x
                     where x.vehicle_id = p.vehicle_id and x.kind = 'upfront' and x.status not in ('draft', 'void')
                     order by x.created_at desc limit 1) u on true
     where (s.id is null or s.status in ('void', 'draft')) and u.id is distinct from p.source_invoice_id
  loop
    continue when r.live_amount is null;
    update vehicle_prepaids
       set source_invoice_id = r.live_id, hst_cents = coalesce(r.live_hst, 0),
           -- a refund never paid out (no refunded_at) belonged to the voided invoice
           refunded_cents = case when r.refunded_at is null then 0 else refunded_cents end,
           refund_due_since = case when r.refunded_at is null then null else refund_due_since end,
           amount_cents = greatest(r.live_amount, applied_cents + case when r.refunded_at is null then 0 else refunded_cents end)
     where id = r.id;
    insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
    values (null, 'req981_prepaid_source', 'vehicle_prepaids', r.id::text,
            jsonb_build_object('source_invoice_id', r.source_invoice_id, 'amount_cents', r.amount_cents, 'refunded_cents', r.refunded_cents),
            jsonb_build_object('source_invoice', r.live_no, 'amount_cents', r.live_amount, 'migration', '6481'));
    v_n_source := v_n_source + 1;
  end loop;

  -- 1. applied_cents from the credit lines that really use it
  for r in select p.id, p.applied_cents, p.amount_cents, p.refunded_cents from vehicle_prepaids p loop
    v_applied := coalesce((select -sum(l.amount_cents) from owner_invoice_lines l join owner_invoices i on i.id = l.owner_invoice_id
                            where l.vehicle_prepaid_id = r.id and l.kind = 'prepaid_credit' and i.status <> 'void'), 0);
    v_applied := least(greatest(v_applied, 0), r.amount_cents - r.refunded_cents);
    continue when v_applied = r.applied_cents;
    update vehicle_prepaids set applied_cents = v_applied where id = r.id;
    insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
    values (null, 'req981_prepaid_applied', 'vehicle_prepaids', r.id::text,
            jsonb_build_object('applied_cents', r.applied_cents), jsonb_build_object('applied_cents', v_applied, 'migration', '6481'));
    v_n_applied := v_n_applied + 1;
  end loop;

  -- 3. every car with a live upfront invoice has its two prepaid months, then the missed credits
  for r in select distinct vehicle_id from owner_invoices where kind = 'upfront' and status not in ('draft', 'void') loop
    v_n_new := v_n_new + app.ensure_vehicle_prepaids(r.vehicle_id);
  end loop;
  v_out := app.req981_apply_missed_first_month();
  raise notice '6481: % prepaid rows moved to the live upfront, % applied amounts corrected, % rows made, credits %',
    v_n_source, v_n_applied, v_n_new, v_out;
  -- what is still left: a draft or issued monthly invoice with no credit on a car whose upfront is live (numbers only)
  for r in select m.invoice_number, u.invoice_number as upfront_no, u.status as upfront_status,
                  (select string_agg(p.kind || ' amt ' || p.amount_cents || ' applied ' || p.applied_cents || ' refunded ' || p.refunded_cents
                                     || ' src ' || coalesce((select x.invoice_number || '/' || x.status from owner_invoices x where x.id = p.source_invoice_id), 'none'), '; ')
                     from vehicle_prepaids p where p.vehicle_id = m.vehicle_id) as prepaids
             from owner_invoices m
             join owner_invoices u on u.vehicle_id = m.vehicle_id and u.kind = 'upfront' and u.status not in ('draft', 'void')
            where m.kind = 'monthly' and m.status in ('draft', 'issued')
              and not exists (select 1 from owner_invoice_lines x where x.owner_invoice_id = m.id and x.kind = 'prepaid_credit')
            order by m.invoice_number
  loop
    raise notice '6481 left: % (upfront % %) prepaids: %', r.invoice_number, r.upfront_no, r.upfront_status, coalesce(r.prepaids, 'none');
  end loop;
end $$;
