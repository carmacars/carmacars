-- 7357 (REQ-1263; Abbas Dec 21 2026 21:46 UTC: "I need you to send the actual numbers yourself from the website. Like, give
-- me some synced stuff. This is becoming a mess, and it's been a consistent mess with these payouts"; 21:12 UTC: "make a chart
-- that includes payouts and invoices and total to payout and also rollovers from previous unpaid balances").
-- The payout numbers were worked out in chat from the statements and invoices; the site showed other amounts. Now:
--  1. app.payout_run_chart(p_by): one row per owner (every active owner, $0 ones and shareholders included) read from the
--     statement of the month being paid: what the cars earned, the unpaid earlier balance brought forward, each invoice
--     taken off (with the month it covers), other costs, what is carried to the next statement, what is paid, the payout's
--     status and what it waits on. Staff rows come from the pay run (app.staff_payout_rows, when it is installed). The
--     total is the sum of the rows; nothing is typed.
--  2. A hold: program_settings.payouts_held_at. While it is set, no payout goes to Airwallex (server_payouts_due sends none,
--     server_payout_claim refuses), and a statement marked held (owner_statements.held_at) is neither rebuilt by the
--     refresh job nor approved by itself (it shows as held, with a To do). Owners never see a draft statement.
--  3. app.payout_run_approve(p_by): the Admin's one approval on Owner money > This run. Every held statement is approved
--     (which makes its payout), the hold is lifted, staff payouts held by the pay run are released, and
--     job_statements_finalize then releases each owner's payout once the owner has nothing left to do.
-- The hold is set now: nothing is sent until Abbas approves the chart. SCHEMA_MARKER 7357. No applied migration is edited.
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

alter table owner_statements add column held_at timestamptz;
alter table program_settings add column payouts_held_at timestamptz, add column payouts_held_by uuid references users (id);
create index program_settings_payouts_held_by_idx on program_settings (payouts_held_by);

-- ================================================================ 2. the hold
alter function app.build_owner_statement(uuid, date, uuid) rename to build_owner_statement_pre7357;
create function app.build_owner_statement(p_owner uuid, p_month date, p_by uuid default null) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_held uuid := (select id from owner_statements where owner_id = p_owner and statement_month = app.month_start(p_month)
                    and status = 'draft' and held_at is not null limit 1);
begin
  if v_held is not null then return v_held; end if;   -- held for the Admin's approval: kept exactly as the chart shows it
  return app.build_owner_statement_pre7357(p_owner, p_month, p_by);
end $$;
select pg_temp.copy_grants('app.build_owner_statement(uuid, date, uuid)'::regprocedure, 'app.build_owner_statement_pre7357(uuid, date, uuid)'::regprocedure);

alter function app.owner_statement_problems(uuid) rename to owner_statement_problems_pre7357;
create function app.owner_statement_problems(p_statement uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.owner_statement_problems_pre7357(p_statement)
         || case when exists (select 1 from owner_statements s where s.id = p_statement and s.status = 'draft' and s.held_at is not null)
                 then jsonb_build_array(jsonb_build_object('code', 'held', 'label', 'Held until an Admin approves the payout run (Owner money > This run)'))
                 else '[]'::jsonb end
$$;
select pg_temp.copy_grants('app.owner_statement_problems(uuid)'::regprocedure, 'app.owner_statement_problems_pre7357(uuid)'::regprocedure);

alter function app.server_payouts_due() rename to server_payouts_due_pre7357;
create function app.server_payouts_due() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when (app.settings()).payouts_held_at is not null then d || jsonb_build_object('send', '[]'::jsonb) else d end
    from app.server_payouts_due_pre7357() d
$$;
select pg_temp.copy_grants('app.server_payouts_due()'::regprocedure, 'app.server_payouts_due_pre7357()'::regprocedure);

alter function app.server_payout_claim(uuid) rename to server_payout_claim_pre7357;
create function app.server_payout_claim(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if (app.settings()).payouts_held_at is not null then
    return jsonb_build_object('ok', false, 'reason', 'Held: the payout run waits for an Admin to approve it on Owner money > This run');
  end if;
  return app.server_payout_claim_pre7357(p_id);
end $$;
select pg_temp.copy_grants('app.server_payout_claim(uuid)'::regprocedure, 'app.server_payout_claim_pre7357(uuid)'::regprocedure);

-- ================================================================ 1. the chart
create function app.payout_run_month() returns date
language sql stable security definer set search_path = public, app, pg_temp as $$
  select max(statement_month) from owner_statements
   where status <> 'void' and coalesce(statement_number, '') not like 'MTD-%' and payout_date <= app.today()
$$;
revoke all on function app.payout_run_month() from public, anon, authenticated;
grant execute on function app.payout_run_month() to service_role;

create function app.payout_run_chart(p_by uuid, p_month date default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_month date := coalesce(app.month_start(p_month), app.payout_run_month());
  v_owners jsonb;
  v_staff jsonb := '[]'::jsonb;
begin
  if not (app.user_is_admin(p_by) or app.user_va_has(p_by, 'finance')) then raise exception 'Payouts are for Admins and Finance' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(x order by (x ->> 'to_pay_cents')::bigint desc, x ->> 'name'), '[]'::jsonb) into v_owners
    from (select jsonb_build_object(
            'owner_id', o.id,
            'name', coalesce(nullif(btrim(coalesce(o.first_name, '') || ' ' || coalesce(o.last_name, '')), ''), o.legal_name),
            'shareholder', coalesce(o.is_shareholder, false),
            'statement_id', st.id, 'statement_number', st.statement_number,
            'statement_status', case when st.id is null then 'none' when st.status = 'draft' and st.held_at is not null then 'held' else st.status end,
            'earned_cents', coalesce((select sum(l.amount_cents) from owner_statement_lines l where l.owner_statement_id = st.id
                                        and l.amount_cents > 0 and l.line_type <> 'balance_brought_forward'), 0),
            'brought_forward_cents', coalesce((select sum(l.amount_cents) from owner_statement_lines l where l.owner_statement_id = st.id
                                                 and l.line_type = 'balance_brought_forward'), 0),
            'brought_forward_from', (select string_agg(e.statement_number, ', ') from owner_statement_lines l join owner_statements e on e.id = l.brought_forward_statement_id
                                      where l.owner_statement_id = st.id),
            'invoices', coalesce((select jsonb_agg(jsonb_build_object('invoice_number', i.invoice_number, 'invoice_id', i.id,
                                    'covers', case when i.kind = 'monthly' then 'Insurance, ' || to_char(i.period_month, 'FMMonth YYYY')
                                                   when i.kind = 'upfront' then 'First and last month'
                                                   else coalesce(nullif(i.title, ''), initcap(i.kind)) end,
                                    'taken_cents', -l.amount_cents) order by i.billing_date, i.invoice_number)
                                   from owner_statement_lines l join owner_invoices i on i.id = l.owner_invoice_id
                                  where l.owner_statement_id = st.id and l.line_type in ('fees_deducted', 'arrears_moved')), '[]'::jsonb),
            'invoices_cents', coalesce((select -sum(l.amount_cents) from owner_statement_lines l where l.owner_statement_id = st.id
                                          and l.owner_invoice_id is not null and l.line_type in ('fees_deducted', 'arrears_moved')), 0),
            'other_cents', coalesce((select -sum(l.amount_cents) from owner_statement_lines l where l.owner_statement_id = st.id and l.amount_cents < 0
                                       and not (l.owner_invoice_id is not null and l.line_type in ('fees_deducted', 'arrears_moved'))), 0),
            'carried_cents', coalesce(st.invoices_owing_cents, 0),
            'carried', coalesce((select jsonb_agg(jsonb_build_object('invoice_number', i.invoice_number, 'owing_cents', l.fee_cents) order by i.invoice_number)
                                   from owner_statement_lines l join owner_invoices i on i.id = l.owner_invoice_id
                                  where l.owner_statement_id = st.id and l.line_type = 'invoice_owing'), '[]'::jsonb),
            'to_pay_cents', greatest(coalesce(st.payout_cents, 0), 0),
            'payout_id', p.id, 'payout_status', p.status, 'payout_cents', p.amount_cents,
            'waiting_on', to_jsonb(app.owner_payout_blockers(o.id))) as x
            from owners o
            left join lateral (select s.* from owner_statements s where s.owner_id = o.id and s.statement_month = v_month and s.status <> 'void'
                                order by s.built_at desc nulls last, s.id desc limit 1) st on true
            left join lateral (select q.* from payouts q where q.owner_statement_id = st.id order by q.created_at desc limit 1) p on true
           where not coalesce(o.is_test, false) and (o.status in ('active', 'in_default') or st.id is not null)) z;
  if to_regprocedure('app.staff_payout_rows()') is not null then
    execute 'select coalesce(app.staff_payout_rows(), ''[]''::jsonb)' into v_staff;
  end if;
  return jsonb_build_object(
    'month', v_month, 'held', (app.settings()).payouts_held_at is not null, 'held_at', (app.settings()).payouts_held_at,
    'owners', v_owners, 'staff', v_staff,
    'owners_cents', (select coalesce(sum((x ->> 'to_pay_cents')::bigint), 0) from jsonb_array_elements(v_owners) x),
    'staff_cents', (select coalesce(sum((x ->> 'net_cents')::bigint), 0) from jsonb_array_elements(v_staff) x),
    'total_cents', (select coalesce(sum((x ->> 'to_pay_cents')::bigint), 0) from jsonb_array_elements(v_owners) x)
                   + (select coalesce(sum((x ->> 'net_cents')::bigint), 0) from jsonb_array_elements(v_staff) x));
end $$;
revoke all on function app.payout_run_chart(uuid, date) from public, anon, authenticated;
grant execute on function app.payout_run_chart(uuid, date) to service_role;

-- ================================================================ 3. the one approval
create function app.payout_run_approve(p_by uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r record;
  n integer := 0;
  v_staff integer := 0;
begin
  perform app.assert_admin(p_by);
  for r in select id from owner_statements where status = 'draft' and held_at is not null order by statement_number loop
    update owner_statements set held_at = null where id = r.id;
    perform app.approve_owner_statement(r.id, p_by);
    update tasks set status = 'done', completed_at = now()
     where task_type = 'owner_statement_problem' and related_id = r.id and status in ('open', 'in_progress', 'waiting');
    n := n + 1;
  end loop;
  update program_settings set payouts_held_at = null, payouts_held_by = null where id = (app.settings()).id;
  if to_regprocedure('app.staff_payouts_release(uuid)') is not null then
    execute 'select app.staff_payouts_release($1)' into v_staff using p_by;
  end if;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'payout_run_approve', 'program_settings', null, jsonb_build_object('statements', n, 'staff', v_staff, 'req', 'REQ-1263'));
  return jsonb_build_object('statements_approved', n, 'staff_released', v_staff);
end $$;
revoke all on function app.payout_run_approve(uuid) from public, anon, authenticated;
grant execute on function app.payout_run_approve(uuid) to service_role;

-- ================================================================ the door
-- The door chain is at Postgres' stack limit (one more layer breaks 60_usage_guard_assistant), so the top layer (6730) is
-- replaced in place: its own branch is kept word for word and it still ends in door_pre6730.
create or replace function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb;
begin
  if (p_call = 'ops_read' and p_name = 'catchup_tagged') or (p_call = 'ops_do' and p_name = 'catchup_report_set') then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return case p_name when 'catchup_tagged' then app.catchup_tagged(p_user) else app.catchup_report_set(p_user, coalesce(p, '{}'::jsonb) - '_va') end;
  end if;
  -- 7357 (REQ-1263): the payout run
  if p_call in ('admin_read', 'va_read') and p_name = 'payout_run_chart' then
    perform app.door_begin(p_user, p_aal);
    return app.payout_run_chart(p_user, nullif(p ->> 'month', '')::date);
  end if;
  if p_call = 'admin_do' and p_name = 'payout_run_approve' then
    perform app.door_begin(p_user, p_aal);
    return app.payout_run_approve(p_user);
  end if;
  -- an expense whose HST looks like the whole amount: the Admin pays the corrected or the entered amount (17u08z, 7349)
  if p_call = 'admin_do' and p_name = 'staff_expense_settle' and to_regprocedure('app.staff_expense_settle(uuid, uuid, boolean)') is not null then
    perform app.door_begin(p_user, p_aal);
    perform app.assert_admin(p_user);
    execute 'select app.staff_expense_settle($1, $2, $3)' into v using p_user, (p ->> 'id')::uuid, (p ->> 'corrected')::boolean;
    return v;
  end if;
  return app.door_pre6730(p_user, p_aal, p_call, p_name, p);
end $$;

-- nothing is sent until Abbas approves the chart (a fresh database starts without the hold)
update program_settings set payouts_held_at = now()
 where id = (app.settings()).id and exists (select 1 from owner_statements where statement_number = 'ST-1020');
