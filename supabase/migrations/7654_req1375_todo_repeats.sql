-- 7654 (REQ-1375): three repeats left in the To do lists, seen live Dec 25 2026.
--   1. One person, many follow-ups: a visitor or unfinished-request follow-up per car and per visit (one person had eight),
--      and one "Answer Email" per message. The newest open one per person stays, with the others' titles listed on it.
--      One somebody holds or assigned, or one about a booking, is left as it is.
--   2. A follow-up stayed after the person booked.
--   3. A field job alarm ("not acknowledged") came back every hour beside the booking's "Pickup not recorded" or
--      "not back" To do, which already says it. It is not raised while one of those is open.
-- Money, document and claim To dos are not touched. No applied migration is edited. SCHEMA_MARKER 7654.

-- whose follow-up it is: the sender's own email (the "Contact:" or "From" part, never a free-text note), else the renter,
-- else the contact phone; null when it names nobody
create function app.todo_person(p_detail text, p_renter uuid) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select coalesce(lower(substring(p_detail from '(?:Contact: (?:\+[0-9]+|no phone), |From )([A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)')),
                  p_renter::text, substring(p_detail from 'Contact: (\+[0-9]{8,15})'))
$$;

-- which follow-ups are the same work: a lead to chase, or an email to answer
create function app.todo_person_group(p_type text) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select case when p_type in ('visitor_follow_up', 'capture_follow_up') then 'lead'
              when p_type = 'auto_reply_handoff' then 'email' end
$$;

create function app.tasks_merge_same_person(p_group text default null, p_person text default null) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  x record;
  n integer := 0;
begin
  for x in
    select * from (
      select t.id, t.title,
             first_value(t.id) over w as keep_id
        from tasks t
       -- only new, unheld ones: a To do somebody holds or snoozed, one a person assigned, and one about a booking are
       -- their own work and are never merged, so a new message is never hidden behind them
       where t.status = 'open' and t.assigned_to is null and t.created_by is null and t.booking_id is null
         and app.todo_person_group(t.task_type) is not null and app.todo_person(t.detail, t.renter_id) is not null
         and (p_group is null or app.todo_person_group(t.task_type) = p_group)
         and (p_person is null or app.todo_person(t.detail, t.renter_id) = p_person)
      window w as (partition by app.todo_person_group(t.task_type), app.todo_person(t.detail, t.renter_id)
                   order by t.created_at desc, t.id desc)
    ) r where r.id <> r.keep_id
  loop
    update tasks set detail = left(coalesce(detail, '') || E'\nAlso: ' || x.title, 6000), updated_at = now() where id = x.keep_id;
    update tasks set status = 'cancelled', completed_at = now(), completion_note = 'Merged: one To do for each person'
     where id = x.id;
    n := n + 1;
  end loop;
  return n;
end $$;

create function app.task_merge_person_new() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.created_by is null and new.booking_id is null and app.todo_person(new.detail, new.renter_id) is not null then
    perform app.tasks_merge_same_person(app.todo_person_group(new.task_type), app.todo_person(new.detail, new.renter_id));
  end if;
  return null;
end $$;
-- after z_task_merge_new (same title), which fires first by name
create trigger z_task_merge_person after insert on tasks for each row
  when (new.task_type in ('visitor_follow_up', 'capture_follow_up', 'auto_reply_handoff'))
  execute function app.task_merge_person_new();

-- a job alarm that the booking's own pickup or return To do already says. A job nobody is assigned to is not covered:
-- that alarm is the only thing saying nobody is going.
create function app.job_alarm_covered(p_booking uuid, p_due timestamptz, p_title text) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select p_booking is not null and p_due < now() - interval '1 hour' and p_title not like '%nobody is assigned'
     and exists (select 1 from tasks t where t.booking_id = p_booking and t.status in ('open', 'in_progress', 'waiting')
                    and t.task_type in ('pickup_unrecorded', 'pickup_unrecorded_admin', 'late_return', 'late_return_admin'))
$$;

create function app.task_job_alarm_skip() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if app.job_alarm_covered(new.booking_id, new.due_at, new.title) then return null; end if;
  return new;
end $$;
create trigger a_task_job_alarm_skip before insert on tasks for each row
  when (new.task_type = 'job_unacknowledged') execute function app.task_job_alarm_skip();

alter function app.dh_resolved_tasks() rename to dh_resolved_tasks_pre7654;
create function app.dh_resolved_tasks() returns table (task_id uuid, why text)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select * from app.dh_resolved_tasks_pre7654()
  union all
  select t.id, 'The booking''s own pickup or return To do covers this job'
    from tasks t
   where t.status in ('open', 'in_progress', 'waiting') and t.task_type = 'job_unacknowledged'
     and app.job_alarm_covered(t.booking_id, t.due_at, t.title)
  union all
  select t.id, 'They booked'
    from tasks t
   where t.status in ('open', 'in_progress', 'waiting') and t.task_type in ('visitor_follow_up', 'capture_follow_up') and t.booking_id is null
     and exists (select 1 from renters r join bookings b on b.renter_id = r.id
                  where (r.id = t.renter_id or lower(r.email) = app.todo_person(t.detail, t.renter_id))
                    and b.status::text in ('confirmed', 'on_rent') and b.created_at >= t.created_at)
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname in ('todo_person', 'todo_person_group', 'tasks_merge_same_person',
              'task_merge_person_new', 'job_alarm_covered', 'task_job_alarm_skip', 'dh_resolved_tasks', 'dh_resolved_tasks_pre7654') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- once now: merge the repeats that are open, then run the sweep
select app.tasks_merge_same_person();
select app.job_todo_sweep(now());
