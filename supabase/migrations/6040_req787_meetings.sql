-- 6040 (REQ-787, Dec 6): meetings that Admins and staff book with each other and with owner leads, and hold on the platform.
-- The owner (Dec 6 03:04 UTC): "You need to implement something where admin and staff can book calls with each other so that
-- we have an platform as calendar and call tool to schedule meetings. And we should also be able to do it with owner leads."
-- and "video calls with screen sharing, as well as regular phone calls. And there should be options. And there should be
-- iCal links emailed to people."
-- What exists and is reused, not rebuilt:
--   the company's own media server (LiveKit on the VPS, 5010): video, microphone, screen sharing and chat in the site;
--   call_rooms and call_participants (who joined, for how long); the guest pattern of the interview call (5010): a link
--   opened in one browser only;
--   calendar_invites and app.ics_build (5000): the .ics REQUEST, its updates (SEQUENCE) and the CANCEL; the staff invite
--   emails staff_calendar_invite and staff_calendar_cancelled and their sweep (5472); outbox_inline_files attaches the .ics;
--   staff alerts (the bell and the phone) with who = assigned; the townhall job (every 15 minutes) runs the reminders.
-- New:
--   1. meeting_hours: each Admin's and staff member's weekly hours for meetings (none set: Monday to Friday, 9 am to 5 pm).
--   2. meetings and meeting_people: a booked or cancelled meeting (video or phone), its people, and an owner lead when one
--      is in it. A booking checks every person's hours and every meeting they already have, and refuses a clash; two
--      bookings at once for the same person wait for each other (an advisory lock per person). Move and cancel.
--   3. meeting_lead_links: an owner lead's own booking page (/meet/<token>): the lead picks a free time of the staff member
--      who sent it, video or phone, and moves, cancels or joins the call from the same page. The token is kept (not only
--      its hash, unlike 5010's single-use interview link) because every later email (update, reminder) carries the page.
--      The lead never sees a staff email address or phone number (REQ-613): the invite's organizer is hello@carmacars.ca.
--   4. Invites: staff through the 5472 sweep (kind meeting); the lead through app.meeting_lead_sweep (kind meeting_lead,
--      emails owner_lead_meeting_booked and owner_lead_meeting_cancelled with the .ics). Reminders: a bell alert to each
--      person an hour before (meeting_soon); the lead an email the day before and an hour before.
--   5. The call: room mt-<meeting id> in the 5010 rooms; staff join from the meeting (door call_join room meeting), the lead
--      as a guest (identity g-<meeting id>).
-- Program settings: meeting_minutes (30), meeting_notice_hours (2), meeting_days_ahead (14).
-- No applied migration is edited: app.door, app.call_join, app.staff_calendar_events and app.job_townhall are wrapped;
-- app.call_event, app.staff_calendar_sweep and app.outbox_inline_files are patched from their live definitions.
-- SCHEMA_MARKER 6040.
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
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6040: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ settings
alter table program_settings
  add column if not exists meeting_minutes integer not null default 30 check (meeting_minutes between 15 and 240),
  add column if not exists meeting_notice_hours integer not null default 2 check (meeting_notice_hours between 0 and 72),
  add column if not exists meeting_days_ahead integer not null default 14 check (meeting_days_ahead between 1 and 60);
comment on column program_settings.meeting_minutes is 'Meetings (6040): the usual length of a meeting in minutes (the booking form and an owner lead''s booking page).';
comment on column program_settings.meeting_notice_hours is 'Meetings (6040): the hours of notice an owner lead''s booking page and the free times keep before a meeting.';
comment on column program_settings.meeting_days_ahead is 'Meetings (6040): how many days ahead the free times are shown.';
select set_config('app.settings_gen', gen_random_uuid()::text, true);

-- ================================================================ 1. the tables
create table if not exists meeting_hours (
  user_id   uuid not null references users (id) on delete cascade,
  weekday   integer not null check (weekday between 1 and 7),
  from_time time not null,
  to_time   time not null check (to_time > from_time),
  primary key (user_id, weekday, from_time)
);
comment on table meeting_hours is 'Meetings (6040): a person''s weekly hours for meetings (ISO weekday 1 Monday to 7 Sunday, Toronto time). None set: Monday to Friday, 9 am to 5 pm.';

create table if not exists meeting_lead_links (
  id         uuid primary key default gen_random_uuid(),
  lead_id    uuid not null references leads (id) on delete cascade,
  host_id    uuid not null references users (id) on delete cascade,
  token      text not null unique check (token ~ '^[0-9a-f]{64}$'),
  created_by uuid references users (id),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create index if not exists meeting_lead_links_lead on meeting_lead_links (lead_id) where revoked_at is null;
create index if not exists meeting_lead_links_host on meeting_lead_links (host_id);
comment on table meeting_lead_links is 'Meetings (6040): an owner lead''s booking page (/meet/<token>), on the calendar of host_id. A new link for the lead revokes the old one.';

create table if not exists meetings (
  id                    uuid primary key default gen_random_uuid(),
  title                 text not null check (length(btrim(title)) between 1 and 120),
  mode                  text not null check (mode in ('video', 'phone')),
  starts_at             timestamptz not null,
  ends_at               timestamptz not null,
  organizer_id          uuid not null references users (id),
  lead_id               uuid references leads (id) on delete set null,
  link_id               uuid references meeting_lead_links (id) on delete set null,
  booked_by             text not null default 'staff' check (booked_by in ('staff', 'lead')),
  note                  text not null default '' check (length(note) <= 1000),
  status                text not null default 'booked' check (status in ('booked', 'cancelled')),
  cancelled_at          timestamptz,
  cancelled_by          uuid references users (id),
  cancel_reason         text check (cancel_reason is null or length(cancel_reason) <= 300),
  guest_nonce           text check (guest_nonce is null or guest_nonce ~ '^[A-Za-z0-9_-]{22,64}$'),
  guest_used_at         timestamptz,
  staff_reminded_at     timestamptz,
  lead_reminded_day_at  timestamptz,
  lead_reminded_soon_at timestamptz,
  timed_at              timestamptz not null default now(),  -- booked or last moved: a time set within the hour gets no reminder
  created_by            uuid references users (id),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  check (ends_at > starts_at and ends_at <= starts_at + interval '4 hours'),
  check ((status = 'cancelled') = (cancelled_at is not null))
);
create index if not exists meetings_organizer on meetings (organizer_id);
create index if not exists meetings_lead on meetings (lead_id) where lead_id is not null;
create index if not exists meetings_link on meetings (link_id) where link_id is not null;
create index if not exists meetings_cancelled_by on meetings (cancelled_by) where cancelled_by is not null;
create index if not exists meetings_booked on meetings (starts_at) where status = 'booked';
drop trigger if exists meetings_updated on meetings;
create trigger meetings_updated before update on meetings for each row execute function app.set_updated_at();
comment on table meetings is 'Meetings (6040): a video call (in the site, screen sharing) or a phone call between Admins and staff, and an owner lead when lead_id is set.';

create table if not exists meeting_people (
  meeting_id uuid not null references meetings (id) on delete cascade,
  user_id    uuid not null references users (id) on delete cascade,
  primary key (meeting_id, user_id)
);
create index if not exists meeting_people_user on meeting_people (user_id);
comment on table meeting_people is 'Meetings (6040): the Admins and staff in a meeting, the organizer included.';

do $$
declare t text;
begin
  foreach t in array array['meeting_hours', 'meeting_lead_links', 'meetings', 'meeting_people'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from public, anon, authenticated', t);
    execute format('grant all on %I to service_role', t);
    execute format('drop policy if exists admin_all on %I', t);
    execute format('create policy admin_all on %I for all to authenticated using (app.is_admin()) with check (app.is_admin())', t);
    -- the booking page's token is a key: it is not copied into the audit log (the meetings themselves are)
    continue when t = 'meeting_lead_links';
    execute format('drop trigger if exists %I on %I', 'audit_' || t, t);
    execute format('create trigger %I after insert or update or delete on %I for each row execute function app.audit_row()', 'audit_' || t, t);
  end loop;
end $$;

-- the call rooms and the invites take meetings
alter table call_rooms add column if not exists meeting_id uuid references meetings (id) on delete set null;
create index if not exists call_rooms_meeting on call_rooms (meeting_id) where meeting_id is not null;
alter table call_rooms drop constraint if exists call_rooms_kind_check;
alter table call_rooms add constraint call_rooms_kind_check check (kind in ('townhall', 'interview', 'staff', 'admin_call', 'meeting'));
alter table calendar_invites add column if not exists meeting_id uuid references meetings (id) on delete cascade;
create index if not exists calendar_invites_meeting on calendar_invites (meeting_id, created_at desc) where meeting_id is not null;
alter table calendar_invites drop constraint if exists calendar_invites_kind_check;
alter table calendar_invites add constraint calendar_invites_kind_check check (kind in ('townhall', 'interview', 'admin_call', 'shift', 'interview_staff', 'meeting', 'meeting_lead'));
alter table calendar_invites drop constraint if exists calendar_invites_check1;
alter table calendar_invites add constraint calendar_invites_check1
  check ((kind in ('townhall', 'admin_call', 'shift', 'interview_staff', 'meeting') and user_id is not null)
      or (kind = 'interview' and application_id is not null) or (kind = 'meeting_lead' and meeting_id is not null));
drop index if exists calendar_invites_user_uid;
create index if not exists calendar_invites_user_uid on calendar_invites (user_id, uid, created_at desc) where kind in ('shift', 'interview_staff', 'meeting');

-- ================================================================ 2. hours, clashes and free times
create function app.meeting_member(p_user uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.user_is_admin(p_user) or app.staff_is_member(p_user)
$$;

create function app.meeting_name(p_user uuid) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(nullif(btrim(u.greeting_name), ''), nullif(btrim(u.full_name), ''), 'A team member') from users u where u.id = p_user
$$;

create function app.meeting_base() returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select rtrim(coalesce((app.settings()).notify_base_url, 'https://carmacars.ca'), '/')
$$;

-- inside the person's weekly hours (Toronto time), start and end on the same day
create function app.meeting_in_hours(p_user uuid, p_from timestamptz, p_to timestamptz) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  with t as (select (p_from at time zone 'America/Toronto') as f, (p_to at time zone 'America/Toronto') as e)
  select t.f::date = t.e::date and case
    when exists (select 1 from meeting_hours h where h.user_id = p_user) then exists (
      select 1 from meeting_hours h where h.user_id = p_user and h.weekday = extract(isodow from t.f)::int
         and t.f::time >= h.from_time and t.e::time <= h.to_time)
    else extract(isodow from t.f)::int between 1 and 5 and t.f::time >= time '09:00' and t.e::time <= time '17:00' end
  from t
$$;

-- the person has another booked meeting at that time
create function app.meeting_busy(p_user uuid, p_from timestamptz, p_to timestamptz, p_except uuid default null) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from meeting_people mp join meetings m on m.id = mp.meeting_id
                  where mp.user_id = p_user and m.status = 'booked' and m.id is distinct from p_except
                    and m.starts_at < p_to and m.ends_at > p_from)
$$;

-- every person free (in their hours, unless an Admin books outside them, and no clash), and the lead in no other meeting
create function app.meeting_check(p_people uuid[], p_from timestamptz, p_to timestamptz, p_except uuid, p_outside_hours boolean, p_lead uuid) returns void
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare u uuid;
begin
  foreach u in array p_people loop
    if app.meeting_busy(u, p_from, p_to, p_except) then
      raise exception '% already has a meeting at that time. Pick another time.', app.meeting_name(u) using errcode = '23P01';
    end if;
    if not p_outside_hours and not app.meeting_in_hours(u, p_from, p_to) then
      raise exception 'That time is outside the meeting hours of %. Pick one of the free times.', app.meeting_name(u) using errcode = '23514';
    end if;
  end loop;
  if p_lead is not null and exists (select 1 from meetings m where m.lead_id = p_lead and m.status = 'booked' and m.id is distinct from p_except
                                       and m.starts_at < p_to and m.ends_at > p_from) then
    raise exception 'This owner already has a meeting at that time' using errcode = '23P01';
  end if;
end $$;

-- the free start times (every 15 minutes) when all of them are free for p_minutes
create function app.meeting_slots(p_people uuid[], p_minutes integer, p_except uuid default null, p_now timestamptz default now()) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with s as (select (app.settings()).meeting_notice_hours as notice, (app.settings()).meeting_days_ahead as days),
  c as (select g as st from s, generate_series(date_trunc('hour', p_now) + interval '1 hour', p_now + make_interval(days => s.days), interval '15 minutes') g
         where g >= p_now + make_interval(hours => s.notice))
  select coalesce(jsonb_agg(to_jsonb(c.st) order by c.st), '[]'::jsonb) from c
   where not exists (select 1 from unnest(p_people) u
                      where not app.meeting_in_hours(u, c.st, c.st + make_interval(mins => p_minutes))
                         or app.meeting_busy(u, c.st, c.st + make_interval(mins => p_minutes), p_except))
$$;

-- ================================================================ 3. a meeting as the pages read it
create function app.meeting_view(m meetings, p_by uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('id', m.id, 'title', m.title, 'mode', m.mode, 'starts_at', m.starts_at, 'ends_at', m.ends_at, 'status', m.status,
    'minutes', (extract(epoch from m.ends_at - m.starts_at) / 60)::int, 'note', m.note, 'booked_by', m.booked_by,
    'cancel_reason', m.cancel_reason, 'cancelled_at', m.cancelled_at,
    'organizer', jsonb_build_object('user_id', m.organizer_id, 'name', app.meeting_name(m.organizer_id)),
    'people', coalesce((select jsonb_agg(jsonb_build_object('user_id', mp.user_id, 'name', app.meeting_name(mp.user_id)) order by app.meeting_name(mp.user_id))
                          from meeting_people mp where mp.meeting_id = m.id), '[]'::jsonb),
    'lead', case when m.lead_id is not null then (select jsonb_build_object('id', l.id, 'name', coalesce(nullif(btrim(l.name), ''), 'Owner lead')) from leads l where l.id = m.lead_id) end,
    'mine', exists (select 1 from meeting_people mp where mp.meeting_id = m.id and mp.user_id = p_by),
    'can_change', m.status = 'booked' and m.ends_at > now() and (app.user_is_admin(p_by) or exists (select 1 from meeting_people mp where mp.meeting_id = m.id and mp.user_id = p_by)),
    'join_open', m.status = 'booked' and now() >= m.starts_at - interval '15 minutes' and now() <= m.ends_at + interval '60 minutes')
$$;

-- the lead's first name, for emails and the page
create function app.meeting_first(p_name text) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select coalesce(nullif(initcap(split_part(btrim(coalesce(p_name, '')), ' ', 1)), ''), 'there')
$$;

-- ================================================================ 4. booking, moving, cancelling (staff)
-- the lead's active link (made when missing): the page every lead email carries
create function app.meeting_lead_link_for(p_lead uuid, p_host uuid, p_by uuid, p_new boolean) returns meeting_lead_links
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare k meeting_lead_links;
begin
  if not p_new then
    select * into k from meeting_lead_links where lead_id = p_lead and revoked_at is null order by created_at desc limit 1;
    if k.id is not null then return k; end if;
  end if;
  update meeting_lead_links set revoked_at = now() where lead_id = p_lead and revoked_at is null;
  insert into meeting_lead_links (lead_id, host_id, token, created_by)
  values (p_lead, p_host, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), p_by)
  returning * into k;
  -- the lead's booked meetings now go by the new page (their next emails carry it)
  update meetings set link_id = k.id where lead_id = p_lead and status = 'booked' and ends_at > now();
  return k;
end $$;

-- the lead's page as it is now (a newer link replaces the one a meeting was booked with)
create function app.meeting_lead_page(p_lead uuid) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.meeting_base() || coalesce('/meet/' || (select k.token from meeting_lead_links k where k.lead_id = p_lead and k.revoked_at is null order by k.created_at desc limit 1), '/list-your-car')
$$;

-- the owner steps card of the lead shows the meeting (REQ-692)
create function app.meeting_lead_step(m meetings) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if m.lead_id is null then return; end if;
  update leads set payload = coalesce(payload, '{}'::jsonb) || jsonb_build_object('owner_steps', coalesce(payload -> 'owner_steps', '{}'::jsonb)
           || jsonb_build_object('meeting', case when m.status = 'booked'
                then jsonb_build_object('at', m.starts_at, 'entered_at', now(), 'meeting_id', m.id, 'mode', m.mode)
                else jsonb_build_object('cancelled_at', m.cancelled_at, 'meeting_id', m.id) end)),
         updated_at = now()
   where id = m.lead_id;
end $$;

-- a bell and phone alert to each person in it but the one who acted
create function app.meeting_tell(m meetings, p_by uuid, p_title text, p_body text, p_disc text) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare u uuid;
begin
  for u in select mp.user_id from meeting_people mp where mp.meeting_id = m.id and mp.user_id is distinct from p_by loop
    perform app.staff_alert('meeting_booked', 'meeting', m.id, p_disc || ':' || u, p_title, p_body,
      jsonb_build_object('assigned_to', u, 'path_admin', '/admin/meetings', 'path_staff', '/staff/meetings'));
  end loop;
end $$;

create function app.meeting_when(p_from timestamptz, p_to timestamptz) returns text
language sql stable set search_path = public, app, pg_temp as $$
  select to_char(p_from at time zone 'America/Toronto', 'FMDay, FMMonth FMDD, FMHH12:MI am') || ' to '
      || to_char(p_to at time zone 'America/Toronto', 'FMHH12:MI am') || ' Toronto time'
$$;

-- p: {title, mode, starts_at, minutes?, people: [user ids], lead?, note?, outside_hours?}
create function app.meeting_book(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s program_settings := app.settings();
  v_admin boolean := app.user_is_admin(p_by);
  v_mode text := coalesce(p ->> 'mode', 'video');
  v_from timestamptz;
  v_min integer;
  v_people uuid[];
  v_title text := nullif(btrim(coalesce(p ->> 'title', '')), '');
  v_note text := btrim(coalesce(p ->> 'note', ''));
  v_out boolean := coalesce((p ->> 'outside_hours')::boolean, false);
  l leads;
  k meeting_lead_links;
  m meetings;
  u uuid;
begin
  if not app.meeting_member(p_by) then raise exception 'Meetings are for Admins and staff' using errcode = '42501'; end if;
  if v_mode not in ('video', 'phone') then raise exception 'Choose a video call or a phone call' using errcode = '22023'; end if;
  begin
    -- a time typed by hand (Admin, outside hours) is Toronto time, whatever the browser's zone
    v_from := case when nullif(p ->> 'starts_local', '') is not null then (p ->> 'starts_local')::timestamp at time zone 'America/Toronto'
                   else (p ->> 'starts_at')::timestamptz end;
    v_min := coalesce(nullif(p ->> 'minutes', '')::int, s.meeting_minutes);
  exception when others then raise exception 'Choose the day and time' using errcode = '22023';
  end;
  if v_from is null then raise exception 'Choose the day and time' using errcode = '22023'; end if;
  if v_min not between 15 and 240 then raise exception 'A meeting is 15 minutes to 4 hours' using errcode = '22023'; end if;
  if v_from < now() then raise exception 'That time has passed' using errcode = '22023'; end if;
  if v_out and not v_admin then raise exception 'Only an Admin books outside someone''s meeting hours' using errcode = '42501'; end if;
  if length(v_note) > 1000 then raise exception 'The note is up to 1,000 characters' using errcode = '22023'; end if;
  select array_agg(distinct x order by x) into v_people
    from (select p_by as x union select e::uuid from jsonb_array_elements_text(coalesce(p -> 'people', '[]'::jsonb)) e) q;
  if cardinality(v_people) > 10 then raise exception 'A meeting has up to 10 people' using errcode = '22023'; end if;
  foreach u in array v_people loop
    if not app.meeting_member(u) then raise exception 'Only Admins and active staff can be in a meeting' using errcode = '22023'; end if;
  end loop;
  if nullif(p ->> 'lead', '') is not null then
    l := app.sl_lead_for(p_by, (p ->> 'lead')::uuid, true);
    if app.sl_type(l) <> 'owner' then raise exception 'Meetings are with owner leads' using errcode = '22023'; end if;
    if nullif(btrim(coalesce(l.email, '')), '') is null then
      raise exception 'This lead has no email address for the invite. Add it to the lead first.' using errcode = '22023';
    end if;
    if v_mode = 'phone' and app.phone_e164(l.phone) is null then
      raise exception 'This lead has no phone number: choose a video call' using errcode = '22023';
    end if;
    v_title := coalesce(v_title, 'Call with ' || coalesce(nullif(btrim(l.name), ''), 'an owner'));
  elsif cardinality(v_people) < 2 then
    raise exception 'Add at least one person to meet' using errcode = '22023';
  end if;
  if v_title is null then raise exception 'Give the meeting a title' using errcode = '22023'; end if;
  -- two bookings for the same person at once: one waits for the other
  foreach u in array v_people loop perform pg_advisory_xact_lock(hashtext('meeting:' || u)); end loop;
  perform app.meeting_check(v_people, v_from, v_from + make_interval(mins => v_min), null, v_out, l.id);
  if l.id is not null then k := app.meeting_lead_link_for(l.id, p_by, p_by, false); end if;
  insert into meetings (title, mode, starts_at, ends_at, organizer_id, lead_id, link_id, booked_by, note, created_by)
  values (left(v_title, 120), v_mode, v_from, v_from + make_interval(mins => v_min), p_by, l.id, k.id, 'staff', v_note, p_by)
  returning * into m;
  insert into meeting_people (meeting_id, user_id) select m.id, x from unnest(v_people) x;
  perform app.meeting_lead_step(m);
  perform app.meeting_tell(m, p_by, left(app.meeting_name(p_by) || ' booked a meeting with you: ' || m.title, 140),
    app.meeting_when(m.starts_at, m.ends_at) || case when m.mode = 'video' then ', video call in the site.' else ', phone call.' end, 'booked:' || m.id);
  return app.meeting_view(m, p_by);
end $$;

create function app.meeting_may_change(p_by uuid, p_id uuid) returns meetings
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare m meetings;
begin
  select * into m from meetings where id = p_id for update;
  if m.id is null or not (app.user_is_admin(p_by) or exists (select 1 from meeting_people mp where mp.meeting_id = m.id and mp.user_id = p_by)) then
    raise exception 'Meeting not found' using errcode = 'P0002';
  end if;
  if m.status <> 'booked' then raise exception 'This meeting is cancelled' using errcode = '23514'; end if;
  if m.ends_at <= now() then raise exception 'This meeting is over' using errcode = '23514'; end if;
  return m;
end $$;

-- p: {id, starts_at, minutes?, outside_hours?}
create function app.meeting_move(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  m meetings := app.meeting_may_change(p_by, (p ->> 'id')::uuid);
  v_from timestamptz;
  v_min integer;
  v_people uuid[];
  v_out boolean := coalesce((p ->> 'outside_hours')::boolean, false);
  u uuid;
begin
  begin
    v_from := (p ->> 'starts_at')::timestamptz;
    v_min := coalesce(nullif(p ->> 'minutes', '')::int, (extract(epoch from m.ends_at - m.starts_at) / 60)::int);
  exception when others then raise exception 'Choose the new day and time' using errcode = '22023';
  end;
  if v_from is null then raise exception 'Choose the new day and time' using errcode = '22023'; end if;
  if v_min not between 15 and 240 then raise exception 'A meeting is 15 minutes to 4 hours' using errcode = '22023'; end if;
  if v_from < now() then raise exception 'That time has passed' using errcode = '22023'; end if;
  if v_out and not app.user_is_admin(p_by) then raise exception 'Only an Admin books outside someone''s meeting hours' using errcode = '42501'; end if;
  select array_agg(mp.user_id order by mp.user_id) into v_people from meeting_people mp where mp.meeting_id = m.id;
  foreach u in array v_people loop perform pg_advisory_xact_lock(hashtext('meeting:' || u)); end loop;
  perform app.meeting_check(v_people, v_from, v_from + make_interval(mins => v_min), m.id, v_out, m.lead_id);
  update meetings set starts_at = v_from, ends_at = v_from + make_interval(mins => v_min), timed_at = now(),
         staff_reminded_at = null, lead_reminded_day_at = null, lead_reminded_soon_at = null
   where id = m.id returning * into m;
  perform app.meeting_lead_step(m);
  perform app.meeting_tell(m, p_by, left('Meeting moved: ' || m.title, 140), 'Now ' || app.meeting_when(m.starts_at, m.ends_at) || '. Moved by ' || app.meeting_name(p_by) || '.',
    'moved:' || m.id || ':' || extract(epoch from m.starts_at)::bigint);
  return app.meeting_view(m, p_by);
end $$;

-- p: {id, reason?}
create function app.meeting_cancel(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  m meetings := app.meeting_may_change(p_by, (p ->> 'id')::uuid);
  v_reason text := nullif(left(btrim(coalesce(p ->> 'reason', '')), 300), '');
begin
  update meetings set status = 'cancelled', cancelled_at = now(), cancelled_by = p_by, cancel_reason = v_reason where id = m.id returning * into m;
  perform app.meeting_lead_step(m);
  perform app.meeting_tell(m, p_by, left('Meeting cancelled: ' || m.title, 140),
    app.meeting_when(m.starts_at, m.ends_at) || '. Cancelled by ' || app.meeting_name(p_by) || coalesce(': ' || v_reason, '.'), 'cancelled:' || m.id);
  return app.meeting_view(m, p_by);
end $$;

-- p: {hours: [{weekday, from: 'HH:MI', to: 'HH:MI'}]}; an empty list goes back to Monday to Friday, 9 am to 5 pm
create function app.meeting_hours_set(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  e jsonb;
  v_d integer;
  v_f time;
  v_t time;
begin
  if not app.meeting_member(p_by) then raise exception 'Meetings are for Admins and staff' using errcode = '42501'; end if;
  if jsonb_typeof(coalesce(p -> 'hours', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p -> 'hours', '[]'::jsonb)) > 21 then
    raise exception 'Up to three blocks of hours a day' using errcode = '22023';
  end if;
  delete from meeting_hours where user_id = p_by;
  for e in select x from jsonb_array_elements(coalesce(p -> 'hours', '[]'::jsonb)) x loop
    begin
      v_d := (e ->> 'weekday')::int; v_f := (e ->> 'from')::time; v_t := (e ->> 'to')::time;
    exception when others then raise exception 'Enter each day''s hours as a start and an end time' using errcode = '22023';
    end;
    if v_d is null or v_d not between 1 and 7 or v_f is null or v_t is null then raise exception 'Enter each day''s hours as a start and an end time' using errcode = '22023'; end if;
    if v_t <= v_f then raise exception 'Each end time is after its start time' using errcode = '22023'; end if;
    if exists (select 1 from meeting_hours h where h.user_id = p_by and h.weekday = v_d and h.from_time < v_t and h.to_time > v_f) then
      raise exception 'Two blocks of hours on the same day overlap' using errcode = '22023';
    end if;
    insert into meeting_hours (user_id, weekday, from_time, to_time) values (p_by, v_d, v_f, v_t);
  end loop;
  return jsonb_build_object('hours', app.meeting_hours_of(p_by));
end $$;

create function app.meeting_hours_of(p_user uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('weekday', h.weekday, 'from', to_char(h.from_time, 'HH24:MI'), 'to', to_char(h.to_time, 'HH24:MI')) order by h.weekday, h.from_time), '[]'::jsonb)
    from meeting_hours h where h.user_id = p_user
$$;

-- the page: {scope: mine | all (Admins)}
create function app.meetings_read(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  s program_settings := app.settings();
  v_all boolean := coalesce(p ->> 'scope', 'mine') = 'all' and app.user_is_admin(p_by);
begin
  if not app.meeting_member(p_by) then raise exception 'Meetings are for Admins and staff' using errcode = '42501'; end if;
  return jsonb_build_object(
    'me', p_by, 'admin', app.user_is_admin(p_by), 'scope', case when v_all then 'all' else 'mine' end,
    'upcoming', coalesce((select jsonb_agg(x.v order by x.st) from (
                           select app.meeting_view(m, p_by) as v, m.starts_at as st from meetings m
                            where m.ends_at > now() - interval '60 minutes' and (m.status = 'booked' or m.cancelled_at > now() - interval '2 days')
                              and (v_all or exists (select 1 from meeting_people mp where mp.meeting_id = m.id and mp.user_id = p_by))
                            order by m.starts_at limit 200) x), '[]'::jsonb),
    'past', coalesce((select jsonb_agg(x.v order by x.st desc) from (
                       select app.meeting_view(m, p_by) as v, m.starts_at as st from meetings m
                        where m.ends_at <= now() - interval '60 minutes' and m.starts_at > now() - interval '30 days' and m.status = 'booked'
                          and (v_all or exists (select 1 from meeting_people mp where mp.meeting_id = m.id and mp.user_id = p_by))
                        order by m.starts_at desc limit 50) x), '[]'::jsonb),
    'people', coalesce((select jsonb_agg(jsonb_build_object('user_id', u.id, 'name', app.meeting_name(u.id), 'admin', app.user_is_admin(u.id)) order by app.meeting_name(u.id))
                          from users u where u.status = 'active' and u.id <> p_by and app.meeting_member(u.id) and not app.staff_is_test(u.id)), '[]'::jsonb),
    'hours', app.meeting_hours_of(p_by),
    'minutes', s.meeting_minutes, 'days_ahead', s.meeting_days_ahead, 'in_site', app.calls_in_site());
end $$;

-- p: {id}: one meeting, for an Admin or a person in it
create function app.meeting_get(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare m meetings;
begin
  if not app.meeting_member(p_by) then raise exception 'Meetings are for Admins and staff' using errcode = '42501'; end if;
  select * into m from meetings where id = nullif(p ->> 'id', '')::uuid;
  if m.id is null or not (app.user_is_admin(p_by) or exists (select 1 from meeting_people mp where mp.meeting_id = m.id and mp.user_id = p_by)) then
    raise exception 'Meeting not found' using errcode = 'P0002';
  end if;
  return app.meeting_view(m, p_by) || jsonb_build_object('in_site', app.calls_in_site());
end $$;

-- p: {people: [ids], minutes?, except?}: the times all of them (and the person asking) are free
create function app.meeting_slots_read(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_people uuid[];
  v_min integer := coalesce(nullif(p ->> 'minutes', '')::int, (app.settings()).meeting_minutes);
begin
  if not app.meeting_member(p_by) then raise exception 'Meetings are for Admins and staff' using errcode = '42501'; end if;
  if v_min not between 15 and 240 then raise exception 'A meeting is 15 minutes to 4 hours' using errcode = '22023'; end if;
  select array_agg(distinct x) into v_people
    from (select p_by as x union select e::uuid from jsonb_array_elements_text(coalesce(p -> 'people', '[]'::jsonb)) e) q;
  if cardinality(v_people) > 10 then raise exception 'A meeting has up to 10 people' using errcode = '22023'; end if;
  return jsonb_build_object('slots', app.meeting_slots(v_people, v_min, nullif(p ->> 'except', '')::uuid), 'minutes', v_min);
end $$;

-- p: {lead}: a new booking page for the lead on this person's calendar, emailed to the lead; the address comes back to copy
create function app.meeting_lead_link_send(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  l leads;
  k meeting_lead_links;
  c notification_catalogue;
  v_url text;
begin
  if not app.meeting_member(p_by) then raise exception 'Meetings are for Admins and staff' using errcode = '42501'; end if;
  l := app.sl_lead_for(p_by, (p ->> 'lead')::uuid, false);
  if app.sl_type(l) <> 'owner' then raise exception 'The booking page is for owner leads' using errcode = '22023'; end if;
  if nullif(btrim(coalesce(l.email, '')), '') is null then raise exception 'This lead has no email address. Add it to the lead first.' using errcode = '22023'; end if;
  if l.status in ('converted', 'closed', 'spam') then raise exception 'This lead is closed' using errcode = '23514'; end if;
  k := app.meeting_lead_link_for(l.id, p_by, p_by, true);
  v_url := app.meeting_base() || '/meet/' || k.token;
  select * into c from notification_catalogue where code = 'owner_lead_meeting_link';
  if not app.email_is_test(l.email) then
    insert into notification_outbox (code, category, priority, audience, to_address, to_name, entity, entity_id, payload, dedupe_key, status, send_after)
    values ('owner_lead_meeting_link', 'transactional', coalesce(c.priority, 2), 'owner', lower(btrim(l.email)), l.name, 'lead', l.id,
            jsonb_build_object('first_name', app.meeting_first(l.name), 'host_first', app.meeting_first(app.meeting_name(p_by)), 'booking_url', v_url),
            'meeting-link:' || k.id, 'queued', now());
  end if;
  update leads set payload = coalesce(payload, '{}'::jsonb) || jsonb_build_object('owner_steps', coalesce(payload -> 'owner_steps', '{}'::jsonb)
           || jsonb_build_object('meeting', coalesce(payload #> array['owner_steps', 'meeting'], '{}'::jsonb) || jsonb_build_object('link_sent_at', now(), 'link_by', p_by))),
         updated_at = now() where id = l.id;
  return jsonb_build_object('lead', l.id, 'url', v_url, 'emailed', not app.email_is_test(l.email));
end $$;

-- ================================================================ 5. the owner lead's booking page (the server, service role)
create function app.meeting_link_get(p_token text) returns meeting_lead_links
language sql stable security definer set search_path = public, app, pg_temp as $$
  select * from meeting_lead_links where token = case when coalesce(p_token, '') ~ '^[0-9a-f]{64}$' then p_token end
$$;

-- the link's current meeting: booked, not over (p_grace: or over less than 30 minutes ago, for the page and the join)
create function app.meeting_of_link(k meeting_lead_links, p_grace boolean default false) returns meetings
language sql stable security definer set search_path = public, app, pg_temp as $$
  select * from meetings m where m.lead_id = k.lead_id and m.status = 'booked'
     and m.ends_at > now() - case when p_grace then interval '30 minutes' else interval '0' end
   order by m.starts_at limit 1
$$;

-- the people a lead's page books against: the meeting's own people, or the page's host for a new one
create function app.meeting_page_people(k meeting_lead_links, m meetings) returns uuid[]
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when m.id is null then array[k.host_id] else (select array_agg(mp.user_id order by mp.user_id) from meeting_people mp where mp.meeting_id = m.id) end
$$;

create function public.server_meeting_link_peek(p_token text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  k meeting_lead_links := app.meeting_link_get(p_token);
  l leads;
  m meetings;
  v_min integer := (app.settings()).meeting_minutes;
begin
  if k.id is null then return jsonb_build_object('state', 'not_found'); end if;
  if k.revoked_at is not null then return jsonb_build_object('state', 'replaced'); end if;
  -- the free times cost a few hundred small reads: a leaked page cannot be used to load the database
  if not app.rate_limit('meeting-peek:' || k.id, 120, interval '1 hour') then return jsonb_build_object('state', 'busy'); end if;
  select * into l from leads where id = k.lead_id;
  if l.status in ('converted', 'closed', 'spam') then return jsonb_build_object('state', 'closed'); end if;
  if not app.meeting_member(k.host_id) then return jsonb_build_object('state', 'closed'); end if;
  m := app.meeting_of_link(k, true);
  return jsonb_build_object('state', 'open', 'first_name', app.meeting_first(l.name),
    'host_first', app.meeting_first(app.meeting_name(coalesce(m.organizer_id, k.host_id))),
    'minutes', v_min, 'has_phone', app.phone_e164(l.phone) is not null,
    'slots', app.meeting_slots(app.meeting_page_people(k, m), case when m.id is not null then (extract(epoch from m.ends_at - m.starts_at) / 60)::int else v_min end, m.id),
    'meeting', case when m.id is not null then jsonb_build_object('id', m.id, 'mode', m.mode, 'starts_at', m.starts_at, 'ends_at', m.ends_at,
      'join_open', m.mode = 'video' and now() >= m.starts_at - interval '15 minutes' and now() <= m.ends_at + interval '30 minutes',
      'opens_at', m.starts_at - interval '15 minutes') end);
end $$;

-- p: {starts_at, mode, phone?}: book, or move the booked one (and change its mode)
create function public.server_meeting_link_book(p_token text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  k meeting_lead_links := app.meeting_link_get(p_token);
  l leads;
  m meetings;
  v_from timestamptz;
  v_min integer := (app.settings()).meeting_minutes;
  v_mode text := coalesce(p ->> 'mode', 'video');
  v_phone text := app.phone_e164(nullif(btrim(coalesce(p ->> 'phone', '')), ''));
  v_free jsonb;
  v_people uuid[];
  u uuid;
begin
  if k.id is null or k.revoked_at is not null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if not app.rate_limit('meeting-link:' || k.id, 20, interval '1 hour') then return jsonb_build_object('ok', false, 'error', 'too_many'); end if;
  select * into l from leads where id = k.lead_id for update;
  if l.status in ('converted', 'closed', 'spam') or not app.meeting_member(k.host_id) then return jsonb_build_object('ok', false, 'error', 'closed'); end if;
  if v_mode not in ('video', 'phone') then return jsonb_build_object('ok', false, 'error', 'mode'); end if;
  begin v_from := (p ->> 'starts_at')::timestamptz; exception when others then return jsonb_build_object('ok', false, 'error', 'time'); end;
  if v_from is null then return jsonb_build_object('ok', false, 'error', 'time'); end if;
  if v_mode = 'phone' and app.phone_e164(l.phone) is null then
    if v_phone is null or v_phone !~ '^\+1[0-9]{10}$' then return jsonb_build_object('ok', false, 'error', 'phone'); end if;
    update leads set phone = v_phone, updated_at = now() where id = l.id returning * into l;
  end if;
  m := app.meeting_of_link(k);
  if m.id is not null then
    select * into m from meetings where id = m.id and status = 'booked' for update;
    v_min := (extract(epoch from m.ends_at - m.starts_at) / 60)::int;
  end if;
  v_people := app.meeting_page_people(k, m);
  foreach u in array v_people loop perform pg_advisory_xact_lock(hashtext('meeting:' || u)); end loop;
  -- only a free time of the page (in the hours of everyone in it, with the notice, no clash)
  v_free := app.meeting_slots(v_people, v_min, m.id);
  if not v_free @> jsonb_build_array(to_jsonb(v_from)) then return jsonb_build_object('ok', false, 'error', 'taken'); end if;
  if m.id is null then
    insert into meetings (title, mode, starts_at, ends_at, organizer_id, lead_id, link_id, booked_by)
    values (left('Call with ' || coalesce(nullif(btrim(l.name), ''), 'an owner'), 120), v_mode, v_from, v_from + make_interval(mins => v_min), k.host_id, l.id, k.id, 'lead')
    returning * into m;
    insert into meeting_people (meeting_id, user_id) values (m.id, k.host_id);
    perform app.meeting_tell(m, null, left(app.meeting_first(l.name) || ' booked a call with you', 140),
      app.meeting_when(m.starts_at, m.ends_at) || case when m.mode = 'video' then ', video call in the site.' else ', phone call: you call them from the lead.' end, 'booked:' || m.id);
  else
    update meetings set starts_at = v_from, ends_at = v_from + make_interval(mins => v_min), timed_at = now(), mode = v_mode, link_id = k.id,
           staff_reminded_at = null, lead_reminded_day_at = null, lead_reminded_soon_at = null
     where id = m.id and status = 'booked' returning * into m;
    perform app.meeting_tell(m, null, left(app.meeting_first(l.name) || ' moved your call', 140),
      'Now ' || app.meeting_when(m.starts_at, m.ends_at) || case when m.mode = 'video' then ', video call in the site.' else ', phone call: you call them from the lead.' end,
      'moved:' || m.id || ':' || extract(epoch from m.starts_at)::bigint);
  end if;
  perform app.meeting_lead_step(m);
  return jsonb_build_object('ok', true, 'meeting', m.id, 'starts_at', m.starts_at, 'ends_at', m.ends_at, 'mode', m.mode);
end $$;

create function public.server_meeting_link_cancel(p_token text, p_reason text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  k meeting_lead_links := app.meeting_link_get(p_token);
  m meetings;
  v_reason text := nullif(left(btrim(coalesce(p_reason, '')), 300), '');
begin
  if k.id is null or k.revoked_at is not null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if not app.rate_limit('meeting-link:' || k.id, 20, interval '1 hour') then return jsonb_build_object('ok', false, 'error', 'too_many'); end if;
  perform 1 from leads where id = k.lead_id for update;
  m := app.meeting_of_link(k);
  if m.id is null then return jsonb_build_object('ok', false, 'error', 'none'); end if;
  update meetings set status = 'cancelled', cancelled_at = now(), cancel_reason = coalesce(v_reason, 'Cancelled by the owner')
   where id = m.id and status = 'booked' returning * into m;
  if m.id is null then return jsonb_build_object('ok', false, 'error', 'none'); end if;
  perform app.meeting_lead_step(m);
  perform app.meeting_tell(m, null, left(app.meeting_first((select name from leads where id = m.lead_id)) || ' cancelled your call', 140),
    app.meeting_when(m.starts_at, m.ends_at) || coalesce(': ' || v_reason, '.'), 'cancelled:' || m.id);
  return jsonb_build_object('ok', true);
end $$;

-- Join: the first browser binds the meeting's guest session (p_nonce, in its signed cookie); another browser is refused
create function public.server_meeting_guest_open(p_token text, p_nonce text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  k meeting_lead_links := app.meeting_link_get(p_token);
  m meetings;
begin
  if coalesce(p_nonce, '') !~ '^[A-Za-z0-9_-]{22,64}$' then return jsonb_build_object('ok', false, 'error', 'bad_session'); end if;
  if k.id is null or k.revoked_at is not null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  m := app.meeting_of_link(k, true);
  if m.id is null or m.mode <> 'video' then return jsonb_build_object('ok', false, 'error', 'not_booked'); end if;
  select * into m from meetings where id = m.id for update;
  if now() < m.starts_at - interval '15 minutes' then return jsonb_build_object('ok', false, 'error', 'early'); end if;
  if now() > m.ends_at + interval '30 minutes' then return jsonb_build_object('ok', false, 'error', 'over'); end if;
  if m.guest_used_at is not null and m.guest_nonce is distinct from p_nonce then return jsonb_build_object('ok', false, 'error', 'used'); end if;
  if m.guest_used_at is null then update meetings set guest_used_at = now(), guest_nonce = p_nonce where id = m.id; end if;
  return jsonb_build_object('ok', true, 'meeting', m.id, 'closes_at', m.ends_at + interval '30 minutes');
end $$;

create function app.call_meeting_room(m meetings) returns call_rooms
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r call_rooms;
begin
  insert into call_rooms (kind, name, title, meeting_at, meeting_id)
  values ('meeting', 'mt-' || m.id, left(m.title, 200), m.starts_at, m.id)
  on conflict (name) do update set title = excluded.title, meeting_at = excluded.meeting_at
  returning * into r;
  return r;
end $$;

create function public.server_meeting_guest_session(p_meeting uuid, p_nonce text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  m meetings;
  r call_rooms;
begin
  select * into m from meetings where id = p_meeting;
  if m.id is null or m.guest_used_at is null or m.guest_nonce is distinct from p_nonce then return jsonb_build_object('ok', false, 'error', 'used'); end if;
  if m.status <> 'booked' or m.mode <> 'video' then return jsonb_build_object('ok', false, 'error', 'not_booked'); end if;
  if now() < m.starts_at - interval '15 minutes' or now() > m.ends_at + interval '30 minutes' then return jsonb_build_object('ok', false, 'error', 'over'); end if;
  r := app.call_meeting_room(m);
  return jsonb_build_object('ok', true, 'room', r.name, 'identity', 'g-' || m.id, 'name', coalesce(nullif(btrim((select l.name from leads l where l.id = m.lead_id)), ''), 'Guest'),
    'role', 'guest', 'title', 'Your call with CarmaCars', 'starts_at', m.starts_at, 'ends_at', m.ends_at);
end $$;

-- ================================================================ 6. the call: staff join, the guest is counted
alter function app.call_join(uuid, jsonb) rename to call_join_pre6040;
create function app.call_join(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  m meetings;
  r call_rooms;
  v_admin boolean := app.user_is_admin(p_by);
begin
  if coalesce(p ->> 'room', '') <> 'meeting' then return app.call_join_pre6040(p_by, p); end if;
  select * into m from meetings where id = nullif(p ->> 'meeting_id', '')::uuid;
  if m.id is null or not (v_admin or exists (select 1 from meeting_people mp where mp.meeting_id = m.id and mp.user_id = p_by)) then
    raise exception 'Meeting not found' using errcode = 'P0002';
  end if;
  if m.status <> 'booked' then raise exception 'This meeting is cancelled' using errcode = '23514'; end if;
  if now() < m.starts_at - interval '15 minutes' then raise exception 'The call opens 15 minutes before the meeting' using errcode = '23514'; end if;
  if now() > m.ends_at + interval '60 minutes' then raise exception 'This meeting is over' using errcode = '23514'; end if;
  r := app.call_meeting_room(m);
  return jsonb_build_object('in_site', app.calls_in_site(), 'room', r.name, 'kind', r.kind, 'title', r.title, 'meeting_at', r.meeting_at,
    'identity', 'u-' || p_by, 'name', app.meeting_name(p_by), 'role', case when v_admin or m.organizer_id = p_by then 'host' else 'member' end,
    'minutes', (extract(epoch from m.ends_at - m.starts_at) / 60)::int, 'fallback_url', null);
end $$;
select pg_temp.copy_grants('app.call_join(uuid, jsonb)'::regprocedure, 'app.call_join_pre6040(uuid, jsonb)'::regprocedure);

-- a guest in a meeting room is the meeting's lead (identity g-<meeting id>), not a job applicant
select pg_temp.patch_fn('app.call_event(jsonb)'::regprocedure,
  $o$    v_app := substr(v_id, 3)::uuid;
    if r.application_id is distinct from v_app then return jsonb_build_object('ok', false, 'error', 'not_this_room'); end if;
    select full_name into v_name from job_applications where id = v_app;$o$,
  $n$    v_app := substr(v_id, 3)::uuid;
    if r.kind = 'meeting' then
      -- 6040: the lead of the meeting
      if r.meeting_id is distinct from v_app then return jsonb_build_object('ok', false, 'error', 'not_this_room'); end if;
      select coalesce(nullif(btrim(l.name), ''), 'Guest') into v_name from meetings m left join leads l on l.id = m.lead_id where m.id = v_app;
      v_app := null;
    else
    if r.application_id is distinct from v_app then return jsonb_build_object('ok', false, 'error', 'not_this_room'); end if;
    select full_name into v_name from job_applications where id = v_app;
    end if;$n$);
select pg_temp.patch_fn('app.call_event(jsonb)'::regprocedure,
  $o$    v_role := case when r.kind = 'interview' then 'host' when app.user_is_admin(v_user) then 'presenter' else 'member' end;$o$,
  $n$    v_role := case when r.kind = 'interview' then 'host'
                   when r.kind = 'meeting' then case when app.user_is_admin(v_user) or exists (select 1 from meetings x where x.id = r.meeting_id and x.organizer_id = v_user) then 'host' else 'member' end
                   when app.user_is_admin(v_user) then 'presenter' else 'member' end;$n$);

-- ================================================================ 7. invites: staff (the 5472 sweep), the lead (its own sweep)
alter function app.staff_calendar_events(timestamptz) rename to staff_calendar_events_pre6040;
create function app.staff_calendar_events(p_now timestamptz default now())
returns table (user_id uuid, email text, name text, first_name text, kind text, uid text, starts_at timestamptz, ends_at timestamptz,
               title text, what text, description text, location text, url text)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select * from app.staff_calendar_events_pre6040(p_now)
  union all
  select u.id, lower(btrim(u.email)), coalesce(nullif(btrim(u.full_name), ''), u.email),
         coalesce(nullif(btrim(u.greeting_name), ''), nullif(split_part(btrim(coalesce(u.full_name, '')), ' ', 1), ''), 'there'),
         'meeting', 'meeting-' || m.id || '@carmacars.ca', m.starts_at, m.ends_at, m.title,
         case when m.mode = 'video' then 'A video call in the site (screen sharing on)' when m.lead_id is not null then 'A phone call: you call the owner from the lead page' else 'A phone call' end
           || ' with ' || coalesce((select string_agg(app.meeting_name(x.user_id), ', ' order by app.meeting_name(x.user_id)) from meeting_people x where x.meeting_id = m.id and x.user_id <> u.id),
                                 '') || case when m.lead_id is not null then coalesce(case when exists (select 1 from meeting_people x where x.meeting_id = m.id and x.user_id <> u.id) then ' and ' else '' end
                                 || (select coalesce(nullif(btrim(l.name), ''), 'an owner lead') from leads l where l.id = m.lead_id), '') else '' end,
         'CarmaCars meeting: ' || m.title || '. ' || case when m.mode = 'video' then 'Join in the site: ' else 'Details: ' end
           || app.meeting_base() || case when app.user_is_admin(u.id) then '/admin/meetings/' else '/staff/meetings/' end || m.id
           || coalesce(' Note: ' || nullif(btrim(m.note), ''), ''),
         case when m.mode = 'video' then app.meeting_base() || case when app.user_is_admin(u.id) then '/admin/meetings/' else '/staff/meetings/' end || m.id else '' end,
         app.meeting_base() || case when app.user_is_admin(u.id) then '/admin/meetings/' else '/staff/meetings/' end || m.id
    from meetings m join meeting_people mp on mp.meeting_id = m.id join users u on u.id = mp.user_id
   where m.status = 'booked' and m.starts_at > p_now and u.status = 'active'
     and nullif(btrim(coalesce(u.email, '')), '') is not null and not app.staff_is_test(u.id)
$$;
select pg_temp.copy_grants('app.staff_calendar_events(timestamptz)'::regprocedure, 'app.staff_calendar_events_pre6040(timestamptz)'::regprocedure);

-- a cancelled meeting (or a person taken off it) sends the CANCEL, with the meetings page
select pg_temp.patch_fn('app.staff_calendar_sweep(timestamptz)'::regprocedure,
  $o$where x.kind in ('shift', 'interview_staff')$o$, $n$where x.kind in ('shift', 'interview_staff', 'meeting')$n$);
select pg_temp.patch_fn('app.staff_calendar_sweep(timestamptz)'::regprocedure,
  $o$case when last.kind = 'shift' then '/staff/field/shifts' else '/admin/hiring' end$o$,
  $n$case when last.kind = 'shift' then '/staff/field/shifts' when last.kind = 'meeting' then case when app.user_is_admin(last.user_id) then '/admin/meetings' else '/staff/meetings' end else '/admin/hiring' end$n$);

select pg_temp.patch_fn('app.outbox_inline_files(uuid)'::regprocedure,
  $o$when ci.kind = 'shift' then 'carmacars-shift.ics'$o$,
  $n$when ci.kind = 'shift' then 'carmacars-shift.ics' when ci.kind in ('meeting', 'meeting_lead') then 'carmacars-meeting.ics'$n$);

-- the lead: one REQUEST when booked, an update when the time or the call type changes, the CANCEL when it is off
create function app.meeting_lead_sweep(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r record;
  last calendar_invites;
  ci calendar_invites;
  c notification_catalogue;
  v_sig text;
  v_page text;
  v_upd boolean;
  n integer := 0;
begin
  -- the deploy loads the templates after the migrations: nothing goes before they are there
  if exists (select 1 from notification_catalogue x where x.code in ('owner_lead_meeting_booked', 'owner_lead_meeting_cancelled')
              and (x.template_html is null or x.template_text is null or x.template_html like 'templates/%' or x.template_text like 'templates/%')) then
    return 0;
  end if;
  perform pg_advisory_xact_lock(hashtext('meeting_lead_sweep'));
  for r in select m.*, l.name as lead_name, lower(btrim(l.email)) as lead_email
             from meetings m join leads l on l.id = m.lead_id
            where nullif(btrim(coalesce(l.email, '')), '') is not null and not app.email_is_test(l.email)
              and ((m.status = 'booked' and m.starts_at > p_now) or (m.status = 'cancelled' and m.cancelled_at > p_now - interval '7 days' and m.starts_at > p_now))
            order by m.starts_at loop
    select * into last from calendar_invites x where x.meeting_id = r.id and x.kind = 'meeting_lead' order by x.created_at desc, x.seq desc limit 1;
    v_page := app.meeting_lead_page(r.lead_id);
    v_sig := r.starts_at || '|' || r.ends_at || '|' || r.mode;
    if r.status = 'booked' then
      continue when last.id is not null and last.method = 'REQUEST' and last.sig = v_sig;
      v_upd := last.id is not null and last.method = 'REQUEST';
      insert into calendar_invites (kind, meeting_id, uid, seq, method, starts_at, ends_at, summary, description, location, attendee_email, attendee_name, sig)
      values ('meeting_lead', r.id, 'meeting-' || r.id || '@carmacars.ca', coalesce(last.seq + 1, 0), 'REQUEST', r.starts_at, r.ends_at,
              'Your call with CarmaCars',
              case when r.mode = 'video' then 'A video call in your browser. Open the page a minute early and press Join: ' else 'A phone call: we call you at the number you gave us. ' end
                || 'To move or cancel it: ' || v_page,
              case when r.mode = 'video' then v_page else 'Phone call: CarmaCars calls you' end, r.lead_email, r.lead_name, v_sig)
      returning * into ci;
      select * into c from notification_catalogue where code = 'owner_lead_meeting_booked';
      insert into notification_outbox (code, category, priority, audience, to_address, to_name, entity, entity_id, payload, dedupe_key, status, send_after)
      values ('owner_lead_meeting_booked', 'transactional', coalesce(c.priority, 2), 'owner', r.lead_email, r.lead_name, 'meeting', r.id,
              jsonb_build_object('first_name', app.meeting_first(r.lead_name), 'host_first', app.meeting_first(app.meeting_name(r.organizer_id)),
                'meeting_when', app.meeting_when(r.starts_at, r.ends_at), 'is_video', r.mode = 'video', 'is_update', v_upd, 'meeting_url', v_page,
                'meeting_subject', case when v_upd then 'New time: ' else '' end || 'Your call with CarmaCars, ' || to_char(r.starts_at at time zone 'America/Toronto', 'FMDay, FMMonth FMDD, FMHH12:MI am'),
                '_ics_id', ci.id),
              'meeting-lead-invite:' || ci.id, 'queued', now());
      n := n + 1;
    elsif last.id is not null and last.method = 'REQUEST' then
      insert into calendar_invites (kind, meeting_id, uid, seq, method, starts_at, ends_at, summary, description, location, attendee_email, attendee_name, sig)
      values ('meeting_lead', r.id, last.uid, last.seq + 1, 'CANCEL', last.starts_at, last.ends_at, last.summary, 'This call is cancelled.', last.location, last.attendee_email, last.attendee_name, last.sig)
      returning * into ci;
      select * into c from notification_catalogue where code = 'owner_lead_meeting_cancelled';
      insert into notification_outbox (code, category, priority, audience, to_address, to_name, entity, entity_id, payload, dedupe_key, status, send_after)
      values ('owner_lead_meeting_cancelled', 'transactional', coalesce(c.priority, 2), 'owner', r.lead_email, r.lead_name, 'meeting', r.id,
              jsonb_build_object('first_name', app.meeting_first(r.lead_name), 'meeting_when', app.meeting_when(last.starts_at, last.ends_at), 'meeting_url', v_page,
                'cancel_subject', 'Cancelled: your call with CarmaCars, ' || to_char(last.starts_at at time zone 'America/Toronto', 'FMDay, FMMonth FMDD'), '_ics_id', ci.id),
              'meeting-lead-cancel:' || ci.id, 'queued', now());
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- a booking, a move, a cancel or a person added goes out at once; a failure never stops the change (the job sends it later)
create function app.meeting_invites_now() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  begin
    perform app.staff_calendar_sweep(now());
    perform app.meeting_lead_sweep(now());
  exception when others then
    raise warning 'meeting invites: % (the townhall job sends them later)', sqlerrm;
  end;
  return null;
end $$;
drop trigger if exists meetings_invites on meetings;
create trigger meetings_invites after insert or update of starts_at, ends_at, status, mode on meetings for each statement execute function app.meeting_invites_now();
drop trigger if exists meeting_people_invites on meeting_people;
create trigger meeting_people_invites after insert or delete on meeting_people for each statement execute function app.meeting_invites_now();

-- ================================================================ 8. reminders (the townhall job, every 15 minutes)
insert into staff_alert_rules (rule, label, grp, who, tier, topic, enabled, wired, fixed, hint, sort, pref_type)
values ('meeting_booked', 'A meeting with you is booked, moved or cancelled', 'Staff', '{assigned}', 'normal', 'alerts', true, true, false,
        'Each person in the meeting but the one who booked, moved or cancelled it, and the staff member whose booking page an owner lead used (6040).', 166, 'staff_system'),
       ('meeting_soon', 'A meeting starts within the hour', 'Staff', '{assigned}', 'normal', 'alerts', true, true, false,
        'Each person in a booked meeting, up to an hour before it starts (6040).', 167, 'staff_system')
on conflict (rule) do nothing;

create function app.meeting_reminders(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  m record;
  u uuid;
  c notification_catalogue;
  v_soon boolean;
  n integer := 0;
begin
  -- staff: the bell and the phone, once, in the hour before
  -- (a meeting booked or moved within the hour already told everyone: no reminder on top)
  for m in select * from meetings x where x.status = 'booked' and x.staff_reminded_at is null and x.starts_at > p_now and x.starts_at <= p_now + interval '60 minutes'
                and x.timed_at < x.starts_at - interval '60 minutes' loop
    for u in select mp.user_id from meeting_people mp where mp.meeting_id = m.id loop
      perform app.staff_alert('meeting_soon', 'meeting', m.id, 'soon:' || m.id || ':' || u || ':' || extract(epoch from m.starts_at)::bigint, left('Meeting at ' || to_char(m.starts_at at time zone 'America/Toronto', 'FMHH12:MI am') || ': ' || m.title, 140),
        case when m.mode = 'video' then 'A video call in the site. Join from Meetings.' when m.lead_id is not null then 'A phone call: call the owner from the lead page.' else 'A phone call.' end,
        jsonb_build_object('assigned_to', u, 'path_admin', '/admin/meetings/' || m.id, 'path_staff', '/staff/meetings/' || m.id));
    end loop;
    update meetings set staff_reminded_at = p_now where id = m.id;
    n := n + 1;
  end loop;
  -- the lead: an email the day before (when booked more than a day ahead) and an hour before
  if exists (select 1 from notification_catalogue x where x.code = 'owner_lead_meeting_reminder' and x.template_html is not null and x.template_html not like 'templates/%') then
    select * into c from notification_catalogue where code = 'owner_lead_meeting_reminder';
    for m in select x.*, l.name as lead_name, lower(btrim(l.email)) as lead_email from meetings x join leads l on l.id = x.lead_id
              where x.status = 'booked' and x.starts_at > p_now and nullif(btrim(coalesce(l.email, '')), '') is not null and not app.email_is_test(l.email)
                and ((x.lead_reminded_soon_at is null and x.starts_at <= p_now + interval '75 minutes' and x.timed_at < x.starts_at - interval '75 minutes')
                  or (x.lead_reminded_day_at is null and x.starts_at <= p_now + interval '24 hours' and x.starts_at > p_now + interval '3 hours'
                      and x.created_at < x.starts_at - interval '24 hours')) loop
      v_soon := m.starts_at <= p_now + interval '75 minutes';
      insert into notification_outbox (code, category, priority, audience, to_address, to_name, entity, entity_id, payload, dedupe_key, status, send_after)
      values ('owner_lead_meeting_reminder', 'transactional', coalesce(c.priority, 2), 'owner', m.lead_email, m.lead_name, 'meeting', m.id,
              jsonb_build_object('first_name', app.meeting_first(m.lead_name), 'meeting_when', app.meeting_when(m.starts_at, m.ends_at), 'is_video', m.mode = 'video',
                'reminder_lead', case when v_soon then 'Your call with CarmaCars starts soon' else 'Your call with CarmaCars is tomorrow' end,
                'meeting_url', app.meeting_lead_page(m.lead_id)),
              'meeting-lead-reminder:' || m.id || ':' || case when v_soon then 'soon' else 'day' end || ':' || extract(epoch from m.starts_at)::bigint, 'queued', now())
      on conflict (dedupe_key) do nothing;
      if v_soon then update meetings set lead_reminded_soon_at = p_now, lead_reminded_day_at = coalesce(lead_reminded_day_at, p_now) where id = m.id;
      else update meetings set lead_reminded_day_at = p_now where id = m.id; end if;
      n := n + 1;
    end loop;
  end if;
  return n;
end $$;

alter function app.job_townhall(timestamptz) rename to job_townhall_pre6040;
create function app.job_townhall(p_now timestamptz default now()) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v text := app.job_townhall_pre6040(p_now);
begin
  return v || format('; meetings: %s lead invites, %s reminders', app.meeting_lead_sweep(p_now), app.meeting_reminders(p_now));
end $$;
select pg_temp.copy_grants('app.job_townhall(timestamptz)'::regprocedure, 'app.job_townhall_pre6040(timestamptz)'::regprocedure);

-- ================================================================ 9. the door
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6040;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare p_ jsonb := coalesce(p, '{}'::jsonb) - '_va';
begin
  if p_call in ('ops_read', 'admin_read', 'field_read', 'va_read') and p_name in ('meetings', 'meeting', 'meeting_slots') then
    perform app.door_begin(p_user, p_aal);
    return case p_name when 'meetings' then app.meetings_read(p_user, p_) when 'meeting' then app.meeting_get(p_user, p_) else app.meeting_slots_read(p_user, p_) end;
  end if;
  if p_call in ('ops_do', 'admin_do', 'field_do', 'va_do') and p_name in ('meeting_book', 'meeting_move', 'meeting_cancel', 'meeting_hours_set', 'meeting_lead_link') then
    perform app.door_begin(p_user, p_aal);
    return case p_name when 'meeting_book' then app.meeting_book(p_user, p_) when 'meeting_move' then app.meeting_move(p_user, p_)
      when 'meeting_cancel' then app.meeting_cancel(p_user, p_) when 'meeting_hours_set' then app.meeting_hours_set(p_user, p_)
      else app.meeting_lead_link_send(p_user, p_) end;
  end if;
  return app.door_pre6040(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6040(uuid, text, text, text, jsonb)'::regprocedure);

-- ================================================================ 10. the emails to the owner lead
-- CATALOGUE 6040 START (generated by supabase/seed/6040_gen_catalogue.mjs; do not edit by hand)
insert into notification_catalogue (code, audience, also_sent_to, category, is_digest, digest_slot, from_address, reply_to,
    subject, preheader, timing, trigger_text, replaces_template, link_path, variables, template_html, template_text) values
  ('owner_lead_meeting_link', 'owner', '{}'::text[], 'transactional', false, null, 'CarmaCars <owners@carmacars.ca>', 'owners@carmacars.ca', 'Pick a time for your call with CarmaCars', 'Choose a time that suits you, by video or by phone.', 'Immediate', 'REQ-787 (6040): Sales or an Admin presses Email the booking page on an owner lead. The page shows the free times of the person who sent it; the owner picks one, and a video call or a phone call. No staff email address or phone number is in it (REQ-613).', null, null, '[{"name":"booking_url","type":"url"},{"name":"company_address","type":"string","global":true},{"name":"contact_email","type":"string","global":true},{"name":"first_name","type":"string"},{"name":"host_first","type":"string"},{"name":"instagram_url","type":"url","global":true},{"name":"opening_hours","type":"string","global":true},{"name":"reply_time","type":"string","global":true},{"name":"support_phone","type":"string","global":true},{"name":"tiktok_url","type":"url","global":true}]'::jsonb, 'templates/owner_lead_meeting_link.html', 'templates/owner_lead_meeting_link.txt'),
  ('owner_lead_meeting_booked', 'owner', '{}'::text[], 'transactional', false, null, 'CarmaCars <owners@carmacars.ca>', 'owners@carmacars.ca', '{{meeting_subject}}', '{{meeting_when}}. Open the invite to add it to your calendar.', 'Immediate: on booking, and on every change of time or call type', 'REQ-787 (6040): a call with an owner lead is booked (by the lead on their booking page, or by staff), and again when its time or call type changes. Carries the calendar invite (an .ics file, METHOD:REQUEST, Toronto time); an update is the same event with a higher SEQUENCE. No staff email address or phone number is in it (REQ-613). Sent by app.meeting_lead_sweep.', null, null, '[{"name":"company_address","type":"string","global":true},{"name":"contact_email","type":"string","global":true},{"name":"first_name","type":"string"},{"name":"host_first","type":"string"},{"name":"instagram_url","type":"url","global":true},{"name":"is_update","type":"boolean"},{"name":"is_video","type":"boolean"},{"name":"meeting_subject","type":"string"},{"name":"meeting_url","type":"url"},{"name":"meeting_when","type":"string"},{"name":"opening_hours","type":"string","global":true},{"name":"reply_time","type":"string","global":true},{"name":"support_phone","type":"string","global":true},{"name":"tiktok_url","type":"url","global":true}]'::jsonb, 'templates/owner_lead_meeting_booked.html', 'templates/owner_lead_meeting_booked.txt'),
  ('owner_lead_meeting_cancelled', 'owner', '{}'::text[], 'transactional', false, null, 'CarmaCars <owners@carmacars.ca>', 'owners@carmacars.ca', '{{cancel_subject}}', '{{meeting_when}} is off your calendar.', 'Immediate, once, when the call is cancelled', 'REQ-787 (6040): a call with an owner lead is cancelled (by the lead or by staff). Carries the calendar cancellation (an .ics file, METHOD:CANCEL) so the event comes off their calendar. Sent by app.meeting_lead_sweep.', null, null, '[{"name":"cancel_subject","type":"string"},{"name":"company_address","type":"string","global":true},{"name":"contact_email","type":"string","global":true},{"name":"first_name","type":"string"},{"name":"instagram_url","type":"url","global":true},{"name":"meeting_url","type":"url"},{"name":"meeting_when","type":"string"},{"name":"opening_hours","type":"string","global":true},{"name":"reply_time","type":"string","global":true},{"name":"support_phone","type":"string","global":true},{"name":"tiktok_url","type":"url","global":true}]'::jsonb, 'templates/owner_lead_meeting_cancelled.html', 'templates/owner_lead_meeting_cancelled.txt'),
  ('owner_lead_meeting_reminder', 'owner', '{}'::text[], 'transactional', false, null, 'CarmaCars <owners@carmacars.ca>', 'owners@carmacars.ca', '{{reminder_lead}}', '{{meeting_when}}.', 'The day before, and an hour before', 'REQ-787 (6040): the day before a call with an owner lead (when it was booked more than a day ahead), and again an hour before. Sent by app.meeting_reminders (the townhall job, every 15 minutes).', null, null, '[{"name":"company_address","type":"string","global":true},{"name":"contact_email","type":"string","global":true},{"name":"first_name","type":"string"},{"name":"instagram_url","type":"url","global":true},{"name":"is_video","type":"boolean"},{"name":"meeting_url","type":"url"},{"name":"meeting_when","type":"string"},{"name":"opening_hours","type":"string","global":true},{"name":"reminder_lead","type":"string"},{"name":"reply_time","type":"string","global":true},{"name":"support_phone","type":"string","global":true},{"name":"tiktok_url","type":"url","global":true}]'::jsonb, 'templates/owner_lead_meeting_reminder.html', 'templates/owner_lead_meeting_reminder.txt')
on conflict (code) do update set
  audience = excluded.audience, also_sent_to = excluded.also_sent_to, category = excluded.category,
  is_digest = excluded.is_digest, digest_slot = excluded.digest_slot, from_address = excluded.from_address,
  reply_to = excluded.reply_to, subject = excluded.subject, preheader = excluded.preheader, timing = excluded.timing,
  trigger_text = excluded.trigger_text, replaces_template = excluded.replaces_template, link_path = excluded.link_path,
  variables = excluded.variables, template_html = excluded.template_html, template_text = excluded.template_text,
  in_catalogue = true, updated_at = now();
select app.notification_catalogue_refresh();
-- CATALOGUE 6040 END
update notification_catalogue set emitted_by = 'app.meeting_lead_link_send (6040): Sales or an Admin presses Email the booking page on an owner lead'
 where code = 'owner_lead_meeting_link';
update notification_catalogue set emitted_by = 'app.meeting_lead_sweep (6040): a meeting with an owner lead is booked (by the lead or by staff), or its time or call type changes'
 where code = 'owner_lead_meeting_booked';
update notification_catalogue set emitted_by = 'app.meeting_lead_sweep (6040): a meeting with an owner lead is cancelled (by the lead or by staff)'
 where code = 'owner_lead_meeting_cancelled';
update notification_catalogue set emitted_by = 'app.meeting_reminders (6040, the townhall job): the day before a meeting booked more than a day ahead, and an hour before'
 where code = 'owner_lead_meeting_reminder';
update notification_catalogue set no_text = true, hold_to_merge = false, priority = 2
 where code in ('owner_lead_meeting_link', 'owner_lead_meeting_booked', 'owner_lead_meeting_cancelled', 'owner_lead_meeting_reminder');

-- ================================================================ privileges
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where (n.nspname = 'app' and p.proname = any (array['meeting_member', 'meeting_name', 'meeting_base', 'meeting_in_hours', 'meeting_busy', 'meeting_check',
                    'meeting_slots', 'meeting_view', 'meeting_first', 'meeting_lead_link_for', 'meeting_lead_step', 'meeting_tell', 'meeting_when', 'meeting_book',
                    'meeting_may_change', 'meeting_move', 'meeting_cancel', 'meeting_hours_set', 'meeting_hours_of', 'meetings_read', 'meeting_slots_read',
                    'meeting_lead_link_send', 'meeting_link_get', 'meeting_of_link', 'meeting_lead_page', 'meeting_get', 'meeting_page_people', 'call_meeting_room', 'call_join_pre6040', 'staff_calendar_events_pre6040',
                    'meeting_lead_sweep', 'meeting_invites_now', 'meeting_reminders', 'job_townhall_pre6040', 'door_pre6040']))
               or (n.nspname = 'public' and p.proname = any (array['server_meeting_link_peek', 'server_meeting_link_book', 'server_meeting_link_cancel',
                    'server_meeting_guest_open', 'server_meeting_guest_session'])) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
