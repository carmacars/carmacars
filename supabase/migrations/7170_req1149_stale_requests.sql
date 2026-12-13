-- 7170 (REQ-1149, Abbas Dec 13 21:18 UTC: "That is a lot of dropped requests. That's an insane amount. That can never happen
-- again."): the daily live audit (scripts/req-live-audit.mjs, migration 6530) now also sends the stale owner requests: every
-- REQ still "not started" more than a day after its Asked date, and every REQ "in progress" whose entry has not changed for a
-- day. app.req_live_audit_report keeps one roll-up Admin To do (task type req_stale, never one per REQ, as REQ-1022) that
-- lists them all, refreshed on every run, and alerts the Admins once a day while any is stale (staff alert rule req_stale).
-- The To do closes itself when a run finds none. A run without the "stale" key (a run for some REQs only) leaves it as it is.
-- Re-run safe.

insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description) values
  ('req_stale', 'admin', 'Owner requests not started or not moving', 'high', 'business_days', 1,
   'The daily live audit (REQ-1149) found owner requests in docs/owner/requirements.md still not started a day after they were asked, or in progress with no change for a day. Start each one, finish it, or record the owner step. The list is refreshed every day; the To do closes itself when none is left.')
on conflict (task_type) do nothing;

insert into staff_alert_rules (rule, label, grp, who, tier, topic, enabled, wired, hint, sort) values
  ('req_stale', 'Owner requests not started or not moving', 'System', '{admin}', 'normal', 'alerts', true, true,
   '7170 (REQ-1149): the daily live audit found owner requests not started a day after they were asked, or in progress with no change for a day. Once a day while any is left.', 116)
on conflict (rule) do nothing;

alter function app.req_live_audit_report(jsonb) rename to req_live_audit_report_pre7170;

-- p_run: {"results": [...], "stale": [{"id": "REQ-123", "title": "...", "status": "not started", "age_days": 3, "idle_days": null}]}
create function app.req_live_audit_report(p_run jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_out jsonb := app.req_live_audit_report_pre7170(p_run);
  v_stale jsonb;
  v_n integer;
  v_ns integer;
  v_title text;
  v_detail text;
  v_task uuid;
  v_closed integer := 0;
begin
  if jsonb_typeof(p_run -> 'stale') is distinct from 'array' then return v_out; end if;
  select coalesce(jsonb_agg(s order by (s ->> 'age_days')::int desc, s ->> 'id'), '[]'::jsonb) into v_stale
    from jsonb_array_elements(p_run -> 'stale') s
   where s ->> 'id' ~ '^REQ-[0-9]{3,}$' and s ->> 'status' in ('not started', 'in progress');
  v_n := jsonb_array_length(v_stale);
  if v_n = 0 then
    update tasks set status = 'done', completed_at = now(), completion_note = 'No owner request is stale (req-live-audit).'
     where dedupe_key = 'req_stale' and task_type = 'req_stale' and status in ('open', 'in_progress', 'waiting');
    get diagnostics v_closed = row_count;
    return v_out || jsonb_build_object('stale', 0, 'stale_closed', v_closed);
  end if;
  select count(*) filter (where s ->> 'status' = 'not started') into v_ns from jsonb_array_elements(v_stale) s;
  v_title := format('%s owner requests are not started or not moving', v_n);
  v_detail := format('Not started a day after they were asked (%s): %s. In progress with no change for a day (%s): %s. Start each one, finish it, or record the owner step in docs/owner/requirements.md (REQ-1149).',
    v_ns,
    coalesce((select string_agg(format('%s %sd', s ->> 'id', s ->> 'age_days'), ', ') from jsonb_array_elements(v_stale) s where s ->> 'status' = 'not started'), 'none'),
    v_n - v_ns,
    coalesce((select string_agg(format('%s unchanged %sd', s ->> 'id', coalesce(s ->> 'idle_days', '?')), ', ') from jsonb_array_elements(v_stale) s where s ->> 'status' = 'in progress'), 'none'));
  v_task := app.raise_task(p_type => 'req_stale', p_title => v_title, p_detail => v_detail, p_dedupe => 'req_stale');
  -- the open To do keeps one current list (raise_task returns the open one as it is)
  update tasks set title = v_title, detail = v_detail where id = v_task and (title is distinct from v_title or detail is distinct from v_detail);
  begin
    perform app.staff_alert('req_stale', 'task', v_task, to_char(app.today(), 'YYYY-MM-DD'), v_title,
      format('%s not started, %s in progress with no change. The To do lists them.', v_ns, v_n - v_ns),
      jsonb_build_object('path_admin', '/admin/tasks'));
  exception when others then raise warning 'req_stale alert not sent: %', sqlerrm;
  end;
  return v_out || jsonb_build_object('stale', v_n, 'stale_task', v_task);
end $$;

revoke all on function app.req_live_audit_report_pre7170(jsonb) from public, anon, authenticated;
revoke all on function app.req_live_audit_report(jsonb) from public, anon, authenticated;
grant execute on function app.req_live_audit_report(jsonb) to service_role;
