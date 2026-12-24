-- 7443 (REQ-1296, REQ-1080, REQ-1273; Abbas Dec 22 2026 02:54 UTC: "Please make sure that I never have to review this stuff
-- manually ever again."): a payout problem raised an urgent Admin To do, and nothing closed it when the payout was later sent,
-- cancelled or replaced, so on Dec 24 the list still held To dos from Dec 13 to 20 about payouts that no longer exist.
--   1. app.payout_todos_settle(), every 10 minutes: closes a payout_problem To do once its problem is over. It touches To dos
--      only, never a payout. A To do about money the bank sent back after it was paid always stays for an Admin.
--   2. app.req_live_eval: an error gives its code only. Its text can hold a value from the database, and the audit's log is
--      public (scripts/req-live-safe.mjs refuses such text as well).
-- SCHEMA_MARKER 7443.
set local check_function_bodies = off;

create function app.payout_todos_settle() returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer; m integer;
begin
  update tasks t set status = 'done', completed_at = now(), updated_at = now(),
         completion_note = case when p.status in ('sent', 'paid') then 'Closed by the site: the payout was sent.'
                                when p.status in ('cancelled', 'merged') then 'Closed by the site: the payout was cancelled or is part of a later one.'
                                else 'Closed by the site: what it paid for was paid or replaced.' end
    from payouts p
   where t.task_type = 'payout_problem' and t.related_table = 'payouts' and t.related_id = p.id and t.status not in ('done', 'cancelled')
     and t.title not like 'Payout returned after it was paid%'
     and (p.status in ('paid', 'cancelled', 'merged')
          -- sent: only what stopped the sending is over; what Airwallex or our own record still holds up is not
          or (p.status = 'sent' and (t.title like 'Payout stuck:%' or t.title like 'Payout held:%' or t.title like 'Payout not sent:%'))
          -- failed: the statement was replaced, or everything it paid for was paid (by hand too) or sits on a newer payout that was sent
          or (p.status = 'failed' and coalesce(p.failure_reason, '') not like 'Returned after it was paid%'
              and (exists (select 1 from owner_statements st where st.id = p.owner_statement_id and st.status = 'void')
                   or (exists (select 1 from payout_sources s where s.payout_id = p.id)
                       and not exists (select 1 from payout_sources s where s.payout_id = p.id
                                          and not exists (select 1 from owner_statements o where s.source = 'owner_statement' and o.id = s.source_id and o.status = 'paid')
                                          and not exists (select 1 from field_pay_lines l where s.source = 'field_pay_line' and l.id = s.source_id and l.status = 'paid')
                                          and not exists (select 1 from payout_sources s2 join payouts q on q.id = s2.payout_id
                                                           where s2.source = s.source and s2.source_id = s.source_id and s2.released_at is null
                                                             and q.id <> p.id and q.status in ('sent', 'paid')))))));
  get diagnostics n = row_count;
  -- the wallet was short: over once no approved payout that could be sent is left waiting. A run that is still short raises
  -- a new To do each day (7306), so one of an earlier day is closed as well
  update tasks t set status = 'done', completed_at = now(), updated_at = now(), completion_note = 'Closed by the site: no approved payout waits for money.'
   where t.task_type = 'payout_problem' and t.dedupe_key like 'wallet_short:%' and t.status not in ('done', 'cancelled')
     and (t.created_at < current_date
          or not exists (select 1 from payouts p where p.status = 'approved' and p.call_approved_at is not null and p.scheduled_for <= app.today()
                            and app.payout_bank(p) is not null));
  get diagnostics m = row_count;
  return n + m;
end $$;
revoke all on function app.payout_todos_settle() from public, anon, authenticated;
grant execute on function app.payout_todos_settle() to service_role;
select app.payout_todos_settle();

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise warning 'pg_cron is not in this database: the payout To do job is not scheduled';
    return;
  end if;
  perform cron.schedule('carmacars-payout-todos', '3-59/10 * * * *', $q$select app.payout_todos_settle()$q$);
end $$;

do $$
declare
  d text := pg_get_functiondef('app.req_live_eval(jsonb)'::regprocedure);
  a text := $a$left('error: ' || sqlerrm, 300)$a$;
begin
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception '7443: app.req_live_eval is not as expected'; end if;
  execute replace(d, a, $b$'error ' || sqlstate$b$);
end $$;
