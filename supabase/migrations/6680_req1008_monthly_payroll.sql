-- 6680 (REQ-1008): staff pay is worked out every month and ready on the 10th.
-- Abbas, Dec 11 2026: "Make sure that employee payouts are also getting automatically calculated and paid out for the 10th
-- every single month, because right now we owe money to a few employees." Supersedes the two-week cadence (REQ-219).
-- No applied migration is edited; functions are replaced with the same signature, wrapped (renamed *_pre6503) or patched.
--   1. The pay period is the calendar month (app.fp_period). Salary is the monthly amount, by the days employed in the month.
--      Overtime still counts by seven-day weeks from the 1st (the last days of a month are a short week).
--   2. One run holds everything owed for the month: field hours, office salaries, approved commissions (field and office,
--      Sales included), approved reimbursements and bonuses or deductions. A commission or reimbursement on an unpaid line
--      of an approved run is never taken into another run, and is not paid by hand while that line waits (triggers).
--      A US-dollar salary gets its own line; the same person's Canadian-dollar commissions and reimbursements a second one.
--   3. On the pay day (program setting payroll_pay_day, default 10) the job app.payroll_month_tick builds last month's run,
--      marks it ready, alerts the Admins and opens one Admin To do "Approve the payroll". Nothing is paid by the job.
--   4. When an Admin approves the run, each line becomes a payout (CAD only). Where the setting payroll_approval_sends is on
--      (Abbas's choice, default on), a payout to a verified Canadian bank account is approved for Airwallex by that same tap;
--      a CAD line without a bank account waits for one (REQ-1080); other currencies go on one Admin To do.
--   5. Recording a line paid also pays back its reimbursements and cancels its unsent payout.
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

-- every app function whose body holds p_old gets p_new instead; at least one must change
create function pg_temp.patch_all(p_old text, p_new text) returns integer
language plpgsql as $$
declare
  f regprocedure;
  d text;
  n integer := 0;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace s on s.oid = p.pronamespace
            where s.nspname = 'app' and p.prokind = 'f' and position(p_old in p.prosrc) > 0 loop
    d := pg_get_functiondef(f);
    execute replace(d, p_old, p_new);
    n := n + 1;
  end loop;
  if n = 0 and not exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
                            where s.nspname = 'app' and position(p_new in p.prosrc) > 0) then
    raise exception '6680: the text to change was not found: %', left(p_old, 160);
  end if;
  return n;
end $$;

-- ================================================================ 1. settings and columns
alter table program_settings
  add column if not exists payroll_pay_day smallint not null default 10 check (payroll_pay_day between 1 and 28),
  add column if not exists payroll_approval_sends boolean not null default true;
comment on column program_settings.payroll_pay_day is 'REQ-1008 (6680): the day of the month last month''s staff pay is worked out and put up for approval (default the 10th).';
comment on column program_settings.payroll_approval_sends is 'REQ-1008 (6680): approving the monthly payroll also approves its Airwallex payouts to verified Canadian bank accounts (no wait for the Sunday call).';
select set_config('app.settings_gen', gen_random_uuid()::text, true);

-- the agreements say when staff are paid
update program_settings
   set staff_agreement_defaults = jsonb_set(jsonb_set(coalesce(staff_agreement_defaults, '{}'::jsonb) || jsonb_build_object(
         'field', coalesce(staff_agreement_defaults -> 'field', '{}'::jsonb), 'va', coalesce(staff_agreement_defaults -> 'va', '{}'::jsonb)),
         '{field,pay_dates}', '"monthly, on the 10th of the next month"'), '{va,pay_timing}', '"monthly, on the 10th of the next month"')
 where coalesce(jsonb_typeof(staff_agreement_defaults), 'object') = 'object'
   and coalesce(jsonb_typeof(staff_agreement_defaults -> 'field'), 'object') = 'object'
   and coalesce(jsonb_typeof(staff_agreement_defaults -> 'va'), 'object') = 'object';

-- a run is a month now (old two-week runs stay as they are)
do $$
declare c text;
begin
  for c in select conname from pg_constraint where conrelid = 'public.field_pay_runs'::regclass and contype = 'c'
            and pg_get_constraintdef(oid) like '%period_start + 13%' loop
    execute format('alter table field_pay_runs drop constraint %I', c);
  end loop;
end $$;
alter table field_pay_runs add constraint field_pay_runs_period_check check (period_end >= period_start and period_end <= period_start + 31);
comment on table field_pay_runs is 'A staff pay run (0165, monthly from 6680): one per pay period (a calendar month since REQ-1008; two weeks before); draft (recomputed on request), approved (figures and statements frozen, the period''s shifts locked), paid (every line paid), or void.';

alter table field_pay_lines
  add column if not exists reimbursement_cents bigint not null default 0,
  add column if not exists reimbursement_ids uuid[] not null default '{}';
comment on column field_pay_lines.reimbursement_cents is 'REQ-1008 (6680): approved reimbursements paid back with this line (staff_reimbursements in reimbursement_ids).';

-- a person may have a US-dollar salary line and a Canadian-dollar line for commissions and reimbursements
do $$
declare c text;
begin
  for c in select conname from pg_constraint where conrelid = 'public.field_pay_lines'::regclass and contype = 'u'
            and pg_get_constraintdef(oid) = 'UNIQUE (run_id, staff_id)' loop
    execute format('alter table field_pay_lines drop constraint %I', c);
  end loop;
end $$;
create unique index if not exists field_pay_lines_run_staff_currency on field_pay_lines (run_id, staff_id, currency);

-- ================================================================ 2. the month
create or replace function app.fp_period(p_on date) returns table (period_start date, period_end date)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select date_trunc('month', p_on)::date, (date_trunc('month', p_on) + interval '1 month' - interval '1 day')::date
$$;

create or replace function app.fp_period_label(p_start date) returns text
language sql immutable as $$
  select case when extract(day from p_start) = 1 then to_char(p_start, 'FMMonth YYYY')
              else to_char(p_start, 'FMMon FMDD') || ' to ' || to_char(p_start + 13, 'FMMon FMDD, YYYY') end
$$;

-- "10th": the pay day in words
create or replace function app.payroll_pay_day_text() returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select d || case when d in (11, 12, 13) then 'th' when d % 10 = 1 then 'st' when d % 10 = 2 then 'nd' when d % 10 = 3 then 'rd' else 'th' end
    from (select coalesce((app.settings()).payroll_pay_day, 10)::integer as d) x
$$;

-- final pay of a person who resigns: the end of the month of the last day
create or replace function app.staff_resign_period_end(p_day date) returns date
language sql stable security definer set search_path = public, app, pg_temp as $$
  select period_end from app.fp_period(p_day)
$$;

-- overtime by seven-day weeks counted from the period's first day (a month ends with a short week)
create or replace function app.fp_figures(p_staff uuid, p_start date, p_end date) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  s program_settings := app.settings();
  v_rate integer := app.fp_rate(p_staff);
  v_cap integer := round(s.field_overtime_weekly_hours * 60)::integer;
  v_ot integer := 0;
  v_total integer := 0;
  v_reg integer;
  v_wage bigint;
  v_otc bigint;
  w record;
begin
  for w in select (y.d - p_start) / 7 as wk, sum(y.m)::integer as m
             from (select app.local_date(x.started_at) as d, round(extract(epoch from (x.ended_at - x.started_at)) / 60)::integer as m
                     from field_shifts x where x.staff_id = p_staff and x.voided_at is null and x.ended_at is not null
                      and app.local_date(x.started_at) between p_start and p_end) y
            group by 1 loop
    v_total := v_total + w.m;
    if s.field_overtime_on then v_ot := v_ot + greatest(w.m - v_cap, 0); end if;
  end loop;
  v_reg := v_total - v_ot;
  v_wage := round(v_reg * v_rate / 60.0);
  v_otc := round(v_ot::bigint * v_rate * s.field_overtime_bps / 600000.0);
  return jsonb_build_object('rate_cents', v_rate, 'minutes_total', v_total, 'minutes_regular', v_reg, 'minutes_overtime', v_ot,
    'overtime_bps', s.field_overtime_bps, 'wage_cents', v_wage, 'overtime_cents', v_otc);
end $$;

-- the salary of a period: a calendar month pays the monthly amount by the days employed in it; an old two-week period
-- keeps monthly x 12 / 26
create or replace function app.pay_salary_period(p_staff uuid, p_start date, p_end date) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with sp as (select x.*, app.pay_salary_monthly(x.user_id) m from staff_profiles x where x.user_id = p_staff and x.staff_type = 'va'),
       d as (select sp.m, greatest(0, (least(p_end, coalesce(sp.ended_on, p_end)) - greatest(p_start, coalesce(sp.started_on, p_start)) + 1)) days
               from sp where sp.m is not null and (sp.is_active or sp.ended_on >= p_start)),
       k as (select (extract(day from p_start) = 1 and p_end = (date_trunc('month', p_start) + interval '1 month' - interval '1 day')::date) as month,
                    p_end - p_start + 1 as len)
  select coalesce((select jsonb_build_object('monthly_cents', d.m, 'days', least(d.days, k.len),
                    'cents', case when k.month then round(d.m * least(d.days, k.len)::numeric / k.len)
                                  else round(d.m * 12 / 26.0 * least(d.days, k.len) / k.len) end::bigint,
                    'currency', app.pay_salary_currency(p_staff)) from d, k),
                  jsonb_build_object('monthly_cents', null, 'days', 0, 'cents', 0, 'currency', app.pay_salary_currency(p_staff)))
$$;

-- ================================================================ 3. what is owed, never twice
-- ids already on an unpaid line of an approved run (that line pays them)
create or replace function app.payroll_taken_commissions(p_run uuid) returns uuid[]
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(array_agg(distinct c), '{}') from field_pay_lines l join field_pay_runs r on r.id = l.run_id, unnest(l.commission_ids) c
   where r.status = 'approved' and l.status = 'pending' and r.id is distinct from p_run
$$;
create or replace function app.payroll_taken_reimbursements(p_run uuid) returns uuid[]
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(array_agg(distinct c), '{}') from field_pay_lines l join field_pay_runs r on r.id = l.run_id, unnest(l.reimbursement_ids) c
   where r.status = 'approved' and l.status = 'pending' and r.id is distinct from p_run
$$;

-- the commissions of a person approved by the time the run is worked out (academy hold respected by fp_commissions), without
-- any another approved run holds;
-- a total of 0 or less is carried to a later month
create or replace function app.payroll_commissions(p_staff uuid, p_run uuid, p_end date) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with ids as (select (e)::uuid as id from jsonb_array_elements_text(app.fp_commissions(p_staff, greatest(p_end, app.today())) -> 'ids') e
                where not ((e)::uuid = any (app.payroll_taken_commissions(p_run)))),
       t as (select coalesce(sum(c.amount_cents), 0) as total from staff_commissions c join ids on ids.id = c.id)
  select case when t.total > 0 then jsonb_build_object('ids', coalesce((select jsonb_agg(id) from ids), '[]'::jsonb), 'cents', t.total)
              else jsonb_build_object('ids', '[]'::jsonb, 'cents', 0) end
    from t
$$;

-- the approved (owed) reimbursements of a person when the run is worked out (approved up to the pay day are paid with it)
create or replace function app.payroll_reimbursements(p_staff uuid, p_run uuid, p_end date) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('ids', coalesce(jsonb_agg(x.id order by x.created_at), '[]'::jsonb), 'cents', coalesce(sum(x.amount_cents), 0))
    from staff_reimbursements x
   where x.staff_id = p_staff and x.status = 'owed' and not (x.id = any (app.payroll_taken_reimbursements(p_run)))
$$;

do $$
begin
  revoke all on function app.payroll_taken_commissions(uuid), app.payroll_taken_reimbursements(uuid), app.payroll_commissions(uuid, uuid, date),
    app.payroll_reimbursements(uuid, uuid, date), app.payroll_pay_day_text() from public, anon, authenticated;
  grant execute on function app.payroll_taken_commissions(uuid), app.payroll_taken_reimbursements(uuid), app.payroll_commissions(uuid, uuid, date),
    app.payroll_reimbursements(uuid, uuid, date), app.payroll_pay_day_text() to service_role;
end $$;

-- the run: field staff, salaried office staff, anyone with approved commissions or reimbursements, adjustments
create or replace function app.fp_run_refresh(p_run uuid) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r field_pay_runs;
  s program_settings := app.settings();
  u record;
  f jsonb;
  sal jsonb;
  c jsonb;
  m jsonb;
  v_adj bigint;
  v_note text;
  v_clock integer;
  v_vac bigint;
  v_cur text;
  v_extra bigint;
  n integer := 0;
begin
  select * into r from field_pay_runs where id = p_run for update;
  if r.status <> 'draft' then raise exception 'Only a draft pay run is recalculated' using errcode = '23514'; end if;
  delete from field_pay_lines where run_id = r.id;
  for u in select sp.user_id as id, sp.staff_type from staff_profiles sp
            where not app.staff_is_test(sp.user_id) and (sp.staff_type = 'field' or (sp.staff_type = 'va' and sp.functions && array['cs', 'fleet', 'finance'] and (sp.is_active or sp.ended_on >= r.period_start))
               or exists (select 1 from pay_adjustments a where a.run_id = r.id and a.staff_id = sp.user_id and a.removed_at is null)
               or (not app.staff_is_test(sp.user_id) and (
                     exists (select 1 from staff_commissions x where x.staff_id = sp.user_id and x.status = 'approved')
                  or exists (select 1 from staff_reimbursements x where x.staff_id = sp.user_id and x.status = 'owed'))))
            order by (select coalesce(us.full_name, us.email) from users us where us.id = sp.user_id) loop
    select coalesce(sum(a.amount_cents), 0), string_agg(a.reason, '; ' order by a.created_at) into v_adj, v_note
      from pay_adjustments a where a.run_id = r.id and a.staff_id = u.id and a.removed_at is null;
    c := app.payroll_commissions(u.id, r.id, r.period_end);
    m := app.payroll_reimbursements(u.id, r.id, r.period_end);
    if u.staff_type = 'field' then
      f := app.fp_figures(u.id, r.period_start, r.period_end);
      v_vac := round(((f ->> 'wage_cents')::bigint + (f ->> 'overtime_cents')::bigint + (c ->> 'cents')::bigint) * s.field_vacation_pay_bps / 10000.0);
      continue when (f ->> 'minutes_total')::integer = 0 and (c ->> 'cents')::bigint = 0 and (m ->> 'cents')::bigint = 0 and v_adj = 0;
      insert into field_pay_lines (run_id, staff_id, rate_cents, minutes_total, minutes_regular, minutes_overtime, overtime_bps, wage_cents, overtime_cents,
                                   commission_cents, commission_ids, vacation_cents, reimbursement_cents, reimbursement_ids, adjustment_cents, adjustment_note, gross_cents, currency)
      values (r.id, u.id, (f ->> 'rate_cents')::integer, (f ->> 'minutes_total')::integer, (f ->> 'minutes_regular')::integer, (f ->> 'minutes_overtime')::integer,
              (f ->> 'overtime_bps')::integer, (f ->> 'wage_cents')::bigint, (f ->> 'overtime_cents')::bigint, (c ->> 'cents')::bigint,
              array(select (jsonb_array_elements_text(c -> 'ids'))::uuid), v_vac, (m ->> 'cents')::bigint, array(select (jsonb_array_elements_text(m -> 'ids'))::uuid),
              v_adj, v_note, (f ->> 'wage_cents')::bigint + (f ->> 'overtime_cents')::bigint + (c ->> 'cents')::bigint + v_vac + (m ->> 'cents')::bigint + v_adj, 'CAD');
      n := n + 1;
    else
      sal := app.pay_salary_period(u.id, r.period_start, r.period_end);
      v_clock := app.pay_clock_minutes(u.id, r.period_start, r.period_end);
      v_cur := case when (sal ->> 'cents')::bigint > 0 then coalesce(sal ->> 'currency', 'CAD') else 'CAD' end;
      v_extra := (c ->> 'cents')::bigint + (m ->> 'cents')::bigint;
      if (sal ->> 'cents')::bigint > 0 or v_adj <> 0 or (v_cur = 'CAD' and v_extra > 0) then
        insert into field_pay_lines (run_id, staff_id, rate_cents, minutes_total, minutes_regular, clock_minutes, salary_cents, monthly_salary_cents, salary_days,
                                     commission_cents, commission_ids, reimbursement_cents, reimbursement_ids, adjustment_cents, adjustment_note, gross_cents, currency)
        values (r.id, u.id, 0, v_clock, v_clock, v_clock, (sal ->> 'cents')::bigint,
                case when (sal ->> 'cents')::bigint > 0 then nullif(sal ->> 'monthly_cents', '')::bigint end, (sal ->> 'days')::integer,
                case when v_cur = 'CAD' then (c ->> 'cents')::bigint else 0 end,
                case when v_cur = 'CAD' then array(select (jsonb_array_elements_text(c -> 'ids'))::uuid) else '{}' end,
                case when v_cur = 'CAD' then (m ->> 'cents')::bigint else 0 end,
                case when v_cur = 'CAD' then array(select (jsonb_array_elements_text(m -> 'ids'))::uuid) else '{}' end,
                v_adj, v_note, (sal ->> 'cents')::bigint + v_adj + case when v_cur = 'CAD' then v_extra else 0 end, v_cur);
        n := n + 1;
      end if;
      -- a US-dollar salary: the Canadian-dollar commissions and reimbursements on their own line
      if v_cur <> 'CAD' and v_extra > 0 then
        insert into field_pay_lines (run_id, staff_id, rate_cents, commission_cents, commission_ids, reimbursement_cents, reimbursement_ids, gross_cents, currency)
        values (r.id, u.id, 0, (c ->> 'cents')::bigint, array(select (jsonb_array_elements_text(c -> 'ids'))::uuid),
                (m ->> 'cents')::bigint, array(select (jsonb_array_elements_text(m -> 'ids'))::uuid), v_extra, 'CAD');
        n := n + 1;
      end if;
    end if;
  end loop;
  update field_pay_runs set updated_at = now() where id = r.id;
  return n;
end $$;

-- a commission or reimbursement on an unpaid line of an approved run is paid by that line only
create or replace function app.payroll_line_guard() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_line text := coalesce(current_setting('app.pay_line_paying', true), '');
  v_label text;
begin
  if not (new.status = 'paid' and old.status is distinct from 'paid') then return new; end if;
  select app.fp_period_label(r.period_start) into v_label from field_pay_lines l join field_pay_runs r on r.id = l.run_id
   where r.status = 'approved' and l.status = 'pending' and l.id::text <> v_line
     and new.id = any (case when tg_table_name = 'staff_commissions' then l.commission_ids else l.reimbursement_ids end)
   limit 1;
  if v_label is not null then
    raise exception 'This is on the % payroll: it is paid with that pay line (Admin > Money > Payroll), not by itself', v_label using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function app.payroll_line_guard() from public, anon, authenticated;
grant execute on function app.payroll_line_guard() to service_role;
drop trigger if exists payroll_line_guard on staff_commissions;
create trigger payroll_line_guard before update of status on staff_commissions for each row execute function app.payroll_line_guard();
drop trigger if exists payroll_line_guard on staff_reimbursements;
create trigger payroll_line_guard before update of status on staff_reimbursements for each row execute function app.payroll_line_guard();

-- a line Airwallex is sending (approved for it, not yet a transfer) is never recorded by hand
create or replace function app.pay_line_on_airwallex(p_line uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from payout_sources s join payouts q on q.id = s.payout_id
                  where s.source = 'field_pay_line' and s.source_id = p_line and s.released_at is null
                    and q.status in ('approved', 'sent') and (q.call_approved_at is not null or q.awx_request_id is not null) and q.awx_transfer_id is null)
$$;
revoke all on function app.pay_line_on_airwallex(uuid) from public, anon, authenticated;
grant execute on function app.pay_line_on_airwallex(uuid) to service_role;

select pg_temp.patch_all($o$and x.status = 'pending' and x.gross_cents > 0 order by x.run_id = r.id$o$,
                         $n$and x.status = 'pending' and x.gross_cents > 0 and not app.pay_line_on_airwallex(x.id) order by x.run_id = r.id$n$);

-- ================================================================ 4. paying a line
alter function app.field_pay_line_paid(uuid, jsonb) rename to field_pay_line_paid_pre6503;
create function app.field_pay_line_paid(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  l field_pay_lines;
  v jsonb;
  v_id uuid;
  v_n integer;
  v_sum bigint;
  v_sent boolean;
begin
  select * into l from field_pay_lines where id = nullif(p ->> 'line_id', '')::uuid for update;
  if l.id is null then return app.field_pay_line_paid_pre6503(p_by, p); end if;
  -- the Airwallex transfer is made (payout_settle_paid): the money is gone, so the line is recorded whatever changed since
  v_sent := exists (select 1 from payout_sources s join payouts q on q.id = s.payout_id
                     where s.source = 'field_pay_line' and s.source_id = l.id and s.released_at is null and q.awx_transfer_id is not null);
  if l.status = 'pending' and not v_sent and app.pay_line_on_airwallex(l.id) then
    raise exception 'Airwallex is sending this pay: it is recorded by itself when the transfer is made' using errcode = '23514';
  end if;
  if l.status = 'pending' and l.reimbursement_cents > 0 and not v_sent then
    select count(*), coalesce(sum(x.amount_cents), 0) into v_n, v_sum from staff_reimbursements x
     where x.id = any (l.reimbursement_ids) and x.staff_id = l.staff_id and x.status = 'owed';
    if v_n <> cardinality(l.reimbursement_ids) or v_sum <> l.reimbursement_cents then
      raise exception 'A reimbursement in this line changed after the run was approved. Withdraw the pay run and approve it again' using errcode = '23514';
    end if;
  end if;
  perform set_config('app.pay_line_paying', l.id::text, true);
  v := app.field_pay_line_paid_pre6503(p_by, p);
  foreach v_id in array l.reimbursement_ids loop
    continue when not exists (select 1 from staff_reimbursements x where x.id = v_id and x.status = 'owed');
    perform app.reimbursement_paid(p_by, jsonb_build_object('id', v_id, 'note', 'Paid with pay statement ' || coalesce(l.statement_number, '')));
  end loop;
  perform set_config('app.pay_line_paying', '', true);
  -- paid by hand: an unsent payout of the line is cancelled (its source goes back)
  update payouts q set status = 'cancelled', updated_at = now()
   where q.id in (select s.payout_id from payout_sources s where s.source = 'field_pay_line' and s.source_id = l.id and s.released_at is null)
     and q.status in ('draft', 'pending_approval') and q.call_approved_at is null and q.awx_request_id is null;
  return v;
end $$;
select pg_temp.copy_grants('app.field_pay_line_paid(uuid, jsonb)'::regprocedure, 'app.field_pay_line_paid_pre6503(uuid, jsonb)'::regprocedure);

-- only Canadian-dollar lines become Airwallex payouts (a US-dollar salary is paid by hand, through OnlineJobs)
select pg_temp.patch_all($o$where pr.status = 'approved' and l.status = 'pending' and l.gross_cents > 0 and not app.staff_is_test(l.staff_id)$o$,
                         $n$where pr.status = 'approved' and l.status = 'pending' and l.gross_cents > 0 and l.currency = 'CAD' and not app.staff_is_test(l.staff_id)$n$);

-- ================================================================ 5. approving the run
insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description) values
  ('payroll_approve', 'admin', 'Approve the staff payroll', 'high', 'end_of_day', null,
   'Last month''s staff pay is worked out (hours, salaries, commissions, reimbursements, bonuses). Open Admin > Money > Payroll, check each line, then Approve. Approving makes each person''s pay statement; Airwallex sends to verified bank accounts, the rest goes on one To do to pay by hand.'),
  ('payroll_pay_by_hand', 'admin', 'Pay overseas staff', 'high', 'end_of_day', null,
   'These lines of the approved payroll cannot go through Airwallex (US dollars). Pay each person the way the list says, then record it on Admin > Money > Payroll (Record payment).')
on conflict (task_type) do nothing;

alter function app.field_pay_run_approve(uuid, jsonb) rename to field_pay_run_approve_pre6503;
create function app.field_pay_run_approve(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.field_pay_run_approve_pre6503(p_by, p);
  r field_pay_runs;
  q payouts;
  s program_settings := app.settings();
  v_sent integer := 0;
  v_hand text;
  v_nhand integer;
begin
  select * into r from field_pay_runs where id = (v ->> 'run_id')::uuid;
  update tasks set status = 'done', completed_at = now(), completed_by = p_by, completion_note = 'Payroll approved'
   where dedupe_key = 'payroll_approve:' || r.id and status in ('open', 'in_progress', 'waiting');
  perform app.payout_run_build(p_by);
  if s.payroll_approval_sends and s.payouts_airwallex_on then
    for q in select x.* from payouts x join field_pay_lines l on l.id = x.field_pay_line_id
              where l.run_id = r.id and x.status in ('draft', 'pending_approval') and x.call_approved_at is null and not x.requires_both_principals
                and app.payout_bank(x) is not null and app.academy_hours_held(l.staff_id) is null for update of x loop
      update payouts set status = 'approved', approved_by = p_by, approved_at = now(), call_approved_by = p_by, call_approved_at = now(),
                         awx_account_id = (app.payout_bank(q) ->> 'id')::uuid, updated_at = now() where id = q.id;
      insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
      values (p_by, 'payout_approved_with_payroll', 'payouts', q.id::text, jsonb_build_object('run', r.id, 'amount_cents', q.amount_cents));
      v_sent := v_sent + 1;
    end loop;
  end if;
  -- every other line with money on it: one To do with each person, the amount and how they are paid
  select count(*), string_agg(coalesce(u.full_name, u.email) || ': ' || app.pay_money(l.gross_cents, l.currency) || ', ' ||
           coalesce((select case a.method when 'e_transfer' then 'Interac e-Transfer' when 'bank_transfer' then 'bank transfer' when 'onlinejobs' then 'OnlineJobs.ph'
                                          when 'paypal' then 'PayPal' when 'wise' then 'Wise' when 'gcash' then 'GCash' else a.method end
                       from staff_payout_accounts a where a.user_id = l.staff_id and a.is_current limit 1), 'no pay details on file')
           || case when app.academy_hours_held(l.staff_id) is not null then ' (held: academy not finished)' else '' end
           || ' (' || l.statement_number || ')', '; ' order by coalesce(u.full_name, u.email))
    into v_nhand, v_hand
    from field_pay_lines l join users u on u.id = l.staff_id
   where l.run_id = r.id and l.status = 'pending' and l.gross_cents > 0 and not app.pay_line_on_airwallex(l.id) and not app.staff_is_test(l.staff_id)
     and l.currency <> 'CAD';
  -- REQ-1080 (Abbas Dec 12: "No need for a pay by hand, make them upload their bank details"): a Canadian-dollar line
  -- without a bank account waits; the person is asked for one below, and saving it sends the pay (6683). Only lines in
  -- another currency, which Airwallex cannot send to a Canadian account, stay on this To do.
  if v_nhand > 0 then
    perform app.raise_task(p_type => 'payroll_pay_by_hand', p_title => format('Pay %s overseas staff: %s payroll', v_nhand, app.fp_period_label(r.period_start)),
      p_detail => left(v_hand || '. Then record each payment on Admin > Money > Payroll.', 2000),
      p_related_table => 'field_pay_runs', p_related_id => r.id, p_priority => 'high', p_dedupe => 'payroll_pay_by_hand:' || r.id, p_queue => 'admin');
  end if;
  -- REQ-1080: whoever has no Canadian bank account on file is asked once per run to add them in their profile, so the next run
  -- goes out by itself. The email names no amount.
  insert into notification_outbox (code, category, priority, audience, to_address, to_name, entity, entity_id, payload, missing_variables, dedupe_key, status, send_after)
  select distinct on (l.staff_id) 'staff_payout_bank_needed', 'transactional', 2, 'staff_field', lower(btrim(u.email)), coalesce(u.full_name, u.email),
         'field_pay_run', r.id,
         jsonb_build_object('first_name', coalesce(nullif(split_part(btrim(coalesce(u.full_name, '')), ' ', 1), ''), 'there'),
           'bank_url', rtrim(coalesce(s.notify_base_url, 'https://carmacars.ca'), '/')
                       || case when app.user_is_field(l.staff_id) then '/staff/field/pay#pay' else '/staff/profile#pay' end),
         '{}'::text[], 'staff_payout_bank_needed:' || l.staff_id || ':' || r.id, 'queued', now()
    from field_pay_lines l join users u on u.id = l.staff_id
   where l.run_id = r.id and l.status = 'pending' and l.gross_cents > 0 and not app.staff_is_test(l.staff_id)
     and u.email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
     and l.currency = 'CAD' and not app.pay_line_on_airwallex(l.id)
     and not exists (select 1 from staff_payout_accounts a where a.user_id = l.staff_id and a.is_current and a.method = 'bank_transfer')
  on conflict (dedupe_key) do nothing;
  return v || jsonb_build_object('airwallex', v_sent, 'by_hand', v_nhand);
end $$;
select pg_temp.copy_grants('app.field_pay_run_approve(uuid, jsonb)'::regprocedure, 'app.field_pay_run_approve_pre6503(uuid, jsonb)'::regprocedure);

-- ================================================================ 6. the 10th
-- On or after the pay day: last month's run is made (or refreshed while a draft), marked ready, the Admins alerted and
-- one To do opened. Nothing is paid here. p_now lets a test pick the day.
create or replace function app.payroll_month_tick(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_today date := (p_now at time zone 'America/Toronto')::date;
  v_start date := (date_trunc('month', (p_now at time zone 'America/Toronto')::date) - interval '1 month')::date;
  r field_pay_runs;
  n integer;
  v_total text;
  v_new boolean := false;
begin
  if extract(day from v_today) < coalesce((app.settings()).payroll_pay_day, 10) then return jsonb_build_object('due', false); end if;
  perform pg_advisory_xact_lock(hashtext('payroll_month_tick'));
  -- an older two-week run that covers part of the month would pay those hours twice: Admin decides instead
  if exists (select 1 from field_pay_runs x where x.status <> 'void' and x.period_start <> v_start
              and x.period_start <= (v_start + interval '1 month' - interval '1 day')::date and x.period_end >= v_start) then
    perform app.staff_alert('payroll_ready', 'field_pay_run', null, 'overlap:' || v_start,
      'Payroll not made: ' || app.fp_period_label(v_start), 'An older pay run covers part of this month. Withdraw it or pay the month by hand on Admin > Money > Payroll.',
      jsonb_build_object('path_admin', '/admin/money/field-pay?date=' || v_start));
    return jsonb_build_object('due', true, 'overlap', true);
  end if;
  select * into r from field_pay_runs where period_start = v_start and status <> 'void';
  if r.id is null then
    insert into field_pay_runs (period_start, period_end) values (v_start, (v_start + interval '1 month' - interval '1 day')::date) returning * into r;
    v_new := true;
  end if;
  if r.status <> 'draft' then return jsonb_build_object('due', true, 'run_id', r.id, 'status', r.status); end if;
  n := app.fp_run_refresh(r.id);
  if n = 0 then
    -- nobody to pay: no empty run is left behind (an earlier refresh may still make one)
    if not exists (select 1 from pay_adjustments a where a.run_id = r.id) then delete from field_pay_runs where id = r.id; end if;
    return jsonb_build_object('due', true, 'lines', 0);
  end if;
  if v_new then
    insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
    values (null, 'field_pay_run_start', 'field_pay_runs', r.id::text, jsonb_build_object('period_start', r.period_start, 'by', 'monthly job'));
  end if;
  if r.prepared_at is null then
    update field_pay_runs set prepared_at = now() where id = r.id;
    select string_agg(x, ', ') into v_total from (select app.pay_money(sum(gross_cents)::bigint, currency) x from field_pay_lines where run_id = r.id group by currency order by currency) q;
    perform app.staff_alert('payroll_ready', 'field_pay_run', r.id, 'ready:' || r.id,
      'Payroll ready for approval: ' || app.fp_period_label(r.period_start), coalesce(v_total, '') || ' for ' || n || ' pay lines. Approve it on Admin > Money > Payroll.',
      jsonb_build_object('path_admin', '/admin/money/field-pay?date=' || r.period_start));
    perform app.raise_task(p_type => 'payroll_approve', p_title => 'Approve the ' || app.fp_period_label(r.period_start) || ' staff payroll',
      p_detail => coalesce(v_total, '') || ' for ' || n || ' pay lines. Open Admin > Money > Payroll (' || app.fp_period_label(r.period_start) || '), check each line, then Approve.'
        || coalesce(' ' || nullif((select count(*) from staff_commissions c where c.status = 'pending_approval' and not app.staff_is_test(c.staff_id)), 0)
             || ' earned commissions still wait for your approval (Staff commissions): approve them first and they join this payroll.', ''),
      p_related_table => 'field_pay_runs', p_related_id => r.id, p_priority => 'high', p_dedupe => 'payroll_approve:' || r.id, p_queue => 'admin');
  end if;
  return jsonb_build_object('due', true, 'run_id', r.id, 'lines', n);
end $$;
revoke all on function app.payroll_month_tick(timestamptz) from public, anon, authenticated;
grant execute on function app.payroll_month_tick(timestamptz) to service_role;

update staff_alert_rules set hint = 'Last month''s staff payroll is ready for approval (made on the pay day, REQ-1008, or sent by Finance).' where rule = 'payroll_ready';

do $$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then return; end if;
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise warning 'pg_cron could not be created in this database (%): the monthly payroll job is not scheduled', sqlerrm;
    return;
  end;
  perform cron.schedule('carmacars-payroll-monthly', '0 14 * * *', $q$select app.payroll_month_tick()$q$);
end $$;

-- ================================================================ 7. reads and texts
-- months instead of two weeks in the payroll and field pay pages
select pg_temp.patch_all($o$per.period_start - 14, 'next', case when per.period_start + 14 <= app.today() then per.period_start + 14 end$o$,
                         $n$(per.period_start - interval '1 month')::date, 'next', case when (per.period_start + interval '1 month')::date <= app.today() then (per.period_start + interval '1 month')::date end$n$);
select pg_temp.patch_all($o$per.period_start - 14 * k as s$o$, $n$(per.period_start - make_interval(months => k))::date as s$n$);
select pg_temp.patch_all($o$coalesce(nullif(p ->> 'date', '')::date, app.today() - 14)$o$, $n$coalesce(nullif(p ->> 'date', '')::date, (app.today() - interval '1 month')::date)$n$);
select pg_temp.patch_all($o$'settings', jsonb_build_object('anchor', s.field_pay_anchor,$o$,
                         $n$'settings', jsonb_build_object('pay_day_text', app.payroll_pay_day_text(), 'anchor', s.field_pay_anchor,$n$);
select pg_temp.patch_all($o$'pay_day_note', 'Paid every two weeks'$o$, $n$'pay_day_note', 'Paid monthly, on the ' || app.payroll_pay_day_text() || ' of the next month'$n$);
select pg_temp.patch_all($o$'Salary for the two weeks (monthly ' || app.pay_money(l.monthly_salary_cents, l.currency) || ' x 12 / 26'
                 || case when coalesce(l.salary_days, 14) < 14 then ', ' || l.salary_days || ' of 14 days' else '' end || ')'$o$,
                         $n$'Salary (monthly ' || app.pay_money(l.monthly_salary_cents, l.currency)
                 || case when l.salary_cents < l.monthly_salary_cents then ', ' || l.salary_days || ' days worked' else '' end || ')'$n$);
select pg_temp.patch_all($o$l.adjustment_cents = 0 and l.currency = 'CAD') then return x; end if;$o$,
                         $n$l.adjustment_cents = 0 and l.reimbursement_cents = 0 and l.currency = 'CAD') then return x; end if;$n$);
select pg_temp.patch_all($o$        union all select jsonb_build_object('what', 'Vacation pay', 'amount', app.pay_money(l.vacation_cents, l.currency)) where l.vacation_cents > 0$o$,
                         $n$        union all select jsonb_build_object('what', 'Reimbursements', 'amount', app.pay_money(l.reimbursement_cents, l.currency)) where l.reimbursement_cents > 0
        union all select jsonb_build_object('what', 'Vacation pay', 'amount', app.pay_money(l.vacation_cents, l.currency)) where l.vacation_cents > 0$n$);

alter function app.payroll_line_json(field_pay_lines) rename to payroll_line_json_pre6503;
create function app.payroll_line_json(l field_pay_lines) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.payroll_line_json_pre6503(l) || jsonb_build_object('reimbursement_cents', l.reimbursement_cents,
    'airwallex', l.status = 'pending' and app.pay_line_on_airwallex(l.id))
$$;
select pg_temp.copy_grants('app.payroll_line_json(field_pay_lines)'::regprocedure, 'app.payroll_line_json_pre6503(field_pay_lines)'::regprocedure);

-- the pay statement PDF: reimbursements listed; adjustments only on the line that carries them
alter function app.pdf_facts(text, text, uuid) rename to pdf_facts_pre6503;
create function app.pdf_facts(p_kind text, p_key text, p_user uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.pdf_facts_pre6503(p_kind, p_key, p_user);
  l field_pay_lines;
begin
  if p_kind <> 'pay_statement' or v is null then return v; end if;
  select * into l from field_pay_lines where id = app.file_key_id(p_key);
  if l.id is null then return v; end if;
  return v || jsonb_build_object('reimbursement_cents', l.reimbursement_cents,
    'reimbursements', coalesce((select jsonb_agg(jsonb_build_object('description', x.description, 'amount_cents', x.amount_cents) order by x.created_at)
                                 from staff_reimbursements x where x.id = any (l.reimbursement_ids)), '[]'::jsonb))
    || case when l.adjustment_cents = 0 then jsonb_build_object('adjustments', '[]'::jsonb) else '{}'::jsonb end;
end $$;
select pg_temp.copy_grants('app.pdf_facts(text, text, uuid)'::regprocedure, 'app.pdf_facts_pre6503(text, text, uuid)'::regprocedure);

-- ================================================================ 8. November now
-- the run for the month just ended is made at once when today is on or after the pay day (Dec 11: November)
do $$
begin
  perform app.payroll_month_tick(now());
exception when others then
  raise warning '6680: the monthly payroll could not be built now (%): the daily job builds it', sqlerrm;
end $$;
