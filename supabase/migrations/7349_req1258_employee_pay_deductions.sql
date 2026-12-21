-- 7349 (REQ-1258, Abbas Dec 21): "Make sure employees are being paid as employees so we can write off those expenses ...
-- Employees in Ontario have deductions btw", "just build the run urself and do the deductions properly". Automatic pay stays on.
--   1. who is an employee: in-person staff in Ontario (field staff, in-person Sales). Overseas office staff stay contractors,
--      paid in full. A staff agreement's own label does not decide this; the way the work is done does (CRA RC4110).
--   2. every pay line carries CPP, CPP2, EI, federal and Ontario income tax, the net pay and the employer's CPP and EI,
--      worked out with the CRA payroll formulas (T4127) for 12 pay periods, from the basic personal amounts (no TD1 on file),
--      and the 4% vacation pay the Employment Standards Act and the staff agreement promise. Reimbursements are never taxed.
--   3. what is sent is the net pay; pay statement, email, Payroll page and CSV show gross, each deduction and net.
--   4. the approved run that has not been sent yet (November) is built again: old payouts cancelled, new ones for the net
--      pay, commissions approved since then added. Nothing already claimed by Airwallex is touched.
--   5. a daily check asks an Admin to: open the CRA payroll account, remit by the 15th, file a Record of Employment, file the
--      T4s. A paid line books the wages and the employer's share as a company expense (commissions already count as a cost).
--   6. every employee, not only field staff, is asked for the legal name, SIN and void cheque.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '7349: the text to change was not found in %', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- ---------------------------------------------------------------- 1. employees
create function app.pays_as_employee(p_user uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.staff_in_person(p_user) or exists (select 1 from staff_profiles sp where sp.user_id = p_user and sp.staff_type = 'field')
$$;

-- ---------------------------------------------------------------- 2. the rates and the formula
create table payroll_tax_rates (
  tax_year integer primary key check (tax_year between 2026 and 2100),
  rates jsonb not null,
  source text not null
);
alter table payroll_tax_rates enable row level security;
create policy admin_all on payroll_tax_rates for select to authenticated using (app.is_admin());
revoke all on payroll_tax_rates from anon, authenticated;
grant select on payroll_tax_rates to authenticated;
grant all on payroll_tax_rates to service_role;
create trigger audit_payroll_tax_rates after insert or update or delete on payroll_tax_rates for each row execute function app.audit_row();
comment on table payroll_tax_rates is 'CRA payroll figures by the year the pay is paid (T4127, Ontario). Dollars. One row a year, added each December.';

-- fed and on: [from, rate, constant] by yearly taxable income; max figures are the employee's for the year
insert into payroll_tax_rates (tax_year, rates, source) values
(2026, '{"fed": [[0,0.14,0],[58523,0.205,3804],[117045,0.26,10241],[181440,0.29,15685],[258482,0.33,26024]],
         "on": [[0,0.0505,0],[53891,0.0915,2210],[107785,0.1116,4376],[150000,0.1216,5876],[220000,0.1316,8076]],
         "bpa": 16452, "bpa_min": 14829, "bpa_from": 181440, "bpa_to": 258482, "cea": 1501, "on_basic": 12989, "s2": 300, "surtax": [5818, 7446],
         "cpp_rate": 0.0595, "cpp_base_rate": 0.0495, "cpp_exempt": 291.66, "cpp_max": 4230.45, "cpp_base_max": 3519.45, "ympe": 74600, "cpp2_rate": 0.04, "cpp2_max": 416,
         "ei_rate": 0.0163, "ei_max": 1123.07, "ei_employer": 1.4}', 'CRA T4127, January and July 2026'),
(2027, '{"fed": [[0,0.14,0],[60044,0.205,3903],[120088,0.26,10508],[186157,0.29,16092],[265203,0.33,26701]],
         "on": [[0,0.0505,0],[55023,0.0915,2256],[110049,0.1116,4468],[150000,0.1216,5968],[220000,0.1316,8168]],
         "bpa": 16879, "bpa_min": 15214, "bpa_from": 186157, "bpa_to": 265203, "cea": 1540, "on_basic": 13261, "s2": 306, "surtax": [5940, 7603],
         "cpp_rate": 0.0575, "cpp_base_rate": 0.0475, "cpp_exempt": 291.66, "cpp_max": 4209, "cpp_base_max": 3477, "ympe": 76700, "cpp2_rate": 0.04, "cpp2_max": 428,
         "ei_rate": 0.0164, "ei_max": 1161.12, "ei_employer": 1.4}', 'CRA T4127, January 2027');

-- one month's pay (dollars in, cents out). ytd_*: already taken this tax year.
create function app.payroll_formula(p_rates jsonb, p_pay numeric, p_ytd_pay numeric, p_ytd_cpp numeric, p_ytd_cpp2 numeric, p_ytd_ei numeric) returns jsonb
language plpgsql immutable set search_path = public, app, pg_temp as $$
declare
  r jsonb := p_rates;
  c numeric; c2 numeric; ei numeric; f5 numeric; a numeric;
  bpa numeric; kcpp numeric; kei numeric; credit numeric;
  b jsonb; t3 numeric; t4 numeric; v1 numeric; v2 numeric; s numeric; fed numeric; prov numeric;
begin
  if coalesce(p_pay, 0) <= 0 then return '{"cpp": 0, "cpp2": 0, "ei": 0, "fed": 0, "on": 0}'::jsonb; end if;
  c := round(greatest(0, least((r ->> 'cpp_max')::numeric - p_ytd_cpp, (r ->> 'cpp_rate')::numeric * (p_pay - (r ->> 'cpp_exempt')::numeric))), 2);
  c2 := round(greatest(0, least((r ->> 'cpp2_max')::numeric - p_ytd_cpp2, (r ->> 'cpp2_rate')::numeric * (p_ytd_pay + p_pay - greatest(p_ytd_pay, (r ->> 'ympe')::numeric)))), 2);
  ei := round(greatest(0, least((r ->> 'ei_max')::numeric - p_ytd_ei, (r ->> 'ei_rate')::numeric * p_pay)), 2);
  -- the enhanced part of CPP and all of CPP2 come off income; the rest of CPP and EI are credits
  f5 := round(c * ((r ->> 'cpp_rate')::numeric - (r ->> 'cpp_base_rate')::numeric) / (r ->> 'cpp_rate')::numeric, 2) + c2;
  a := greatest(0, 12 * (p_pay - f5));
  kcpp := case when p_ytd_cpp + c >= (r ->> 'cpp_max')::numeric then (r ->> 'cpp_base_max')::numeric
               else least(12 * c * (r ->> 'cpp_base_rate')::numeric / (r ->> 'cpp_rate')::numeric, (r ->> 'cpp_base_max')::numeric) end;
  kei := case when p_ytd_ei + ei >= (r ->> 'ei_max')::numeric then (r ->> 'ei_max')::numeric else least(12 * ei, (r ->> 'ei_max')::numeric) end;
  credit := kcpp + kei;
  bpa := (r ->> 'bpa')::numeric - ((r ->> 'bpa')::numeric - (r ->> 'bpa_min')::numeric)
           * least(1, greatest(0, (a - (r ->> 'bpa_from')::numeric) / ((r ->> 'bpa_to')::numeric - (r ->> 'bpa_from')::numeric)));
  select x into b from jsonb_array_elements(r -> 'fed') x where (x ->> 0)::numeric <= a order by (x ->> 0)::numeric desc limit 1;
  t3 := greatest(0, (b ->> 1)::numeric * a - (b ->> 2)::numeric - (r #>> '{fed,0,1}')::numeric * (bpa + credit + least(a, (r ->> 'cea')::numeric)));
  select x into b from jsonb_array_elements(r -> 'on') x where (x ->> 0)::numeric <= a order by (x ->> 0)::numeric desc limit 1;
  t4 := greatest(0, (b ->> 1)::numeric * a - (b ->> 2)::numeric - (r #>> '{on,0,1}')::numeric * ((r ->> 'on_basic')::numeric + credit));
  v1 := 0.20 * greatest(0, t4 - (r #>> '{surtax,0}')::numeric) + 0.36 * greatest(0, t4 - (r #>> '{surtax,1}')::numeric);
  -- the Ontario health premium
  v2 := case when a <= 20000 then 0 when a <= 36000 then least(300, 0.06 * (a - 20000)) when a <= 48000 then least(450, 300 + 0.06 * (a - 36000))
             when a <= 72000 then least(600, 450 + 0.25 * (a - 48000)) when a <= 200000 then least(750, 600 + 0.25 * (a - 72000)) else least(900, 750 + 0.25 * (a - 200000)) end;
  s := greatest(0, least(t4 + v1, 2 * (r ->> 's2')::numeric - (t4 + v1)));
  fed := round(t3 / 12, 2);
  prov := round((t4 + v1 + v2 - s) / 12, 2);
  return jsonb_build_object('cpp', (c * 100)::bigint, 'cpp2', (c2 * 100)::bigint, 'ei', (ei * 100)::bigint, 'fed', (fed * 100)::bigint, 'on', (prov * 100)::bigint);
end $$;

-- ---------------------------------------------------------------- 3. the pay line
alter table field_pay_lines
  add column employee boolean not null default false,
  add column tax_year integer,
  add column taxable_cents bigint not null default 0,
  add column cpp_cents bigint not null default 0,
  add column cpp2_cents bigint not null default 0,
  add column ei_cents bigint not null default 0,
  add column fed_tax_cents bigint not null default 0,
  add column on_tax_cents bigint not null default 0,
  add column deductions_cents bigint not null default 0,
  add column net_cents bigint not null default 0,
  add column employer_cpp_cents bigint not null default 0,
  add column employer_ei_cents bigint not null default 0;
update field_pay_lines set net_cents = gross_cents;
comment on column field_pay_lines.net_cents is 'What is sent: gross less deductions_cents (REQ-1258). A contractor''s net is the gross.';

create function app.field_pay_line_figures() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_year integer := extract(year from app.today())::integer;
  v_rates jsonb;
  y record;
  d jsonb;
begin
  if new.status = 'paid' then return new; end if;
  new.employee := new.currency = 'CAD' and app.pays_as_employee(new.staff_id);
  if not new.employee then
    new.tax_year := null; new.taxable_cents := 0; new.cpp_cents := 0; new.cpp2_cents := 0; new.ei_cents := 0; new.fed_tax_cents := 0; new.on_tax_cents := 0;
    new.deductions_cents := 0; new.employer_cpp_cents := 0; new.employer_ei_cents := 0; new.net_cents := new.gross_cents;
    return new;
  end if;
  -- one person at a time: two lines of a year read each other's totals
  perform pg_advisory_xact_lock(hashtext('pay_line_figures'), hashtext(new.staff_id::text));
  new.vacation_cents := round(greatest(0, new.wage_cents + new.overtime_cents + new.salary_cents + new.commission_cents)
                              * greatest(coalesce((app.settings()).field_vacation_pay_bps, 0), 400) / 10000.0);
  new.taxable_cents := new.wage_cents + new.overtime_cents + new.salary_cents + new.commission_cents + new.vacation_cents + new.adjustment_cents;
  new.gross_cents := new.taxable_cents + new.reimbursement_cents;
  new.tax_year := v_year;
  -- a year with no row yet uses the newest one before it (payroll_upkeep asks an Admin for the new figures)
  select x.rates into v_rates from payroll_tax_rates x order by (x.tax_year <= v_year) desc, abs(x.tax_year - v_year) limit 1;
  select coalesce(sum(l.taxable_cents), 0) as pay, coalesce(sum(l.cpp_cents), 0) as cpp, coalesce(sum(l.cpp2_cents), 0) as cpp2, coalesce(sum(l.ei_cents), 0) as ei
    into y from field_pay_lines l join field_pay_runs r on r.id = l.run_id
   where l.staff_id = new.staff_id and l.tax_year = v_year and l.employee and l.id <> new.id and r.status in ('approved', 'paid')
     and (l.status = 'paid' or r.period_start < (select x.period_start from field_pay_runs x where x.id = new.run_id));
  d := app.payroll_formula(v_rates, new.taxable_cents / 100.0, y.pay / 100.0, y.cpp / 100.0, y.cpp2 / 100.0, y.ei / 100.0);
  new.cpp_cents := (d ->> 'cpp')::bigint; new.cpp2_cents := (d ->> 'cpp2')::bigint; new.ei_cents := (d ->> 'ei')::bigint;
  new.fed_tax_cents := (d ->> 'fed')::bigint; new.on_tax_cents := (d ->> 'on')::bigint;
  new.deductions_cents := new.cpp_cents + new.cpp2_cents + new.ei_cents + new.fed_tax_cents + new.on_tax_cents;
  new.net_cents := new.gross_cents - new.deductions_cents;
  new.employer_cpp_cents := new.cpp_cents + new.cpp2_cents;
  new.employer_ei_cents := round(new.ei_cents * (v_rates ->> 'ei_employer')::numeric);
  return new;
end $$;
create trigger b_pay_line_figures before insert or update of rate_cents, wage_cents, overtime_cents, commission_cents, vacation_cents, salary_cents, adjustment_cents,
  reimbursement_cents, gross_cents, currency, tax_year on field_pay_lines for each row execute function app.field_pay_line_figures();

update program_settings set field_vacation_pay_bps = 400 where field_vacation_pay_bps < 400;
select set_config('app.settings_gen', gen_random_uuid()::text, true);

-- null for a contractor: nothing is taken off
create function app.pay_line_deductions(l field_pay_lines) returns jsonb
language sql stable set search_path = public, app, pg_temp as $$
  select case when l.employee then jsonb_build_object('cpp_cents', l.cpp_cents + l.cpp2_cents, 'ei_cents', l.ei_cents, 'tax_cents', l.fed_tax_cents + l.on_tax_cents, 'total_cents', l.deductions_cents) end
$$;

-- ---------------------------------------------------------------- 4. the net pay is what is sent and shown
do $$
declare f text;
begin
  foreach f in array array['app.fp_line_json(field_pay_lines, field_pay_runs)', 'app.payroll_line_json_pre1800(field_pay_lines)', 'app.field_hours_read(uuid, jsonb)',
                           'app.field_pay_csv(uuid, jsonb)', 'app.pdf_facts_pre0165b(text, text, uuid)'] loop
    perform pg_temp.patch_fn(f::regprocedure, '''gross_cents'', l.gross_cents', '''gross_cents'', l.gross_cents, ''net_cents'', l.net_cents, ''deductions'', app.pay_line_deductions(l)');
  end loop;
end $$;
-- the rate on the statement is the one paid, whatever the run's settings said
select pg_temp.patch_fn('app.pdf_facts_pre0165b(text, text, uuid)'::regprocedure, 'coalesce((r.settings ->> ''vacation_pay_bps'')::integer, 0)',
  'greatest(coalesce((r.settings ->> ''vacation_pay_bps'')::integer, 0), case when l.employee then 400 else 0 end)');
select pg_temp.patch_fn('app.staff_payee_summary(uuid)'::regprocedure, 'app.pay_money(l.gross_cents, l.currency)', 'app.pay_money(l.net_cents, l.currency)');
select pg_temp.patch_fn('app.team_pay_owed(uuid)'::regprocedure, 'sum(l.gross_cents)', 'sum(l.net_cents)');
select pg_temp.patch_fn('app.server_payout_claim_pre7316(uuid)'::regprocedure, 'l.gross_cents <> s.amount_cents', 'l.net_cents <> s.amount_cents');
-- money is never sent for a commission that changed since: recording that payment would be refused after the transfer was made
select pg_temp.patch_fn('app.server_payout_claim_pre7316(uuid)'::regprocedure, 'then ''pay line amount changed''',
  $n$then 'pay line amount changed' when not app.pay_line_commissions_ok(l) then 'a commission on the pay line changed'$n$);

-- the commissions of a line are still approved and still add up to what the line pays
create function app.pay_line_commissions_ok(l field_pay_lines) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select l.commission_cents = coalesce(sum(c.amount_cents), 0) and count(*) = cardinality(l.commission_ids)
    from staff_commissions c where c.id = any (l.commission_ids) and c.staff_id = l.staff_id and c.status = 'approved'
$$;

-- the Payroll page: net and what goes to the CRA, and each employee's year (for remittances and T4s)
select pg_temp.patch_fn('app.payroll_read(uuid, jsonb)'::regprocedure,
$o$jsonb_build_object('currency', l.currency, 'gross_cents', sum_g, 'people', n) order by l.currency)
                          from (select currency, sum(gross_cents) sum_g, count(*) n from$o$,
$n$jsonb_build_object('currency', l.currency, 'gross_cents', sum_g, 'net_cents', sum_n, 'cra_cents', sum_c, 'people', n) order by l.currency)
                          from (select currency, sum(gross_cents) sum_g, sum(net_cents) sum_n, sum(deductions_cents + employer_cpp_cents + employer_ei_cents) sum_c, count(*) n from$n$);
select pg_temp.patch_fn('app.payroll_read(uuid, jsonb)'::regprocedure, $o$    'adjustments', coalesce($o$,
$n$    'tax_year', extract(year from app.today())::integer,
    'year', coalesce((select jsonb_agg(to_jsonb(q) order by q.name) from (
                select coalesce(u.full_name, u.email) as name, sum(l.taxable_cents)::bigint as pay_cents, sum(l.cpp_cents + l.cpp2_cents)::bigint as cpp_cents, sum(l.ei_cents)::bigint as ei_cents,
                       sum(l.fed_tax_cents + l.on_tax_cents)::bigint as tax_cents, sum(l.employer_cpp_cents)::bigint as employer_cpp_cents, sum(l.employer_ei_cents)::bigint as employer_ei_cents
                  from field_pay_lines l join users u on u.id = l.staff_id
                 where l.employee and l.status = 'paid' and extract(year from l.paid_on) = extract(year from app.today()) group by 1) q), '[]'::jsonb),
    'adjustments', coalesce($n$);

-- the pay statement email: "Paid" is the net pay, the table shows what was taken off
alter function app.ntf_payload_pre1702(text, app_events, jsonb) rename to ntf_payload_pre7349;
create function app.ntf_payload_pre1702(p_code text, p_event app_events, p_to jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  x jsonb := app.ntf_payload_pre7349(p_code, p_event, p_to);
  l field_pay_lines;
begin
  if p_code <> 'staff_pay_statement' then return x; end if;
  select * into l from field_pay_lines where id = p_event.entity_id;
  if l.id is null or not l.employee then return x; end if;
  return x || jsonb_build_object('gross_total', app.pay_money(l.net_cents, l.currency), 'pay_lines', coalesce(x -> 'pay_lines', '[]'::jsonb) || (
    select jsonb_agg(jsonb_build_object('what', q.what, 'amount', app.pay_money(q.cents, l.currency)) order by q.n) from (values
      (1, 'Total before deductions', l.gross_cents), (2, 'CPP', -(l.cpp_cents + l.cpp2_cents)), (3, 'EI', -l.ei_cents),
      (4, 'Income tax', -(l.fed_tax_cents + l.on_tax_cents)), (5, 'Net pay', l.net_cents)) q(n, what, cents)
     where q.n in (1, 5) or q.cents <> 0));
end $$;

-- ---------------------------------------------------------------- 5. payouts of the net pay, and building an unsent line again
create function app.staff_payouts_build(p_by uuid default null) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r record;
  v_id uuid;
  n integer := 0;
begin
  perform pg_advisory_xact_lock(hashtext('payout_run_build'));
  for r in select l.id, l.staff_id, l.net_cents from field_pay_lines l join field_pay_runs pr on pr.id = l.run_id
            where pr.status = 'approved' and l.status = 'pending' and l.net_cents > 0 and l.currency = 'CAD' and not app.staff_is_test(l.staff_id)
              and not exists (select 1 from payout_sources s where s.source = 'field_pay_line' and s.source_id = l.id and s.released_at is null) loop
    insert into payouts (payee_type, staff_user_id, kind, field_pay_line_id, amount_cents, method, scheduled_for, status, prepared_by)
    values ('field_staff', r.staff_id, 'staff_pay', r.id, r.net_cents, 'bank_transfer', app.today(), 'pending_approval', p_by)
    returning id into v_id;
    insert into payout_sources (payout_id, source, source_id, amount_cents) values (v_id, 'field_pay_line', r.id, r.net_cents);
    n := n + 1;
  end loop;
  return n;
end $$;
do $$
declare
  d text := pg_get_functiondef('app.payout_run_build(uuid)'::regprocedure);
  a integer := position('  for r in select l.id, l.staff_id, l.gross_cents' in d);
  z integer := position('  -- referral partners: their approved commissions' in d);
begin
  if a = 0 or z = 0 or z < a then raise exception '7349: the staff part of payout_run_build was not found'; end if;
  execute left(d, a - 1) || E'  n_staff := app.staff_payouts_build(p_by);\n' || substr(d, z);
end $$;

-- a line of an approved run that nobody has sent yet, brought up to date: the tax year it will be paid in, a commission whose
-- amount changed, and (p_all: once, below) commissions approved since. Its payout is cancelled and made again for the new net.
create function app.payroll_lines_refresh(p_all boolean default false) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  l field_pay_lines;
  c jsonb;
  v_ids uuid[];
  v_sum bigint;
  v_net bigint;
  v_end date;
  n integer := 0;
begin
  for l in select x.* from field_pay_lines x join field_pay_runs r on r.id = x.run_id
            where r.status = 'approved' and x.status = 'pending' and x.currency = 'CAD' and not app.staff_is_test(x.staff_id)
              and not exists (select 1 from payout_sources s join payouts q on q.id = s.payout_id
                               where s.source = 'field_pay_line' and s.source_id = x.id and s.released_at is null and (q.awx_request_id is not null or q.status not in ('draft', 'pending_approval', 'approved')))
            order by r.period_start, x.id for update of x loop
    v_ids := l.commission_ids;
    if p_all then
      select period_end into v_end from field_pay_runs where id = l.run_id;
      c := app.payroll_commissions(l.staff_id, l.run_id, v_end);
      -- never fewer than the line has: an academy hold reads as none
      v_ids := array(select distinct i from unnest(l.commission_ids || array(select (jsonb_array_elements_text(c -> 'ids'))::uuid)) i);
    end if;
    -- a commission no longer approved comes off the line; it is paid with a later run once it is approved again
    select coalesce(array_agg(x.id), '{}'), coalesce(sum(x.amount_cents), 0) into v_ids, v_sum
      from staff_commissions x where x.id = any (v_ids) and x.staff_id = l.staff_id and x.status = 'approved';
    continue when not p_all and app.pay_line_commissions_ok(l) and (not l.employee or l.tax_year = extract(year from app.today())::integer);
    update field_pay_lines set commission_ids = v_ids, commission_cents = v_sum, gross_cents = l.gross_cents + v_sum - l.commission_cents, tax_year = null
     where id = l.id returning net_cents into v_net;
    if exists (select 1 from payout_sources s where s.source = 'field_pay_line' and s.source_id = l.id and s.released_at is null)
       and v_net is distinct from (select q.amount_cents from payout_sources s join payouts q on q.id = s.payout_id
                                    where s.source = 'field_pay_line' and s.source_id = l.id and s.released_at is null and s.amount_cents = q.amount_cents limit 1) then
      update payouts q set status = 'cancelled', updated_at = now()
       where q.id in (select s.payout_id from payout_sources s where s.source = 'field_pay_line' and s.source_id = l.id and s.released_at is null);
    end if;
    n := n + 1;
    insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
    values (app.system_admin(), 'pay_line_rebuilt', 'field_pay_lines', l.id::text, jsonb_build_object('gross_cents', l.gross_cents, 'net_cents', l.net_cents),
            jsonb_build_object('req', 'REQ-1258', 'net_cents', v_net, 'commission_cents', v_sum));
  end loop;
  if n > 0 then perform app.staff_payouts_build(app.system_admin()); end if;
  return n;
end $$;

-- ---------------------------------------------------------------- 5b. a run's payouts held until an Admin approves the live payout page
-- (Abbas Dec 21: no payout goes out until he has approved the numbers on the site). Per run: later runs follow the settings as
-- they are. Held: no payout of the run is approved by itself, and none is handed to Airwallex whoever approved it.
alter table field_pay_runs add column payouts_held_at timestamptz, add column payouts_released_by uuid references users(id), add column payouts_released_at timestamptz;
create index field_pay_runs_payouts_released_by_idx on field_pay_runs (payouts_released_by) where payouts_released_by is not null;
comment on column field_pay_runs.payouts_held_at is 'REQ-1258: the run''s staff payouts wait for an Admin to approve the payout page (app.staff_payouts_release). Null: not held.';
select pg_temp.patch_fn('app.server_payout_claim_pre7316(uuid)'::regprocedure, $o$  if r.payee_type = 'owner' and 'invoice_choice'$o$,
$n$  if r.payee_type = 'field_staff' and exists (select 1 from payout_sources hs join field_pay_lines hl on hl.id = hs.source_id join field_pay_runs hr on hr.id = hl.run_id
                                                where hs.payout_id = r.id and hs.source = 'field_pay_line' and hs.released_at is null and hr.payouts_held_at is not null) then
    return jsonb_build_object('ok', false, 'reason', 'Held until an Admin approves the payout page');
  end if;
  if r.payee_type = 'owner' and 'invoice_choice'$n$);
select pg_temp.patch_fn('app.payroll_release_held()'::regprocedure, $o$where pr.status = 'approved' and l.status = 'pending' and x.status$o$,
  $n$where pr.status = 'approved' and pr.payouts_held_at is null and l.status = 'pending' and x.status$n$);

-- the HST of an expense is at most 13% of the amount before tax (a cent for rounding): two of November's had the whole amount
-- typed again as HST, so they are owed twice. New ones are refused; an old one waits on the payout page for an Admin's choice.
alter table field_spends add column hst_checked_at timestamptz;
comment on column field_spends.hst_checked_at is 'REQ-1258: an Admin settled an HST that is more than 13% of the amount (app.staff_expense_settle).';
create function app.spend_hst_ok(p_amount bigint, p_hst bigint) returns boolean
language sql immutable set search_path = public, app, pg_temp as $$ select coalesce(p_hst, 0) <= ceil(p_amount * 0.13) + 1 $$;
create function app.field_spend_hst_guard() returns trigger
language plpgsql set search_path = public, app, pg_temp as $$
begin
  if not app.spend_hst_ok(new.amount_cents, new.hst_cents) then
    raise exception 'The HST is more than 13%% of the amount before tax. Enter the two as the receipt shows them, or put 0 for the HST.' using errcode = '22023';
  end if;
  return new;
end $$;
create trigger field_spends_hst_guard before insert or update of amount_cents, hst_cents on field_spends for each row execute function app.field_spend_hst_guard();

-- the expenses of a pay line an Admin settles first: as typed, or the amount once
create function app.pay_line_expense_checks(p_ids uuid[]) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'description', f.description, 'spent_on', f.spent_on, 'amount_cents', f.amount_cents, 'hst_entered_cents', f.hst_cents,
           'owed_now_cents', b.amount_cents, 'corrected_cents', f.amount_cents, 'receipt_document_id', f.receipt_document_id) order by f.spent_on, f.id), '[]'::jsonb)
    from staff_reimbursements b join field_spends f on f.id = b.field_spend_id
   where b.id = any (p_ids) and b.status = 'owed' and f.hst_checked_at is null and not app.spend_hst_ok(f.amount_cents, f.hst_cents)
$$;

create function app.staff_expense_settle(p_by uuid, p_id uuid, p_corrected boolean) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b staff_reimbursements;
  f field_spends;
  l field_pay_lines;
begin
  if not app.user_is_admin(p_by) then raise exception 'Only an Admin settles this expense' using errcode = '42501'; end if;
  if p_corrected is null then raise exception 'Choose the amount' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtext('payout_run_build'));
  select * into b from staff_reimbursements where id = p_id for update;
  select * into f from field_spends where id = b.field_spend_id for update;
  if f.id is null or b.status <> 'owed' or f.hst_checked_at is not null or app.spend_hst_ok(f.amount_cents, f.hst_cents) then
    raise exception 'This expense has nothing to settle' using errcode = '22023';
  end if;
  select * into l from field_pay_lines where b.id = any (reimbursement_ids) and status = 'pending' for update;
  if exists (select 1 from payout_sources s join payouts q on q.id = s.payout_id where s.source = 'field_pay_line' and s.source_id = l.id and s.released_at is null and q.awx_request_id is not null) then
    raise exception 'Airwallex already has this payout' using errcode = '22023';
  end if;
  if p_corrected then
    update field_spends set hst_cents = 0, hst_checked_at = now() where id = f.id;
    begin
      update company_expenses set hst_cents = 0 where id = f.company_expense_id;
    exception when check_violation then null;  -- its month is final: the pay is right, the closed month stays as it was sent
    end;
    update staff_reimbursements set amount_cents = f.amount_cents where id = b.id;
    if l.id is not null then
      update field_pay_lines set reimbursement_cents = l.reimbursement_cents - b.amount_cents + f.amount_cents, gross_cents = l.gross_cents - b.amount_cents + f.amount_cents where id = l.id;
      update payouts q set status = 'cancelled', updated_at = now()
       where q.id in (select s.payout_id from payout_sources s where s.source = 'field_pay_line' and s.source_id = l.id and s.released_at is null);
      perform app.staff_payouts_build(p_by);
    end if;
  else
    update field_spends set hst_checked_at = now() where id = f.id;
  end if;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (p_by, 'staff_expense_settled', 'staff_reimbursements', b.id::text, jsonb_build_object('amount_cents', b.amount_cents),
          jsonb_build_object('req', 'REQ-1258', 'amount_cents', case when p_corrected then f.amount_cents else b.amount_cents end));
  return jsonb_build_object('ok', true, 'owed_cents', case when p_corrected then f.amount_cents else b.amount_cents end);
end $$;

-- the payout page's Approve: the held runs go (each payout with a bank account is approved, the rest follow when it is added)
create function app.staff_payouts_release(p_by uuid) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if not app.user_is_admin(p_by) then raise exception 'Only an Admin releases staff pay' using errcode = '42501'; end if;
  if exists (select 1 from field_pay_lines l join field_pay_runs r on r.id = l.run_id
              where r.payouts_held_at is not null and l.status = 'pending' and app.pay_line_expense_checks(l.reimbursement_ids) <> '[]'::jsonb) then
    raise exception 'Settle the expenses marked Check first' using errcode = '22023';
  end if;
  update field_pay_runs set payouts_held_at = null, payouts_released_by = p_by, payouts_released_at = now(), updated_at = now() where payouts_held_at is not null;
  return app.payroll_release_held();
end $$;

-- the staff rows of the payout page, read from the pay lines nobody has sent yet: nothing is worked out again here. payout_cents is
-- the payout as it stands, so a row whose net differs from its payout shows it.
create function app.staff_payout_rows() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('line_id', l.id, 'staff_id', l.staff_id, 'name', coalesce(u.full_name, u.email), 'employee', l.employee,
      'run_id', r.id, 'period_start', r.period_start, 'period_end', r.period_end, 'statement_number', l.statement_number,
      'wages_cents', l.wage_cents + l.overtime_cents + l.salary_cents, 'commission_cents', l.commission_cents, 'vacation_cents', l.vacation_cents,
      'adjustment_cents', l.adjustment_cents, 'adjustment_note', l.adjustment_note,
      'pay_cents', l.gross_cents - l.reimbursement_cents, 'cpp_cents', l.cpp_cents + l.cpp2_cents, 'ei_cents', l.ei_cents, 'tax_cents', l.fed_tax_cents + l.on_tax_cents,
      'deductions_cents', l.deductions_cents, 'reimbursement_cents', l.reimbursement_cents, 'net_cents', l.net_cents,
      'employer_cents', l.employer_cpp_cents + l.employer_ei_cents,
      'payout_id', q.id, 'payout_cents', q.amount_cents, 'payout_status', q.status,
      'held', r.payouts_held_at is not null,
      'expense_checks', app.pay_line_expense_checks(l.reimbursement_ids),
      'waiting_on', case when app.pay_line_expense_checks(l.reimbursement_ids) <> '[]'::jsonb then 'expense_check' when q.id is null then 'payout_not_built' when app.payout_bank(q) is null then 'bank_account'
                         when app.academy_hours_held(l.staff_id) is not null then 'academy' when r.payouts_held_at is not null then 'admin_approval' end)
      order by r.period_start, coalesce(u.full_name, u.email)), '[]'::jsonb)
    from field_pay_lines l join field_pay_runs r on r.id = l.run_id join users u on u.id = l.staff_id
    left join lateral (select p.* from payouts p join payout_sources s on s.payout_id = p.id
                        where s.source = 'field_pay_line' and s.source_id = l.id and s.released_at is null order by p.created_at desc limit 1) q on true
   where r.status = 'approved' and l.status = 'pending' and l.currency = 'CAD' and not app.staff_is_test(l.staff_id)
$$;

-- staff money that is not in this run: what each person will be paid later, why it waits and the payday it goes on
-- (Abbas Dec 21: "Figure out the staff payouts too", every staff payout on the sheet). Before CPP, EI and income tax, which are
-- worked out in the run that pays it. Read from the commissions, the clocked hours and the expenses as they stand.
create function app.staff_due_later_rows() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with s as (select app.today() as today, app.month_start(app.today()) as month, coalesce((app.settings()).payroll_pay_day, 10) as pay_day),
  -- the next payday: this month's until it comes, then next month's
  day as (select s.*, case when extract(day from s.today) < s.pay_day then s.month else (s.month + interval '1 month')::date end + s.pay_day - 1 as next_pay from s),
  items as (
    -- commissions in no approved pay line
    select c.staff_id, 'commission' as kind, b.booking_number as item, c.amount_cents, c.status,
           case when c.status = 'approved' then 'Approved: paid with the next payroll'
                when c.status = 'pending_approval' then 'Earned: waits for an Admin to approve it under Staff commissions'
                when b.status not in ('returned', 'closed') then 'The rental has not ended (return ' || to_char(app.local_date(b.return_at), 'FMMon FMDD') || ')'
                when app.staff_home_address_missing(c.staff_id) then 'The staff member has no home address on their profile'
                when not (app.booking_paid_in_full(b.id) or app.insurer_paid_in_full(b.id)) then 'The rental is not paid in full'
                when exists (select 1 from disputes d where d.booking_id = b.id and d.status in ('open', 'evidence_submitted')) then 'A payment is disputed'
                else 'Not earned yet' end as why,
           case when c.status in ('approved', 'pending_approval') then day.next_pay end as pay_on
      from staff_commissions c join bookings b on b.id = c.booking_id cross join day
     where c.status in ('accruing', 'pending_approval', 'approved') and c.amount_cents <> 0 and c.payout_id is null
       and not (c.id = any (app.payroll_taken_commissions(null)))
    union all
    -- field hours of this month so far, and of last month until its run is approved: each paid on the payday of the month after
    select h.staff_id, 'hours', to_char(h.month, 'FMMonth') || ' hours, ' || round((h.f ->> 'minutes_total')::numeric / 60, 2) || ' h',
           (h.f ->> 'wage_cents')::bigint + (h.f ->> 'overtime_cents')::bigint, 'accruing', 'Paid with the ' || to_char(h.month, 'FMMonth') || ' payroll', (h.month + interval '1 month')::date + h.pay_day - 1
      from (select x.staff_id, m.month, day.pay_day, app.fp_figures(x.staff_id, m.month, least(day.today, (m.month + interval '1 month')::date - 1)) as f
              from day cross join lateral (values (day.month), ((day.month - interval '1 month')::date)) m(month)
              cross join lateral (select distinct s.staff_id from field_shifts s where s.voided_at is null and s.ended_at is not null
                                     and s.started_at >= (m.month + time '00:00') at time zone 'America/Toronto'
                                     and s.started_at < ((m.month + interval '1 month')::date + time '00:00') at time zone 'America/Toronto') x
             where not exists (select 1 from field_pay_runs p where p.status in ('approved', 'paid') and p.period_start = m.month)) h
     where coalesce((h.f ->> 'minutes_total')::integer, 0) > 0
    union all
    -- their own money, approved and in no pay line
    select r.staff_id, 'expense', r.description, r.amount_cents, r.status,
           case r.status when 'pending' then 'Waits for Finance to approve the expense' else 'Paid back with the next payroll' end, case r.status when 'owed' then day.next_pay end
      from staff_reimbursements r cross join day
     where r.status in ('pending', 'owed')
       and not exists (select 1 from field_pay_lines l join field_pay_runs p on p.id = l.run_id where r.id = any (l.reimbursement_ids) and p.status in ('approved', 'paid')))
  select coalesce(jsonb_agg(z.x order by z.name), '[]'::jsonb)
    from (select coalesce(u.full_name, u.email) as name,
                 jsonb_build_object('staff_id', i.staff_id, 'name', coalesce(u.full_name, u.email), 'total_cents', sum(i.amount_cents),
                   'due_next_cents', coalesce(sum(i.amount_cents) filter (where i.pay_on is not null), 0), 'next_pay_on', min(i.pay_on),
                   'items', jsonb_agg(jsonb_build_object('kind', i.kind, 'item', i.item, 'amount_cents', i.amount_cents, 'status', i.status, 'why', i.why, 'pay_on', i.pay_on)
                                      order by i.pay_on nulls last, i.kind, i.item)) as x
            from items i join users u on u.id = i.staff_id
           where not app.staff_is_test(i.staff_id) and not app.user_is_admin(i.staff_id)
           group by i.staff_id, u.full_name, u.email) z
$$;

-- a bank account saved in January for December's run: the January tax year first, then the payout
select pg_temp.patch_fn('app.payroll_release_held()'::regprocedure, $o$or v_by is null then return 0; end if;$o$,
  $n$or v_by is null then return 0; end if;
  perform app.payroll_lines_refresh();$n$);
-- a line paid by hand in a new year: that year's deductions
select pg_temp.patch_fn('app.field_pay_line_paid(uuid, jsonb)'::regprocedure, $o$  perform set_config('app.pay_line_paying', l.id::text, true);$o$,
  $n$  if l.status = 'pending' and not v_sent and l.employee and l.tax_year is distinct from extract(year from app.today())::integer then
    update field_pay_lines set tax_year = null where id = l.id;
  end if;
  perform set_config('app.pay_line_paying', l.id::text, true);$n$);

-- ---------------------------------------------------------------- 6. the books: a paid line is a company expense
create function app.field_pay_line_expense() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  -- commissions are already counted as a cost of their booking and reimbursements as their own expense
  v_cents bigint := new.gross_cents - new.reimbursement_cents - new.commission_cents + new.employer_cpp_cents + new.employer_ei_cents;
begin
  if new.currency = 'CAD' and v_cents > 0 then
    insert into company_expenses (expense_on, category, description, amount_cents, staff_user_id, created_by)
    values (case when exists (select 1 from company_statements s where s.statement_month = app.month_start(new.paid_on) and s.status = 'final') then app.today() else new.paid_on end,
            'staff', 'Payroll ' || coalesce(new.statement_number, '') || case when new.employee then ': wages, vacation pay and the employer''s CPP and EI (commissions are counted on their bookings)' else ': staff pay' end,
            v_cents, new.staff_id, new.paid_by);
  end if;
  return null;
end $$;
create trigger field_pay_line_expense after update of status on field_pay_lines for each row when (new.status = 'paid' and old.status <> 'paid') execute function app.field_pay_line_expense();

-- ---------------------------------------------------------------- 7. pay details (legal name, SIN, void cheque) for every employee
select pg_temp.patch_fn('app.fx_pay_details_todo(uuid)'::regprocedure, 'if not app.is_field_person(p_user) or',
  'if not (app.is_field_person(p_user) or (app.pays_as_employee(p_user) and exists (select 1 from staff_profiles sp where sp.user_id = p_user and sp.is_active))) or');
select pg_temp.patch_fn('app.fx_pay_details_todo(uuid)'::regprocedure, '''My pay > Pay details. Needed', 'case when app.is_field_person(p_user) then ''My pay'' else ''Profile'' end || '' > Pay details. Needed');
-- someone who left still needs a SIN for the T4 and the Record of Employment, so they stay on Finance's list
select pg_temp.patch_fn('app.pay_identity_list(uuid)'::regprocedure, 'where app.is_field_person(u.id) and not u.is_test',
  'where (app.is_field_person(u.id) or (app.pays_as_employee(u.id) and (u.status = ''active'' or exists (select 1 from field_pay_lines l where l.staff_id = u.id and l.employee)))) and not u.is_test');
select pg_temp.patch_fn('app.pay_identity_view(uuid)'::regprocedure, 'return jsonb_build_object(', 'return jsonb_build_object(''employee'', app.pays_as_employee(p_user), ');

-- ---------------------------------------------------------------- 8. the CRA calendar
insert into task_rules (task_type, queue, title, priority, due_kind, description, auto_close, auto_close_note)
select v.t, 'admin', v.title, v.prio, 'none', v.why, 'expires', null from (values
  ('payroll_cra_account', 'Open the CRA payroll account', 'high', 'REQ-1258: needed before the first remittance'),
  ('payroll_cra_remit', 'Pay the CRA the payroll deductions', 'high', 'REQ-1258: due the 15th of the month after the pay date'),
  ('payroll_roe', 'File a Record of Employment', 'high', 'REQ-1258: an employee left'),
  ('payroll_t4', 'File the T4 slips', 'high', 'REQ-1258: due the last day of February'),
  ('payroll_rates', 'Add the new year''s payroll tax rates', 'high', 'REQ-1258: the CRA figures change every January')) v(t, title, prio, why)
on conflict (task_type) do nothing;

create function app.payroll_upkeep(p_today date default app.today()) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r record;
  v_year integer := extract(year from p_today)::integer;
begin
  perform app.payroll_release_held();
  for r in select sp.user_id from staff_profiles sp where sp.is_active and app.pays_as_employee(sp.user_id)
            and not exists (select 1 from tasks t where t.dedupe_key = 'field_pay_details:' || sp.user_id) loop
    perform app.fx_pay_details_todo(r.user_id);
  end loop;
  if exists (select 1 from field_pay_lines l join field_pay_runs x on x.id = l.run_id where l.employee and l.taxable_cents > 0 and x.status in ('approved', 'paid'))
     and not exists (select 1 from tasks t where t.dedupe_key = 'payroll_cra_account') then
    perform app.raise_task(p_type => 'payroll_cra_account', p_title => 'Open the CRA payroll account (RP) and check WSIB', p_priority => 'high', p_queue => 'admin', p_dedupe => 'payroll_cra_account',
      p_detail => 'CRA My Business Account > Register a program account > Payroll deductions (RP). It is needed before the first remittance, due the 15th of the month after the first pay. '
        || 'Then check that the company is registered with the WSIB: an Ontario business with employees registers within 10 days of the first hire.');
  end if;
  -- the last two months: one To do a month with the amount to remit
  for r in select date_trunc('month', l.paid_on)::date as m, sum(l.taxable_cents)::bigint as pay, sum(l.cpp_cents + l.cpp2_cents + l.employer_cpp_cents)::bigint as cpp,
                  sum(l.ei_cents + l.employer_ei_cents)::bigint as ei, sum(l.fed_tax_cents + l.on_tax_cents)::bigint as tax, count(distinct l.staff_id) as people
             from field_pay_lines l where l.employee and l.status = 'paid' and l.paid_on < date_trunc('month', p_today) and l.paid_on >= date_trunc('month', p_today) - interval '2 months'
            group by 1 having sum(l.deductions_cents + l.employer_cpp_cents + l.employer_ei_cents) > 0 loop
    continue when exists (select 1 from tasks t where t.dedupe_key = 'payroll_cra_remit:' || r.m);
    perform app.raise_task(p_type => 'payroll_cra_remit', p_title => format('Pay the CRA %s for %s payroll', app.fmt_money(r.cpp + r.ei + r.tax), to_char(r.m, 'FMMonth YYYY')),
      p_detail => format('Due the 15th. CPP %s, EI %s (both with the employer''s share), income tax %s. Gross payroll %s, %s people paid. Pay it from CRA My Business Account or online banking.',
        app.fmt_money(r.cpp), app.fmt_money(r.ei), app.fmt_money(r.tax), app.fmt_money(r.pay), r.people),
      p_due_at => ((r.m + interval '1 month 14 days')::date + time '17:00') at time zone 'America/Toronto', p_priority => 'high', p_queue => 'admin', p_dedupe => 'payroll_cra_remit:' || r.m);
  end loop;
  -- a Record of Employment for an employee who left (needed even when no EI claim is made)
  for r in select sp.user_id, sp.ended_on, coalesce(u.full_name, u.email) as name from staff_profiles sp join users u on u.id = sp.user_id
            where sp.ended_on is not null and sp.ended_on <= p_today and sp.ended_on > p_today - 120 and app.pays_as_employee(sp.user_id) and not app.staff_is_test(sp.user_id)
              and (exists (select 1 from field_pay_lines l where l.staff_id = sp.user_id and l.employee and l.taxable_cents > 0)
                or exists (select 1 from field_shifts f where f.staff_id = sp.user_id and f.voided_at is null and f.ended_at is not null))
              and not exists (select 1 from tasks t where t.dedupe_key = 'payroll_roe:' || sp.user_id || ':' || sp.ended_on) loop
    perform app.raise_task(p_type => 'payroll_roe', p_title => 'File a Record of Employment: ' || r.name, p_related_table => 'users', p_related_id => r.user_id,
      p_detail => format('Last day %s. File it with ROE Web (Service Canada), due 5 days after the end of that pay month. Their hours and pay are on Admin > Money > Payroll; the SIN is under Field spending and pay details (ask them for it if it is missing).', app.fmt_day(r.ended_on)),
      p_due_at => ((date_trunc('month', r.ended_on) + interval '1 month 4 days')::date + time '17:00') at time zone 'America/Toronto',
      p_priority => 'high', p_queue => 'admin', p_dedupe => 'payroll_roe:' || r.user_id || ':' || r.ended_on);
  end loop;
  if extract(month from p_today) = 2 and exists (select 1 from field_pay_lines l where l.employee and l.status = 'paid' and extract(year from l.paid_on) = v_year - 1)
     and not exists (select 1 from tasks t where t.dedupe_key = 'payroll_t4:' || (v_year - 1)) then
    perform app.raise_task(p_type => 'payroll_t4', p_title => format('File the %s T4 slips', v_year - 1), p_priority => 'high', p_queue => 'admin', p_dedupe => 'payroll_t4:' || (v_year - 1),
      p_detail => 'Due the last day of February, to the CRA and to each employee. The figures are on the pay statements of the year (Admin > Money > Payroll).',
      p_due_at => ((date_trunc('month', p_today) + interval '1 month' - interval '1 day')::date + time '17:00') at time zone 'America/Toronto');
  end if;
  if extract(month from p_today) = 12 and extract(day from p_today) >= 10 and not exists (select 1 from payroll_tax_rates x where x.tax_year = v_year + 1)
     and not exists (select 1 from tasks t where t.dedupe_key = 'payroll_rates:' || (v_year + 1)) then
    perform app.raise_task(p_type => 'payroll_rates', p_title => format('Payroll tax rates for %s are missing', v_year + 1), p_priority => 'high', p_queue => 'admin', p_dedupe => 'payroll_rates:' || (v_year + 1),
      p_detail => 'Ask Claude to add the CRA T4127 figures for the new year before the January payroll. Until then the pay is worked out with this year''s.');
  end if;
end $$;

-- every day, before the pay-day gate; an error here never stops the payroll
select pg_temp.patch_fn('app.payroll_month_tick(timestamptz)'::regprocedure, E'begin\n  if extract(day from v_today) <',
$n$begin
  begin
    perform app.payroll_upkeep(v_today);
  exception when others then
    raise warning 'payroll_upkeep: %', sqlerrm;
  end;
  if extract(day from v_today) <$n$);

do $$
declare f text;
begin
  foreach f in array array['app.pays_as_employee(uuid)', 'app.payroll_formula(jsonb, numeric, numeric, numeric, numeric, numeric)', 'app.field_pay_line_figures()', 'app.pay_line_deductions(field_pay_lines)', 'app.pay_line_commissions_ok(field_pay_lines)',
    'app.ntf_payload_pre1702(text, app_events, jsonb)', 'app.ntf_payload_pre7349(text, app_events, jsonb)', 'app.staff_payouts_build(uuid)', 'app.payroll_lines_refresh(boolean)', 'app.staff_payouts_release(uuid)', 'app.staff_payout_rows()', 'app.staff_due_later_rows()', 'app.field_spend_hst_guard()', 'app.spend_hst_ok(bigint, bigint)', 'app.pay_line_expense_checks(uuid[])', 'app.staff_expense_settle(uuid, uuid, boolean)',
    'app.field_pay_line_expense()', 'app.payroll_upkeep(date)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- ---------------------------------------------------------------- 9. once, now: the approved run nobody has sent yet
do $$
begin
  -- a line whose parts do not add up to its total keeps its total: the difference is a named adjustment, never lost
  update field_pay_lines l set adjustment_cents = l.adjustment_cents + x.gap, adjustment_note = concat_ws('; ', nullif(l.adjustment_note, ''), 'Carried from the approved run')
    from (select l2.id, l2.gross_cents - (l2.wage_cents + l2.overtime_cents + l2.salary_cents + l2.commission_cents + l2.vacation_cents + l2.adjustment_cents + l2.reimbursement_cents) as gap
            from field_pay_lines l2 join field_pay_runs r on r.id = l2.run_id where r.status = 'approved' and l2.status = 'pending' and l2.currency = 'CAD'
             and not exists (select 1 from payout_sources s join payouts q on q.id = s.payout_id where s.source = 'field_pay_line' and s.source_id = l2.id and s.released_at is null and q.awx_request_id is not null)) x
   where x.id = l.id and x.gap <> 0;
  update field_pay_runs r set payouts_held_at = now() where r.status = 'approved' and exists (select 1 from field_pay_lines l where l.run_id = r.id and l.status = 'pending');
  perform app.payroll_lines_refresh(true);
  perform app.payroll_upkeep();
end $$;
