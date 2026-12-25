-- 7641 (REQ-1373): self-healing closed bug reports for errors that had only paused. An error a person or a crawler must hit
-- (a page error, a page that failed a crawler) is quiet whenever nobody is on the page, so quiet is not fixed:
--   1. a report with such an incident that "healed itself" stays open until a person or a thread marks it;
--   2. a report self-healing closed whose problem was seen again after the close opens again;
--   3. three reports closed that way, whose errors have since come back, are opened again.
-- Reports about a state the check reads directly (a queue, a job, a site check, a certificate) close as before (5104).

create or replace function app.heal_close_reports(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer; m integer;
begin
  with again as (
    update bug_reports r set status = 'triaged', status_changed_at = p_now, fixed_in = null,
           admin_notes = left(concat_ws(E'\n', nullif(r.admin_notes, ''), format('Opened again on %s: the problem came back after it was closed.', to_char(p_now at time zone 'America/Toronto', 'Mon DD HH24:MI'))), 8000)
     where r.status = 'fixed' and r.fixed_in = 'self-healing' and r.context ->> 'filed_by' = 'self-healing'
       and exists (select 1 from heal_incidents h where h.bug_report_id = r.id and h.last_seen > r.status_changed_at)
    returning r.id)
  select count(*) into m from again;
  with done as (
    update bug_reports r set status = 'fixed', status_changed_at = p_now, fixed_in = 'self-healing',
           admin_notes = left(concat_ws(E'\n', nullif(r.admin_notes, ''), format('Closed by itself on %s: the problem has been gone an hour.', to_char(p_now at time zone 'America/Toronto', 'Mon DD HH24:MI'))), 8000)
     where r.status in ('new', 'triaged') and r.context ->> 'filed_by' = 'self-healing'
       and r.status_changed_at is distinct from p_now and not (r.context ? 'kept_open')
       and exists (select 1 from heal_incidents h where h.bug_report_id = r.id)
       and not exists (select 1 from heal_incidents h where h.bug_report_id = r.id and (h.status in ('open', 'healing', 'escalated') or h.last_seen > p_now - interval '1 hour'))
       and not exists (select 1 from heal_incidents h where h.bug_report_id = r.id and h.healed_by = 'itself' and (h.source = 'site_error' or h.key = 'crawler_app_error'))
    returning r.id)
  select count(*) into n from done;
  if n + m > 0 then perform app.heal_audit('heal_reports_closed', 'bug_reports', 'sweep', jsonb_build_object('closed', n, 'reopened', m)); end if;
  return n;
end $$;

update bug_reports set status = 'triaged', status_changed_at = now(), fixed_in = null,
       context = context || jsonb_build_object('kept_open', true),
       admin_notes = left(concat_ws(E'\n', nullif(admin_notes, ''), 'Opened again (7641): the same error was seen again after self-healing closed it.'), 8000)
 where number in (357, 480, 489) and status = 'fixed' and fixed_in = 'self-healing' and context ->> 'filed_by' = 'self-healing';
