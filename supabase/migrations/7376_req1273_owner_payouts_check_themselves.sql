-- 7376 (REQ-1273, owner Dec 22 2026 02:54 UTC: "Please make sure that I never have to review this stuff manually ever
-- again. It's very irritating, and make sure that all staff are getting paid out as well.")
-- The Dec 10 run (held by 7357) is the last one an Admin approves by hand. 6626's finalize job already approves a draft
-- with no problems on its payout date and sends each payout once the owner has nothing left to do; a draft with a problem
-- stays a draft, alone, with one Admin To do naming the problem. This adds the checks the Dec 22 review had to do by hand,
-- so a wrong statement can never be approved by itself:
--   lines_dont_add       the statement's lines do not add up to its payout (and any negative balance carried)
--   carried_twice        an unpaid earlier payout is brought forward twice (on this statement, or here and on another
--                        statement that is not void), or a positive "Balance brought forward" (a build only carries a
--                        negative balance: a positive one repeats a payout brought forward by its own line, 7369)
--   fee_above_terms      a rental on the statement keeps a management fee above the car's terms on the day it was booked
--                        or on the day it ends (a lower fee, a waiver or a goodwill credit is allowed: it only gives the
--                        owner more; a share an Admin set above the terms with its reason, booking_share_override, is theirs)
--   invoice_taken_twice  an invoice is taken off for more than it is (this statement and every approved or paid one;
--                        two drafts of different months may both show it until the first is approved)
--   insurance_rule       an invoice taken off breaks the insurance rules the fee check knows (app.owner_fee_audit, 7355)
-- app.owner_statement_problem(statement) gives the same in one line of words, or null when the statement may be paid: the
-- shape of the staff side's app.pay_line_problem (7375), so both read the same. SCHEMA_MARKER 7376.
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

create function app.owner_statement_checks(p_statement uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  st owner_statements;
  v_out jsonb := '[]'::jsonb;
  v_sum bigint;
  r record;
  v_audit jsonb;
begin
  select * into st from owner_statements where id = p_statement;
  if st.id is null or st.status = 'void' then return v_out; end if;

  select coalesce(sum(amount_cents), 0) into v_sum from owner_statement_lines where owner_statement_id = st.id;
  if exists (select 1 from owner_statement_lines where owner_statement_id = st.id) and v_sum <> st.payout_cents + st.balance_carried_forward_cents then
    v_out := v_out || jsonb_build_array(jsonb_build_object('code', 'lines_dont_add',
      'label', format('The lines add up to %s but the payout is %s', app.fmt_money(v_sum), app.fmt_money(st.payout_cents + st.balance_carried_forward_cents))));
  end if;

  for r in select e.statement_number from owner_statement_lines l join owner_statements e on e.id = l.brought_forward_statement_id
            where l.owner_statement_id = st.id
              and ((select count(*) from owner_statement_lines x where x.owner_statement_id = st.id and x.brought_forward_statement_id = l.brought_forward_statement_id) > 1
                   or exists (select 1 from owner_statement_lines x join owner_statements n on n.id = x.owner_statement_id
                               where x.brought_forward_statement_id = l.brought_forward_statement_id and n.id <> st.id and n.status <> 'void'))
            group by e.statement_number loop
    v_out := v_out || jsonb_build_array(jsonb_build_object('code', 'carried_twice', 'label', r.statement_number || ' is brought forward twice'));
  end loop;
  if exists (select 1 from owner_statement_lines where owner_statement_id = st.id and line_type = 'balance_brought_forward'
              and brought_forward_statement_id is null and amount_cents > 0) then
    v_out := v_out || jsonb_build_array(jsonb_build_object('code', 'carried_twice', 'label', 'A positive balance is brought forward (only an amount owed is carried)'));
  end if;

  for r in select b.booking_number, s.company_share_bps, greatest((app.owner_terms_resolve(s.vehicle_id, app.local_date(b.booked_at)) ->> 'revenue_share_bps')::integer,
                     (app.owner_terms_resolve(s.vehicle_id, coalesce(s.counts_on, st.period_ends_on)) ->> 'revenue_share_bps')::integer) as terms_bps
             from booking_splits s join bookings b on b.id = s.booking_id join vehicles v on v.id = s.vehicle_id
            where s.owner_statement_id = st.id and not v.is_shareholder_owned and s.status <> 'reversed' and not s.booking_share_override loop
    if r.terms_bps is not null and r.company_share_bps > r.terms_bps then
      v_out := v_out || jsonb_build_array(jsonb_build_object('code', 'fee_above_terms',
        'label', format('%s keeps a %s%% fee, above the car''s %s%%', r.booking_number, round(r.company_share_bps / 100.0, 2), round(r.terms_bps / 100.0, 2))));
    end if;
  end loop;

  for r in select distinct i.invoice_number from owner_statement_lines l join owner_invoices i on i.id = l.owner_invoice_id
            where l.owner_statement_id = st.id and l.line_type in ('fees_deducted', 'arrears_moved')
              and (select coalesce(-sum(x.amount_cents), 0) from owner_statement_lines x join owner_statements n on n.id = x.owner_statement_id
                    where x.owner_invoice_id = i.id and x.line_type in ('fees_deducted', 'arrears_moved')
                      and (n.id = st.id or n.status in ('approved', 'paid'))) > i.total_cents - i.paid_cents loop
    v_out := v_out || jsonb_build_array(jsonb_build_object('code', 'invoice_taken_twice', 'label', r.invoice_number || ' is taken off for more than it is'));
  end loop;

  for r in select distinct i.period_month from owner_statement_lines l join owner_invoices i on i.id = l.owner_invoice_id
            where l.owner_statement_id = st.id and l.line_type in ('fees_deducted', 'arrears_moved') and i.period_month is not null loop
    v_audit := app.owner_fee_audit(r.period_month);
    v_out := v_out || coalesce((select jsonb_agg(jsonb_build_object('code', 'insurance_rule', 'label', (p ->> 'invoice') || ': ' || (p ->> 'problem')))
                                  from jsonb_array_elements(v_audit -> 'problems') p
                                 where p ->> 'invoice' in (select i.invoice_number from owner_statement_lines l join owner_invoices i on i.id = l.owner_invoice_id
                                                            where l.owner_statement_id = st.id)), '[]'::jsonb);
  end loop;
  return v_out;
end $$;
revoke all on function app.owner_statement_checks(uuid) from public, anon, authenticated;
grant execute on function app.owner_statement_checks(uuid) to service_role;

alter function app.owner_statement_problems(uuid) rename to owner_statement_problems_pre7376;
create function app.owner_statement_problems(p_statement uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.owner_statement_problems_pre7376(p_statement) || app.owner_statement_checks(p_statement)
$$;
select pg_temp.copy_grants('app.owner_statement_problems(uuid)'::regprocedure, 'app.owner_statement_problems_pre7376(uuid)'::regprocedure);

create function app.owner_statement_problem(p_statement uuid) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select nullif(string_agg(p ->> 'label', '; '), '') from jsonb_array_elements(app.owner_statement_problems(p_statement)) p
$$;
revoke all on function app.owner_statement_problem(uuid) from public, anon, authenticated;
grant execute on function app.owner_statement_problem(uuid) to service_role;
