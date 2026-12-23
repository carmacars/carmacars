-- 7420 (REQ-1284, REQ-1061, REQ-1273; Abbas Dec 22 2026 20:58 UTC: "Go ahead and issue all of the payouts. I approve them."):
-- approving an owner statement makes its payout, but the row that says what the payout pays for (payout_sources, 6060) was
-- added only by app.payout_run_build. Since 6626 the site approves the statement and releases the payout by itself minutes
-- later, so on Dec 23 the send step refused all four owner payouts with "This payout has nothing it pays for" and they
-- waited for the next daily build (7354). Now the approval ties the payout to its statement at once, on every path that
-- approves one, and the payouts waiting today are tied here. The claim keeps every check: status, amount, bank account.
-- SCHEMA_MARKER 7420.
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

-- the same rows app.payout_run_build adds (6060), for one statement or, with null, for every one that lacks it
create function app.payout_tie_statement(p_statement uuid default null) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer;
begin
  insert into payout_sources (payout_id, source, source_id, amount_cents)
  select p.id, 'owner_statement', p.owner_statement_id, st.payout_cents from payouts p join owner_statements st on st.id = p.owner_statement_id
   where (p_statement is null or st.id = p_statement)
     and p.status in ('draft', 'pending_approval', 'approved') and p.awx_request_id is null and st.status = 'approved'
     and not exists (select 1 from payout_sources s where s.source = 'owner_statement' and s.source_id = p.owner_statement_id and s.released_at is null);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function app.payout_tie_statement(uuid) from public, anon, authenticated;
grant execute on function app.payout_tie_statement(uuid) to service_role;

alter function app.approve_owner_statement(uuid, uuid) rename to approve_owner_statement_pre7420;
create function app.approve_owner_statement(p_statement uuid, p_admin uuid) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_payout uuid := app.approve_owner_statement_pre7420(p_statement, p_admin);
begin
  perform app.payout_tie_statement(p_statement);
  return v_payout;
end $$;
select pg_temp.copy_grants('app.approve_owner_statement(uuid, uuid)'::regprocedure, 'app.approve_owner_statement_pre7420(uuid, uuid)'::regprocedure);

-- the payouts approved on Dec 23, and their "Payout stuck" To dos
do $$
begin
  perform pg_advisory_xact_lock(hashtext('payout_run_build'));
  perform app.payout_tie_statement();
  update tasks t set status = 'done', completed_at = now(), completion_note = 'Fixed by the site: the payout is tied to its statement and is sent by itself (7420).'
    from payouts p
   where t.task_type = 'payout_problem' and t.related_id = p.id and t.status not in ('done', 'cancelled')
     and t.detail like '%This payout has nothing it pays for%'
     and exists (select 1 from payout_sources s where s.payout_id = p.id and s.released_at is null);
end $$;
