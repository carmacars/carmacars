-- 6535 (REQ-1022, owner Dec 11: "Staff tasks open 913, 466 overdue ... you have to sort through everything and resolve that").
-- Cause of the pile-up (live list of Dec 12, 912 open): app.job_todo_sweep (5102) only closed To do's of a few types.
-- Most of the pile had no rule at all, so it grew for six weeks:
--   * live_rental_* checks, verify_renter, signature reviews, review_extension and similar for bookings that were
--     returned, closed, cancelled or expired long ago (CC-10004, CC-10008, CC-10019, CC-10022, CC-10023 ... from October);
--   * "Add the photos and readings", "Schedule the detail", "Owner document uploaded", a renter's reply nobody answered,
--     a sample car enquiry, a phone to check: every one is moot after two weeks, none had an expiry.
-- A third part replaces the 92 per-car "Record the last service" To do's with one roll-up (app.maint_backfill_rollup).
-- This adds both rules to the hourly sweep, and one run of it closes the existing pile (each To do gets its reason in
-- completion_note, the sweep writes one audit line). Money To do's (deposit release and review, payouts, refunds,
-- prepared money, owner debit, statements) are never closed here: a person does those. Re-run safe.

alter function app.dh_resolved_tasks() rename to dh_resolved_tasks_pre6535;
create function app.dh_resolved_tasks() returns table (task_id uuid, why text)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select * from app.dh_resolved_tasks_pre6535()
  union all
  -- checks and follow-ups that only matter while the rental is live or the request is open
  select t.id, 'The rental is over (the booking is ' || replace(b.status::text, '_', ' ') || ')'
    from tasks t join bookings b on b.id = t.booking_id
   where t.status in ('open', 'in_progress', 'waiting')
     and t.task_type in ('live_rental_agreement', 'live_rental_car_status', 'live_rental_condition', 'live_rental_coverage',
                         'live_rental_deposit', 'live_rental_identity', 'live_rental_insurance', 'verify_renter',
                         'signature_name_review', 'signature_id_review', 'agreement_signature_waiting', 'review_extension',
                         'collect_upfront', 'deposit_hold_expiring', 'deposit_hold_lapsed', 'late_return_decision',
                         'self_handover_review', 'renter_message')
     and b.status::text in ('returned', 'closed', 'cancelled', 'expired', 'declined', 'no_show')
$$;

-- follow-ups and records that lose their point after a while (the 7 and 1 day rules of 5102 stay)
create or replace function app.todo_expires_after(p_type text) returns interval
language sql immutable set search_path = public, app, pg_temp as $$
  select case
    when p_type in ('capture_follow_up', 'visitor_follow_up', 'chat_contact', 'phone_missed_call', 'expired_offer_lead', 'owner_unfinished_application', 'chat_request',
                    'schedule_detail')
      then interval '7 days'
    when p_type in ('handover_details', 'check_owner_document', 'renter_message', 'sample_car_enquiry', 'account_phone_review',
                    'game_lead_follow_up', 'lead_phone_ask')
      then interval '14 days'
    when p_type in ('field_slot_unclaimed', 'field_shift_unclaimed', 'job_unacknowledged', 'site_alert', 'job_failed') then interval '1 day'
    when p_type in ('field_under_minimum', 'field_shift_no_one', 'field_jobs_no_shift', 'field_clock_open') then interval '3 days'
  end
$$;

-- ================================================================ 1. sweep rules above; 2. the maintenance roll-up below
CREATE OR REPLACE FUNCTION app.maint_tasks(p_vehicle uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app', 'pg_temp'
AS $function$
declare
  v vehicles;
  s program_settings := app.settings();
  v_due text;
  v_n integer;
  v_over integer;
  v_block boolean;
  v_at date;
  v_task uuid;
  v_title text;
  v_prio text;
begin
  select * into v from vehicles where id = p_vehicle;
  if v.id is null then return; end if;
  if not s.maint_tasks_enabled or not app.maint_tracked(v) then
    update tasks set status = 'cancelled', completed_at = now(), completion_note = 'Maintenance reminders are off for this car'
     where vehicle_id = p_vehicle and task_type in ('maintenance_due', 'maintenance_backfill') and status in ('open', 'in_progress', 'waiting');
    return;
  end if;
  select string_agg(i.label || ': ' || case vi.status when 'overdue' then 'overdue' else 'due soon' end || coalesce(' (' || vi.detail || ')', ''), '; '
                    order by app.maint_status_rank(vi.status), least(vi.next_due_on, vi.projected_due_on) nulls last, i.sort_order),
         count(*), count(*) filter (where vi.status = 'overdue'),
         bool_or(vi.status = 'overdue' and i.block_handover_when_expired),
         min(least(vi.next_due_on, vi.projected_due_on))
    into v_due, v_n, v_over, v_block, v_at
    from vehicle_service_items vi join service_items i on i.code = vi.item_code
   where vi.vehicle_id = p_vehicle and vi.status in ('overdue', 'due_soon');
  select id into v_task from tasks where dedupe_key = 'maint_due:' || p_vehicle and status in ('open', 'in_progress', 'waiting');
  if coalesce(v_n, 0) > 0 then
    v_title := format('%s: %s', app.vehicle_name(p_vehicle) || coalesce(' ' || v.plate, ''),
                      case when v_over > 0 then v_over || ' service item' || case when v_over > 1 then 's' else '' end || ' overdue'
                           else v_n || ' service item' || case when v_n > 1 then 's' else '' end || ' due soon' end);
    v_prio := case when v_block then 'urgent' when v_over > 0 then 'high' else 'normal' end;
    if v_task is null then
      perform app.raise_task(p_type => 'maintenance_due', p_title => v_title, p_detail => v_due, p_vehicle => p_vehicle, p_owner => v.owner_id,
        p_related_table => 'vehicles', p_related_id => p_vehicle, p_due_at => app.local_midnight(greatest(coalesce(v_at, app.today()), app.today())),
        p_priority => v_prio, p_dedupe => 'maint_due:' || p_vehicle, p_queue => 'fleet');
    else
      update tasks set title = v_title, detail = v_due, priority = v_prio, due_at = app.local_midnight(greatest(coalesce(v_at, app.today()), app.today()))
       where id = v_task and (title, detail, priority) is distinct from (v_title, v_due, v_prio);
    end if;
  elsif v_task is not null then
    update tasks set status = 'done', completed_at = now(), completion_note = 'Nothing due now: the service was recorded' where id = v_task;
  end if;

  -- the car's last service, entered once
  -- the cars' last service: one roll-up To do for the fleet (6535), not one per car
  perform app.maint_backfill_rollup();
end $function$;


-- ================================================================ 2. one To do for every car with no service record
-- 92 low-priority per-car To do's ("Record the last service: <car>") made up a tenth of the open pile. One To do now lists
-- the cars; it closes itself when every tracked car has its records (Admin > Fleet > Maintenance).
create function app.maint_backfill_rollup() returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer; names text;
begin
  select count(*), string_agg(app.vehicle_name(v.id) || coalesce(' ' || v.plate, ''), '; ' order by app.vehicle_name(v.id))
    into n, names
    from vehicles v
   where app.maint_tracked(v) and exists (select 1 from vehicle_service_items i where i.vehicle_id = v.id and i.status = 'unknown');
  if n > 0 then
    if exists (select 1 from tasks where dedupe_key = 'maint_backfill_all' and status in ('open', 'in_progress', 'waiting')) then
      update tasks set title = format('Record the last service: %s cars', n), detail = left(names, 2000)
       where dedupe_key = 'maint_backfill_all' and status in ('open', 'in_progress', 'waiting')
         and (title, detail) is distinct from (format('Record the last service: %s cars', n), left(names, 2000));
    else
      perform app.raise_task(p_type => 'maintenance_backfill', p_title => format('Record the last service: %s cars', n),
        p_detail => left(names, 2000), p_dedupe => 'maint_backfill_all', p_queue => 'fleet', p_priority => 'low');
    end if;
  else
    update tasks set status = 'done', completed_at = now(), completion_note = 'Every tracked car has its service records'
     where dedupe_key = 'maint_backfill_all' and status in ('open', 'in_progress', 'waiting');
  end if;
end $$;
revoke all on function app.dh_resolved_tasks() from public, anon, authenticated;
grant execute on function app.dh_resolved_tasks() to service_role;
revoke all on function app.dh_resolved_tasks_pre6535() from public, anon, authenticated;
grant execute on function app.dh_resolved_tasks_pre6535() to service_role;
revoke all on function app.maint_backfill_rollup() from public, anon, authenticated;
grant execute on function app.maint_backfill_rollup() to service_role;

-- the per-car To do's are replaced by the roll-up
update tasks set status = 'cancelled', completed_at = now(), wake_at = null,
       completion_note = 'Replaced by one To do for all cars (6535)'
 where task_type = 'maintenance_backfill' and dedupe_key like 'maint_backfill:%' and status in ('open', 'in_progress', 'waiting');
select app.maint_backfill_rollup();
