-- 7372 (Abbas Dec 22: "Please make sure that I never have to review this stuff manually ever again. It's very irritating, and make
-- sure that all staff are getting paid out as well."): a commission that meets the pay rules is approved by the site.
--   1. app.commission_pay_problem: why a commission waiting for approval is not paid yet, in words; null when every rule is met.
--   2. app.commissions_auto_approve: approves the ones that meet them. The daily payroll job does it first, so they join the run.
--   3. app.payroll_late_commissions: an approved commission of the run's month joins an approved run that is still held.
-- payroll_auto_approve (the owner's switch for automatic staff pay) also switches this.
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '7372: the text to change was not found in %', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

create function app.commission_pay_problem(p_id uuid) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case
    when c.status <> 'pending_approval' or c.reversed_at is not null then 'It is not waiting for approval'
    when c.amount_cents <= 0 then 'There is nothing to pay'
    -- the month's tier can still change the rate until the month ends
    when c.scheme = 'sales_tier' and c.month >= app.month_start(app.today()) then 'The month has not ended'
    -- an owner brought in is not tied to a rental's payment: it was earned when it left accruing
    when c.kind = 'owner_recruit' then case when c.earned_at is null then 'It is not earned yet' end
    when b.status not in ('returned', 'closed') then 'The rental has not ended'
    when not (app.booking_paid_in_full(b.id) or app.insurer_paid_in_full(b.id)) then 'The rental is not paid in full'
    when exists (select 1 from disputes d where d.booking_id = b.id and d.status in ('open', 'evidence_submitted', 'lost')) then 'A payment is disputed'
  end
    from staff_commissions c join bookings b on b.id = c.booking_id where c.id = p_id
$$;

create function app.commissions_auto_approve() returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_by uuid := app.system_admin();
  r record;
  n integer := 0;
begin
  if not coalesce((app.settings()).payroll_auto_approve, false) or v_by is null then return 0; end if;
  for r in select c.staff_id, array_agg(c.id order by c.month, c.id) as ids from staff_commissions c
            where c.status = 'pending_approval' and not app.staff_is_test(c.staff_id) and app.commission_pay_problem(c.id) is null group by c.staff_id loop
    perform app.commission_approve(v_by, jsonb_build_object('ids', to_jsonb(r.ids)));
    n := n + cardinality(r.ids);
  end loop;
  return n;
end $$;

create function app.payroll_late_commissions() returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r field_pay_runs;
  u record;
  v_line uuid;
  n integer := 0;
begin
  for r in select * from field_pay_runs where status = 'approved' and payouts_held_at is not null order by period_start for update loop
    for u in select x.staff_id, array_agg(x.id) as ids, sum(x.amount_cents)::bigint as cents from staff_commissions x
              where x.status = 'approved' and x.payout_id is null and x.month <= r.period_end and not app.staff_is_test(x.staff_id)
                and not exists (select 1 from field_pay_lines l where x.id = any (l.commission_ids))
                and (app.academy_pay_hold(x.staff_id) is null or app.commission_never_held(x.kind::text, x.booking_id))
              group by x.staff_id having sum(x.amount_cents) > 0 loop
      select l.id into v_line from field_pay_lines l where l.run_id = r.id and l.staff_id = u.staff_id and l.currency = 'CAD';
      if v_line is not null then
        n := n + sign(app.pay_line_add_commissions(v_line, u.ids))::integer;
      else
        insert into field_pay_lines (run_id, staff_id, rate_cents, commission_cents, commission_ids, gross_cents, currency, statement_number)
        values (r.id, u.staff_id, 0, u.cents, u.ids, u.cents, 'CAD', 'PS-' || nextval('field_pay_statement_seq')) returning id into v_line;
        insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
        values (app.system_admin(), 'pay_line_added', 'field_pay_lines', v_line::text, jsonb_build_object('req', 'REQ-1269', 'commissions', cardinality(u.ids)));
        n := n + 1;
      end if;
    end loop;
  end loop;
  if n > 0 then perform app.staff_payouts_build(app.system_admin()); end if;
  return n;
end $$;

do $$
declare f text;
begin
  foreach f in array array['app.commission_pay_problem(uuid)', 'app.commissions_auto_approve()', 'app.payroll_late_commissions()'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

select pg_temp.patch_fn('app.payroll_month_tick(timestamptz)'::regprocedure, E'  begin\n    perform app.payroll_upkeep(v_today);', $n$  begin
    perform app.commissions_auto_approve();
  exception when others then
    raise warning 'commissions_auto_approve: %', sqlerrm;
  end;
  begin
    perform app.payroll_upkeep(v_today);$n$);
-- the monthly To do is only for what the site could not approve
select pg_temp.patch_fn('app.job_commission_month(timestamptz)'::regprocedure, $o$    select count(*) into v_n from staff_commissions where status = 'pending_approval';$o$,
  $n$    perform app.commissions_auto_approve();
    select count(*) into v_n from staff_commissions c where c.status = 'pending_approval' and not app.staff_is_test(c.staff_id)
      and (not coalesce((app.settings()).payroll_auto_approve, false) or app.commission_pay_problem(c.id) is distinct from 'The month has not ended');$n$);
-- the payout page: what the site will do, not a button to press
select pg_temp.patch_fn('app.staff_due_later_rows()'::regprocedure, $o$when c.status = 'pending_approval' then 'Earned: waits for an Admin to approve it under Staff commissions'$o$,
  $n$when c.status = 'pending_approval' and (app.settings()).payroll_auto_approve then coalesce('Earned: ' || nullif(replace(app.commission_pay_problem(c.id), 'The month has not ended', 'approved by itself when the month ends'), ''), 'Approved by itself with the next payroll')
                when c.status = 'pending_approval' then 'Earned: waits for an Admin to approve it under Staff commissions'$n$);

-- once, now
select app.commissions_auto_approve();
select app.payroll_late_commissions();
