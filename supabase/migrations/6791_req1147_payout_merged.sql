-- 6791 (REQ-1147, owner Dec 13 2026 21:17 UTC): "you shouldn't cancel the October owner payout. You should just make
-- something there say that it's been pushed into the November one, or it's been merged into the November one."
-- Before: approving a statement that brings an unpaid earlier statement forward (6483) cancelled the earlier payout. The
-- next payout run (6060 app.payout_run_build, run again by every payroll approval, 6680) saw an approved statement with
-- no live payout and made a NEW one (Dec 12 and 13: [person 4] ST-1006, [person 71] and [person 5] October), so the call could pay the
-- same October money twice: once inside the November payout and once on its own.
--  1. payouts.status 'merged' and payouts.merged_into_statement_id: the payout is paid inside that later statement's payout.
--  2. app.payout_carrier(statement): the approved (not draft, not void) statement that brings it forward.
--  3. Trigger payouts_merged: a payout made for a carried statement starts as merged; a merged payout never becomes
--     payable again (cancel is still allowed); approving or sending a carried statement's payout is refused.
--  4. app.approve_owner_statement: the payouts brought forward end merged (not cancelled).
--  5. app.owner_unpaid_statements: a merged payout still lets its statement come forward again when the later
--     statement is reissued (before, a payout dated after the payout date kept it off the rebuilt statement).
--  6. Owner home: each payout carries merged_into ("November"), each statement merged_into; the cancelled copies a
--     merge replaced are not shown. Backfill: every live payout of a carried statement becomes merged.
-- SCHEMA_MARKER 6791. No applied migration is edited.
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

-- ================================================================ 1. the status
alter table payouts drop constraint if exists payouts_status_check;
alter table payouts add constraint payouts_status_check
  check (status in ('draft', 'pending_approval', 'approved', 'sent', 'paid', 'failed', 'cancelled', 'merged'));
alter table payouts add column if not exists merged_into_statement_id uuid references owner_statements (id);
comment on column payouts.merged_into_statement_id is
  'REQ-1147 (6791): status merged = this payout is paid inside the payout of that later statement, which brought it forward.';
create index if not exists payouts_merged_into_idx on payouts (merged_into_statement_id) where merged_into_statement_id is not null;

-- ================================================================ 2. who carries a statement
create function app.payout_carrier(p_statement uuid) returns uuid
language sql stable security definer set search_path = public, app, pg_temp as $$
  select n.id from owner_statement_lines l join owner_statements n on n.id = l.owner_statement_id
   where l.brought_forward_statement_id = p_statement and n.status not in ('draft', 'void')
   order by n.statement_month desc, n.statement_number desc limit 1
$$;
revoke all on function app.payout_carrier(uuid) from public, anon, authenticated;
grant execute on function app.payout_carrier(uuid) to service_role;

create function app.payout_merged_note(p_carrier uuid) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select 'Merged into the ' || to_char(n.statement_month, 'FMMonth YYYY') || ' payout (' || n.statement_number || ')'
    from owner_statements n where n.id = p_carrier
$$;
revoke all on function app.payout_merged_note(uuid) from public, anon, authenticated;
grant execute on function app.payout_merged_note(uuid) to service_role;

-- ================================================================ 3. never payable on its own
create function app.payouts_merged() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_carrier uuid;
begin
  if new.kind <> 'owner_statement' or new.owner_statement_id is null then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'merged' and new.status in ('draft', 'pending_approval', 'approved', 'sent', 'paid') then
    raise exception 'This payout was merged into a later payout and is paid there' using errcode = '23514';
  end if;
  if new.status in ('draft', 'pending_approval', 'approved', 'sent', 'paid')
     and (tg_op = 'INSERT' or new.status is distinct from old.status) then
    v_carrier := app.payout_carrier(new.owner_statement_id);
    if v_carrier is null then return new; end if;
    if tg_op = 'INSERT' and new.status in ('draft', 'pending_approval') then
      new.status := 'merged';
      new.merged_into_statement_id := v_carrier;
      new.failure_reason := app.payout_merged_note(v_carrier);
      return new;
    end if;
    raise exception '%: it is paid there, not on its own', app.payout_merged_note(v_carrier) using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists payouts_merged on payouts;
revoke all on function app.payouts_merged() from public, anon, authenticated;
grant execute on function app.payouts_merged() to service_role;
create trigger payouts_merged before insert or update on payouts for each row execute function app.payouts_merged();

-- one live payout a statement still holds: merged counts as live, so the run never builds a second one
-- (6060 index: status not in ('cancelled', 'failed'); unchanged)

-- ================================================================ 4. approving merges, not cancels
alter function app.approve_owner_statement(uuid, uuid) rename to approve_owner_statement_pre6791;
create function app.approve_owner_statement(p_statement uuid, p_admin uuid) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_payout uuid := app.approve_owner_statement_pre6791(p_statement, p_admin);
  v_number text := (select statement_number from owner_statements where id = p_statement);
  r record;
begin
  -- 6483 cancelled each payout brought forward ("Brought forward to ST-x"): the newest of each becomes merged
  for r in select distinct on (p.owner_statement_id) p.id, p.amount_cents
             from owner_statement_lines l join payouts p on p.owner_statement_id = l.brought_forward_statement_id
            where l.owner_statement_id = p_statement and p.status = 'cancelled' and p.failure_reason = 'Brought forward to ' || v_number
              and not exists (select 1 from payouts q where q.owner_statement_id = p.owner_statement_id and q.status not in ('cancelled', 'failed'))
            order by p.owner_statement_id, p.updated_at desc, p.created_at desc
  loop
    update payouts set status = 'merged', merged_into_statement_id = p_statement, failure_reason = app.payout_merged_note(p_statement)
     where id = r.id;
    insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
    values (p_admin, 'payout_merged', 'payouts', r.id::text, jsonb_build_object('status', 'cancelled'),
            jsonb_build_object('status', 'merged', 'merged_into', v_number, 'amount_cents', r.amount_cents));
  end loop;
  return v_payout;
end $$;
select pg_temp.copy_grants('app.approve_owner_statement(uuid, uuid)'::regprocedure, 'app.approve_owner_statement_pre6791(uuid, uuid)'::regprocedure);

-- ================================================================ 5. a merged payout comes forward again on a reissue
create or replace function app.owner_unpaid_statements(p_owner uuid, p_month date)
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
     -- only a payout that is due by this statement's payout date (or failed, merged, or never made); one not due yet stays put
     and (not exists (select 1 from payouts p where p.owner_statement_id = s.id and p.status <> 'cancelled')
          or exists (select 1 from payouts p where p.owner_statement_id = s.id and p.status not in ('cancelled', 'sent', 'paid')
                       and (p.status in ('failed', 'merged') or p.scheduled_for <= app.payout_date(app.month_start(p_month))))
          or exists (select 1 from payouts p where p.owner_statement_id = s.id and p.status = 'paid'))
   order by s.statement_month, s.statement_number
$$;

-- ================================================================ 6. the owner sees it merged
alter function app.owner_portal_home(uuid) rename to owner_portal_home_pre6791;
create function app.owner_portal_home(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.owner_portal_home_pre6791(p_by);
  v_owner uuid;
begin
  if v is null or not (v ? 'payouts') then return v; end if;
  v_owner := app.portal_owner_id(p_by);
  return v || jsonb_build_object(
    'payouts', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'kind', p.kind, 'amount_cents', p.amount_cents, 'method', p.method,
                  'scheduled_for', p.scheduled_for, 'status', p.status,
                  'merged_into', (select to_char(n.statement_month, 'FMMonth') from owner_statements n where n.id = p.merged_into_statement_id))
                  order by p.scheduled_for desc), '[]'::jsonb)
                  from payouts p where p.owner_id = v_owner and p.payee_type = 'owner'
                   and not (p.status = 'cancelled' and exists (select 1 from payouts m where m.owner_statement_id = p.owner_statement_id and m.status = 'merged'))),
    'statements', (select coalesce(jsonb_agg(x || jsonb_build_object('merged_into',
                     (select to_char(n.statement_month, 'FMMonth') from owner_statements n where n.id = app.payout_carrier((x ->> 'id')::uuid)))
                     order by i), '[]'::jsonb)
                     from jsonb_array_elements(coalesce(v -> 'statements', '[]'::jsonb)) with ordinality as e(x, i)));
end $$;
select pg_temp.copy_grants('app.owner_portal_home(uuid)'::regprocedure, 'app.owner_portal_home_pre6791(uuid)'::regprocedure);

-- ================================================================ backfill
-- a live payout (not sent to Airwallex) of a carried statement: merged
update payouts p set status = 'merged', merged_into_statement_id = app.payout_carrier(p.owner_statement_id),
       failure_reason = app.payout_merged_note(app.payout_carrier(p.owner_statement_id))
 where p.kind = 'owner_statement' and p.status in ('draft', 'pending_approval', 'approved') and p.awx_request_id is null
   and app.payout_carrier(p.owner_statement_id) is not null;
-- a carried statement with no live payout left: its newest "Brought forward" cancel becomes the merged record
update payouts p set status = 'merged', merged_into_statement_id = app.payout_carrier(p.owner_statement_id),
       failure_reason = app.payout_merged_note(app.payout_carrier(p.owner_statement_id))
 where p.id in (select distinct on (c.owner_statement_id) c.id from payouts c
                 where c.kind = 'owner_statement' and c.status = 'cancelled' and c.failure_reason like 'Brought forward to %'
                   and app.payout_carrier(c.owner_statement_id) is not null
                   and not exists (select 1 from payouts q where q.owner_statement_id = c.owner_statement_id and q.status not in ('cancelled', 'failed'))
                 order by c.owner_statement_id, c.updated_at desc, c.created_at desc);
insert into audit_log (action, entity_table, entity_id, after)
select 'payout_merged', 'payouts', p.id::text, jsonb_build_object('status', 'merged', 'merged_into_statement_id', p.merged_into_statement_id, 'by', '6791 backfill')
  from payouts p where p.status = 'merged';
