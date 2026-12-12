-- 6483: an unpaid earlier statement rolls into the next one (REQ-1025, owner Dec 11 19:29 Toronto: "None of the owners
-- last month were paid out ... make sure to factor that into the owner statements"; Dec 11 19:33: "rolling over last
-- statements that were unpaid to this round of statements").
-- Before: an approved statement whose payout was never sent stayed on its own, and the next statement started from zero
-- (only a negative balance was carried, 0025). The owner saw two separate amounts and the older one could be forgotten.
--  1. owner_statement_lines.brought_forward_statement_id: the earlier statement a line brings forward.
--  2. app.owner_unpaid_statements(owner, month): every approved earlier statement of the owner with money still unpaid
--     (its payout less what was sent or paid by hand), not already brought forward onto a statement that is not void.
--  3. app.build_owner_statement makes a draft as before, then adds one "Unpaid payout from ST-xxxx, brought forward"
--     line for each and adds them to the payout (a negative balance carried is still set against it).
--  4. app.approve_owner_statement: the earlier payouts brought forward are cancelled ("Brought forward to ST-yyyy"), so
--     the owner is paid once, in one amount. Reissuing the new statement brings them forward again.
-- SCHEMA_MARKER 6483. No applied migration is edited.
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

alter table owner_statement_lines add column if not exists brought_forward_statement_id uuid references owner_statements (id);
create index if not exists owner_statement_lines_brought_forward_idx on owner_statement_lines (brought_forward_statement_id)
  where brought_forward_statement_id is not null;

-- ================================================================ 2. what is still owed from earlier statements
create function app.owner_unpaid_statements(p_owner uuid, p_month date)
returns table (statement_id uuid, statement_number text, statement_month date, unpaid_cents bigint)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select s.id, s.statement_number, s.statement_month,
         s.payout_cents - coalesce((select sum(p.amount_cents) from payouts p
                                     where p.owner_statement_id = s.id and p.status in ('sent', 'paid')), 0)::bigint
    from owner_statements s
   where s.owner_id = p_owner and s.status = 'approved' and s.statement_month < p_month and s.payout_cents > 0
     and s.payout_cents > coalesce((select sum(p.amount_cents) from payouts p
                                     where p.owner_statement_id = s.id and p.status in ('sent', 'paid')), 0)
     and not exists (select 1 from owner_statement_lines l join owner_statements n on n.id = l.owner_statement_id
                      where l.brought_forward_statement_id = s.id and n.status not in ('draft', 'void'))
     -- only a payout that is due by this statement's payout date (or failed, or never made); one not due yet stays put
     and (not exists (select 1 from payouts p where p.owner_statement_id = s.id and p.status <> 'cancelled')
          or exists (select 1 from payouts p where p.owner_statement_id = s.id and p.status not in ('cancelled', 'sent', 'paid')
                       and (p.status = 'failed' or p.scheduled_for <= app.payout_date(app.month_start(p_month))))
          or exists (select 1 from payouts p where p.owner_statement_id = s.id and p.status = 'paid'))
   order by s.statement_month, s.statement_number
$$;
revoke all on function app.owner_unpaid_statements(uuid, date) from public, anon, authenticated;
grant execute on function app.owner_unpaid_statements(uuid, date) to service_role;

-- ================================================================ 3. the draft brings them forward
alter function app.build_owner_statement(uuid, date, uuid) rename to build_owner_statement_pre6483;
create function app.build_owner_statement(p_owner uuid, p_month date, p_by uuid default null) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_id uuid := app.build_owner_statement_pre6483(p_owner, p_month, p_by);
  st owner_statements;
  u record;
  v_add bigint := 0;
  v_total bigint;
begin
  select * into st from owner_statements where id = v_id;
  if st.id is null or st.status <> 'draft' then return v_id; end if;
  for u in select * from app.owner_unpaid_statements(p_owner, p_month) loop
    insert into owner_statement_lines (owner_statement_id, line_type, description, amount_cents, brought_forward_statement_id)
    values (v_id, 'balance_brought_forward',
            'Unpaid payout from ' || u.statement_number || ' (' || to_char(u.statement_month, 'FMMonth YYYY') || '), brought forward',
            u.unpaid_cents, u.statement_id);
    v_add := v_add + u.unpaid_cents;
  end loop;
  if v_add > 0 then
    v_total := st.payout_cents + st.balance_carried_forward_cents + v_add;
    update owner_statements set balance_brought_forward_cents = balance_brought_forward_cents + v_add, payout_cents = greatest(v_total, 0), balance_carried_forward_cents = least(v_total, 0) where id = v_id;
  end if;
  return v_id;
end $$;
select pg_temp.copy_grants('app.build_owner_statement(uuid, date, uuid)'::regprocedure, 'app.build_owner_statement_pre6483(uuid, date, uuid)'::regprocedure);

-- ================================================================ 4. approved, the earlier payouts are cancelled
alter function app.approve_owner_statement(uuid, uuid) rename to approve_owner_statement_pre6483;
create function app.approve_owner_statement(p_statement uuid, p_admin uuid) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_payout uuid;
  v_number text := (select statement_number from owner_statements where id = p_statement);
  v_taken text;
  r record;
begin
  -- an earlier statement brought forward here and already carried by another approved statement: never pay it twice
  select string_agg(distinct e.statement_number || ' (on ' || n.statement_number || ')', ', ') into v_taken
    from owner_statement_lines l
    join owner_statements e on e.id = l.brought_forward_statement_id
    join owner_statement_lines l2 on l2.brought_forward_statement_id = l.brought_forward_statement_id and l2.owner_statement_id <> p_statement
    join owner_statements n on n.id = l2.owner_statement_id and n.status not in ('draft', 'void')
   where l.owner_statement_id = p_statement;
  if v_taken is not null then
    raise exception 'Statement % brings forward % already carried by an approved statement: rebuild it first', v_number, v_taken using errcode = '23514';
  end if;
  v_payout := app.approve_owner_statement_pre6483(p_statement, p_admin);
  for r in select p.id, p.status, p.amount_cents, s.statement_number
             from owner_statement_lines l
             join owner_statements s on s.id = l.brought_forward_statement_id
             join payouts p on p.owner_statement_id = s.id
            where l.owner_statement_id = p_statement and p.status not in ('cancelled', 'sent', 'paid')
  loop
    update payouts set status = 'cancelled', failure_reason = 'Brought forward to ' || v_number where id = r.id;
    insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
    values (p_admin, 'payout_brought_forward', 'payouts', r.id::text,
            jsonb_build_object('status', r.status, 'statement_number', r.statement_number, 'amount_cents', r.amount_cents),
            jsonb_build_object('status', 'cancelled', 'brought_forward_to', v_number));
  end loop;
  return v_payout;
end $$;
select pg_temp.copy_grants('app.approve_owner_statement(uuid, uuid)'::regprocedure, 'app.approve_owner_statement_pre6483(uuid, uuid)'::regprocedure);
