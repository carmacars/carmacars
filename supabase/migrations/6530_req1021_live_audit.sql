-- 6530 (REQ-1021, Abbas Dec 12 00:21Z: "when im telling u these issues, i want u to solve it at its root and make sure it
-- doesnt happen again ... what if there r other things ive mentioned in the past that u havent done"): the live audit of
-- the owner's requirements. Every REQ in docs/owner/requirements.md carries "Live check:" lines; the req-live-audit
-- workflow (scripts/req-live-audit.mjs) runs them against carmacars.ca and this database every day and after each
-- deploy, and reports here. A REQ marked done whose check fails opens one Admin To do; it closes itself when the check
-- passes again.
--   app.req_live_eval(checks)        runs the sql checks, read only, each on its own (one error fails only that check)
--   app.req_live_audit_report(run)   opens or closes the To do of each done REQ; returns the counts
-- Re-run safe: insert on conflict, create or replace.

insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description) values
  ('req_live_regression', 'admin', 'An owner requirement does not work on the live site', 'high', 'business_days', 1,
   'The daily live audit (REQ-1021) ran the live check of a requirement marked done in docs/owner/requirements.md and it failed. Fix it, or change the requirement''s status back. The To do closes itself when the check passes again.')
on conflict (task_type) do nothing;

-- p_checks: [{"id": "REQ-123", "n": 1, "sql": "select ..."}]. Each query must return one boolean (true = live).
-- The transaction turns read only first, so a check can never change data.
create or replace function app.req_live_eval(p_checks jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  c jsonb;
  v boolean;
  out jsonb := '[]'::jsonb;
begin
  perform set_config('transaction_read_only', 'on', true);
  for c in select * from jsonb_array_elements(coalesce(p_checks, '[]'::jsonb)) loop
    begin
      -- one read: a single statement, no file, sleep or large-object function (it runs as the owner)
      if (c ->> 'sql') ~ ';' or (c ->> 'sql') ~* '\m(pg_read_file|pg_read_binary_file|pg_ls_dir|pg_stat_file|pg_sleep|lo_import|lo_export|lo_get|dblink|pg_terminate_backend|pg_cancel_backend)\M' then
        raise exception 'refused: one read-only select, no file or sleep functions';
      end if;
      execute format('select (%s)::boolean', c ->> 'sql') into v;
      out := out || jsonb_build_object('id', c ->> 'id', 'n', c -> 'n', 'ok', coalesce(v, false),
                                       'detail', case when v is null then 'returned null' when not v then 'returned false' end);
    exception when others then
      out := out || jsonb_build_object('id', c ->> 'id', 'n', c -> 'n', 'ok', false, 'detail', left('error: ' || sqlerrm, 300));
    end;
  end loop;
  return out;
end $$;

-- p_run: {"results": [{"id": "REQ-123", "title": "...", "status": "done", "ok": false, "failed": ["page / has ..."]}]}
create or replace function app.req_live_audit_report(p_run jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r jsonb;
  v_opened int := 0;
  v_closed int := 0;
  n int;
begin
  for r in select * from jsonb_array_elements(coalesce(p_run -> 'results', '[]'::jsonb)) loop
    continue when r ->> 'id' !~ '^REQ-[0-9]{3,}$';
    if r ->> 'status' = 'done' and not coalesce((r ->> 'ok')::boolean, true) then
      if not exists (select 1 from tasks where dedupe_key = 'req_live:' || (r ->> 'id') and status in ('open', 'in_progress', 'waiting')) then
        v_opened := v_opened + 1;
      end if;
      perform app.raise_task(p_type => 'req_live_regression',
        p_title => left(format('%s does not work on the live site: %s', r ->> 'id', r ->> 'title'), 200),
        p_detail => left(format('Failed live check(s): %s. Marked done in docs/owner/requirements.md. Fix it or set its status back.',
                                (select string_agg(x, '; ') from jsonb_array_elements_text(coalesce(r -> 'failed', '[]'::jsonb)) x)), 2000),
        p_dedupe => 'req_live:' || (r ->> 'id'));
    else
      update tasks set status = 'done', completed_at = now(), completion_note = 'The live check passes again (req-live-audit).'
       where dedupe_key = 'req_live:' || (r ->> 'id') and task_type = 'req_live_regression' and status in ('open', 'in_progress', 'waiting');
      get diagnostics n = row_count;
      v_closed := v_closed + n;
    end if;
  end loop;
  return jsonb_build_object('opened', v_opened, 'closed', v_closed,
    'open', (select count(*) from tasks where task_type = 'req_live_regression' and status in ('open', 'in_progress', 'waiting')));
end $$;

revoke all on function app.req_live_eval(jsonb) from public, anon, authenticated;
revoke all on function app.req_live_audit_report(jsonb) from public, anon, authenticated;
grant execute on function app.req_live_eval(jsonb) to service_role;
grant execute on function app.req_live_audit_report(jsonb) to service_role;
