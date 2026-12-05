-- 5651 (REQ-564, REQ-322; owner Dec 4 10:15): "everyone's calendar should be emailed with iCal, but also add everything to the
-- CarmaCars admin Google Calendar."
--
-- Every event that goes out as a calendar invite (calendar_invites: town halls, Admin calls, interview calls, field shifts) is also
-- kept on the company Google Calendar once an Admin has connected it (Admin > Hiring, Connect Google Calendar: the owner's one
-- click). admin_calendar_events is the list of those events, one row a UID, with the state of the copy at Google. A UID with an
-- attendee still going is on the calendar; it is cancelled there only when every attendee's last word is CANCEL. The job
-- (web/src/server/meet/admin-calendar.ts, run by /api/jobs/meet) writes the due rows and reports each. Nothing is invited from
-- Google (sendUpdates none): the people already have our own emailed invite. Nothing happens while Google Calendar is not connected.

set local check_function_bodies = off;

set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

create table if not exists admin_calendar_events (
  uid          text primary key,
  kind         text not null,
  summary      text not null,
  description  text not null default '',
  location     text not null default '',
  starts_at    timestamptz not null,
  ends_at      timestamptz not null,
  rrule        text,
  exdates      timestamptz[] not null default '{}',
  cancelled    boolean not null default false,
  content_hash text not null,
  synced_hash  text,
  state        text not null default 'due' check (state in ('due', 'done', 'failed')),
  attempts     integer not null default 0,
  error        text,
  synced_at    timestamptz,
  updated_at   timestamptz not null default now()
);
create index if not exists admin_calendar_events_due_idx on admin_calendar_events (state) where state <> 'done';
comment on table admin_calendar_events is 'REQ-564 (5651): every calendar invite event as it should be on the company Google Calendar, and the state of its copy there.';
alter table admin_calendar_events enable row level security;
create policy admin_all on admin_calendar_events for select to authenticated using (app.is_admin());
revoke all on admin_calendar_events from public, anon, authenticated;
grant select on admin_calendar_events to authenticated;
create trigger audit_admin_calendar_events after insert or update or delete on admin_calendar_events for each row execute function app.audit_row();
revoke all on admin_calendar_events from public, anon, authenticated;
grant all on admin_calendar_events to service_role;

-- the list, brought up to date from the invites (nothing while Google Calendar is not connected)
create or replace function app.admin_calendar_refresh() returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer;
begin
  if not app.meet_connected() then return 0; end if;
  with per as (
    select distinct on (c.uid, c.attendee_email) c.* from calendar_invites c
     where c.starts_at > now() - interval '2 days' or c.rrule is not null
     order by c.uid, c.attendee_email, c.created_at desc, c.seq desc),
  pick as (
    select distinct on (p.uid) p.uid, p.kind, p.summary, p.description, p.location, p.starts_at, p.ends_at, p.rrule, p.exdates,
           bool_and(p.method = 'CANCEL') over (partition by p.uid) as all_cancelled
      from per p order by p.uid, (p.method = 'CANCEL'), p.created_at desc),
  hashed as (
    select p.*, md5(concat_ws('|', p.all_cancelled, p.summary, p.description, p.location, p.starts_at, p.ends_at, coalesce(p.rrule, ''), p.exdates::text)) as h from pick p)
  insert into admin_calendar_events (uid, kind, summary, description, location, starts_at, ends_at, rrule, exdates, cancelled, content_hash)
  select h.uid, h.kind, h.summary, h.description, h.location, h.starts_at, h.ends_at, h.rrule, h.exdates, h.all_cancelled, h.h from hashed h
   -- a cancel of an event that never reached the calendar needs nothing
   where not h.all_cancelled or exists (select 1 from admin_calendar_events e where e.uid = h.uid)
  on conflict (uid) do update set kind = excluded.kind, summary = excluded.summary, description = excluded.description, location = excluded.location,
    starts_at = excluded.starts_at, ends_at = excluded.ends_at, rrule = excluded.rrule, exdates = excluded.exdates, cancelled = excluded.cancelled,
    content_hash = excluded.content_hash, updated_at = now(),
    state = case when excluded.content_hash is distinct from admin_calendar_events.synced_hash then 'due' else admin_calendar_events.state end;
  -- a failed copy is tried again after 30 minutes, up to 6 times
  update admin_calendar_events set state = 'due' where state = 'failed' and attempts < 6 and synced_at < now() - interval '30 minutes';
  select count(*) into n from admin_calendar_events where state = 'due';
  return n;
end $$;

create or replace function app.admin_calendar_due_count() returns integer
language sql security definer set search_path = public, app, pg_temp as $$ select app.admin_calendar_refresh() $$;

-- the jobs tick: the meet job also runs while an event waits for the company calendar
alter function app.server_jobs_due() rename to server_jobs_due_pre5651;
create function app.server_jobs_due() returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb := app.server_jobs_due_pre5651();
begin
  if coalesce((v ->> 'meet')::boolean, false) then return v; end if;
  return v || jsonb_build_object('meet', app.admin_calendar_due_count() > 0);
end $$;
select pg_temp.copy_grants('app.server_jobs_due()'::regprocedure, 'app.server_jobs_due_pre5651()'::regprocedure);

-- the job's read: the connection and the events due (25 a run), and the result of each
create or replace function public.server_admin_calendar_due() returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_due integer := app.admin_calendar_refresh();
begin
  return jsonb_build_object('connected', app.meet_connected(), 'calendar_id', (select calendar_id from calendar_google_link),
    'refresh_token', case when app.meet_connected() and v_due > 0 then app.calendar_google_token() end,
    'events', case when not app.meet_connected() then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object('uid', e.uid, 'kind', e.kind, 'summary', e.summary, 'description', e.description, 'location', e.location,
               'starts_at', e.starts_at, 'ends_at', e.ends_at, 'rrule', e.rrule, 'exdates', e.exdates, 'cancelled', e.cancelled, 'hash', e.content_hash) order by e.starts_at)
        from (select * from admin_calendar_events where state = 'due' order by starts_at limit 25) e), '[]'::jsonb) end);
end $$;

-- p: uid, hash (of the content that was sent), ok, error
create or replace function public.server_admin_calendar_done(p jsonb) returns void
language sql security definer set search_path = public, app, pg_temp as $$
  update admin_calendar_events set
    state = case when coalesce((p ->> 'ok')::boolean, false) then (case when content_hash = p ->> 'hash' then 'done' else 'due' end) else 'failed' end,
    synced_hash = case when coalesce((p ->> 'ok')::boolean, false) then p ->> 'hash' else synced_hash end,
    attempts = case when coalesce((p ->> 'ok')::boolean, false) then 0 else attempts + 1 end,
    error = left(nullif(p ->> 'error', ''), 300), synced_at = now()
   where uid = p ->> 'uid'
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where (n.nspname = 'app' and p.proname in ('admin_calendar_refresh', 'admin_calendar_due_count', 'server_jobs_due_pre5651'))
               or (n.nspname = 'public' and p.proname in ('server_admin_calendar_due', 'server_admin_calendar_done')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
