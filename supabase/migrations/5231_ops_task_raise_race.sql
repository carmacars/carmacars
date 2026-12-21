-- 5231: raising a To do never fails on its own dedupe key (REQ-148, the owner Nov 28 11:04: "it seems like there's server
-- errors."; tests: supabase/tests/99_ops_alerts_tasks_ads.sql). SCHEMA_MARKER 5231.
-- The scheduled job carmacars-ops-watch failed with: duplicate key value violates unique constraint
-- "tasks_one_open_per_key" (dedupe_key insurer_end_reached:<booking>:<end>). app.raise_task looked for an open To do with
-- the key, then inserted. Two jobs that run in the same minute (ops-watch every 15 minutes and the reminders every 5: both
-- reach app.insurer_end_reached_raise for an insurer rental past its end date) both looked, found none, and the second
-- insert waited for the first and then failed, which failed that whole job run. Now the insert gives way on the key (on
-- conflict do nothing) and returns the To do the other job opened.
-- Re-run safe: create or replace.
set local check_function_bodies = off;

create or replace function app.raise_task_pre0283(
  p_type text, p_title text default null, p_detail text default null,
  p_booking uuid default null, p_vehicle uuid default null, p_owner uuid default null, p_renter uuid default null,
  p_related_table text default null, p_related_id uuid default null,
  p_due_at timestamptz default null, p_priority text default null, p_dedupe text default null,
  p_queue text default null, p_created_by uuid default null, p_escalation_reason text default null)
returns uuid language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r task_rules;
  v_id uuid;
begin
  select * into r from task_rules where task_type = p_type;
  if r.task_type is null and (p_queue is null or p_title is null) then
    raise exception 'Task type "%" has no rule: give the queue and the title', p_type using errcode = '22023';
  end if;
  if p_dedupe is not null then
    select id into v_id from tasks where dedupe_key = p_dedupe and status in ('open', 'in_progress', 'waiting');
    if v_id is not null then return v_id; end if;
  end if;
  insert into tasks (queue, task_type, title, detail, priority, due_at, booking_id, vehicle_id, owner_id, renter_id,
                     related_table, related_id, created_by, dedupe_key, escalated, escalated_at, escalation_reason)
  values (coalesce(p_queue, r.queue), p_type, coalesce(p_title, r.title), p_detail, coalesce(p_priority, r.priority, 'normal'), p_due_at,
          p_booking, p_vehicle, p_owner, p_renter, p_related_table, p_related_id, p_created_by, p_dedupe,
          p_escalation_reason is not null, case when p_escalation_reason is not null then now() end, p_escalation_reason)
  on conflict (dedupe_key) where dedupe_key is not null and status in ('open', 'in_progress', 'waiting') do nothing
  returning id into v_id;
  -- 5231: another job opened it between the look and the insert: that one is the To do
  if v_id is null and p_dedupe is not null then
    select id into v_id from tasks where dedupe_key = p_dedupe and status in ('open', 'in_progress', 'waiting');
  end if;
  return v_id;
end $$;

revoke all on function app.raise_task_pre0283(text, text, text, uuid, uuid, uuid, uuid, text, uuid, timestamptz, text, text, text, uuid, text) from public, anon, authenticated;
grant execute on function app.raise_task_pre0283(text, text, text, uuid, uuid, uuid, uuid, text, uuid, timestamptz, text, text, text, uuid, text) to service_role;
