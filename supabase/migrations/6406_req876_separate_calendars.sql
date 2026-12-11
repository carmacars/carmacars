-- 6406 (REQ-876, Abbas Dec 8): "calls that you're invited to and tasks you have get added to the car calendar? There should be a
-- separate calendar for your tasks and your shifts and your calls."
-- One private feed link (5050), three calendars: ?cal=shifts (field shifts), ?cal=calls (townhalls, interviews, booked meetings),
-- ?cal=tasks (your field jobs and your to dos with a due time). A link with no ?cal= is the shifts calendar, so the old link no
-- longer carries calls. No applied migration is edited: app.shift_feed_ics stays as the whole feed; app.shift_feed_cal cuts it.
-- SCHEMA_MARKER 6406.
set local check_function_bodies = off;

create function app.shift_feed_cal(p_token text, p_cal text, p_now timestamptz default now()) returns text
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_cal text := coalesce(nullif(lower(btrim(p_cal)), ''), 'shifts');
  v_all text;
  v_lines text[];
  v_out text[] := '{}';
  v_user uuid;
  v_base text := rtrim(coalesce((app.settings()).notify_base_url, 'https://carmacars.ca'), '/');
  v_admin boolean;
  v_in boolean := false;
  v_keep boolean := false;
  v_block text[] := '{}';
  v_name text;
  x text;
  e record;
begin
  if v_cal not in ('shifts', 'calls', 'tasks') then return null; end if;
  v_all := app.shift_feed_ics(p_token, p_now);
  if v_all is null then return null; end if;
  select user_id into v_user from shift_feeds where token = p_token and revoked_at is null;
  v_admin := app.user_is_admin(v_user);
  v_name := case v_cal when 'shifts' then 'My CarmaCars shifts' when 'calls' then 'My CarmaCars calls and meetings' else 'My CarmaCars tasks' end;
  v_lines := string_to_array(rtrim(v_all, E'\r\n'), E'\r\n');
  foreach x in array v_lines loop
    if x = 'BEGIN:VEVENT' then v_in := true; v_block := array[x]; v_keep := false; continue; end if;
    if v_in then
      v_block := v_block || x;
      if x like 'UID:%' then
        v_keep := case v_cal when 'shifts' then x like 'UID:shift-%'
                             when 'calls' then x like 'UID:townhall-%' or x like 'UID:interview-%' or x like 'UID:admin-call-%'
                             else false end;
      end if;
      if x = 'END:VEVENT' then
        if v_keep then v_out := v_out || v_block; end if;
        v_in := false; continue;
      end if;
      continue;
    end if;
    if x = 'END:VCALENDAR' then continue; end if;
    if x like 'X-WR-CALNAME:%' then x := app.ics_fold('X-WR-CALNAME:' || app.ics_esc(v_name)); end if;
    if x like 'PRODID:%' then x := 'PRODID:-//CarmaCars//' || initcap(v_cal) || '//EN'; end if;
    v_out := v_out || x;
  end loop;
  if v_cal = 'calls' then
    for e in
      select m.id, m.starts_at, m.ends_at, m.title, m.mode, m.updated_at
        from meetings m join meeting_people mp on mp.meeting_id = m.id
       where mp.user_id = v_user and m.status = 'booked' and m.ends_at >= p_now - interval '14 days' and m.starts_at <= p_now + interval '60 days'
       order by m.starts_at, m.id
    loop
      v_out := v_out || array['BEGIN:VEVENT', 'UID:meeting-' || e.id || '@carmacars.ca', 'DTSTAMP:' || app.ics_utc(p_now),
        'LAST-MODIFIED:' || app.ics_utc(coalesce(e.updated_at, p_now)),
        'DTSTART;TZID=America/Toronto:' || app.ics_local(e.starts_at), 'DTEND;TZID=America/Toronto:' || app.ics_local(e.ends_at)];
      v_out := v_out || app.ics_fold('SUMMARY:' || app.ics_esc('Call: ' || e.title))
                     || app.ics_fold('URL:' || v_base || case when v_admin then '/admin/meetings/' else '/staff/meetings/' end || e.id)
                     || 'TRANSP:OPAQUE'::text || 'STATUS:CONFIRMED'::text || 'END:VEVENT'::text;
    end loop;
  elsif v_cal = 'tasks' then
    for e in
      select j.id, j.scheduled_at as starts_at, j.scheduled_at + interval '30 minutes' as ends_at, j.updated_at,
             initcap(replace(j.kind, '_', ' ')) as title, 'job' as src, v_base || '/staff/field/jobs' as url
        from field_jobs j
       where j.assigned_to = v_user and j.status not in ('done', 'cancelled')
         and j.scheduled_at between p_now - interval '14 days' and p_now + interval '60 days'
      union all
      select t.id, t.due_at, t.due_at + interval '30 minutes', t.updated_at, t.title, 'todo', v_base || '/staff/tasks'
        from tasks t
       where t.assigned_to = v_user and t.status in ('open', 'in_progress', 'waiting') and t.due_at is not null
         and t.due_at between p_now - interval '14 days' and p_now + interval '60 days'
       order by 2, 1
    loop
      v_out := v_out || array['BEGIN:VEVENT', 'UID:task-' || e.src || '-' || e.id || '@carmacars.ca', 'DTSTAMP:' || app.ics_utc(p_now),
        'LAST-MODIFIED:' || app.ics_utc(coalesce(e.updated_at, p_now)),
        'DTSTART;TZID=America/Toronto:' || app.ics_local(e.starts_at), 'DTEND;TZID=America/Toronto:' || app.ics_local(e.ends_at)];
      v_out := v_out || app.ics_fold('SUMMARY:' || app.ics_esc(case e.src when 'job' then 'Job: ' else 'To do: ' end || e.title))
                     || app.ics_fold('URL:' || e.url) || 'TRANSP:TRANSPARENT'::text || 'STATUS:CONFIRMED'::text || 'END:VEVENT'::text;
    end loop;
  end if;
  v_out := v_out || 'END:VCALENDAR'::text;
  return array_to_string(v_out, E'\r\n') || E'\r\n';
end $$;
revoke all on function app.shift_feed_cal(text, text, timestamptz) from public, anon, authenticated;
grant execute on function app.shift_feed_cal(text, text, timestamptz) to service_role;

create function public.server_shift_feed_cal(p_token text, p_cal text) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$ select app.shift_feed_cal(lower(p_token), p_cal) $$;
revoke all on function public.server_shift_feed_cal(text, text) from public, anon, authenticated;
grant execute on function public.server_shift_feed_cal(text, text) to service_role;
