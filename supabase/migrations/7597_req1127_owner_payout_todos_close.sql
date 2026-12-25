-- 7597 (REQ-1127, REQ-1061; Abbas Dec 13 2026: "These shouldn't be manual taps for any owner, ever"). Statements approve
-- themselves and an owner's bank details are used as soon as they are saved, but the To dos that asked a person for those steps
-- stayed open for weeks after the step was over (Dec 24: "Approve the owner statements for November 2026" with every
-- statement approved, "Verify new payout details" of an owner already paid, "Payout without a bank account" of payouts that were
-- cancelled and paid again). app.payout_todos_settle (7443, every 10 minutes) now closes these as well. To dos only: no
-- statement, account or payout is touched.
-- SCHEMA_MARKER 7597. No applied migration is edited.
set local check_function_bodies = off;

create function app.owner_statement_todos_settle() returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer; m integer := 0;
begin
  -- "approve the statements" and "still a draft": over once the month has no draft left
  update tasks t set status = 'done', completed_at = now(), updated_at = now(), completion_note = 'Closed by the site: no statement of the month is a draft any more.'
   where t.task_type in ('approve_owner_statements', 'statements_still_draft') and t.status not in ('done', 'cancelled')
     and exists (select 1 from (select coalesce((select j.run_key from job_runs j where t.related_table = 'job_runs' and j.id = t.related_id),
                                                substring(t.dedupe_key from ':(\d{4}-\d{2})$')) as k) x
                  where x.k ~ '^\d{4}-\d{2}$'
                    and exists (select 1 from owner_statements s where s.statement_month = (x.k || '-01')::date and s.status in ('approved', 'paid'))
                    and not exists (select 1 from owner_statements s where s.statement_month = (x.k || '-01')::date and s.status = 'draft'
                                       and s.statement_number not like 'MTD-%'));
  get diagnostics n = row_count; m := m + n;
  -- "the statement is held": over once it is approved, paid or replaced
  update tasks t set status = 'done', completed_at = now(), updated_at = now(), completion_note = 'Closed by the site: the statement is ' || s.status::text || '.'
    from owner_statements s
   where t.task_type = 'owner_statement_problem' and t.related_table = 'owner_statements' and t.related_id = s.id and s.status <> 'draft'
     and t.status not in ('done', 'cancelled');
  get diagnostics n = row_count; m := m + n;
  -- "payout without a bank account": over once the payout is gone or paid, or the account is there
  update tasks t set status = 'done', completed_at = now(), updated_at = now(),
         completion_note = case when p.status in ('sent', 'paid') then 'Closed by the site: the payout was sent.'
                                when p.status in ('cancelled', 'merged') then 'Closed by the site: the payout was cancelled or is part of a later one.'
                                else 'Closed by the site: the bank account is on file.' end
    from payouts p
   where t.task_type = 'payout_bank_needed' and t.related_table = 'payouts' and t.related_id = p.id and t.status not in ('done', 'cancelled')
     and (p.status in ('sent', 'paid', 'cancelled', 'merged') or app.payout_bank(p) is not null);
  get diagnostics n = row_count; m := m + n;
  -- "verify new payout details" of an owner: over once those details are in use, or a newer bank account is
  update tasks t set status = 'done', completed_at = now(), updated_at = now(), completion_note = 'Closed by the site: the owner''s bank account is in use, no check is needed.'
    from owner_payout_accounts a
   where t.task_type = 'verify_payout_account' and t.related_table = 'owner_payout_accounts' and t.related_id = a.id and t.status not in ('done', 'cancelled')
     and exists (select 1 from owner_payout_accounts c where c.owner_id = a.owner_id and c.is_current and c.verified_at is not null
                    and (c.id = a.id or c.created_at > a.created_at));
  get diagnostics n = row_count; m := m + n;
  return m;
end $$;
revoke all on function app.owner_statement_todos_settle() from public, anon, authenticated;
grant execute on function app.owner_statement_todos_settle() to service_role;

do $$
declare
  d text := pg_get_functiondef('app.payout_todos_settle()'::regprocedure);
begin
  if (length(d) - length(replace(d, 'return n + m;', ''))) / length('return n + m;') <> 1 then raise exception '7597: app.payout_todos_settle is not as expected'; end if;
  execute replace(d, 'return n + m;', 'return n + m + app.owner_statement_todos_settle();');
end $$;
select app.payout_todos_settle();
