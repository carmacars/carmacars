-- 7530 (REQ-974, co-owner doc 2 edit 18, Dec 7 2026): per-car monthly earnings. "Admin Earnings section: pick car and month, see every
-- dollar", a page of all cars for the month sorted by earnings, the owner's own view, CSV and PDF, "every figure ties to a booking or
-- payment". Built Dec 12 as 6576 and never merged; brought up to date Dec 24.
--
-- One source of lines (app.car_money_lines), read by every view, the CSV and the PDF:
--   Money in   the renter charges of each booking, by fee group (6570, app.booking_fee_breakdown, the same read the fee breakdown of
--              REQ-973 uses), insurance replacement rentals as one line, what the owner was billed (owner invoices) or charged from payouts (owner deductions), partner kickbacks
--              received, and claim money recovered.
--   Money out  the owner's share and the referral kickback of each booking (its split), the company expenses noted on the car
--              (receipts, partner rental cost, maintenance, field spending), repair costs CarmaCars paid, claim costs and claim money
--              paid out, and tolls and tickets CarmaCars paid to the authority.
--   Memo       HST, paid, paid from the deposit, still owed and the management fee (part of what CarmaCars kept), never added up.
-- A booking counts in the month it ends (its return date in Toronto, the date 6570 uses); one still on rent shows as in progress. A
-- cost counts on its own date (expense date, repair date, ledger date, the day the toll was paid). Every line names its booking,
-- invoice, expense, repair, claim or ticket. What was refunded to the renter comes off money in. A booking still on rent whose split is
-- not worked out yet is a memo until it ends. Before HST (a cost is as on its receipt). Test bookings are left out.
-- Double counting avoided on purpose: a receipt on a company claim is a company expense, so the claim's copy of it is skipped; a repair
-- cost on an insurance claim whose ledger has repair entries is skipped (the ledger has it); a claim recovery from the renter of a
-- claim tied to a booking is a booking charge already; the deposit only pays charges already counted (memo).
-- Owners (portal): only their own cars and their own bookings that count for them (2480), their share and the management fee; the fee
-- groups follow the 1830 privacy rule through app.owner_redact_for (only a shareholder sees protection and young driver), and only a
-- shareholder sees what the renter was charged and paid (REQ-973).
set local check_function_bodies = off;

-- ================================================================ 1. the lines
create function app.car_money_lines(p_from date, p_to date, p_vehicle uuid default null)
returns table (vehicle_id uuid, kind text, line text, on_date date, cents bigint, booking_id uuid, booking_number text,
               source text, source_id uuid, ref text, note text)
language sql stable security definer set search_path = public, app, pg_temp as $$
  with r as (
    select x.*, b.bill_to, b.is_test, x.status in ('confirmed', 'on_rent') as not_ended,
           -- not ended and no split yet: the owner's share is not known, so nothing of it is money in or kept
           x.status in ('confirmed', 'on_rent') and not x.has_split as pending,
           -- what went back to the renter of the charges still on the booking, before HST: never more than the payments now fall short
           -- by, so a duplicate payment returned, or a charge voided and refunded, is not taken off twice
           case when x.total_cents > 0 then round(least(coalesce(rf.cents, 0) * x.total_cents / greatest(coalesce(tt.cents, 0), 1), greatest(x.owing_cents, 0))::numeric
                                                  * x.charged_cents / x.total_cents)::bigint else 0 end as refunded_cents
      from app.booking_fee_breakdown(p_from, p_to, null, p_vehicle, null, null, true) x
      join bookings b on b.id = x.booking_id
      left join lateral (select sum(f.amount_cents)::numeric as cents from refunds f where f.booking_id = x.booking_id and f.status = 'paid') rf on true
      left join lateral (select sum(l.amount_cents + l.hst_cents)::numeric as cents from booking_line_items l
                          where l.booking_id = x.booking_id and l.voided_at is null and l.charged_to_renter) tt on true
     where not coalesce(b.is_test, false)
  ),
  claim_ledger as (
    select c.vehicle_id, c.id as claim_id, c.claim_number, c.booking_id as claim_booking, e.kind, e.direction, e.amount_cents, e.entry_date,
           e.description, e.line_item_id
      from claim_ledger_entries e join claims c on c.id = e.claim_id
     where e.entry_date between p_from and p_to and (p_vehicle is null or c.vehicle_id = p_vehicle)
  ),
  co_claim as (
    select c.vehicle_id, c.claim_number, c.booking_id as claim_booking, i.*
      from company_claim_items i join company_claims c on c.id = i.claim_id
     where i.voided_at is null and i.amount_cents is not null and i.on_date between p_from and p_to
       and (p_vehicle is null or c.vehicle_id = p_vehicle)
  )
  -- the renter charges, by fee group (an insurance replacement that is not the owner's revenue: one line)
  select r.vehicle_id, 'in', case when not r.counts_for_owner and coalesce(r.bill_to, 'renter') <> 'renter' then 'insurance_replacement' else g.key end,
         r.ends_on, sum(g.value::bigint)::bigint, r.booking_id, r.booking_number, 'booking', r.booking_id, r.booking_number,
         case when r.not_ended then 'not ended yet' end
    from r cross join lateral jsonb_each_text(r.buckets) g
   where not r.pending
   group by r.vehicle_id, 2, 3, r.ends_on, r.booking_id, r.booking_number, r.not_ended
  union all
  select r.vehicle_id, 'in', 'refunded', r.ends_on, -r.refunded_cents, r.booking_id, r.booking_number, 'booking', r.booking_id, r.booking_number, null
    from r where not r.pending and r.refunded_cents > 0
  union all
  select r.vehicle_id, 'memo', 'not_ended', r.ends_on, r.charged_cents, r.booking_id, r.booking_number, 'booking', r.booking_id, r.booking_number, 'not ended yet'
    from r where r.pending
  -- the split: the owner's share and the referral kickback come out; the management fee is a memo (part of what CarmaCars kept)
  union all
  select r.vehicle_id, 'out', 'owner_share', r.ends_on, r.owner_payout_cents, r.booking_id, r.booking_number, 'booking', r.booking_id, r.booking_number,
         coalesce(r.statement_number, case when r.has_split then 'not on a statement yet' end)
    from r where r.has_split and coalesce(r.owner_payout_cents, 0) <> 0
  union all
  select r.vehicle_id, 'out', 'referral_kickback', r.ends_on, r.kickback_cents, r.booking_id, r.booking_number, 'booking', r.booking_id, r.booking_number, null
    from r where coalesce(r.kickback_cents, 0) <> 0
  union all
  select r.vehicle_id, 'memo', m.line, r.ends_on, m.cents, r.booking_id, r.booking_number, 'booking', r.booking_id, r.booking_number, null
    from r cross join lateral (values ('management_fee', case when r.has_split then r.company_share_cents end), ('hst', r.hst_cents),
                                      ('paid', r.paid_cents), ('deposit_applied', r.deposit_applied_cents), ('owing', r.owing_cents - r.refunded_cents - case when r.refunded_cents > 0 then round(r.refunded_cents::numeric * r.hst_cents / greatest(r.charged_cents, 1))::bigint else 0 end)) m(line, cents)
   where coalesce(m.cents, 0) <> 0
  -- what the owner was billed for the car (insurance fee, tracker, registration, owner-use charges)
  union all
  select i.vehicle_id, 'in', 'owner_fees', i.billing_date, i.fees_cents + i.late_fee_cents, null, null, 'owner_invoice', i.id, i.invoice_number,
         coalesce(i.title, replace(i.kind, '_', ' '))
    from owner_invoices i
   where i.status not in ('draft', 'void') and i.billing_date between p_from and p_to and (p_vehicle is null or i.vehicle_id = p_vehicle)
     and i.fees_cents + i.late_fee_cents <> 0
  -- charges taken from the owner's payouts (owner-use tolls and tickets, plate renewal, their share of a refund, ...); invoiced ones are owner invoices
  union all
  select d.vehicle_id, 'in', 'owner_charges', d.incurred_on, d.amount_cents - d.hst_cents, d.booking_id, (select b.booking_number from bookings b where b.id = d.booking_id),
         'owner_deduction', d.id, replace(d.kind, '_', ' '), d.description
    from owner_deductions d
   where d.vehicle_id is not null and d.status in ('open', 'deducted', 'paid') and d.owner_invoice_id is null
     and d.kind <> 'owner_kept_cash' -- the rental the owner was paid in cash for is a booking charge already (6606)
     and d.incurred_on between p_from and p_to and (p_vehicle is null or d.vehicle_id = p_vehicle)
  -- partner kickbacks received (body shop, tow, storage), before HST
  union all
  select k.vehicle_id, 'in', 'partner_kickbacks', k.on_date, k.amount_cents, null, null, 'partner_invoice', k.invoice_id, k.invoice_number,
         k.line || coalesce(', ' || k.partner, '')
    from app.kickback_rows(p_from, p_to) k
   where k.vehicle_id is not null and (p_vehicle is null or k.vehicle_id = p_vehicle) and k.amount_cents <> 0
  -- insurance claims (0008): money recovered, costs, and money paid out of the claim
  union all
  select l.vehicle_id,
         case when l.direction = 'in' then 'in' else 'out' end,
         case when l.direction = 'in' then 'claim_recovered'
              when l.kind in ('owner_profit_share', 'owner_balance', 'lender_payment') then 'claim_paid_out' else 'claim_costs' end,
         l.entry_date, l.amount_cents, l.claim_booking, (select b.booking_number from bookings b where b.id = l.claim_booking),
         'claim', l.claim_id, l.claim_number, coalesce(l.description, replace(l.kind, '_', ' '))
    from claim_ledger l
   where l.kind not in ('company_setoff', 'company_surplus')
     and not (l.kind in ('renter_deductible', 'renter_at_cost', 'renter_coverage_payment') and l.line_item_id is not null)
  -- our own claims (6461): costs paid and money recovered
  union all
  select c.vehicle_id, case when c.kind = 'recovery' then 'in' else 'out' end, case when c.kind = 'recovery' then 'claim_recovered' else 'claim_costs' end,
         c.on_date, c.amount_cents, c.claim_booking, (select b.booking_number from bookings b where b.id = c.claim_booking),
         'company_claim', c.claim_id, c.claim_number, coalesce(c.description, c.vendor, c.kind)
    from co_claim c
   where (c.kind in ('invoice', 'receipt', 'cost') and c.expense_entry_id is null)
      or (c.kind = 'recovery' and not (c.from_party = 'renter' and c.claim_booking is not null))
  -- company expenses noted on the car (receipts, partner rental cost, maintenance, field spending)
  union all
  select e.vehicle_id, 'out', case when e.category = 'partner_rental_cost' then 'partner_cost' else 'expenses' end, e.expense_on, e.amount_cents,
         coalesce(pb.id, ee.booking_id), coalesce(pb.booking_number, eb.booking_number), 'expense', e.id, cat.label, e.description
    from company_expenses e
    left join company_expense_categories cat on cat.code = e.category
    left join bookings pb on pb.partner_cost_expense_id = e.id
    left join lateral (select x.booking_id from expense_entries x where x.company_expense_id = e.id and x.booking_id is not null limit 1) ee on true
    left join bookings eb on eb.id = ee.booking_id
   where e.voided_at is null and e.vehicle_id is not null and e.expense_on between p_from and p_to and (p_vehicle is null or e.vehicle_id = p_vehicle)
  -- repair costs CarmaCars paid (0581), unless an insurance claim's ledger already carries its repairs
  union all
  select x.vehicle_id, 'out', 'repairs', x.on_date, x.amount_cents, null, null, 'repair', x.id, coalesce(x.claim_number, x.vendor), x.description
    from app.repair_rows(p_from, p_to) x
   where x.paid_by = 'company' and (p_vehicle is null or x.vehicle_id = p_vehicle) and x.amount_cents <> 0
     and not (x.claim_id is not null and exists (select 1 from claim_ledger_entries e where e.claim_id = x.claim_id and e.kind = 'repair'))
  -- tolls and tickets CarmaCars paid to the authority (the renter's charge for it is a booking line)
  union all
  select t.vehicle_id, 'out', 'tolls_paid', app.local_date(t.paid_by_company_at), t.amount_cents, t.booking_id,
         (select b.booking_number from bookings b where b.id = t.booking_id), 'toll', t.id, coalesce(t.notice_number, t.kind), t.authority
    from toll_tickets t
   where t.vehicle_id is not null and t.paid_by_company_at is not null and t.amount_cents > 0
     and app.local_date(t.paid_by_company_at) between p_from and p_to and (p_vehicle is null or t.vehicle_id = p_vehicle)
$$;

-- ================================================================ 2. Admin and Finance: one car, or every car, for a month
create function app.car_earnings_month(p jsonb) returns date
language sql immutable set search_path = public, app, pg_temp as $$
  select case when coalesce(p ->> 'month', '') ~ '^\d{4}-(0[1-9]|1[0-2])(-\d{2})?$' then date_trunc('month', (left(p ->> 'month', 7) || '-01')::date)::date
              else date_trunc('month', app.today())::date end
$$;

create function app.car_earnings_read(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_month date := app.car_earnings_month(p);
  v_end date := (app.car_earnings_month(p) + interval '1 month - 1 day')::date;
  v_car uuid := nullif(p ->> 'vehicle', '')::uuid;
  v vehicles;
  v_added date;
  v_lines jsonb;
  v_since jsonb;
begin
  if not app.user_runs_finance(p_by) then raise exception 'Only an Admin or Finance reads car earnings' using errcode = '42501'; end if;
  if v_car is null then
    -- every car with money in the month, and every car still in the fleet (an idle car shows at $0)
    return jsonb_build_object('month', v_month, 'month_end', v_end,
      'cars', coalesce((
        select jsonb_agg(c order by (c ->> 'kept_cents')::bigint desc, (c ->> 'in_cents')::bigint desc, c ->> 'name') from (
          select jsonb_build_object('vehicle_id', vv.id, 'name', app.vehicle_name(vv.id), 'plate', vv.plate, 'fleet_number', vv.fleet_number,
                   'supply_type', vv.supply_type, 'owner_name', o.legal_name, 'status', vv.status,
                   'bookings', coalesce(s.bookings, 0), 'in_cents', coalesce(s.in_cents, 0), 'owner_share_cents', coalesce(s.owner_share_cents, 0),
                   'other_costs_cents', coalesce(s.out_cents, 0) - coalesce(s.owner_share_cents, 0), 'out_cents', coalesce(s.out_cents, 0),
                   'kept_cents', coalesce(s.in_cents, 0) - coalesce(s.out_cents, 0), 'management_fee_cents', coalesce(s.fee_cents, 0)) as c
            from vehicles vv
            left join owners o on o.id = vv.owner_id
            left join (select l.vehicle_id, count(distinct l.booking_id) filter (where l.source = 'booking') as bookings,
                              sum(l.cents) filter (where l.kind = 'in') as in_cents, sum(l.cents) filter (where l.kind = 'out') as out_cents,
                              sum(l.cents) filter (where l.line = 'owner_share') as owner_share_cents,
                              sum(l.cents) filter (where l.line = 'management_fee') as fee_cents
                         from app.car_money_lines(v_month, v_end) l group by l.vehicle_id) s on s.vehicle_id = vv.id
           where not coalesce(vv.is_sample, false)
             and (s.vehicle_id is not null
              or (vv.retired_at is null and vv.status::text not in ('exited', 'total_loss', 'declined')
                  and coalesce(vv.enrollment_date, app.local_date(vv.created_at)) <= v_end))) x), '[]'::jsonb));
  end if;

  select * into v from vehicles where id = v_car;
  if v.id is null then raise exception 'Car not found' using errcode = 'P0002'; end if;
  v_added := least(coalesce(v.enrollment_date, app.local_date(v.created_at)), app.local_date(v.created_at));
  select coalesce(jsonb_agg(to_jsonb(l) - 'vehicle_id' order by l.on_date, l.booking_number nulls last, l.kind, l.line), '[]'::jsonb) into v_lines
    from app.car_money_lines(v_month, v_end, v_car) l;
  -- the running total since the car was added, line by line
  select coalesce(jsonb_agg(jsonb_build_object('kind', s.kind, 'line', s.line, 'cents', s.cents)), '[]'::jsonb) into v_since
    from (select l.kind, l.line, sum(l.cents)::bigint as cents from app.car_money_lines(least(v_added, v_month, date '2000-01-01'), v_end, v_car) l group by l.kind, l.line) s;
  return jsonb_build_object('month', v_month, 'month_end', v_end, 'added_on', v_added,
    'car', jsonb_build_object('vehicle_id', v.id, 'name', app.vehicle_name(v.id), 'plate', v.plate, 'fleet_number', v.fleet_number,
                              'supply_type', v.supply_type, 'owner_id', v.owner_id, 'owner_name', (select o.legal_name from owners o where o.id = v.owner_id)),
    'lines', v_lines, 'since', v_since,
    'bookings', coalesce((
      select jsonb_agg(jsonb_build_object('booking_id', b.id, 'booking_number', b.booking_number, 'status', b.status, 'pickup_at', b.pickup_at,
                 'return_at', b.return_at, 'in_progress', b.status::text in ('confirmed', 'on_rent'), 'insurer', coalesce(b.bill_to, 'renter') <> 'renter')
               order by b.return_at, b.booking_number)
        from bookings b where b.id in (select (l ->> 'booking_id')::uuid from jsonb_array_elements(v_lines) l where l ->> 'source' = 'booking')), '[]'::jsonb),
    'cars', (select coalesce(jsonb_agg(jsonb_build_object('vehicle_id', c.id, 'name', app.vehicle_name(c.id), 'plate', c.plate) order by app.vehicle_name(c.id), c.plate), '[]'::jsonb)
               from vehicles c where c.retired_at is null or c.id = v_car));
end $$;

-- ================================================================ 3. the owner: their own cars, what is theirs
create function app.owner_car_earnings(p_by uuid, p_month date default null, p_vehicle uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  o owners;
  v_month date := date_trunc('month', coalesce(p_month, app.today()))::date;
  v_end date := (date_trunc('month', coalesce(p_month, app.today())) + interval '1 month - 1 day')::date;
  v_sh boolean;
begin
  select * into o from owners where id = app.portal_owner_id(p_by);
  if o.id is null then raise exception 'Not an owner account' using errcode = '42501'; end if;
  v_sh := coalesce(o.is_shareholder, false);
  if p_vehicle is not null and not exists (select 1 from vehicles v where v.id = p_vehicle and v.owner_id = o.id)
     and not exists (select 1 from booking_splits s where s.vehicle_id = p_vehicle and s.owner_id = o.id) then
    raise exception 'Car not found' using errcode = 'P0002';
  end if;
  return (
    with r as (
      select x.* from app.booking_fee_breakdown(null, v_end, o.id, p_vehicle) x join bookings b on b.id = x.booking_id
       where not coalesce(b.is_test, false) and app.booking_owner_view(b) = 'full'
    ),
    cars as (
      select v.id, app.vehicle_name(v.id) as name, v.plate, least(coalesce(v.enrollment_date, app.local_date(v.created_at)), app.local_date(v.created_at)) as added
        from vehicles v
       where (p_vehicle is null or v.id = p_vehicle)
         and (v.id in (select r.vehicle_id from r where r.ends_on >= v_month)
              or (v.owner_id = o.id and v.status::text not in ('exited', 'total_loss', 'declined') and v.retired_at is null))
    )
    select jsonb_build_object('month', v_month, 'month_end', v_end, 'shareholder', v_sh, 'owner_name', o.legal_name,
      'cars', coalesce(jsonb_agg(jsonb_build_object(
        'vehicle_id', c.id, 'name', c.name, 'plate', c.plate, 'added_on', c.added,
        'bookings', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                     'booking_id', r.booking_id, 'booking_number', r.booking_number, 'pickup_at', r.pickup_at, 'return_at', r.return_at,
                     'in_progress', r.status in ('confirmed', 'on_rent'),
                     -- a regular owner sees only the groups that make their revenue (1830); a shareholder every fee (REQ-973)
                     'groups', case when v_sh then r.buckets
                                    -- a partner paid its own rate never sees the renter's price (0361, 6434)
                                    when app.partner_purchase(r.vehicle_id) or exists (select 1 from booking_splits sp where sp.booking_id = r.booking_id and sp.vehicle_id = r.vehicle_id and sp.partner_rate_basis) then null
                                    else (select jsonb_object_agg(g.key, g.value) from jsonb_each(r.buckets) g where g.key in ('rental', 'extension', 'extra_km')) end, 'owner_revenue_cents', r.owner_revenue_cents,
                     'management_fee_cents', r.company_share_cents, 'owner_payout_cents', r.owner_payout_cents, 'statement_number', r.statement_number,
                     'charged_cents', case when v_sh then r.charged_cents end, 'hst_cents', case when v_sh then r.hst_cents end,
                     'paid_cents', case when v_sh then r.paid_cents end, 'owing_cents', case when v_sh then r.owing_cents end,
                     'fees', case when v_sh then r.fees end)) order by r.return_at, r.booking_number)
                    from r where r.vehicle_id = c.id and r.ends_on between v_month and v_end), '[]'::jsonb),
        'month', (select jsonb_strip_nulls(jsonb_build_object('bookings', count(*), 'owner_revenue_cents', coalesce(sum(r.owner_revenue_cents), 0),
                     'management_fee_cents', coalesce(sum(r.company_share_cents), 0), 'owner_payout_cents', coalesce(sum(r.owner_payout_cents), 0),
                     'charged_cents', case when v_sh then coalesce(sum(r.charged_cents), 0) end))
                    from r where r.vehicle_id = c.id and r.ends_on between v_month and v_end),
        'since', (select jsonb_strip_nulls(jsonb_build_object('bookings', count(*), 'owner_revenue_cents', coalesce(sum(r.owner_revenue_cents), 0),
                     'management_fee_cents', coalesce(sum(r.company_share_cents), 0), 'owner_payout_cents', coalesce(sum(r.owner_payout_cents), 0),
                     'charged_cents', case when v_sh then coalesce(sum(r.charged_cents), 0) end))
                    from r where r.vehicle_id = c.id and r.ends_on <= v_end),
        'invoices', coalesce((select jsonb_agg(jsonb_build_object('invoice_number', i.invoice_number, 'billing_date', i.billing_date, 'kind', i.kind,
                     'title', i.title, 'fees_cents', i.fees_cents + i.late_fee_cents, 'status', i.status) order by i.billing_date, i.invoice_number)
                    from owner_invoices i where i.vehicle_id = c.id and i.owner_id = o.id and i.status not in ('draft', 'void')
                     and i.billing_date between v_month and v_end), '[]'::jsonb)
      ) order by c.name), '[]'::jsonb))
    from cars c);
end $$;

create function public.owner_portal_car_earnings(p_by uuid, p_month date default null, p_vehicle uuid default null) returns jsonb
language sql stable security invoker set search_path = public, app, pg_temp as $$
  select app.owner_redact_for(p_by, app.owner_car_earnings(p_by, p_month, p_vehicle))
$$;

-- ================================================================ 4. the door (Admin and Finance)
-- the door is patched at its start (7357's way), never by matching its text: later migrations changed that text
create function pg_temp.door_add(p_branch text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef('app.door(uuid, text, text, text, jsonb)'::regprocedure);
begin
  if position(E'AS $function$\nbegin\n' in d) = 0 then raise exception 'app.door does not start with begin: add the branch by hand'; end if;
  execute replace(d, E'AS $function$\nbegin\n', E'AS $function$\nbegin\n' || p_branch);
end $$;
select pg_temp.door_add($b$  if p_call in ('ops_read', 'admin_read') and p_name = 'car_earnings' then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return app.car_earnings_read(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
$b$);

-- ================================================================ 5. grants: the server only
do $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig from pg_proc p
            where (p.pronamespace = 'app'::regnamespace and p.proname in ('car_money_lines', 'car_earnings_month', 'car_earnings_read', 'owner_car_earnings'))
               or (p.pronamespace = 'public'::regnamespace and p.proname = 'owner_portal_car_earnings')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
    execute format('grant execute on function %s to service_role', r.sig);
  end loop;
end $$;
