-- 7355 (REQ-1260, REQ-1261; owner Dec 21 2026 21:22 UTC: "No the 2.5 is up front to cover first 1 and last 1.5. Each month,
-- he owes a full month. Don't make me repeat that every month."; 21:34 UTC: "Always count it from the 15th so if it's between
-- months then round it back usually. So for example, starting on 20th means ur on the batch from 5 days before"; and "Why are
-- some people being billed for insurance on the 12th and 15th? It's either the first month with a car so first and month
-- contributed to that month or it's a rollover from insurance not being paid from the previous month.")
-- Cause: the monthly invoice (0007 generate_owner_invoice, kept by every later wrapper) billed the start month by the day and
-- spent the prepaid first month on it, then credited "the unused part to the next charge", month after month, until it ran
-- out. [person 4]'s 2.5 months upfront (stored as $426 first and $284 last) paid October, November and part of December, so
-- December showed $151.16 and $233.61 instead of a full $284. The monthly run on the 15th also remade the previous month for
-- every car, so a month an Admin had voided came back as a new draft (INV-1424, 1425, 1430, 1436, 1441, 1452, 1462 on Dec 15).
--  1. app.insurance_batch_month(car): insurance months run from the 15th to the 14th; a car joins the batch of the 15th on
--     or before its start day (enrollment date). That batch month is the car's first month. The owner said "usually": an Admin
--     can set a car's first month instead (vehicles.insurance_first_month), for a car whose first rentals were kept off.
--  2. app.owner_invoice_first_month(invoice): the first month (and any month before it) is paid in full by the prepaid first
--     month (its Insurance Fee credited; drawn from the prepaid up to one month). Every later month is billed as a full
--     month at the car's Insurance Fee, never by the day, and gets no first-month credit. The exit month and the prepaid
--     last month are left as they are.
--  3. app.generate_owner_invoice: a new draft gets that rule. A past month that has a voided monthly invoice and no live one
--     is not remade by the run (an Admin remakes it by hand if it is owed): one bill per car per month.
-- SCHEMA_MARKER 7355. No applied migration is edited.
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

-- ================================================================ 1. the car's first (batch) month
alter table vehicles add column insurance_first_month date check (extract(day from insurance_first_month) = 1);
comment on column vehicles.insurance_first_month is
  'REQ-1260 (7355): set by an Admin when a car''s first insurance month is not the batch of the 15th on or before its enrollment date.';

create function app.insurance_batch_month(p_vehicle uuid) returns date
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(v.insurance_first_month,
                  case when extract(day from v.enrollment_date) >= 15 then date_trunc('month', v.enrollment_date)::date
                       else (date_trunc('month', v.enrollment_date) - interval '1 month')::date end)
    from vehicles v where v.id = p_vehicle and v.enrollment_date is not null
$$;
revoke all on function app.insurance_batch_month(uuid) from public, anon, authenticated;
grant execute on function app.insurance_batch_month(uuid) to service_role;

-- ================================================================ 2. one invoice by the rule
create function app.owner_invoice_first_month(p_invoice uuid) returns bigint
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  i owner_invoices;
  p vehicle_prepaids;
  q vehicle_prepaids;
  t vehicle_fee_history;
  ins owner_invoice_lines;
  v_batch date;
  v_end date;
  v_fee bigint;
  v_here bigint;
  v_want bigint := 0;
  v_open bigint;
begin
  select * into i from owner_invoices where id = p_invoice for update;
  if i.id is null or i.kind <> 'monthly' or i.status in ('void', 'paid', 'processing', 'retry_processing') then return null; end if;
  v_batch := app.insurance_batch_month(i.vehicle_id);
  if v_batch is null then return null; end if;
  v_end := app.vehicle_fee_end(i.vehicle_id);
  select * into p from vehicle_prepaids where vehicle_id = i.vehicle_id and kind = 'first_month_insurance';
  -- the batch month and every month after it, before the exit month: the full Insurance Fee from the 15th, never by the day
  -- (a month with flat monthly payment days keeps the base run's day count: those days carry no fee)
  if i.period_month >= v_batch and (v_end is null or i.period_month < date_trunc('month', v_end)::date)
     and app.flat_days(i.vehicle_id, i.period_month, (i.period_month + interval '1 month - 1 day')::date) = 0 then
    t := app.vehicle_terms(i.vehicle_id, greatest(i.period_month + 14, (select enrollment_date from vehicles where id = i.vehicle_id)));
    if t.id is not null then
      update owner_invoice_lines
         set amount_cents = t.insurance_fee_cents, hst_cents = case when hst_applies and amount_cents <> 0 then round(hst_cents::numeric * t.insurance_fee_cents / amount_cents)::bigint else 0 end,
             description = format('Insurance Fee, %s (a full month from the 15th)', to_char(i.period_month, 'FMMonth YYYY'))
       where owner_invoice_id = i.id and kind = 'insurance_fee' and amount_cents <> t.insurance_fee_cents;
      if i.period_month > v_batch then
        update owner_invoices set days_billed = days_in_month where id = i.id and days_billed is distinct from days_in_month;
      end if;
    end if;
  end if;
  select * into ins from owner_invoice_lines where owner_invoice_id = i.id and kind = 'insurance_fee' order by amount_cents desc limit 1;
  select coalesce(sum(amount_cents), 0) into v_fee from owner_invoice_lines where owner_invoice_id = i.id and kind = 'insurance_fee';
  v_here := (select coalesce(-sum(l.amount_cents), 0) from owner_invoice_lines l
              where l.owner_invoice_id = i.id and l.kind = 'prepaid_credit' and l.vehicle_prepaid_id = p.id);
  -- the batch month: the prepaid first month pays it, up to what is left of it
  if i.period_month <= v_batch and p.id is not null then
    v_want := greatest(least(v_fee, p.amount_cents - p.refunded_cents - p.applied_cents + v_here), 0);
  end if;
  if v_here <> v_want
     or exists (select 1 from owner_invoice_lines l where l.owner_invoice_id = i.id and l.kind = 'prepaid_credit'
                  and l.vehicle_prepaid_id is null and l.description like 'First month:%') then
    update vehicle_prepaids x set applied_cents = x.applied_cents + l.amount_cents
      from owner_invoice_lines l where l.owner_invoice_id = i.id and l.kind = 'prepaid_credit' and l.vehicle_prepaid_id = p.id and x.id = p.id;
    delete from owner_invoice_lines l where l.owner_invoice_id = i.id and l.kind = 'prepaid_credit' and l.vehicle_prepaid_id = p.id;
    if v_want > 0 then
      insert into owner_invoice_lines (owner_invoice_id, kind, description, amount_cents, hst_applies, hst_cents, vehicle_prepaid_id)
      values (i.id, 'prepaid_credit', format('Prepaid first month''s Insurance Fee applied (the batch of %s)', to_char(v_batch + 14, 'FMMonth FMDD')),
              -v_want, coalesce(ins.hst_applies, false),
              case when coalesce(ins.hst_applies, false) and ins.amount_cents <> 0 then -round(ins.hst_cents::numeric * v_want / ins.amount_cents)::bigint else 0 end, p.id);
      update vehicle_prepaids set applied_cents = applied_cents + v_want where id = p.id;
    end if;
  end if;
  -- a batch month before the start month has no invoice of its own: the prepaid first month is spent on it all the same
  -- (after this invoice's own first-month credit is taken off, so the base run's day count never hides it)
  if i.period_month > v_batch and p.id is not null
     and (select applied_cents from vehicle_prepaids where id = p.id) = 0
     and not exists (select 1 from owner_invoices x where x.vehicle_id = i.vehicle_id and x.kind = 'monthly' and x.period_month = v_batch and x.status <> 'void') then
    update vehicle_prepaids set applied_cents = least(amount_cents - refunded_cents, coalesce(t.insurance_fee_cents, amount_cents)) where id = p.id;
  end if;
  -- the exit month: only the prepaid last month pays it (never what is left of the first month)
  if v_end is not null and i.period_month = date_trunc('month', v_end)::date then
    select * into q from vehicle_prepaids where vehicle_id = i.vehicle_id and kind = 'last_month_insurance';
    v_open := v_fee + (select coalesce(sum(amount_cents), 0) from owner_invoice_lines where owner_invoice_id = i.id and kind = 'prepaid_credit');
    if q.id is not null and v_open > 0 and q.remaining_cents > 0
       and not exists (select 1 from owner_invoice_lines l where l.owner_invoice_id = i.id and l.vehicle_prepaid_id = q.id) then
      insert into owner_invoice_lines (owner_invoice_id, kind, description, amount_cents, hst_applies, hst_cents, vehicle_prepaid_id)
      values (i.id, 'prepaid_credit', 'Prepaid last month''s Insurance Fee applied', -least(v_open, q.remaining_cents), coalesce(ins.hst_applies, false),
              case when coalesce(ins.hst_applies, false) and ins.amount_cents <> 0 then -round(ins.hst_cents::numeric * least(v_open, q.remaining_cents) / ins.amount_cents)::bigint else 0 end, q.id);
      update vehicle_prepaids set applied_cents = applied_cents + least(v_open, q.remaining_cents) where id = q.id;
      update vehicle_prepaids set refund_due_since = v_end where id = q.id and remaining_cents > 0;
    end if;
  end if;
  return v_want;
end $$;
revoke all on function app.owner_invoice_first_month(uuid) from public, anon, authenticated;
grant execute on function app.owner_invoice_first_month(uuid) to service_role;

-- ================================================================ 2b. the fee check (0601) knows the rule, so it raises no false alarm
create or replace function app.owner_fee_audit(p_month date default null) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_month date := app.month_start(coalesce(p_month, app.today()));
  v_last date := (app.month_start(coalesce(p_month, app.today())) + interval '1 month - 1 day')::date;
  r record;
  v_rows jsonb := '[]'::jsonb;
  v_problems jsonb := '[]'::jsonb;
  v_problem text;
  v_start date;
  v_end date;
  v_days integer;
  v_dim integer := app.days_in_month(coalesce(p_month, app.today()));
  v_flat integer;
  v_terms integer;
  t vehicle_fee_history;
  v_expect bigint;
  v_trk_start date;
  v_trk_days integer;
  v_billed bigint;
begin
  for r in
    select i.*, v.fleet_number, v.supply_type::text as supply, v.billing_case, v.enrollment_date, app.vehicle_fee_end(v.id) as fee_end,
           v.tracker_installed_on, v.tracker_install_pending,
           'owner ' || left(md5(i.owner_id::text), 6) as owner_ref,
           (select coalesce(sum(l.amount_cents), 0) from owner_invoice_lines l where l.owner_invoice_id = i.id and l.kind in ('insurance_fee', 'tracker_fee')) as fee_lines,
           exists (select 1 from owner_agreements a where a.owner_id = i.owner_id and a.kind = 'enrollment' and a.variant = 'flat_rate' and a.status = 'signed') as flat_agreement
      from owner_invoices i join vehicles v on v.id = i.vehicle_id
     where i.status <> 'void'
       and ((i.kind = 'monthly' and i.period_month = v_month) or (i.kind <> 'monthly' and i.billing_date between v_month and v_last))
     order by i.owner_id, i.invoice_number
  loop
    v_problem := null;
    v_billed := r.fee_lines;
    if r.kind = 'monthly' then
      v_start := greatest(v_month, r.enrollment_date);
      v_end := least(v_last, coalesce(r.fee_end, v_last));
      v_days := case when r.enrollment_date is null then 0 else greatest((v_end - v_start) + 1, 0) end;
      v_flat := case when v_days > 0 then app.flat_days(r.vehicle_id, v_start, v_end) else 0 end;
      select count(*) into v_terms from vehicle_fee_history f
       where f.vehicle_id = r.vehicle_id and f.effective_from <= v_end and (f.effective_to is null or f.effective_to > v_start);
      if r.supply in ('company', 'partner') then v_problem := 'a company or partner car pays no fees';
      elsif r.billing_case in ('turo_only', 'shareholder') then v_problem := format('no fees on this car''s plan (%s)', replace(r.billing_case, '_', '-'));
      elsif v_days <= 0 then v_problem := 'billed for a month the car was not enrolled (before the Enrollment Date or after the fees end)';
      elsif v_flat >= v_days and v_billed > 0 then v_problem := 'every day on a flat monthly payment: no monthly fee';
      elsif r.flat_agreement and v_flat = 0 and v_billed > 0 then v_problem := 'the owner signed the flat-rate agreement: check this car is meant to pay fees';
      elsif v_terms = 1 then
        t := app.vehicle_terms(r.vehicle_id, v_start);
        -- the Tracker Fee only from the tracker's installation (0239): none before it, none while it is pending
        v_trk_start := case when r.tracker_install_pending or r.tracker_installed_on is null then v_end + 1
                            when r.tracker_installed_on > v_start then r.tracker_installed_on else v_start end;
        v_trk_days := greatest((v_end - v_trk_start) + 1, 0);
        -- REQ-1260 (7355): from the batch of the 15th to the month before the exit, the Insurance Fee is a full month
        if v_flat = 0 and app.insurance_batch_month(r.vehicle_id) <= v_month and (r.fee_end is null or v_month < app.month_start(r.fee_end)) then
          v_expect := (app.vehicle_terms(r.vehicle_id, greatest(v_month + 14, r.enrollment_date))).insurance_fee_cents + public.calc_prorated_fee(t.tracker_fee_cents, v_trk_days, v_dim);
        else
          v_expect := public.calc_prorated_fee(t.insurance_fee_cents, v_days, v_dim) + public.calc_prorated_fee(t.tracker_fee_cents, v_trk_days, v_dim);
        end if;
        if v_flat > 0 then v_expect := round(v_expect::numeric * (v_days - v_flat) / v_days)::bigint; end if;
        if abs(v_expect - v_billed) > 2 then
          v_problem := format('billed %s before HST, the terms give %s (%s of %s days)', app.fmt_money(v_billed), app.fmt_money(v_expect), v_days - v_flat, v_dim);
        end if;
      end if;
    elsif r.supply in ('company', 'partner') and r.kind in ('upfront', 'tracker_install') then
      v_problem := 'a company or partner car pays no fees';
    elsif r.billing_case in ('turo_only', 'shareholder') and r.kind = 'upfront' then
      v_problem := format('no upfront charges on this car''s plan (%s)', replace(r.billing_case, '_', '-'));
    end if;
    v_rows := v_rows || jsonb_build_object('owner', r.owner_ref, 'invoice', r.invoice_number, 'car', r.fleet_number, 'kind', r.kind,
                                           'status', r.status, 'total_cents', r.total_cents, 'total', app.fmt_money(r.total_cents), 'problem', v_problem);
    if v_problem is not null then
      v_problems := v_problems || jsonb_build_object('owner', r.owner_ref, 'invoice', r.invoice_number, 'car', r.fleet_number,
                                                     'total', app.fmt_money(r.total_cents), 'problem', v_problem);
    end if;
  end loop;
  return jsonb_build_object(
    'month', to_char(v_month, 'FMMonth YYYY'),
    'invoices', jsonb_array_length(v_rows),
    'owners', (select count(distinct e ->> 'owner') from jsonb_array_elements(v_rows) e),
    'total', app.fmt_money(coalesce((select sum((e ->> 'total_cents')::bigint) from jsonb_array_elements(v_rows) e), 0)),
    'by_owner', coalesce((select jsonb_agg(jsonb_build_object('owner', o, 'invoices', n, 'total', app.fmt_money(c)) order by o)
                            from (select e ->> 'owner' o, count(*) n, sum((e ->> 'total_cents')::bigint) c from jsonb_array_elements(v_rows) e group by 1) g), '[]'::jsonb),
    'rows', v_rows,
    'problems', v_problems);
end $$;

-- ================================================================ 3. the monthly invoice follows it; a voided past month stays voided
alter function app.generate_owner_invoice(uuid, date, uuid) rename to generate_owner_invoice_pre7355;
create function app.generate_owner_invoice(p_vehicle uuid, p_month date, p_by uuid default null) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_month date := app.month_start(p_month);
  v_id uuid;
  v_new boolean;
begin
  if v_month < app.month_start(app.today())
     and exists (select 1 from owner_invoices i where i.vehicle_id = p_vehicle and i.kind = 'monthly' and i.period_month = v_month and i.status = 'void')
     and not exists (select 1 from owner_invoices i where i.vehicle_id = p_vehicle and i.kind = 'monthly' and i.period_month = v_month and i.status <> 'void') then
    return null;
  end if;
  v_new := not exists (select 1 from owner_invoices i where i.vehicle_id = p_vehicle and i.kind = 'monthly' and i.period_month = v_month and i.status <> 'void');
  v_id := app.generate_owner_invoice_pre7355(p_vehicle, p_month, p_by);
  if v_id is not null and v_new then perform app.owner_invoice_first_month(v_id); end if;
  return v_id;
end $$;
select pg_temp.copy_grants('app.generate_owner_invoice(uuid, date, uuid)'::regprocedure, 'app.generate_owner_invoice_pre7355(uuid, date, uuid)'::regprocedure);
