-- 8046 (REQ-1022, the owner: "The staff task stuff has to just get fixed by you. It's not an app issue. It's just actually you having to sort through
-- everything and resolve that."): Jan 2 2027, 86 deposit To dos were open on 57 bookings. "Release the deposit" was open beside the return check of
-- the same booking, or while the 407 and ticket searches were still running, so nobody could do it.
-- 1. app.deposit_todo_waits says why nobody can act yet on a Finance deposit To do (release_deposit, deposit_review_finance), or nothing.
-- 2. Such a To do waits: it is not in the staff list and not in the open count. It is never closed. The hourly sweep brings it back as soon as
--    a person can act. The wait is for 2 days at a time: if that sweep ever stops, app.wake_tasks brings every one back.
--    It always shows 14 days after the longest hold-back (44 days after the return), whatever is still searched or snoozed.
--    A release that is due comes back urgent, with the one email to the Admins it would have sent when made.
-- 3. The daily "Release the deposit" notice goes out on the day it can be done, not before.
-- Never held back: Fleet's return check, a release prepared for approval, a lapsed hold, a failed step, one a person took or escalated.
-- No money moves and no check is skipped: app.deposit_blockers decides a release as before.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_sig);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '8046: % does not hold the text once: %', p_sig, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;

create function app.deposit_todo_waits(p_type text, p_booking uuid, p_now timestamptz default now()) returns text
  language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare b bookings; r deposit_reviews; v_act text[]; v_kinds text[]; v_until date; v_tolls boolean; v_tickets boolean;
begin
  if p_type not in ('release_deposit', 'deposit_review_finance') then return null; end if;
  select * into b from bookings where id = p_booking;
  if b.id is null or b.status not in ('returned', 'closed') then return null; end if;
  select * into r from deposit_reviews where booking_id = b.id;
  -- one To do for a booking: it waits only behind one that is there. With that one gone it shows again.
  select coalesce(array_agg(case when t.task_type = 'api_prepared_money' then 'prepared' when t.task_type = 'deposit_money_review' then 'lapsed' else t.task_type end), '{}') into v_act
    from tasks t where t.booking_id = b.id and t.status in ('open', 'in_progress', 'waiting')
     and (t.task_type in ('deposit_review_fleet', 'deposit_review_finance', 'deposit_message_check')
          or t.task_type = 'api_prepared_money' and t.title ilike '%deposit release%' or t.task_type = 'deposit_money_review' and t.dedupe_key like 'deposit_money_review:hold:%');
  if 'deposit_message_check' = any (v_act) then return 'Fleet checks the messages that mention damage first'; end if;
  if p_type = 'release_deposit' then
    if 'deposit_review_fleet' = any (v_act) and r.fleet_done_at is null then return 'Fleet checks the returned car first'; end if;
    if 'deposit_review_finance' = any (v_act) and r.finance_done_at is null then return 'the Finance check of this return comes first'; end if;
    if 'prepared' = any (v_act) then return 'the release is prepared and waits for an Admin'; end if;
    if 'lapsed' = any (v_act) then return 'the card hold lapsed: its own To do comes first'; end if;
  elsif exists (select 1 from deposit_review_items i where i.booking_id = b.id and i.fleet_result = 'issue') then return null;   -- something to bill now
  end if;
  -- only the 407 and ticket searches are left: the Finance agent does them
  select coalesce(array_agg(x ->> 'kind'), '{}') into v_kinds from jsonb_array_elements(app.deposit_blockers(b.id)) x where not (p_type = 'deposit_review_finance' and x ->> 'kind' = 'review');
  if cardinality(v_kinds) = 0 or not v_kinds <@ array['toll_data', 'ticket_check'] then return null; end if;
  v_until := app.tolls_checked_until();
  v_tolls := 'toll_data' = any (v_kinds); v_tickets := 'ticket_check' = any (v_kinds);
  -- a car with no plate or not on the 407 account, two cars on one rental, a question on the plate: a person settles it
  if v_tolls and app.local_date(coalesce(b.checked_in_at, b.return_at)) <= v_until then return null; end if;
  if v_tickets and (b.checked_in_at is null or (select count(*) from app.booking_driven_cars(b.id)) <> 1 or app.plate_question_open(b.id)
                    or not exists (select 1 from app.booking_ticket_places(b.id) p where not p.clear)) then return null; end if;
  -- a hold about to lapse is never left waiting
  if exists (select 1 from deposits d where d.booking_id = b.id and d.status = 'held' and d.method = 'card_hold' and d.hold_expires_at < p_now + interval '3 days') then return null; end if;
  -- the end: from here it always shows
  if p_now >= coalesce(b.checked_in_at, b.return_at) + make_interval(days => (app.settings()).deposit_holdback_days + 14) then return null; end if;
  -- a search that takes too long comes back, unless the 407 account itself is the open To do (it names how many deposits wait)
  if p_now >= coalesce(b.checked_in_at, b.return_at) + make_interval(days => (app.settings()).deposit_holdback_days)
     and (v_tickets or not exists (select 1 from tasks t where t.task_type = 'toll_statement_missing' and t.status in ('open', 'in_progress', 'waiting'))) then return null; end if;
  return case when v_tolls and v_tickets then 'the 407 trips and the tickets are being checked' when v_tolls then 'the 407 trips are being checked' else 'the tickets are being checked' end;
end $$;
comment on function app.deposit_todo_waits(text, uuid, timestamptz) is 'Why nobody can act yet on a Finance deposit To do; null when a person can (REQ-1022).';

-- held back by the site, not snoozed by a person
create function app.todo_held_back(t tasks) returns boolean language sql immutable set search_path = public, app, pg_temp as $$
  select t.status = 'waiting' and coalesce(t.waiting_reason, '') like 'By itself: %' $$;

-- made while nobody can act: it waits from the start, and the urgent email to the Admins goes when it comes back (app.deposit_todo_sync)
create function app.deposit_todo_hold_new() returns trigger language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v text;
begin
  if new.status <> 'open' or new.escalated then return new; end if;
  v := app.deposit_todo_waits(new.task_type, new.booking_id);
  if v is not null then
    new.status := 'waiting'; new.waiting_reason := 'By itself: ' || v; new.wake_at := now() + interval '2 days';
    if new.priority = 'urgent' then new.priority := 'high'; end if;
  end if;
  return new;
exception when others then
  raise warning 'deposit To do not held back: %', sqlerrm; return new;   -- then it shows
end $$;
create trigger x_deposit_todo_hold before insert on tasks for each row
  when (new.task_type in ('release_deposit', 'deposit_review_finance') and new.booking_id is not null) execute function app.deposit_todo_hold_new();

create function app.deposit_todo_sync(p_now timestamptz default now()) returns jsonb
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare t tasks; v text; n_wait integer := 0; n_back integer := 0;
begin
  for t in select k.* from tasks k where k.task_type in ('release_deposit', 'deposit_review_finance') and k.booking_id is not null
              and (k.status = 'open' and not k.escalated or app.todo_held_back(k)) order by k.created_at for update skip locked loop
    begin
      v := 'By itself: ' || app.deposit_todo_waits(t.task_type, t.booking_id, p_now);
    exception when others then raise warning 'deposit To do %: %', t.id, sqlerrm; v := null;   -- not known: it shows
    end;
    if v is null and t.waiting_reason like 'By itself: %' then   -- also one app.wake_tasks brought back
      -- due within a day: urgent, as app.job_deposits_due makes it. tasks_admin_urgent_email then sends its one email for this To do
      update tasks set status = case when assigned_to is null then 'open' else 'in_progress' end, wake_at = null, waiting_reason = null,
             priority = case when task_type = 'release_deposit' and due_at <= p_now + interval '1 day' then 'urgent' else priority end where id = t.id;
      n_back := n_back + 1;
    elsif v is not null and (t.status = 'open' or t.waiting_reason is distinct from v or t.wake_at is null or t.wake_at < p_now + interval '1 day') then
      update tasks set status = 'waiting', wake_at = p_now + interval '2 days', waiting_reason = v where id = t.id;
      if t.status = 'open' then n_wait := n_wait + 1; end if;
    end if;
  end loop;
  return jsonb_strip_nulls(jsonb_build_object('deposits_wait', nullif(n_wait, 0), 'deposits_back', nullif(n_back, 0)));
end $$;
comment on function app.deposit_todo_sync(timestamptz) is 'Hourly, in the To do sweep: a Finance deposit To do shows only while a person can act on it (REQ-1022).';

revoke all on function app.deposit_todo_waits(text, uuid, timestamptz), app.todo_held_back(tasks), app.deposit_todo_hold_new(), app.deposit_todo_sync(timestamptz) from public, anon, authenticated;
grant execute on function app.deposit_todo_waits(text, uuid, timestamptz), app.todo_held_back(tasks), app.deposit_todo_hold_new(), app.deposit_todo_sync(timestamptz) to service_role;

select pg_temp.patch_fn('app.job_todo_sweep(timestamptz)'::regprocedure, $q$  return coalesce(v, '{}'::jsonb) || jsonb_build_object('auto_checkout', n);$q$,
$q$  begin v := coalesce(v, '{}'::jsonb) || app.deposit_todo_sync(p_now);   -- 8046, last: after what the sweep closed
  exception when others then raise warning 'deposit To dos failed: %', sqlerrm; end;
  return coalesce(v, '{}'::jsonb) || jsonb_build_object('auto_checkout', n);$q$);

-- the notice once it can be done; the job runs daily and the notice is sent once for each due day
select pg_temp.patch_fn('app.job_deposits_due(timestamptz)'::regprocedure, 'where dr.booking_id = r.booking_id and dr.fleet_done_at is null) then',
  'where dr.booking_id = r.booking_id and dr.fleet_done_at is null)
         and app.deposit_todo_waits(''release_deposit'', r.booking_id, p_now) is null then   -- 8046');

-- the staff list and its counts
select pg_temp.patch_fn('app.va_read_pre0071_inner(uuid,text,jsonb)'::regprocedure, $q$      from tasks t where t.status in ('open', 'in_progress', 'waiting')
       and (t.assigned_to = p_user or$q$, $q$      from tasks t where t.status in ('open', 'in_progress', 'waiting') and not app.todo_held_back(t)   -- 8046
       and (t.assigned_to = p_user or$q$);
do $$
declare d text := pg_get_functiondef('app.va_read_pre0071_inner(uuid,text,jsonb)'::regprocedure); k text; a text; n integer;
begin
  foreach k in array array['''open'', (select count(*) from tasks t where ', '''due_today'', (select count(*) from tasks t where ', '''mine'', (select count(*) from tasks t where ',
                           'from (select t.task_type, count(*) n from tasks t
                             where ', 'from (select * from tasks t where '] loop
    n := (length(d) - length(replace(d, k, ''))) / length(k);
    if n <> 1 then raise exception '8046: app.va_read_pre0071_inner holds % times: %', n, k; end if;
    d := replace(d, k, k || 'not app.todo_held_back(t) and ');
  end loop;
  execute d;
end $$;

select app.deposit_todo_sync();
