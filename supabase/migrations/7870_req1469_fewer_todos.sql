-- 7870 (REQ-1469): one job, one To do. A signature flagged for both the typed name and the drawing is one check, and a "job not
-- acknowledged" To do ends when the handover or return is recorded on the booking.
-- SCHEMA_MARKER 7870.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7870: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

create function app.tg_one_signature_check() returns trigger
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare v uuid;
begin
  select id into v from tasks
   where booking_id = new.booking_id and task_type in ('signature_id_review', 'signature_name_review')
     and status in ('open', 'in_progress', 'waiting')
   order by created_at limit 1;
  if v is null then return new; end if;
  update tasks set
      title = case when task_type <> new.task_type then 'Check a signature: the name and the drawing' else title end,
      task_type = case when new.task_type = 'signature_id_review' then new.task_type else task_type end,
      detail = case when position(coalesce(new.detail, '') in coalesce(detail, '')) > 0 then detail
                    else left(concat_ws(E'\n', detail, new.detail), 2000) end,
      priority = case when new.priority = 'high' then 'high' else priority end,
      -- a new flag is looked at now, even when the check was put off
      status = case when status = 'waiting' then 'open' else status end, wake_at = null, waiting_reason = null
   where id = v;
  return null;
end $$;
revoke all on function app.tg_one_signature_check() from public, anon, authenticated;
create trigger one_signature_check before insert on tasks for each row
  when (new.task_type in ('signature_id_review', 'signature_name_review') and new.booking_id is not null)
  execute function app.tg_one_signature_check();

-- is the work of this job already on record?
create function app.job_recorded(p_kind text, p_booking uuid) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select p_booking is not null and exists (
    select 1 from condition_reports c where c.booking_id = p_booking and c.completed_at is not null
       and c.kind = case when p_kind in ('handover', 'delivery') then 'pickup' when p_kind in ('return_check_in', 'pickup_from_renter') then 'return' end) $$;
revoke all on function app.job_recorded(text, uuid) from public, anon, authenticated;

select pg_temp.patch_fn('app.job_ops_watch(timestamptz)'::regprocedure,
  'where j.status = ''scheduled'' and j.scheduled_at > p_now - interval ''1 day''',
  'where j.status = ''scheduled'' and not app.job_recorded(j.kind, j.booking_id) and j.scheduled_at > p_now - interval ''1 day''');

create function app.close_unacknowledged(p_booking uuid) returns void
language sql security definer set search_path to 'public', 'app', 'pg_temp' as $$
  update tasks t set status = 'done', completed_at = now(), completion_note = 'The handover is recorded on the booking'
    from field_jobs j
   where t.task_type = 'job_unacknowledged' and t.status in ('open', 'in_progress', 'waiting')
     and j.id = t.related_id and j.booking_id = p_booking and app.job_recorded(j.kind, j.booking_id) $$;
revoke all on function app.close_unacknowledged(uuid) from public, anon, authenticated;

create function app.tg_close_unacknowledged() returns trigger
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  begin
    perform app.close_unacknowledged(new.booking_id);
  exception when others then
    raise warning 'close_unacknowledged: %', sqlerrm;   -- never stops the handover
  end;
  return null;
end $$;
revoke all on function app.tg_close_unacknowledged() from public, anon, authenticated;
create trigger close_unacknowledged after insert or update of completed_at on condition_reports for each row
  when (new.booking_id is not null and new.completed_at is not null and new.kind in ('pickup', 'return'))
  execute function app.tg_close_unacknowledged();

-- the ones open now
select app.close_unacknowledged(b) from (select distinct booking_id as b from tasks where task_type = 'job_unacknowledged' and status in ('open', 'in_progress', 'waiting') and booking_id is not null) x;

-- One event, one phone alert. These three "Sent: ..." echoes repeated an alert the Admin already gets for the same event
-- (booking_return_soon and booking_return_due; owner_debit_failed) or only said a payment link went: they are now a line of the daily digest.
update staff_alert_rules set tier = 'digest', updated_at = now()
 where rule in ('sent:renter_return_due', 'sent:owner_debit_returned', 'sent:renter_recovery_pay');

-- a visitor is one alert a day: "Visitor turned Hot" and each "alert on its own" signal were separate urgent pushes about the same person
create function app.visitor_alerted(p_visitor uuid) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select exists (select 1 from app_events e where e.entity = 'visitor' and e.entity_id = p_visitor and e.created_at > now() - interval '12 hours'
                    and (e.code = 'staff_hot_visitor' or e.payload ->> 'rule' = 'visitor_signal')) $$;
revoke all on function app.visitor_alerted(uuid) from public, anon, authenticated;
select pg_temp.patch_fn('app.visitor_signal_own_alert()'::regprocedure,
  'perform app.staff_alert(''visitor_signal''', 'if app.visitor_alerted(s.visitor_id) then return null; end if;
    perform app.staff_alert(''visitor_signal''');
select pg_temp.patch_fn('app.hot_visitor_alert()'::regprocedure,
  'perform app.lead_alert_emit(''staff_hot_visitor''', 'if app.visitor_alerted(new.visitor_id) then return null; end if;
    perform app.lead_alert_emit(''staff_hot_visitor''');

-- the server may run every function in public and app (99_r35sec)
grant execute on function app.contact_confirm_at(text), app.contact_confirm_drop(text, text), app.tg_contact_confirm_drop(),
  app.tg_one_signature_check(), app.job_recorded(text, uuid), app.close_unacknowledged(uuid), app.tg_close_unacknowledged(), app.visitor_alerted(uuid) to service_role;
