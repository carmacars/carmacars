-- 6723 (REQ-1124 hotfix, Abbas Dec 12 evening): the Admin notifications filled with "Not opened" alerts, each one twice.
-- Causes: (1) 6674 made app.job_staff_alerts fail every minute (6700 fixed the format), so no escalation ran for hours; when it
-- ran again, every unread alert of the last day was escalated in one run. (2) One lead made two alerts under different codes
-- (staff_lead_new and staff_alert_urgent); the job groups by code, so each lead escalated twice.
-- Now: an escalation is made only for an alert that waited between the escalate minutes and 90 minutes; older unopened alerts
-- are never escalated one by one, they make one digest alert per day; and an escalation with the same title and text as one
-- made in the last day is never made again. The spam made today is marked read.
-- SCHEMA_MARKER 6723. No applied migration is edited: the live function is patched.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6723: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1. only alerts that waited less than 90 minutes escalate one by one
select pg_temp.patch_fn('app.job_staff_alerts(timestamptz)'::regprocedure,
  $o$and n.created_at > p_now - interval '1 day'
                and not app.user_is_admin(n.user_id)$o$,
  $n$and n.created_at > p_now - interval '1 day' and coalesce(n.snoozed_until, n.created_at) > p_now - interval '90 minutes'
                and not app.user_is_admin(n.user_id)$n$);

-- 2. the same title and text is never escalated twice in a day
select pg_temp.patch_fn('app.job_staff_alerts(timestamptz)'::regprocedure,
  $o$if app.staff_alert('escalation', 'notification', coalesce(v_grp, r.id), 'esc', 'Not opened: ' || r.title,$o$,
  $n$if (coalesce(r.body, '') = '' or not exists (select 1 from app_events x where x.payload ->> 'rule' = 'escalation' and x.payload ->> 'alert_title' = left('Not opened: ' || r.title, 140)
                 and x.created_at > p_now - interval '1 day' and position(left(r.body, 100) in coalesce(x.payload ->> 'alert_body', '')) > 0))
        and app.staff_alert('escalation', 'notification', coalesce(v_grp, r.id), 'esc', 'Not opened: ' || r.title,$n$);

-- 3. older unopened alerts that never escalated: one digest alert per day
select pg_temp.patch_fn('app.job_staff_alerts(timestamptz)'::regprocedure,
  $o$  -- the morning brief (each person's own) and the evening wrap$o$,
  $n$  if s.alert_escalate_enabled then
    select count(*) into v_cnt from (
      select distinct n.title, n.body from notifications n
       where n.code in ('staff_alert_urgent', 'staff_lead_new', 'staff_owner_lead_new', 'staff_request_unfinished', 'staff_hot_visitor') and n.read_at is null
         and coalesce(n.snoozed_until, n.created_at) <= p_now - interval '90 minutes' and n.created_at > p_now - interval '1 day'
         and not app.user_is_admin(n.user_id) and not app.staff_is_test(n.user_id)
         and not exists (select 1 from app_events x where x.payload ->> 'rule' = 'escalation' and x.payload ->> 'alert_title' = left('Not opened: ' || n.title, 140)
                           and position(left(coalesce(n.body, ''), 100) in coalesce(x.payload ->> 'alert_body', '')) > 0)) q;
    if v_cnt > 0 and app.staff_alert('escalation', 'notification', null, 'digest:' || v_day, 'Not opened: ' || v_cnt || ' older alerts',
         'These alerts from the last day were never opened. Open Alerts to see them.', jsonb_build_object('path_admin', '/admin/alerts')) is not null then n_esc := n_esc + 1; end if;
  end if;
  -- the morning brief (each person's own) and the evening wrap$n$);

-- 4. the spam made today is marked read
update notifications n set read_at = now()
  from app_events e
 where e.id = n.event_id and e.payload ->> 'rule' in ('escalation', 'escalation_duty') and n.read_at is null and n.created_at > now() - interval '12 hours';
