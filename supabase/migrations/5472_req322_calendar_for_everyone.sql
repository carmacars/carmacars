-- 5472 (REQ-322, REQ-083; Nov 29): shifts, townhalls, interviews and Admin calls on the calendar of everyone in them.
-- The owner (Nov 29 13:25): "Staff shifts and townhall and interviews and admin calls are still not on my calendar. Fix that"
-- Why they were not (checked on Nov 29):
--   a. Shifts and the Admin's side of interviews had no emailed invite at all: 5050 sends shifts by feed only, and 5000's
--      interview invite goes to the applicant only (app.interview_invite).
--   b. The feed (5050, 5065) had no Admin call, and only Admins, Fleet and field staff could have one: Sales and customer
--      service had no feed (app.shift_feed_scopes). The Admin's card sat at the foot of Field jobs, not in the profile.
--   c. The Admin call invite of Nov 28 went out with the body "templates/admin_call_invite.txt": the migration's sweep sent
--      it before the deploy loaded the template (supabase.sh: migrate, then templates). send-outbox now waits for the template.
-- Now:
--   1. calendar_invites takes two more kinds: shift (a field shift, to the person on it) and interview_staff (a booked
--      interview call, to every active Admin). One invite per event per person (UID shift-<plan>@ / interview-<application>@,
--      the same UIDs as the feed); SEQUENCE up only when the start or the end changes; one CANCEL when the event is off.
--      app.staff_calendar_sweep does it: the townhall job every 15 minutes, and at once when a shift or an interview changes.
--      A shift's first invite goes when it is 14 days away or less (a standing shift made weeks ahead does not flood).
--   2. Two emails (staff_calendar_invite, staff_calendar_cancelled), never digested. The sweep sends nothing while their
--      catalogue template is still a file name (the deploy has not loaded it yet).
--   3. The feed: every staff member and Admin has one (scope mine for whoever has no all), with their own shifts, the
--      townhall, and for an Admin the interviews and the weekly Admin call (8 meetings, UID admin-call-YYYYMMDD@).
--   4. Each Admin and staff member whose townhall or Admin call invite went out with a file name for a body gets it again.
-- No applied migration is edited. Every function changed here starts from its live definition (pg_get_functiondef on a
-- database built from every migration, Nov 29). SCHEMA_MARKER 5472.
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
  if position(p_old in d) = 0 then raise exception '5472: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. the record takes shifts and the Admins' interviews
alter table calendar_invites drop constraint if exists calendar_invites_kind_check;
alter table calendar_invites add constraint calendar_invites_kind_check check (kind in ('townhall', 'interview', 'admin_call', 'shift', 'interview_staff'));
alter table calendar_invites drop constraint if exists calendar_invites_check1;
alter table calendar_invites add constraint calendar_invites_check1
  check ((kind in ('townhall', 'admin_call', 'shift', 'interview_staff') and user_id is not null) or (kind = 'interview' and application_id is not null));
create index if not exists calendar_invites_user_uid on calendar_invites (user_id, uid, created_at desc) where kind in ('shift', 'interview_staff');
comment on table calendar_invites is 'Calendar invites sent by email (5000, 5150, 5472): each REQUEST or CANCEL with its UID and SEQUENCE. townhall and admin_call: the weekly series; interview: the applicant''s call; shift: a field shift, to the person on it; interview_staff: a booked interview call, to each active Admin. The .ics is built from the row at send time (app.calendar_invite_ics).';

-- ================================================================ 2. the events each person is in
create function app.staff_calendar_when(p_from timestamptz, p_to timestamptz) returns text
language sql stable set search_path = public, app, pg_temp as $$
  select to_char(p_from at time zone 'America/Toronto', 'FMDay, FMMonth FMDD, FMHH12:MI am') || ' to '
      || to_char(p_to at time zone 'America/Toronto', 'FMHH12:MI am') || ' Toronto time'
$$;

-- every future shift and booked interview call, with who is in it (a person with an email, active)
create function app.staff_calendar_events(p_now timestamptz default now())
returns table (user_id uuid, email text, name text, first_name text, kind text, uid text, starts_at timestamptz, ends_at timestamptz,
               title text, what text, description text, location text, url text)
language sql stable security definer set search_path = public, app, pg_temp as $$
  with base as (select rtrim(coalesce((app.settings()).notify_base_url, 'https://carmacars.ca'), '/') as b)
  select u.id, lower(btrim(u.email)), coalesce(nullif(btrim(u.full_name), ''), u.email),
         coalesce(nullif(btrim(u.greeting_name), ''), nullif(split_part(btrim(coalesce(u.full_name, '')), ' ', 1), ''), 'there'),
         'shift', 'shift-' || pl.id || '@carmacars.ca', pl.starts_at, pl.ends_at, 'Field shift',
         'Your field shift: ' || (select count(*) from field_jobs j where j.shift_slot_id = s.id and j.assigned_to = u.id and j.status <> 'cancelled') || ' tasks given to you so far',
         'Your CarmaCars field shift.' || coalesce(' Note: ' || nullif(btrim(coalesce(pl.note, s.note)), '') || '.', '') || ' Your shifts: ' || base.b || '/staff/field/shifts',
         '', base.b || '/staff/field/shifts'
    from field_shift_plans pl join field_shift_slots s on s.id = pl.slot_id join users u on u.id = pl.staff_id, base
   where pl.cancelled_at is null and s.cancelled_at is null and pl.starts_at > p_now
     and u.status = 'active' and nullif(btrim(coalesce(u.email, '')), '') is not null
  union all
  select ad.user_id, ad.email, ad.name, ad.first_name,
         'interview_staff', 'interview-' || a.id || '@carmacars.ca', sl.starts_at, sl.ends_at,
         'Interview call: ' || coalesce(nullif(split_part(btrim(a.full_name), ' ', 1), ''), 'Applicant') || ', ' || coalesce(r.short_title, r.title, 'a role'),
         case when d.mode = 'phone' then 'A phone call: you call the applicant' else 'A video call' end || ', ' || coalesce(r.title, 'a role'),
         case when d.mode = 'phone' then 'A phone call: you call the applicant.' else 'The call: ' || coalesce(nullif(btrim(coalesce(a.meet_url, '')), ''), 'the link is on the applicant''s page') || '.' end
           || ' The applicant: ' || base.b || '/admin/hiring/' || a.id,
         case when d.mode = 'phone' then '' else coalesce(nullif(btrim(coalesce(a.meet_url, '')), ''), '') end,
         base.b || '/admin/hiring/' || a.id
    from job_applications a join interview_slots sl on sl.id = a.slot_id join interview_days d on d.id = sl.day_id
    left join hiring_roles r on r.id = a.role_id
    cross join app.admin_call_invitees() ad, base
   where a.status = 'booked' and sl.starts_at > p_now
$$;

-- one REQUEST or CANCEL, recorded, and its email (e: one row of app.staff_calendar_events as jsonb)
create function app.staff_calendar_send(e jsonb, p_method text, p_prev calendar_invites) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  ci calendar_invites;
  v_from timestamptz := (e ->> 'starts_at')::timestamptz;
  v_to timestamptz := (e ->> 'ends_at')::timestamptz;
  v_user uuid := (e ->> 'user_id')::uuid;
begin
  insert into calendar_invites (kind, user_id, uid, seq, method, starts_at, ends_at, summary, description, location, attendee_email, attendee_name, sig)
  values (e ->> 'kind', v_user, e ->> 'uid', coalesce(p_prev.seq + 1, 0), p_method, v_from, v_to, e ->> 'title',
          case when p_method = 'CANCEL' then 'This is cancelled.' else coalesce(e ->> 'description', '') end, coalesce(e ->> 'location', ''),
          e ->> 'email', e ->> 'name', v_from || '|' || v_to)
  returning * into ci;
  if p_method = 'REQUEST' then
    perform app.emit_event('staff_calendar_invite', 'user', v_user, jsonb_build_object('recipient_user_id', v_user, 'first_name', e ->> 'first_name',
      'invite_subject', case when p_prev.id is not null and p_prev.method = 'REQUEST' then 'New time: ' else '' end || (e ->> 'title') || ', '
                        || to_char(v_from at time zone 'America/Toronto', 'FMDay, FMMonth FMDD, FMHH12:MI am'),
      'event_title', e ->> 'title', 'event_when', app.staff_calendar_when(v_from, v_to), 'event_what', coalesce(e ->> 'what', ''), 'event_url', e ->> 'url',
      'is_update', p_prev.id is not null and p_prev.method = 'REQUEST', '_ics_id', ci.id), 'staff_calendar_invite:' || ci.id);
  else
    perform app.emit_event('staff_calendar_cancelled', 'user', v_user, jsonb_build_object('recipient_user_id', v_user, 'first_name', e ->> 'first_name',
      'cancel_subject', 'Cancelled: ' || (e ->> 'title') || ', ' || to_char(v_from at time zone 'America/Toronto', 'FMDay, FMMonth FMDD'),
      'event_title', e ->> 'title', 'event_when', app.staff_calendar_when(v_from, v_to), 'event_url', e ->> 'url', '_ics_id', ci.id), 'staff_calendar_cancelled:' || ci.id);
  end if;
  return ci.id;
end $$;

-- Everyone's shift and interview invites as they should be. A REQUEST for an event the person has none for (a shift
-- 14 days away or less), or whose start or end moved; a CANCEL for an event that is off or no longer theirs. Nothing
-- else: a changed note, task count or link sends nothing (the feed shows those).
create function app.staff_calendar_sweep(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  e jsonb;
  v_keys text[] := '{}';
  last calendar_invites;
  n integer := 0;
begin
  -- the deploy loads the templates after the migrations: no email goes before its template is there
  if exists (select 1 from notification_catalogue c where c.code in ('staff_calendar_invite', 'staff_calendar_cancelled')
              and (c.template_html is null or c.template_text is null or c.template_html like 'templates/%' or c.template_text like 'templates/%')) then
    return 0;
  end if;
  perform pg_advisory_xact_lock(hashtext('staff_calendar_sweep'));
  for e in select to_jsonb(x) from app.staff_calendar_events(p_now) x order by x.starts_at, x.uid, x.user_id loop
    v_keys := v_keys || ((e ->> 'user_id') || ' ' || (e ->> 'uid'));
    select * into last from calendar_invites x where x.user_id = (e ->> 'user_id')::uuid and x.uid = e ->> 'uid' and x.kind = e ->> 'kind'
     order by x.created_at desc, x.seq desc limit 1;
    if last.id is null or last.method = 'CANCEL' then
      continue when e ->> 'kind' = 'shift' and (e ->> 'starts_at')::timestamptz > p_now + interval '14 days';
      perform app.staff_calendar_send(e, 'REQUEST', last);
      n := n + 1;
    elsif last.starts_at <> (e ->> 'starts_at')::timestamptz or last.ends_at <> (e ->> 'ends_at')::timestamptz then
      perform app.staff_calendar_send(e, 'REQUEST', last);
      n := n + 1;
    end if;
  end loop;
  -- off, or no longer theirs: the last word was a REQUEST for a time still ahead and the event is not in the list
  for last in select distinct on (x.user_id, x.uid) x.* from calendar_invites x
               where x.kind in ('shift', 'interview_staff') order by x.user_id, x.uid, x.created_at desc, x.seq desc loop
    continue when last.method <> 'REQUEST' or last.starts_at <= p_now or (last.user_id || ' ' || last.uid) = any (v_keys);
    perform app.staff_calendar_send(jsonb_build_object('kind', last.kind, 'user_id', last.user_id, 'email', last.attendee_email, 'name', last.attendee_name,
      'first_name', coalesce((select coalesce(nullif(btrim(u.greeting_name), ''), nullif(split_part(btrim(coalesce(u.full_name, '')), ' ', 1), ''), 'there') from users u where u.id = last.user_id), 'there'),
      'uid', last.uid, 'starts_at', last.starts_at, 'ends_at', last.ends_at, 'title', last.summary, 'location', last.location,
      'url', rtrim(coalesce((app.settings()).notify_base_url, 'https://carmacars.ca'), '/') || case when last.kind = 'shift' then '/staff/field/shifts' else '/admin/hiring' end),
      'CANCEL', last);
    n := n + 1;
  end loop;
  return n;
end $$;

-- the townhall job (every 15 minutes) keeps them right too
alter function app.job_townhall(timestamptz) rename to job_townhall_pre5472;
create function app.job_townhall(p_now timestamptz default now()) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v text := app.job_townhall_pre5472(p_now);
begin
  return v || format('; %s shift and interview invites', app.staff_calendar_sweep(p_now));
end $$;
select pg_temp.copy_grants('app.job_townhall(timestamptz)'::regprocedure, 'app.job_townhall_pre5472(timestamptz)'::regprocedure);

-- a shift claimed, given, moved or dropped, and an interview booked, moved or cancelled, go out at once. A failure here
-- never stops the change itself: the job sends it on its next run.
create function app.staff_calendar_now() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  begin
    perform app.staff_calendar_sweep(now());
  exception when others then
    raise warning 'staff_calendar_sweep: % (the townhall job sends it later)', sqlerrm;
  end;
  return null;
end $$;
drop trigger if exists field_shift_plans_calendar on field_shift_plans;
create trigger field_shift_plans_calendar after insert or update of starts_at, ends_at, cancelled_at, staff_id on field_shift_plans
  for each statement execute function app.staff_calendar_now();
drop trigger if exists field_shift_slots_calendar on field_shift_slots;
create trigger field_shift_slots_calendar after update of cancelled_at on field_shift_slots
  for each statement execute function app.staff_calendar_now();
drop trigger if exists job_applications_calendar on job_applications;
create trigger job_applications_calendar after update of status, slot_id on job_applications
  for each statement execute function app.staff_calendar_now();

-- the file on the email: named for what it is
select pg_temp.patch_fn('app.outbox_inline_files(uuid)'::regprocedure,
  $o$when ci.kind = 'admin_call' then 'carmacars-admin-call.ics'$o$,
  $n$when ci.kind = 'admin_call' then 'carmacars-admin-call.ics' when ci.kind = 'shift' then 'carmacars-shift.ics'$n$);

-- ================================================================ 3. the feed: everyone on the team, and the Admin call
-- every staff member and Admin may have a feed: all (Admins and Fleet: every field shift) or mine (the rest)
create or replace function app.shift_feed_scopes(p_user uuid) returns text[]
language sql stable security definer set search_path = public, app, pg_temp as $$
  select array_remove(array[case when app.user_runs_fleet(p_user) then 'all' end,
    case when app.is_field_person(p_user) or (not app.user_runs_fleet(p_user) and app.staff_is_member(p_user)) then 'mine' end], null)
$$;

select pg_temp.patch_fn('app.shift_feed_state(uuid)'::regprocedure,
  $o$'Only Admins, Fleet and field staff have a shift calendar'$o$, $n$'Only staff and Admins have a calendar link'$n$);
select pg_temp.patch_fn('app.shift_feed_ics(text, timestamptz)'::regprocedure,
  $o$case f.scope when 'all' then 'CarmaCars shifts, townhalls and interviews' else 'My CarmaCars shifts and townhalls' end$o$,
  $n$case f.scope when 'all' then 'CarmaCars shifts, townhalls, interviews and Admin calls' else 'My CarmaCars calendar' end$n$);
select pg_temp.patch_fn('app.shift_feed_ics(text, timestamptz)'::regprocedure,
  $o$  if f.scope = 'all' and v_admin then$o$,
  $n$  -- 5472: an Admin's feed, whatever its scope: the weekly Admin call, the next 8 meetings (a stable UID per meeting day)
  if v_admin and app.admin_call_next(p_now) is not null then
    for k in 0..7 loop
      v_local := (app.admin_call_next(p_now) at time zone 'America/Toronto') + make_interval(days => 7 * k);
      l := l || array['BEGIN:VEVENT', 'UID:admin-call-' || to_char(v_local, 'YYYYMMDD') || '@carmacars.ca', 'DTSTAMP:' || app.ics_utc(p_now),
        'LAST-MODIFIED:' || app.ics_utc(coalesce((select max(x.created_at) from calendar_invites x where x.kind = 'admin_call'), p_now)),
        'DTSTART;TZID=America/Toronto:' || to_char(v_local, 'YYYYMMDD"T"HH24MISS'),
        'DTEND;TZID=America/Toronto:' || to_char(v_local + make_interval(mins => coalesce((app.settings()).admin_call_minutes, 60)), 'YYYYMMDD"T"HH24MISS')];
      l := l || app.ics_fold('SUMMARY:' || app.ics_esc('CarmaCars weekly Admin call'));
      l := l || app.ics_fold('DESCRIPTION:' || app.ics_esc('The week''s decisions, with the deck built from the live data. ' || app.admin_call_page()));
      l := l || app.ics_fold('LOCATION:' || app.ics_esc(app.admin_call_page())) || app.ics_fold('URL:' || app.admin_call_page())
             || 'TRANSP:OPAQUE'::text || 'STATUS:CONFIRMED'::text || 'END:VEVENT'::text;
    end loop;
  end if;
  if v_admin then$n$);

-- ================================================================ 4. the emails: by themselves, never in a digest
alter function app.staff_email_own(text) rename to staff_email_own_pre5472;
create function app.staff_email_own(p_code text) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.staff_email_own_pre5472(p_code) or p_code in ('staff_calendar_invite', 'staff_calendar_cancelled')
$$;
select pg_temp.copy_grants('app.staff_email_own(text)'::regprocedure, 'app.staff_email_own_pre5472(text)'::regprocedure);

-- CATALOGUE 5472 START (generated by supabase/seed/5472_gen_catalogue.mjs; do not edit by hand)
insert into notification_catalogue (code, audience, also_sent_to, category, is_digest, digest_slot, from_address, reply_to,
    subject, preheader, timing, trigger_text, replaces_template, link_path, variables, template_html, template_text) values
  ('staff_calendar_invite', 'staff_field', '{}'::text[], 'transactional', false, null, 'CarmaCars <hello@carmacars.ca>', 'contact@carmacars.ca', '{{invite_subject}}', '{{event_when}}. Open the invite to add it to your calendar.', 'Immediate: once per event, and again only when its time changes', 'REQ-322 (5472): a calendar invite (an .ics file, METHOD:REQUEST, Toronto time) for one event the person is in: a field shift they claimed or were given (to that person), or a booked interview call (to every active Admin). One email per event per person; an update only when the start or the end changes. Sent by app.staff_calendar_sweep (the townhall job every 15 minutes, and at once when a shift or an interview changes).', null, null, '[{"name":"company_address","type":"string","global":true},{"name":"event_title","type":"string"},{"name":"event_url","type":"url"},{"name":"event_what","type":"string"},{"name":"event_when","type":"string"},{"name":"first_name","type":"string"},{"name":"invite_subject","type":"string"},{"name":"is_update","type":"boolean"}]'::jsonb, 'templates/staff_calendar_invite.html', 'templates/staff_calendar_invite.txt'),
  ('staff_calendar_cancelled', 'staff_field', '{}'::text[], 'transactional', false, null, 'CarmaCars <hello@carmacars.ca>', 'contact@carmacars.ca', '{{cancel_subject}}', '{{event_when}} is off your calendar.', 'Immediate, once, when the event is off', 'REQ-322 (5472): a calendar cancellation (an .ics file, METHOD:CANCEL) of an event the person had an invite for: the field shift is cancelled or no longer theirs, or the interview call is cancelled, released or moved off its slot. Once per event per person. Sent by app.staff_calendar_sweep.', null, null, '[{"name":"cancel_subject","type":"string"},{"name":"company_address","type":"string","global":true},{"name":"event_title","type":"string"},{"name":"event_url","type":"url"},{"name":"event_when","type":"string"},{"name":"first_name","type":"string"}]'::jsonb, 'templates/staff_calendar_cancelled.html', 'templates/staff_calendar_cancelled.txt')
on conflict (code) do update set
  audience = excluded.audience, also_sent_to = excluded.also_sent_to, category = excluded.category,
  is_digest = excluded.is_digest, digest_slot = excluded.digest_slot, from_address = excluded.from_address,
  reply_to = excluded.reply_to, subject = excluded.subject, preheader = excluded.preheader, timing = excluded.timing,
  trigger_text = excluded.trigger_text, replaces_template = excluded.replaces_template, link_path = excluded.link_path,
  variables = excluded.variables, template_html = excluded.template_html, template_text = excluded.template_text,
  in_catalogue = true, updated_at = now();
select app.notification_catalogue_refresh();
-- CATALOGUE 5472 END
update notification_catalogue set emitted_by = 'app.staff_calendar_sweep (5472): a field shift is claimed or given (to that person), or an interview call is booked (to each active Admin); again only when its time changes'
 where code = 'staff_calendar_invite';
update notification_catalogue set emitted_by = 'app.staff_calendar_sweep (5472): a shift or an interview call the person had an invite for is cancelled or no longer theirs'
 where code = 'staff_calendar_cancelled';
update notification_catalogue set no_text = true, hold_to_merge = false, priority = 3 where code in ('staff_calendar_invite', 'staff_calendar_cancelled');

-- ================================================================ the guides: Add to my calendar, the invites by email
-- GUIDES 5472 START (generated by supabase/seed/5472_gen_guides.mjs from docs/guides/content; do not edit by hand)
select app.guide_release_section('admin', 'fleet-and-listings', 'chapter', 'calendar-sync-with-turo-and-other-platforms', 'Vehicles is the fleet. Listings turns a car into a page on carmacars.ca in four steps: photos, covered plates, a review, and live on the site.

## Vehicles

**Cars** > **Vehicles**

1. Filter by status; More filters has who supplies the car, retired cars and the mode. Each row shows the plate, class, owner, mode, status, listing and daily rate.
2. Search by plate, model or owner. **Cars** > **Rates for many cars** changes the rates of many cars at once.
3. Open a car for its tabs: Overview, Rates, Fees and coverage, Calendar, Listing, and Owner, documents, tracker. The Tracker card links to Fleet tracking.

![](/guides/img/admin-08-vehicles-desktop-46461f49.jpg "desktop; size: 1440 900; address: carmacars.ca/admin/vehicles; pins: 1 74.3 31.1, 2 37.5 24.3, 3 48.6 52.4")

## Set a car''s rates and kilometres

Open the car, then the **Rates** tab. Everything on it saves together, in one step.

1. Type the four rates. Only the daily rate is needed: an empty weekend rate is the daily rate, an empty weekly rate is 6 days at the daily rate, and an empty monthly rate is 22 days.
2. Kilometres: keep **Use the defaults** (the kilometres a day in Settings, Kilometre choices, and the extra kilometre rate in Fee defaults for the car''s class), or choose **Custom for this car** and type them.
3. Check the deposit (the class default is filled in), and the delivery and pickup fees: each is one way, an empty pickup fee is the delivery fee, and 0 means not offered.
4. Read What renters pay under the fields: real prices for a weekend, a few weekdays, a week and a month, worked out the way bookings are priced. Press **Save the rates**.

| Rate | What it means |
| --- | --- |
| Daily rate | A price per day, for each day that starts on a Sunday, Monday, Tuesday, Wednesday or Thursday |
| Weekend rate | A price per day, not for the whole weekend: each day that starts on a Friday or Saturday. Friday 10 am to Sunday 10 am is 2 days at this rate; Sunday to Monday is a daily day |
| Weekly rate | The price for 7 days. Rentals of 7 to 29 days cost this for each 7 days, counted by the day. A 1 to 6 day rental never costs more |
| Monthly rate | The price for 30 days. A 7 to 29 day rental never costs more |

5. Lead-time pricing for this car, below the rates: **Program settings** (the tiers there), **Off for this car**, or **Its own tiers** (a table like the one in Program settings). Press **Save**.
6. **Price limits**, beside them: the lowest and highest daily rate the owner accepts. **This car** sets the car''s own; the owner''s line sets them for every car of that owner (a car''s own come first, field by field). Empty is no limit. Press **Save price limits**. Owners set the same limits in their portal.

> Good to know: Price limits hold the rental a day (after lead-time pricing, the non-refundable discount, a discount, a promo code or a price typed by hand; never fees, add-ons or tax) between the minimum and the maximum: one line, "Minimum daily rate for this car" or "Maximum daily rate for this car", brings it back. Never on an Owner Booking or a booking billed to an insurer. To price one request outside them, open its review screen, **More options**, tick **Allow a price outside the car''s price limits (Admin only)** and say why: it is kept on the booking and in the audit log. Untick it and the limits apply again.

> Tip: A problem shows on its own field, in words, as you type. When similar cars have rates, a line suggests them with Use these; it is only a hint. The same fields are on **Add a car**, so a car can be added with its rates in one pass.

## Fleet tracking

**Cars** > **Vehicles**, the **Fleet tracking** tab. Fleet staff have the same map as **Fleet map** in their menu; customer service, Sales and Finance open it from **Find a car** (**Car map**) and field staff under **Map**, read only: every staff member sees where the cars are, and only Admins and fleet staff mark alerts as seen. Every car on the same map as the Live map, with who has it. A car''s page and a booking''s page show **Where the car is** (or **No tracker yet**). Each owner sees the location and trips of their own cars in the owner portal, never the renter or the booking.

1. The four numbers: cars on rent, moving, parked, and open alerts.
2. The map shows each car as its photo in a ring: green moving (the arrow is its heading), yellow engine on, blue parked, orange not reporting. The list beside it has every car with its renter, booking, when it is due back (late in red) and its state.
3. Press a car on the map or in the list for its card: last report, odometer, fuel, tracker battery, whether the tracker has the car''s power, and the trip under way.
4. **Alerts**: speeding, left Ontario, left your zone, still driving after the return time, low tracker battery, unplugged and not reporting. Each also comes to the bell and, with phone alerts on, under Urgent alerts. Press **Show** to see where, **Seen** when it is handled, or **Mark all as seen**.
5. **Trips by booking**: each booking''s trips, kilometres and top speed (red at the speeding level). Press the last trip to draw its route on the map.

## Pair a tracker with a car

1. A new tracker that reports shows under **Trackers**, "Reporting, not on a car yet". Press **Pair**, choose the car and the install date.
2. Or press **Pair a tracker** and type its device ID (the IMEI or serial number on the tracker).
3. The install date starts the Tracker Fee on the owner''s invoice when the car has none yet. A replacement tracker keeps the car''s first date; the old tracker is taken off by itself.
4. **Remove** takes a tracker off a car (tick "faulty" for a broken one). The Tracker Fee is not changed.

## Tracking settings

Below the trackers: the speeding level (140 km/h), the minutes of grace after the return time (15), the low battery level (20%), the hours before "not reporting" (6), the Ontario alert, and one optional zone (a name, its centre and a radius in km). History keeps a moving car''s position once a minute for 90 days, trips and alerts for 365 days (at most 365: the privacy policy keeps tracker data 12 months).

1. Demo mode (off): simulated cars drive the GTA''s highways here and on the Live map, for a demonstration. Nothing is saved. Turn it off before the trackers go live.
2. **Make the ingest key**: the relay or tracker service signs every batch of positions with it. It is shown once; making a new one stops the old one at once.

> Tip: The Live map shows the same cars with its Fleet layer (tick Fleet).

## Tracker events, evidence and pound flags (release 48)

Below the map on the **Fleet tracking** tab of **Cars**. It is off until the trackers are installed: an Admin turns on **Tracker events** under **Tracker event settings**.

On, each event makes one alert per car, kind and 30 minutes (never a flood), an evidence record, and a notice to the renter and to the car''s owner:

- **Speeding over 180, 220 or 300 km/h**: one record per event, at the highest limit reached, with that limit''s speeding charge of Settings > Program ($500, $1,000 and $2,500 plus HST by default). One event is one charge: 226 km/h is $1,000, not $500 plus $1,000. The renter is told what the Tracker recorded, the charge and the clause (rental agreement 10.5).
- **Over the speeding alert level** (140 km/h) and **harsh driving**: a friendly heads-up to the renter, no charge.
- **Left Ontario**, **driving after the return time**, a tracker unplugged or tampered with: a notice with the clause. No set charge.
- **Left Canada**: urgent, once per crossing. Admins and on-duty Fleet get an alert, an email and a text at once (always on), Fleet gets an urgent To do, and the renter is told that leaving Canada needs written approval (rental agreement 10.1). Leaving Ontario for another province or a state reaches the same people the same way.
- **Driving at night** (off unless you turn it on): staff and the owner only. The agreement sets no curfew.
- **At a pound**: see Pound flags below.

The **Tracker events** table shows each record: when, the car and booking, the speed and the map point, where it came from, how many readings it keeps, its seal (a SHA-256), the charge and the clause, and who was told.

1. To bill a speeding record, press **Charge** on its row (an Admin or Finance). The charge is added to the booking with the evidence record attached, and it is taken from the deposit first.
2. The record goes into the dispute pack by itself, with the notice the renter got.

**Pound flags**: a car whose tracker parks inside a pound lot''s radius for 20 minutes is flagged. Fleet gets an urgent To do and alert, Fleet and Admins an email, and the renter is told to call.

1. Call the lot (its phone and hours are on the flag), then the renter. Keep the receipts.
2. Press **Record the path**: the non-return charge ($1,000) or the theft recovery charge ($1,500) with the tow, impound and storage costs, **Recovered, nothing to charge**, or **Not a pound**. Write what happened.
3. A charge still waits for its other evidence (the final late notice, the receipt) like every fee.

**Pound lots**: the known Ontario lots, with name, address, phone and hours. It starts with the lots the Toronto and Peel police publish.

1. Press **Find the pins from the addresses** once; a lot with no pin cannot flag a car.
2. **Edit** a lot to add its hours, fix its details or type its pin, and tick **I checked these details with the lot**.
3. **Add a lot** for any other pound you know of.

> Note: The renter''s notice about a charge is always sent. The renter can mute the heads-up, and the owner can mute their alerts, in their own notification settings.

## The listing pipeline

Open **Cars** > **Listings**. A draft waiting for review shows Needs review.

1. Each row shows the car, plate, state, photos and the work done on it so far.
2. Press **Start a listing** to begin one for a car that has none.
3. Open a car to review it.

![](/guides/img/admin-09-listings-desktop-970819b6.jpg "desktop; size: 1440 560; address: carmacars.ca/admin/listings; pins: 1 53.5 37.0, 2 87.2 21.1, 3 32.6 37.0")

## Review a listing

1. Steps to go live shows four numbered steps: **1 Photos** (how many of the required photos are in, 14 for most cars, 13 for a two-seater with no rear seats), **2 Cover plates**, **3 Review** and **4 Live on the site**. Each says what it needs and has one button to where it is done; the step to do now is in red. A step that stopped (a photo edit or the copy) shows under them with **Retry**.
2. Similar cars on file lists possible duplicates. Press **Not a duplicate** or **Same car**. An open flag does not keep the car off the site; only Same car does.
3. The copy is written by itself from the car''s facts and published when it passes the checks: nothing to type. To change a line, press Change; that field is then locked and kept by every new version.
4. Under Photos, each public photo shows its plate state: Plate not checked, Plate covered or No plate visible.

![](/guides/img/admin-10-listing-review-desktop-352745fd.jpg "desktop; size: 1440 1100; address: carmacars.ca/admin/listings/704abf3d-8905-443d-a157-d52769cf7449; pins: 1 20.6 16.6, 2 86.1 47.5, 3 19.9 106.8, 4 74.9 106.8")

## Cover the licence plate

The plates are checked by themselves. Every photo is looked at by the vision model within the day''s free AI share: a plate it finds is blurred so no character can be read (the photo shows Covered automatically, with how sure it was), a photo with no plate is marked No plate visible (No plate seen automatically), and a photo it is not sure of stays Plate not checked for you. While photos wait, the Photos card says how many. A wrong decision: press **Undo** on the photo (the photo as it was comes back, Plate not checked), or **Not a plate: no plate visible** on a cover put where there is no plate.

To cover a plate yourself, press **Cover the plate** on the photo. The editor opens right under it.

1. Check the box over the plate, or press **Suggest the plate**.
2. Drag over a plate to draw a box. Drag a box to move it, or its corner to resize it.
3. The plate is blurred so no character can be read, only over the plate itself, with rounded corners and a soft edge. Nothing is drawn on a plate. A car with no front plate gets no box there. The studio photos Gemini makes have no plate at all: it is taken off cleanly, and a bumper without a plate is left as it is.
4. Press **Save the covered photo**. **Clear the boxes** starts over.
5. No plate in the shot? Press **No plate visible on this photo**.

![](/guides/img/admin-11-plate-editor-desktop-4219ad93.jpg "desktop; size: 690 703; address: carmacars.ca/admin/listings/704abf3d-8905-443d-a157-d52769cf7449; pins: 1 42.5 83.8, 2 49.6 29.9, 3 4.3 77.4, 4 15.5 83.8, 5 18.1 91.2")

> Tip: The covered photo replaces the public one; the original is kept privately. Keyboard: N adds a box, the arrows move it, Shift and the arrows resize it, Delete removes it.

## Publish

1. A real car that is not on the site is a line on To do: press **Set rates and publish**. The daily rate is filled in (the car''s own, or the suggested rate from similar cars or the class); change it if you like and press **Publish now**.
2. On the car itself, the Listing tab has **Publish now**; each open item of its checklist has a button to where it is done.
3. From a listing review: press **Approve and publish**, **Approve, publish later**, or **Send back** with what to fix.

> Watch out: The plate check never holds a car back: a real photo whose plate is not checked stays private (the other photos, or the sample photos, show instead) and goes public by itself once its plate is covered or marked not visible. Listings already live show "Plate not checked" on such photos.

## Photos filed under the wrong shot, and interior windows

1. On the Photos card, each shot lists its photos. A photo filed under the wrong shot: press **Remove** under it, then **Remove it**. The shot is free again: take or pick the right photo. The removed photo is kept privately and the removal is in the history. A live listing''s photos change in the review instead (Reject).
2. Dashboard and seat photos: what shows through the windows is replaced by the studio background when the cut is clean (a quality check: some but not most of the frame seen through, high in the frame, a few clean regions, sharp edges). Otherwise the windows are blurred, and the photo is marked windows blurred. Nothing to do.
3. A car with 2 seats or fewer needs no Rear seats photo.

## A listing without photos yet: sample photos

A car can be listed before its photos are taken. Until then the site shows a sample photo.

1. Submit the listing without photos. The listing copy is still written for you from the car''s details.
2. The car page and the car''s card show a sample photo, captioned "Sample photo", so renters know it is not this car. Staff see "Using sample photos" on the car and in Listings.
3. Publishing does not wait for a plate check: a sample photo has no plate.
4. Add the real photos when they are taken. Once real photos are approved they replace the sample at once; nothing else to do.

## Sample photos

**Settings** > **Sample photos**. The pictures a car shows until its real photos are in.

1. Every body type has a built-in picture (sedan, SUV, truck, van, coupe, hatchback, electric car).
2. Add your own: choose the Body type, and a Make and Model if the photo is of that exact model, pick the Photo, and press **Add the photo**.
3. The most specific photo wins: make and model, then make and body type, then body type. **Turn off** or **Delete** a photo you no longer want.
4. Cars using sample photos lists the cars still waiting for real photos. Each real car showing sample photos is also a line on To do, with **Add photos**.

![](/guides/img/admin-36-sample-photos-desktop-55c64070.jpg "desktop; size: 1440 812; address: carmacars.ca/admin/settings/sample-photos; pins: 4 26.8 28.9")

## Publish now, and new cars published by themselves

Nothing between a new car and the site has to be finished first: the car goes on the site, and what is still open shows on its checklist.

1. **Settings** > **Program**, **Publish new cars automatically** (on by default): a new real car goes on the site by itself as soon as it has its year, make and model and its rates, when it is added with rates, when its rates are saved, when it is added for an owner, or when an owner''s application is approved.
2. Otherwise open the car: its Listing tab says why it is not on the site and has **Publish now**. A car with no rates yet is published with the suggested rates (similar cars, else the class defaults in Program settings); change them later on the Rates tab.
3. Every real car has its listing from the moment it is added, as a draft. It shows in Listings and in Not on the site yet until it is published.
4. An owner''s own application waits for your decision before its car is published by itself; Publish now still works.
5. A car taken off the site by staff, or scheduled for a later date, is never published by itself: press **Publish now**.

## The checklist: what is still open on a listed car

Open items never stop publishing. They show as warnings on the car''s Listing tab and after Publish now.

| Item | What it means |
| --- | --- |
| Paperwork | Ownership permit, registry forms, agreements signed, Forms C and D, upfront payment, registry visit, tracker, safety certificate |
| Insurance | Not on the fleet insurance policy yet: the car can be booked, but not handed over |
| Details | Colour, body, seats, gearbox: the car page leaves out what is missing |
| Photos | No real photos: sample photos stand in. A photo whose plate is not checked stays private until it is |
| No VIN yet | A car added by its plate alone: add the VIN when you have it |
| Possible duplicate | An open flag in Similar cars. Only Same car keeps the car off the site |
| Owner terms | The management fee (Revenue Share) and fees not set: a request uses the owner''s terms or the standard grid |

## The fleet policy rule at handover

A program owner''s car is listed and can be requested, offered and paid for while its paperwork is open. It is never handed over until the insurer confirms in writing that it is on the fleet insurance policy.

- Staff see a warning on a request and an offer for a car not on the policy yet.
- The handover refuses the car until the insurer''s confirmation is recorded (Owners and onboarding). The field app says so on the job.
- Only real states keep a car off the site: retired, left the program, out of service, Turo only, bookings turned off, a self-managed owner in arrears, or a paused listing.

## Cars on sample photos

**Cars**, **Listings** ends with **Cars on sample photos**: each real car whose page still shows sample photos, with its newest handover photos (the check-in and check-out photos field staff take).

1. Where a handover photographed the car, press **Use the handover photos**. They go into the car''s listing as if taken on the capture screen.
2. When every required shot is there, the listing is submitted: Gemini makes each photo from the original, then the listing waits for your review like any other.
3. A car with no handover photos yet gets them at its next handover, or press **Start a listing** and take them.

> Good to know: The listing photos use no Cloudflare image processing: Gemini makes every photo and the site makes the sizes.

## A car''s registration and documents

Open the car, then **Owner & documents**. The **Registration** card:

1. Correct the **VIN** (it is checked: 17 characters, the check digit, not on another car; decoded again for the body style and trim), the **Year** and the **Body style**.
2. Type the **Ontario permit number** and the date the **Plate sticker expires**. Fleet gets a task 30 days and 7 days before; save the new date after the renewal and the task closes.
3. Under **Documents**, choose the kind (**Ownership permit**, Safety Standards Certificate, owner''s insurance, other), pick the photo or PDF and press **Upload**. The ownership permit clears that item of the owner''s checklist.
4. For the **Safety Standards Certificate**, also type its number, the date it was issued and the date it expires. Fleet gets a task 30 days and 7 days before it expires; upload the new certificate with its dates and the task closes. It is a document on the car, not a service record, and nothing is billed to the owner.
5. **Add a car** takes the ownership permit and the Safety Standards Certificate too, under **Documents (optional)**.

## A car added under the wrong owner

Open the car, Overview, **Who supplies the car**, **Move to another owner**. Choose the owner, or **CarmaCars (owner not known yet)**: the car becomes a company car, with no owner schedule or terms.

- The car''s unsigned owner application and vehicle schedule are withdrawn (kept in the history), and its draft owner invoices are deleted. Nobody is notified.
- It is refused once anything for the car is signed, issued, paid or on a statement.

### The VIN from the car, not typed

Every VIN field (Add a car, Add a car for an owner, the car''s **Registration**, **Start a listing**) has **Scan the barcode** and **Photo of the VIN**. Scan the barcode in the driver''s door frame or at the bottom of the windshield: the phone''s camera reads it by itself. Or take a photo of the VIN plate or sticker: the barcode in it is read first, else the photo is read for the printed VIN. The VIN is checked (17 characters, the check digit; I, O and Q become 1 and 0) and decoded as when you type it. Check it against the car before saving.

### Photos in any order

**Add photos** on the listing takes any number of photos at once from the camera roll. Each is sorted to its shot by itself (front three-quarter, sides, rear, dashboard, seats and the rest); a shot that already has its photo sends the new one to the extra photos, so nothing is replaced by accident. The shots are a guide, not a rule: a listing is complete with 10 photos that can go on the site and one outside photo for the cover. Outside photos get the studio background: the car is cropped to its edges and placed big in the frame with its wheels on the floor and a soft shadow under the tyres, and any corner watermark or caption beside the car is left out. Inside and detail photos are kept as taken; when one has a watermark, a logo or caption text on it, the edge with the mark is cut off by itself, and a photo whose mark cannot be cut off (one in the middle) stays off the site until you replace it. **Cover the plate** opens on every outside photo with the plate box suggested; check it and save.

Outside photos made before the newest framing (the car small in the frame, or without the model''s name behind it) are made again with **Frame the outside photos again** above the photos of the listing, then **Yes, frame again**. The cover and the main outside views get the model''s name lettered behind the car, as on the sample photos (for example CLA, C CLASS, AMG GT). The photos leave the site until their plates are checked again: the plate box is suggested on the new photos; check each and cover it. On a published listing each goes back on the site once its plate is checked.

## Showroom photos

Outside photos go in the CarmaCars showroom by themselves. When a real photographed room is stored (dealership or studio photos licensed for commercial use, fetched once from Wikimedia Commons with their author and licence kept), the car stands in it: about 70% of the width, its wheels on the room''s floor, a soft shadow and a faint reflection under it, its light matched to the room, and no sign or lettering on the real wall. Program settings > Listings has the switch (Photographed showroom rooms, on), the car''s width and the cut-out quality floor: a cut-out that is not clean enough (pieces, a blurry or ragged edge) is never placed in a room, the real photo is used instead (its plate covered as usual) and the photo says so. Without a stored room it is the drawn dark showroom: a simple dark dealership with linear lights in the ceiling, a slatted wood wall between two light strips with a big lit CarmaCars sign, and a polished dark floor with the car''s reflection and a shadow under each tyre. Every angle of a car is in the same room, and the cover has the model''s name in metal letters on the wall under the sign. The image model may relight the car or turn it slightly; a photo that shows another car, model or colour is not used. **Settings** > **Program settings** > **Listings** has the switch (Showroom photos, on), the image model that makes the photos look photographed, and its daily limit. Past the limit, or when the image model is not available, the site makes the showroom itself for free, and the photo says why under it.

- A car whose photos were made on the black studio: press **Apply showroom to this car** above its photos, then **Yes, apply**.
- Every car at once: **Listings** > **Showroom photos** > **Apply showroom to every car**, then **Yes, every car**.
- Under a photo in the showroom: **Redo** makes it again, **Back to the original** puts back the version before the showroom.

A car that stays where it was keeps its plate check. When the image model made the photo, check the plate again: the photo is off the site until you do. Photos made in the first showroom are made again in the new one with **Apply showroom to this car** or **Apply showroom to every car**.

## Failed photos

The site makes the photo sizes itself: the image service is asked only to cut the car out (**Settings** > **Program settings** > **Listings**: the switch to let the image service make every photo step is off). When the image service is busy or over its allowance, the photo still goes on the site from the original and is made again later. A listing marked Failed has **Retry failed photos** in its note; **Retry failed photos** at the top does every listing. They are made again a few at a time, and the listing leaves Failed when they are done.

## The primary photo is always the front exterior (release 43)

The first photo of every car on the site, in the cards, the feeds and the Marketplace kit is its exterior at the standard angle (front three-quarter, in the dark showroom). An inside photo is never ahead of an outside one, and the cover mark follows by itself whenever photos are added, made again or reordered.

- **Primary photo is not exterior** is a flag and a filter in **Cars** > **Vehicles**: it marks a car whose first photo is an inside one because its best outside photo is not on the site yet, or it has none. Add or approve an outside photo and the flag clears by itself.
- **Redo photos with Gemini** on the car page makes every photo of the car again from its original with Gemini, and generates its missing angles. A photo Gemini cannot make well stays off the site, flagged. It needs the image model switched on in Program settings, Listings.
- The same press checks the car''s **Other detail** photos again: an outside view filed there is moved to the outside photos (the front three-quarter becomes the first photo) and made in the showroom. This is what clears the flag on a car that showed nothing to redo.
- Every outside photo has the same room behind it: Gemini replaces the whole background from the original photo.
- Every plate is blurred; nothing is drawn on it and there is no text anywhere else. Inside photos stay sharp from front to back.
- **Redo every car with Gemini** (Listings, Showroom photos; Admin and Fleet) is the same as **Redo every car** on the Photo standard card.

## The photo standard: every photo made by Gemini (release 45)

Every listing photo is made by Gemini from the original photo, never from a cut-out. Outside photos get their whole background replaced by the CarmaCars showroom, with nothing of the place they were taken in left. Inside photos are cleaned up (no clutter) and sharp from front to back. Every plate is blurred so no character can be read; no plate is drawn and there is no text anywhere else on the photo.

- **The check.** A second Gemini look compares each new photo with the original and refuses it when the old background shows, the car is warped, another colour or model, has parts added or missing, a plate can be read, or there is text anywhere. The site also checks the edges are the dark showroom. A refused photo is made again, twice; then it stays off the site and is counted as flagged.
- **Missing angles.** Every car shows the standard set: front three-quarter, front, side profile, rear three-quarter, rear, dashboard, front seats, rear seats and trunk. An angle the car has no photo of is generated by Gemini from the car''s own photos, in the same showroom, and marked **AI generated** on the listing (staff only). A real photo of that angle replaces it by itself.
- **The order.** The front three-quarter is always first, then the other outside photos, then the inside ones. A car whose first photo would be an inside one shows no photos and cannot be published until it has an outside one; its front three-quarter is generated first.
- **By itself.** Every 5 minutes the job brings the next cars to the standard, newest listed cars first, until every car is done (about a day for the whole fleet). A photo already at the standard is never made again unless you ask. **Program settings** > **Listings**: the daily Gemini limit (2000 calls), the calls kept for new uploads (50) and the switch.
- **Listings** > **Photo standard** (Admin and Fleet) shows each car: photos at the standard out of all, AI angles, flagged photos and the last run. **Redo this car now** makes all of its photos again at once; **Redo every car** makes every photo of every car again. **Redo photos with Gemini** on a car page does the same as Redo this car now.

## The first photo: plain, with a model, or a flyer

On a listing, under **First photo**, choose what shows first on the site and in the Marketplace kit. Switch any time; the other photos stay as they are.

- **Plain car**: the cover photo as it is (the default).
- **With a model**: a car-show photo made by the image model, with a fully clothed adult model beside the car. It needs the image model; until it is made (or when the image model is not there) the plain cover shows, and the listing says why.
- **Flyer**: the cover photo with a band like a printed flyer: the car, the price a day from its live rates, the call to action, a badge and the logo. When the price, the words or the cover photo change, it is made again by itself within 10 minutes; the plain cover shows meanwhile.

**Make it again** makes the chosen one again. The words of the flyer and the description of the model are in **Settings** > **Program settings** > **Listings** (First photo "flyer" and First photo "with a model"); {car}, {price}, {weekly} and {monthly} are filled for each car.

## Marketing photos in other scenes

For Marketplace and social posts, a car''s outside photos can be made again in other scenes. The website keeps its own photos in the dark showroom: a marketing set never replaces them.

1. On a listing, under **Marketing photos**, choose a scene, or **Mix: a different scene on each photo**, and press **Make the marketing set**.
2. The copies show as they are made. The dark showroom and the plain white studio are made by the site when the image model is not there; the photographic scenes (a bright showroom, a city street at night, the Toronto waterfront, a parking garage, Highway, a scenic road, Brick building) need the image model, and say so on the copy when it is not there.
3. **Download (ZIP)** takes the set; the Marketplace kit''s **With scenes (ZIP)** takes the same set.

**Settings** > **Program settings** > **Marketing scenes** lists the scenes. A scene made in a real place has a photo of that place: Brick building picks its photo by itself: the widest outside photo, as taken, of the shareholders'' own cars. To use another, press **Change the reference photo** and pick one (the shareholders'' cars'' photos come first), or upload one. The scenes'' names and words are in the **Marketing scenes** setting.

## Extra photos

A photo that fits no shot is an extra photo. Under the shots, **Extra outside photos** (put on the studio background) and **Extra inside and detail photos** (touched up) each take any number at once. They count toward the 10 photos, get the same plate check, and come after the standard shots on the car''s page.

1. In the review, **Extra photos, in their order on the car page** lists them.
2. Drag a photo by its handle (⋮⋮), or press **Earlier** or **Later**.
3. Press **Save the order**.

## Fix a cut-out

When the background removal cuts badly (a mirror or a wheel missing, background left beside the car), press **Edit the cut-out** under the outside photo.

1. **Cut-out** shows the car over the photo as taken, shown faintly. Choose **Erase** and brush over what should go, or **Restore** and brush over what the cut-out took off. Set **Brush size** and **Zoom**; when zoomed, **Move the view** pans. **Undo** takes back the last stroke.
2. **On the studio** shows the car on the studio background. Drag the car to move it and use **Size** to make it larger or smaller. **Centre and full size** puts it back.
3. Press **Save as a new version**. The photo is made again in about a minute; the version before and the photo as taken are kept. **Reset to the automatic cut-out** starts again from the automatic one.

> Good to know: If the car did not move, the plate check carries over: a photo marked no plate visible stays so, and a covered plate is covered again on the new photo when the review is open. If the car moved, check the plate again. A photo made before cut-outs were kept shows **Make the cut-out** first; the editor opens by itself when it is ready.

Every photo also gets a light touch-up by itself (exposure, levels, a little contrast and colour, mild sharpening), never enough to change the paint colour or hide a scratch. Turn it off for one photo with **Use original colours** under it (the photo is made again; approve it again), or for every photo in Admin > Settings > **Program settings** (Listings) with **Auto-enhance listing photos**. The photo as uploaded is always kept.
## Import photos from a Google Drive link

The owner often hands over a car''s photos as a public Google Drive folder, or one big folder with a folder per make and then per car. You do not download them: paste the link.

**One car.** On the car''s listing, under the capture, **Import photos from a Google Drive link**. Paste the folder link (shared with Anyone with the link) and press **Import the photos**. Every photo in the folder, and in the folders inside it, is added to this car as if you had pressed Add photos: each is sorted to its shot (else filed as an extra photo, in file-name order), put on the studio background and checked for its plate. The box under the link, **Submit the listing for processing when its photos are in**, is on by default.

**Many cars.** **Cars** > **Import photos from Drive** (a button on Vehicles). Paste the top folder''s link and press **Read the folder**. The page walks every folder and proposes a car for each folder that holds photos, from the year, make, model, colour and plate in the folder names (the make folder above counts; 01 Motors partner cars come first). Check the table: tick or untick **Import**, change the car in the list (the likely cars come first), leave out a folder with **Do not import this folder**. A line marked **Check this one** matched two alike cars. Then press **Import N photos from M folders**.

1. The page follows the import by itself. You can leave it and come back: it runs in the background.
2. The end shows the summary: imported, skipped and failed, and why for each (a file over 15 MB, a file that is not a photo, the same photo already on the car, a folder not shared).
3. **Try the failed photos again** takes only the ones that failed. Pressing Import on the same link again never adds a photo twice: a Drive file already on the car is skipped, and so is the same picture under another name. A photo you took off the car can be imported again.

> Good to know: JPG, PNG, HEIC and WebP only (HEIC and WebP are made JPEG first). At most 15 MB a photo, 600 photos, 400 folders and 4 GB in one import. Drive is asked politely, one photo at a time; a big import takes a while.

> Good to know: Without a key, Drive shows only the first 50 files of a folder on its public page; a folder with more is read in full when Drive allows it. In **Settings**, the **Photo import from Google Drive** box takes a Google API key with the Drive API on (after it is saved only its last 4 characters are shown, and it is never written to the change log): with it, folders of any size are read and photos download without Drive''s warning pages.

## Test bookings and deleting a car

1. On a booking made only to try the site, press **Mark as a test booking** (Admins only; the reason is optional). **Make it a real booking again** undoes it.
2. A car whose bookings are all test bookings can be deleted: the test bookings and their test payments go with it, and a copy is kept in the archive of deleted requests.
3. A car with a real booking cannot be deleted.

## Pickup from owner and return to owner (release 28)

On a car''s page, **Pickup from owner and return to owner** records the car''s condition when CarmaCars picks it up from its owner or gives it back: the date and time, km, fuel, many photos at once with the suggested angles, and notes. **Add photos** adds more to a record later. The owner sees these records read only on the car''s page in their portal. They are the baseline condition for any dispute.

## Incident cards (release 34)
**Cars** > **Vehicles** > **Incident cards** prints the card for each car: what to do in an accident or a breakdown, the support number from Settings, a roadside number when there is one, a QR code to report it in the app, and the fleet insurance slip. Open a car and press **Incident card** to print only that car; on the list, **Print all cars** prints them all, two cards to a Letter page with crop marks, ready to laminate. Under Fleet insurance policy press **Add the policy** (the insurer, the policy number, the dates, the named insured, the roadside number on the slip) and choose the uploaded slip if you have one: it is printed as it is, otherwise the fields are. The card never shows a premium. Fleet staff print the same cards from their portal.

## Field jobs, shifts and who gets a job

**Cars**, then **Field jobs**, is the board Fleet uses, with every action Fleet has. Shifts are paused (release 50): none is published by itself (Program settings, Shifts published by themselves, off), the open shifts nobody claimed were cancelled, and the claimed ones stay with their jobs. **Publish shifts** still adds one by hand. A job goes on a shift somebody works first (a person on it who has passed the academy basics), else on an open shift; a job on a shift nobody works moves within the hour once a worked shift is near. A job with no shift near stays unassigned, and those with nobody to work them give Fleet one To do, **field job(s) have no shift anybody works**. Every job still goes on a shift and to its person (Who gets an automatic job: the least busy): a shift of its own day first; on a day without one, a pickup goes on the shift before it and a return on the shift after it; work not done when a shift ends moves to the next shift every hour. Switched back on, shifts are published by themselves from the shift template (one shift of 10:00 to 17:00 every second day by default, 14 days ahead, only forward from the latest shift), with a shift of its own for any handover or return no shift covers, and a shift you cancel is not published again. Field staff take them. **Missing check-in and check-out**, on the same page, lists every past rental without its photos and readings, with **Give to field staff**. Jobs go on shifts, not on people: each job is put on the shift covering its time (or that day''s), whoever holds the shift does it (several people share the jobs, least busy first), a shift nobody holds keeps its jobs for whoever claims it, and work lands only on days with shifts (work due on a day without shifts moves to the day before, or to the next day with shifts when it comes in on the day; the booking''s own times never change). A booking whose handover or return falls on a day with no shifts shows a warning on the board and on the booking. **To a shift** moves a job to another shift. You can give a job to a field person on a shift that day or to an Admin, take it off with **Unassign** (tick **Tell them** to let them know), and an Admin who holds a job opens it on the field portal. A person who has not passed the academy cannot be given a job or take a shift. A shift with jobs and nobody on it within 24 hours alerts Fleet and the Admins once.


### Shifts in your Google Calendar (release 50)

At the bottom of **Field jobs**, **Add shifts, townhalls and interviews to Google Calendar** gives you a private calendar link with every field shift, 14 days back to 60 days ahead: the day, the start and end (Toronto time), who claimed it or Open, the tasks on it and a link back to it. It also has the weekly townhall (the next 8 meetings) and every booked interview call with its time, the applicant''s first name, the role and the call link. No email is sent.

1. Press **Make my calendar link**.
2. Press **Add to Google Calendar**, then **Add** in Google. Or **Copy link** and add it in another calendar app by URL.
3. Google refreshes a subscribed calendar on its own schedule, every few hours, so a change can take that long to show.
4. Keep the link to yourself. **Regenerate link** makes a new one and stops the old one; **Turn off** stops it.

## Every view generated from the car''s photos (release 47)

Every car shows nine generated views in the order of the sample photos: front three-quarter (always first, the cover), side profile, rear three-quarter, front, rear, dashboard, front seats, rear seats and trunk. Gemini makes each car from references; the site puts it on the same dealership background, so every car stands in the same room.

- **What Gemini is sent.** The car''s listing photos (its exact colour, trim and wheels); when it has none of that side (outside or inside), its newest check-in and check-out photos instead (only as references: they are never shown on the site). Then the sample view of that angle (for the camera position only) and the stock photo of the model. Gemini makes the car alone on a flat key colour; it never draws the room. Plates taken off, no text, no logos added.
- **The check.** A second Gemini look compares the result with the real photos (same car, colour, wheels and trim, nothing warped, not a render) and with the angle. A refused view is made again, twice, told what was wrong; still refused, it is flagged (release 50: only views that passed are on the site).
- **The real photos.** They stay in the car''s record and on the Admin car page, marked as they were; the site shows the generated view of an angle in place of the real one only once it has passed. Generated views are marked **AI generated** for staff only.
- **By itself.** Every 5 minutes the job takes the front three-quarter of every car first (newest listed first), then the other angles, within the daily Gemini limit (about a day for the whole fleet). **Program settings** > **Listings**: the switch for the generated views.
- **Listings** > **Photo standard** shows each car''s **Generated set** (views made out of nine, being made, flagged, and "from check-in photos" when those were used). **Redo this car now** and **Redo every car** make the generated views again too; the views on the site stay until the new ones pass.
- **Showroom background plates** (**Program settings**, Admin): the room for front, side and rear views. Gemini made them once and a second look confirmed each looks like a real photo. Upload a real photo of a showroom (empty floor in the middle, no people, cars, signs or logos) to replace one or all three; **Make a new one** has Gemini make it again.

## The studio set: every car photographed the same way (release 48)

Every car gets the same nine views, as if all were photographed in one studio on one day: the same angle, camera height, lens and framing for each view, the car facing the same way as the sample covers (the front three-quarter and the side with the nose to the left), plates taken off cleanly, the car itself unchanged.

- The scene: every car stands in the same scene so the covers line up as you scroll: the dark dealership with the CarmaCars sign on the wall by default, with the model''s name on the wall behind the car on the first photo. **Program settings** > **Listings**: the scene for every car. On a car, **Studio photos** > **Scene** picks another for that car only (highway, brick building and the other marketing scenes).
- No photo of an angle? Gemini makes it from the car''s other photos. A car with no photo at all gets its outside views from the stock photo of its model, in its own colour.
- One set everywhere: once a car''s front three-quarter is made, the site shows only its made views, in the standard order, the front three-quarter first: the same photo on the home page, the search cards, the car page, the partner feeds and in the sitemap. The real photos stay in the car''s record.
- The check: Gemini checks each view against the car''s own photos: the same car (model, colour, wheels), the right angle, the nose the right way, the old background gone (the site also measures it), no readable plate. Smaller doubts (framing, a part the photos do not show) stop only the first two tries.
- On a car, **Studio photos** shows each view beside the car''s own photos of that angle, marked **AI**. **Make again** makes one view again; **Take off the site** and **Put on the site**.
- **Listings** > **Photo standard** shows the fleet''s progress: views made out of all, cars with their studio cover, and about how many days are left at Gemini''s daily limit.
- Marketing set: **Make the marketing set** uses the studio views (the same angle and cover as the site) in the scene you choose, plus up to three lifestyle shots: an adult model with the car, styled like a luxury car advert, always fully dressed and tasteful. Each is marked **AI**; tick **In the ZIP** for the photos you want in a post. A lifestyle shot Gemini declines is skipped.
- Background plates (**Program settings**, Admin): one set per scene. Choose the scene, then upload a real photo of the place to replace one or all three.

## Studio renders first (release 48)

- Every car gets the full studio set made from its own photos: same colour, wheels and trim, the same framing for every car.
- On the site the views come first, in the sample photos'' order: front three-quarter (the cover), side profile, rear three-quarter, front, rear, dashboard, front seats, rear seats, trunk. Up to six of the car''s real outside photos follow, each cut out on the same dealership background. The real photos themselves stay in the car''s record.
- A render goes live as soon as it passes the photo check. There is no approval step. To change one, open the car, **Studio photos**, then **Make again** or **Take off the site**. Taking the side profile off makes the next render the cover.
- The car page says **Rendered photos** above the gallery, with **See its real photos**.
- New cars get their renders by themselves. To do every published car now: **Listings**, **Photo standard**, **Render every published car**. The line beside it shows how many cars are done. It works within the image model''s daily limit.
- When a car''s set is live, the owner gets an email and an alert ("Your car has new studio photos"), and Fleet gets "Studio photos live" in the next digest. Look the photos over.
- The Cars filter lists one model per family (for example CLA-Class or 3 Series). The trim shows on the car. A car whose model family is not recognised is listed in **Data health**: fix the typo, or ask for the family to be added.

## One look: studio renders only (release 50)

- Once a car has a studio view that passed, the site shows its studio views: the car page, the cards, the landing and area pages, the partner feeds, the social preview image and the car picture in emails. The car''s own photos are shown only cut out on the studio background.
- The studio (R50 hotfix 2): the site checks that the background is one flat key colour and the whole car is in the frame, before anything else is paid. Then Gemini checks the car, the view, the way the nose points and the plates against the real photos. Then the site cuts the car out and puts it on the dealership background with the CarmaCars sign, at its view''s size and place. The background is one image, exactly the same for every view of every car (no car name on the wall).
- The views are exactly the sample photos'' angles, in the same order: front three-quarter (the cover), side, rear three-quarter, front, rear, dashboard, seats, wheel. A view the car has no photo of is made by Gemini from the car''s other photos (its listing photos, else its check-in and check-out photos), the same paint, rims and trim. Then up to six of the car''s real outside photos follow, each cut out on the same background. A refused view is made again, told why, after 20 minutes, then an hour; after three tries it is flagged with the reasons on **Photo standard**.
- Home, heroes and sample cards: where a section or a card shows a sample car, a real car takes its place only as a cutout (the car alone on the section''s own picture, or on the studio background on a card), never its full photo with its background.
- The cost guard: Each Gemini image counts in the daily photo budget (Program settings). One view gets at most 3 image calls a day. When the last 24 hours took more than 8 image calls for each view that passed, the studio pauses for a day and the Admins get an alert. **Photo standard** shows the calls, the spend and the pause; clear **Listing photo r48 paused at** in Program settings to start again sooner. A Gemini check that gives no verdict is recorded with its cause (the error Google sent, an answer cut off, or no answer in time).
- No view passed yet: the car shows its photos as before (its own photos, or the sample photos with their caption), never the empty studio. Its own photos stay in the car''s record, for the views and for staff.
- **Studio grid.** **Listings** > **Photo standard** > **Studio grid** shows every published car''s views side by side, with **Live**, **Being made**, **Gate refused** or **Flagged** and the reasons, so a view that drifts from the others is easy to spot. Use **Make again** on the car''s **Studio photos** to redo one..

## Add old photos
**Cars** > **Check-in visits** > **Add old photos** is the same screen field staff, Fleet and customer service use: photos of an earlier check-in or check-out onto its booking, for every booking picked up or returned in the last `old_photos_days` (60), whoever handled it. One booking at a time, or **A pile of photos** sorted by the time each was taken and the plate read from it. Each photo shows on the photo report as "added later by" the person with its capture time; nobody outside the team is told. The windows are in Settings > Program settings > Field jobs and handovers: `old_photos_days`, `old_photos_match_hours`, `old_photos_group_minutes`.
', 'Fleet and listings', 'Vehicles, the listing pipeline, similar cars and covering licence plates.',
  'Vehicles is the fleet. Listings turns a car into a page on carmacars.ca in four steps: photos, covered plates, a review, and live on the site.

## Vehicles

**Cars** > **Vehicles**

1. Filter by status; More filters has who supplies the car, retired cars and the mode. Each row shows the plate, class, owner, mode, status, listing and daily rate.
2. Search by plate, model or owner. **Cars** > **Rates for many cars** changes the rates of many cars at once.
3. Open a car for its tabs: Overview, Rates, Fees and coverage, Calendar, Listing, and Owner, documents, tracker. The Tracker card links to Fleet tracking.

![](/guides/img/admin-08-vehicles-desktop-46461f49.jpg "desktop; size: 1440 900; address: carmacars.ca/admin/vehicles; pins: 1 74.3 31.1, 2 37.5 24.3, 3 48.6 52.4")

## Set a car''s rates and kilometres

Open the car, then the **Rates** tab. Everything on it saves together, in one step.

1. Type the four rates. Only the daily rate is needed: an empty weekend rate is the daily rate, an empty weekly rate is 6 days at the daily rate, and an empty monthly rate is 22 days.
2. Kilometres: keep **Use the defaults** (the kilometres a day in Settings, Kilometre choices, and the extra kilometre rate in Fee defaults for the car''s class), or choose **Custom for this car** and type them.
3. Check the deposit (the class default is filled in), and the delivery and pickup fees: each is one way, an empty pickup fee is the delivery fee, and 0 means not offered.
4. Read What renters pay under the fields: real prices for a weekend, a few weekdays, a week and a month, worked out the way bookings are priced. Press **Save the rates**.

| Rate | What it means |
| --- | --- |
| Daily rate | A price per day, for each day that starts on a Sunday, Monday, Tuesday, Wednesday or Thursday |
| Weekend rate | A price per day, not for the whole weekend: each day that starts on a Friday or Saturday. Friday 10 am to Sunday 10 am is 2 days at this rate; Sunday to Monday is a daily day |
| Weekly rate | The price for 7 days. Rentals of 7 to 29 days cost this for each 7 days, counted by the day. A 1 to 6 day rental never costs more |
| Monthly rate | The price for 30 days. A 7 to 29 day rental never costs more |

5. Lead-time pricing for this car, below the rates: **Program settings** (the tiers there), **Off for this car**, or **Its own tiers** (a table like the one in Program settings). Press **Save**.
6. **Price limits**, beside them: the lowest and highest daily rate the owner accepts. **This car** sets the car''s own; the owner''s line sets them for every car of that owner (a car''s own come first, field by field). Empty is no limit. Press **Save price limits**. Owners set the same limits in their portal.

> Good to know: Price limits hold the rental a day (after lead-time pricing, the non-refundable discount, a discount, a promo code or a price typed by hand; never fees, add-ons or tax) between the minimum and the maximum: one line, "Minimum daily rate for this car" or "Maximum daily rate for this car", brings it back. Never on an Owner Booking or a booking billed to an insurer. To price one request outside them, open its review screen, **More options**, tick **Allow a price outside the car''s price limits (Admin only)** and say why: it is kept on the booking and in the audit log. Untick it and the limits apply again.

> Tip: A problem shows on its own field, in words, as you type. When similar cars have rates, a line suggests them with Use these; it is only a hint. The same fields are on **Add a car**, so a car can be added with its rates in one pass.

## Fleet tracking

**Cars** > **Vehicles**, the **Fleet tracking** tab. Fleet staff have the same map as **Fleet map** in their menu; customer service, Sales and Finance open it from **Find a car** (**Car map**) and field staff under **Map**, read only: every staff member sees where the cars are, and only Admins and fleet staff mark alerts as seen. Every car on the same map as the Live map, with who has it. A car''s page and a booking''s page show **Where the car is** (or **No tracker yet**). Each owner sees the location and trips of their own cars in the owner portal, never the renter or the booking.

1. The four numbers: cars on rent, moving, parked, and open alerts.
2. The map shows each car as its photo in a ring: green moving (the arrow is its heading), yellow engine on, blue parked, orange not reporting. The list beside it has every car with its renter, booking, when it is due back (late in red) and its state.
3. Press a car on the map or in the list for its card: last report, odometer, fuel, tracker battery, whether the tracker has the car''s power, and the trip under way.
4. **Alerts**: speeding, left Ontario, left your zone, still driving after the return time, low tracker battery, unplugged and not reporting. Each also comes to the bell and, with phone alerts on, under Urgent alerts. Press **Show** to see where, **Seen** when it is handled, or **Mark all as seen**.
5. **Trips by booking**: each booking''s trips, kilometres and top speed (red at the speeding level). Press the last trip to draw its route on the map.

## Pair a tracker with a car

1. A new tracker that reports shows under **Trackers**, "Reporting, not on a car yet". Press **Pair**, choose the car and the install date.
2. Or press **Pair a tracker** and type its device ID (the IMEI or serial number on the tracker).
3. The install date starts the Tracker Fee on the owner''s invoice when the car has none yet. A replacement tracker keeps the car''s first date; the old tracker is taken off by itself.
4. **Remove** takes a tracker off a car (tick "faulty" for a broken one). The Tracker Fee is not changed.

## Tracking settings

Below the trackers: the speeding level (140 km/h), the minutes of grace after the return time (15), the low battery level (20%), the hours before "not reporting" (6), the Ontario alert, and one optional zone (a name, its centre and a radius in km). History keeps a moving car''s position once a minute for 90 days, trips and alerts for 365 days (at most 365: the privacy policy keeps tracker data 12 months).

1. Demo mode (off): simulated cars drive the GTA''s highways here and on the Live map, for a demonstration. Nothing is saved. Turn it off before the trackers go live.
2. **Make the ingest key**: the relay or tracker service signs every batch of positions with it. It is shown once; making a new one stops the old one at once.

> Tip: The Live map shows the same cars with its Fleet layer (tick Fleet).

## Tracker events, evidence and pound flags (release 48)

Below the map on the **Fleet tracking** tab of **Cars**. It is off until the trackers are installed: an Admin turns on **Tracker events** under **Tracker event settings**.

On, each event makes one alert per car, kind and 30 minutes (never a flood), an evidence record, and a notice to the renter and to the car''s owner:

- **Speeding over 180, 220 or 300 km/h**: one record per event, at the highest limit reached, with that limit''s speeding charge of Settings > Program ($500, $1,000 and $2,500 plus HST by default). One event is one charge: 226 km/h is $1,000, not $500 plus $1,000. The renter is told what the Tracker recorded, the charge and the clause (rental agreement 10.5).
- **Over the speeding alert level** (140 km/h) and **harsh driving**: a friendly heads-up to the renter, no charge.
- **Left Ontario**, **driving after the return time**, a tracker unplugged or tampered with: a notice with the clause. No set charge.
- **Left Canada**: urgent, once per crossing. Admins and on-duty Fleet get an alert, an email and a text at once (always on), Fleet gets an urgent To do, and the renter is told that leaving Canada needs written approval (rental agreement 10.1). Leaving Ontario for another province or a state reaches the same people the same way.
- **Driving at night** (off unless you turn it on): staff and the owner only. The agreement sets no curfew.
- **At a pound**: see Pound flags below.

The **Tracker events** table shows each record: when, the car and booking, the speed and the map point, where it came from, how many readings it keeps, its seal (a SHA-256), the charge and the clause, and who was told.

1. To bill a speeding record, press **Charge** on its row (an Admin or Finance). The charge is added to the booking with the evidence record attached, and it is taken from the deposit first.
2. The record goes into the dispute pack by itself, with the notice the renter got.

**Pound flags**: a car whose tracker parks inside a pound lot''s radius for 20 minutes is flagged. Fleet gets an urgent To do and alert, Fleet and Admins an email, and the renter is told to call.

1. Call the lot (its phone and hours are on the flag), then the renter. Keep the receipts.
2. Press **Record the path**: the non-return charge ($1,000) or the theft recovery charge ($1,500) with the tow, impound and storage costs, **Recovered, nothing to charge**, or **Not a pound**. Write what happened.
3. A charge still waits for its other evidence (the final late notice, the receipt) like every fee.

**Pound lots**: the known Ontario lots, with name, address, phone and hours. It starts with the lots the Toronto and Peel police publish.

1. Press **Find the pins from the addresses** once; a lot with no pin cannot flag a car.
2. **Edit** a lot to add its hours, fix its details or type its pin, and tick **I checked these details with the lot**.
3. **Add a lot** for any other pound you know of.

> Note: The renter''s notice about a charge is always sent. The renter can mute the heads-up, and the owner can mute their alerts, in their own notification settings.

## The listing pipeline

Open **Cars** > **Listings**. A draft waiting for review shows Needs review.

1. Each row shows the car, plate, state, photos and the work done on it so far.
2. Press **Start a listing** to begin one for a car that has none.
3. Open a car to review it.

![](/guides/img/admin-09-listings-desktop-970819b6.jpg "desktop; size: 1440 560; address: carmacars.ca/admin/listings; pins: 1 53.5 37.0, 2 87.2 21.1, 3 32.6 37.0")

## Review a listing

1. Steps to go live shows four numbered steps: **1 Photos** (how many of the required photos are in, 14 for most cars, 13 for a two-seater with no rear seats), **2 Cover plates**, **3 Review** and **4 Live on the site**. Each says what it needs and has one button to where it is done; the step to do now is in red. A step that stopped (a photo edit or the copy) shows under them with **Retry**.
2. Similar cars on file lists possible duplicates. Press **Not a duplicate** or **Same car**. An open flag does not keep the car off the site; only Same car does.
3. The copy is written by itself from the car''s facts and published when it passes the checks: nothing to type. To change a line, press Change; that field is then locked and kept by every new version.
4. Under Photos, each public photo shows its plate state: Plate not checked, Plate covered or No plate visible.

![](/guides/img/admin-10-listing-review-desktop-352745fd.jpg "desktop; size: 1440 1100; address: carmacars.ca/admin/listings/704abf3d-8905-443d-a157-d52769cf7449; pins: 1 20.6 16.6, 2 86.1 47.5, 3 19.9 106.8, 4 74.9 106.8")

## Cover the licence plate

The plates are checked by themselves. Every photo is looked at by the vision model within the day''s free AI share: a plate it finds is blurred so no character can be read (the photo shows Covered automatically, with how sure it was), a photo with no plate is marked No plate visible (No plate seen automatically), and a photo it is not sure of stays Plate not checked for you. While photos wait, the Photos card says how many. A wrong decision: press **Undo** on the photo (the photo as it was comes back, Plate not checked), or **Not a plate: no plate visible** on a cover put where there is no plate.

To cover a plate yourself, press **Cover the plate** on the photo. The editor opens right under it.

1. Check the box over the plate, or press **Suggest the plate**.
2. Drag over a plate to draw a box. Drag a box to move it, or its corner to resize it.
3. The plate is blurred so no character can be read, only over the plate itself, with rounded corners and a soft edge. Nothing is drawn on a plate. A car with no front plate gets no box there. The studio photos Gemini makes have no plate at all: it is taken off cleanly, and a bumper without a plate is left as it is.
4. Press **Save the covered photo**. **Clear the boxes** starts over.
5. No plate in the shot? Press **No plate visible on this photo**.

![](/guides/img/admin-11-plate-editor-desktop-4219ad93.jpg "desktop; size: 690 703; address: carmacars.ca/admin/listings/704abf3d-8905-443d-a157-d52769cf7449; pins: 1 42.5 83.8, 2 49.6 29.9, 3 4.3 77.4, 4 15.5 83.8, 5 18.1 91.2")

> Tip: The covered photo replaces the public one; the original is kept privately. Keyboard: N adds a box, the arrows move it, Shift and the arrows resize it, Delete removes it.

## Publish

1. A real car that is not on the site is a line on To do: press **Set rates and publish**. The daily rate is filled in (the car''s own, or the suggested rate from similar cars or the class); change it if you like and press **Publish now**.
2. On the car itself, the Listing tab has **Publish now**; each open item of its checklist has a button to where it is done.
3. From a listing review: press **Approve and publish**, **Approve, publish later**, or **Send back** with what to fix.

> Watch out: The plate check never holds a car back: a real photo whose plate is not checked stays private (the other photos, or the sample photos, show instead) and goes public by itself once its plate is covered or marked not visible. Listings already live show "Plate not checked" on such photos.

## Photos filed under the wrong shot, and interior windows

1. On the Photos card, each shot lists its photos. A photo filed under the wrong shot: press **Remove** under it, then **Remove it**. The shot is free again: take or pick the right photo. The removed photo is kept privately and the removal is in the history. A live listing''s photos change in the review instead (Reject).
2. Dashboard and seat photos: what shows through the windows is replaced by the studio background when the cut is clean (a quality check: some but not most of the frame seen through, high in the frame, a few clean regions, sharp edges). Otherwise the windows are blurred, and the photo is marked windows blurred. Nothing to do.
3. A car with 2 seats or fewer needs no Rear seats photo.

## A listing without photos yet: sample photos

A car can be listed before its photos are taken. Until then the site shows a sample photo.

1. Submit the listing without photos. The listing copy is still written for you from the car''s details.
2. The car page and the car''s card show a sample photo, captioned "Sample photo", so renters know it is not this car. Staff see "Using sample photos" on the car and in Listings.
3. Publishing does not wait for a plate check: a sample photo has no plate.
4. Add the real photos when they are taken. Once real photos are approved they replace the sample at once; nothing else to do.

## Sample photos

**Settings** > **Sample photos**. The pictures a car shows until its real photos are in.

1. Every body type has a built-in picture (sedan, SUV, truck, van, coupe, hatchback, electric car).
2. Add your own: choose the Body type, and a Make and Model if the photo is of that exact model, pick the Photo, and press **Add the photo**.
3. The most specific photo wins: make and model, then make and body type, then body type. **Turn off** or **Delete** a photo you no longer want.
4. Cars using sample photos lists the cars still waiting for real photos. Each real car showing sample photos is also a line on To do, with **Add photos**.

![](/guides/img/admin-36-sample-photos-desktop-55c64070.jpg "desktop; size: 1440 812; address: carmacars.ca/admin/settings/sample-photos; pins: 4 26.8 28.9")

## Publish now, and new cars published by themselves

Nothing between a new car and the site has to be finished first: the car goes on the site, and what is still open shows on its checklist.

1. **Settings** > **Program**, **Publish new cars automatically** (on by default): a new real car goes on the site by itself as soon as it has its year, make and model and its rates, when it is added with rates, when its rates are saved, when it is added for an owner, or when an owner''s application is approved.
2. Otherwise open the car: its Listing tab says why it is not on the site and has **Publish now**. A car with no rates yet is published with the suggested rates (similar cars, else the class defaults in Program settings); change them later on the Rates tab.
3. Every real car has its listing from the moment it is added, as a draft. It shows in Listings and in Not on the site yet until it is published.
4. An owner''s own application waits for your decision before its car is published by itself; Publish now still works.
5. A car taken off the site by staff, or scheduled for a later date, is never published by itself: press **Publish now**.

## The checklist: what is still open on a listed car

Open items never stop publishing. They show as warnings on the car''s Listing tab and after Publish now.

| Item | What it means |
| --- | --- |
| Paperwork | Ownership permit, registry forms, agreements signed, Forms C and D, upfront payment, registry visit, tracker, safety certificate |
| Insurance | Not on the fleet insurance policy yet: the car can be booked, but not handed over |
| Details | Colour, body, seats, gearbox: the car page leaves out what is missing |
| Photos | No real photos: sample photos stand in. A photo whose plate is not checked stays private until it is |
| No VIN yet | A car added by its plate alone: add the VIN when you have it |
| Possible duplicate | An open flag in Similar cars. Only Same car keeps the car off the site |
| Owner terms | The management fee (Revenue Share) and fees not set: a request uses the owner''s terms or the standard grid |

## The fleet policy rule at handover

A program owner''s car is listed and can be requested, offered and paid for while its paperwork is open. It is never handed over until the insurer confirms in writing that it is on the fleet insurance policy.

- Staff see a warning on a request and an offer for a car not on the policy yet.
- The handover refuses the car until the insurer''s confirmation is recorded (Owners and onboarding). The field app says so on the job.
- Only real states keep a car off the site: retired, left the program, out of service, Turo only, bookings turned off, a self-managed owner in arrears, or a paused listing.

## Cars on sample photos

**Cars**, **Listings** ends with **Cars on sample photos**: each real car whose page still shows sample photos, with its newest handover photos (the check-in and check-out photos field staff take).

1. Where a handover photographed the car, press **Use the handover photos**. They go into the car''s listing as if taken on the capture screen.
2. When every required shot is there, the listing is submitted: Gemini makes each photo from the original, then the listing waits for your review like any other.
3. A car with no handover photos yet gets them at its next handover, or press **Start a listing** and take them.

> Good to know: The listing photos use no Cloudflare image processing: Gemini makes every photo and the site makes the sizes.

## A car''s registration and documents

Open the car, then **Owner & documents**. The **Registration** card:

1. Correct the **VIN** (it is checked: 17 characters, the check digit, not on another car; decoded again for the body style and trim), the **Year** and the **Body style**.
2. Type the **Ontario permit number** and the date the **Plate sticker expires**. Fleet gets a task 30 days and 7 days before; save the new date after the renewal and the task closes.
3. Under **Documents**, choose the kind (**Ownership permit**, Safety Standards Certificate, owner''s insurance, other), pick the photo or PDF and press **Upload**. The ownership permit clears that item of the owner''s checklist.
4. For the **Safety Standards Certificate**, also type its number, the date it was issued and the date it expires. Fleet gets a task 30 days and 7 days before it expires; upload the new certificate with its dates and the task closes. It is a document on the car, not a service record, and nothing is billed to the owner.
5. **Add a car** takes the ownership permit and the Safety Standards Certificate too, under **Documents (optional)**.

## A car added under the wrong owner

Open the car, Overview, **Who supplies the car**, **Move to another owner**. Choose the owner, or **CarmaCars (owner not known yet)**: the car becomes a company car, with no owner schedule or terms.

- The car''s unsigned owner application and vehicle schedule are withdrawn (kept in the history), and its draft owner invoices are deleted. Nobody is notified.
- It is refused once anything for the car is signed, issued, paid or on a statement.

### The VIN from the car, not typed

Every VIN field (Add a car, Add a car for an owner, the car''s **Registration**, **Start a listing**) has **Scan the barcode** and **Photo of the VIN**. Scan the barcode in the driver''s door frame or at the bottom of the windshield: the phone''s camera reads it by itself. Or take a photo of the VIN plate or sticker: the barcode in it is read first, else the photo is read for the printed VIN. The VIN is checked (17 characters, the check digit; I, O and Q become 1 and 0) and decoded as when you type it. Check it against the car before saving.

### Photos in any order

**Add photos** on the listing takes any number of photos at once from the camera roll. Each is sorted to its shot by itself (front three-quarter, sides, rear, dashboard, seats and the rest); a shot that already has its photo sends the new one to the extra photos, so nothing is replaced by accident. The shots are a guide, not a rule: a listing is complete with 10 photos that can go on the site and one outside photo for the cover. Outside photos get the studio background: the car is cropped to its edges and placed big in the frame with its wheels on the floor and a soft shadow under the tyres, and any corner watermark or caption beside the car is left out. Inside and detail photos are kept as taken; when one has a watermark, a logo or caption text on it, the edge with the mark is cut off by itself, and a photo whose mark cannot be cut off (one in the middle) stays off the site until you replace it. **Cover the plate** opens on every outside photo with the plate box suggested; check it and save.

Outside photos made before the newest framing (the car small in the frame, or without the model''s name behind it) are made again with **Frame the outside photos again** above the photos of the listing, then **Yes, frame again**. The cover and the main outside views get the model''s name lettered behind the car, as on the sample photos (for example CLA, C CLASS, AMG GT). The photos leave the site until their plates are checked again: the plate box is suggested on the new photos; check each and cover it. On a published listing each goes back on the site once its plate is checked.

## Showroom photos

Outside photos go in the CarmaCars showroom by themselves. When a real photographed room is stored (dealership or studio photos licensed for commercial use, fetched once from Wikimedia Commons with their author and licence kept), the car stands in it: about 70% of the width, its wheels on the room''s floor, a soft shadow and a faint reflection under it, its light matched to the room, and no sign or lettering on the real wall. Program settings > Listings has the switch (Photographed showroom rooms, on), the car''s width and the cut-out quality floor: a cut-out that is not clean enough (pieces, a blurry or ragged edge) is never placed in a room, the real photo is used instead (its plate covered as usual) and the photo says so. Without a stored room it is the drawn dark showroom: a simple dark dealership with linear lights in the ceiling, a slatted wood wall between two light strips with a big lit CarmaCars sign, and a polished dark floor with the car''s reflection and a shadow under each tyre. Every angle of a car is in the same room, and the cover has the model''s name in metal letters on the wall under the sign. The image model may relight the car or turn it slightly; a photo that shows another car, model or colour is not used. **Settings** > **Program settings** > **Listings** has the switch (Showroom photos, on), the image model that makes the photos look photographed, and its daily limit. Past the limit, or when the image model is not available, the site makes the showroom itself for free, and the photo says why under it.

- A car whose photos were made on the black studio: press **Apply showroom to this car** above its photos, then **Yes, apply**.
- Every car at once: **Listings** > **Showroom photos** > **Apply showroom to every car**, then **Yes, every car**.
- Under a photo in the showroom: **Redo** makes it again, **Back to the original** puts back the version before the showroom.

A car that stays where it was keeps its plate check. When the image model made the photo, check the plate again: the photo is off the site until you do. Photos made in the first showroom are made again in the new one with **Apply showroom to this car** or **Apply showroom to every car**.

## Failed photos

The site makes the photo sizes itself: the image service is asked only to cut the car out (**Settings** > **Program settings** > **Listings**: the switch to let the image service make every photo step is off). When the image service is busy or over its allowance, the photo still goes on the site from the original and is made again later. A listing marked Failed has **Retry failed photos** in its note; **Retry failed photos** at the top does every listing. They are made again a few at a time, and the listing leaves Failed when they are done.

## The primary photo is always the front exterior (release 43)

The first photo of every car on the site, in the cards, the feeds and the Marketplace kit is its exterior at the standard angle (front three-quarter, in the dark showroom). An inside photo is never ahead of an outside one, and the cover mark follows by itself whenever photos are added, made again or reordered.

- **Primary photo is not exterior** is a flag and a filter in **Cars** > **Vehicles**: it marks a car whose first photo is an inside one because its best outside photo is not on the site yet, or it has none. Add or approve an outside photo and the flag clears by itself.
- **Redo photos with Gemini** on the car page makes every photo of the car again from its original with Gemini, and generates its missing angles. A photo Gemini cannot make well stays off the site, flagged. It needs the image model switched on in Program settings, Listings.
- The same press checks the car''s **Other detail** photos again: an outside view filed there is moved to the outside photos (the front three-quarter becomes the first photo) and made in the showroom. This is what clears the flag on a car that showed nothing to redo.
- Every outside photo has the same room behind it: Gemini replaces the whole background from the original photo.
- Every plate is blurred; nothing is drawn on it and there is no text anywhere else. Inside photos stay sharp from front to back.
- **Redo every car with Gemini** (Listings, Showroom photos; Admin and Fleet) is the same as **Redo every car** on the Photo standard card.

## The photo standard: every photo made by Gemini (release 45)

Every listing photo is made by Gemini from the original photo, never from a cut-out. Outside photos get their whole background replaced by the CarmaCars showroom, with nothing of the place they were taken in left. Inside photos are cleaned up (no clutter) and sharp from front to back. Every plate is blurred so no character can be read; no plate is drawn and there is no text anywhere else on the photo.

- **The check.** A second Gemini look compares each new photo with the original and refuses it when the old background shows, the car is warped, another colour or model, has parts added or missing, a plate can be read, or there is text anywhere. The site also checks the edges are the dark showroom. A refused photo is made again, twice; then it stays off the site and is counted as flagged.
- **Missing angles.** Every car shows the standard set: front three-quarter, front, side profile, rear three-quarter, rear, dashboard, front seats, rear seats and trunk. An angle the car has no photo of is generated by Gemini from the car''s own photos, in the same showroom, and marked **AI generated** on the listing (staff only). A real photo of that angle replaces it by itself.
- **The order.** The front three-quarter is always first, then the other outside photos, then the inside ones. A car whose first photo would be an inside one shows no photos and cannot be published until it has an outside one; its front three-quarter is generated first.
- **By itself.** Every 5 minutes the job brings the next cars to the standard, newest listed cars first, until every car is done (about a day for the whole fleet). A photo already at the standard is never made again unless you ask. **Program settings** > **Listings**: the daily Gemini limit (2000 calls), the calls kept for new uploads (50) and the switch.
- **Listings** > **Photo standard** (Admin and Fleet) shows each car: photos at the standard out of all, AI angles, flagged photos and the last run. **Redo this car now** makes all of its photos again at once; **Redo every car** makes every photo of every car again. **Redo photos with Gemini** on a car page does the same as Redo this car now.

## The first photo: plain, with a model, or a flyer

On a listing, under **First photo**, choose what shows first on the site and in the Marketplace kit. Switch any time; the other photos stay as they are.

- **Plain car**: the cover photo as it is (the default).
- **With a model**: a car-show photo made by the image model, with a fully clothed adult model beside the car. It needs the image model; until it is made (or when the image model is not there) the plain cover shows, and the listing says why.
- **Flyer**: the cover photo with a band like a printed flyer: the car, the price a day from its live rates, the call to action, a badge and the logo. When the price, the words or the cover photo change, it is made again by itself within 10 minutes; the plain cover shows meanwhile.

**Make it again** makes the chosen one again. The words of the flyer and the description of the model are in **Settings** > **Program settings** > **Listings** (First photo "flyer" and First photo "with a model"); {car}, {price}, {weekly} and {monthly} are filled for each car.

## Marketing photos in other scenes

For Marketplace and social posts, a car''s outside photos can be made again in other scenes. The website keeps its own photos in the dark showroom: a marketing set never replaces them.

1. On a listing, under **Marketing photos**, choose a scene, or **Mix: a different scene on each photo**, and press **Make the marketing set**.
2. The copies show as they are made. The dark showroom and the plain white studio are made by the site when the image model is not there; the photographic scenes (a bright showroom, a city street at night, the Toronto waterfront, a parking garage, Highway, a scenic road, Brick building) need the image model, and say so on the copy when it is not there.
3. **Download (ZIP)** takes the set; the Marketplace kit''s **With scenes (ZIP)** takes the same set.

**Settings** > **Program settings** > **Marketing scenes** lists the scenes. A scene made in a real place has a photo of that place: Brick building picks its photo by itself: the widest outside photo, as taken, of the shareholders'' own cars. To use another, press **Change the reference photo** and pick one (the shareholders'' cars'' photos come first), or upload one. The scenes'' names and words are in the **Marketing scenes** setting.

## Extra photos

A photo that fits no shot is an extra photo. Under the shots, **Extra outside photos** (put on the studio background) and **Extra inside and detail photos** (touched up) each take any number at once. They count toward the 10 photos, get the same plate check, and come after the standard shots on the car''s page.

1. In the review, **Extra photos, in their order on the car page** lists them.
2. Drag a photo by its handle (⋮⋮), or press **Earlier** or **Later**.
3. Press **Save the order**.

## Fix a cut-out

When the background removal cuts badly (a mirror or a wheel missing, background left beside the car), press **Edit the cut-out** under the outside photo.

1. **Cut-out** shows the car over the photo as taken, shown faintly. Choose **Erase** and brush over what should go, or **Restore** and brush over what the cut-out took off. Set **Brush size** and **Zoom**; when zoomed, **Move the view** pans. **Undo** takes back the last stroke.
2. **On the studio** shows the car on the studio background. Drag the car to move it and use **Size** to make it larger or smaller. **Centre and full size** puts it back.
3. Press **Save as a new version**. The photo is made again in about a minute; the version before and the photo as taken are kept. **Reset to the automatic cut-out** starts again from the automatic one.

> Good to know: If the car did not move, the plate check carries over: a photo marked no plate visible stays so, and a covered plate is covered again on the new photo when the review is open. If the car moved, check the plate again. A photo made before cut-outs were kept shows **Make the cut-out** first; the editor opens by itself when it is ready.

Every photo also gets a light touch-up by itself (exposure, levels, a little contrast and colour, mild sharpening), never enough to change the paint colour or hide a scratch. Turn it off for one photo with **Use original colours** under it (the photo is made again; approve it again), or for every photo in Admin > Settings > **Program settings** (Listings) with **Auto-enhance listing photos**. The photo as uploaded is always kept.
## Import photos from a Google Drive link

The owner often hands over a car''s photos as a public Google Drive folder, or one big folder with a folder per make and then per car. You do not download them: paste the link.

**One car.** On the car''s listing, under the capture, **Import photos from a Google Drive link**. Paste the folder link (shared with Anyone with the link) and press **Import the photos**. Every photo in the folder, and in the folders inside it, is added to this car as if you had pressed Add photos: each is sorted to its shot (else filed as an extra photo, in file-name order), put on the studio background and checked for its plate. The box under the link, **Submit the listing for processing when its photos are in**, is on by default.

**Many cars.** **Cars** > **Import photos from Drive** (a button on Vehicles). Paste the top folder''s link and press **Read the folder**. The page walks every folder and proposes a car for each folder that holds photos, from the year, make, model, colour and plate in the folder names (the make folder above counts; 01 Motors partner cars come first). Check the table: tick or untick **Import**, change the car in the list (the likely cars come first), leave out a folder with **Do not import this folder**. A line marked **Check this one** matched two alike cars. Then press **Import N photos from M folders**.

1. The page follows the import by itself. You can leave it and come back: it runs in the background.
2. The end shows the summary: imported, skipped and failed, and why for each (a file over 15 MB, a file that is not a photo, the same photo already on the car, a folder not shared).
3. **Try the failed photos again** takes only the ones that failed. Pressing Import on the same link again never adds a photo twice: a Drive file already on the car is skipped, and so is the same picture under another name. A photo you took off the car can be imported again.

> Good to know: JPG, PNG, HEIC and WebP only (HEIC and WebP are made JPEG first). At most 15 MB a photo, 600 photos, 400 folders and 4 GB in one import. Drive is asked politely, one photo at a time; a big import takes a while.

> Good to know: Without a key, Drive shows only the first 50 files of a folder on its public page; a folder with more is read in full when Drive allows it. In **Settings**, the **Photo import from Google Drive** box takes a Google API key with the Drive API on (after it is saved only its last 4 characters are shown, and it is never written to the change log): with it, folders of any size are read and photos download without Drive''s warning pages.

## Test bookings and deleting a car

1. On a booking made only to try the site, press **Mark as a test booking** (Admins only; the reason is optional). **Make it a real booking again** undoes it.
2. A car whose bookings are all test bookings can be deleted: the test bookings and their test payments go with it, and a copy is kept in the archive of deleted requests.
3. A car with a real booking cannot be deleted.

## Pickup from owner and return to owner (release 28)

On a car''s page, **Pickup from owner and return to owner** records the car''s condition when CarmaCars picks it up from its owner or gives it back: the date and time, km, fuel, many photos at once with the suggested angles, and notes. **Add photos** adds more to a record later. The owner sees these records read only on the car''s page in their portal. They are the baseline condition for any dispute.

## Incident cards (release 34)
**Cars** > **Vehicles** > **Incident cards** prints the card for each car: what to do in an accident or a breakdown, the support number from Settings, a roadside number when there is one, a QR code to report it in the app, and the fleet insurance slip. Open a car and press **Incident card** to print only that car; on the list, **Print all cars** prints them all, two cards to a Letter page with crop marks, ready to laminate. Under Fleet insurance policy press **Add the policy** (the insurer, the policy number, the dates, the named insured, the roadside number on the slip) and choose the uploaded slip if you have one: it is printed as it is, otherwise the fields are. The card never shows a premium. Fleet staff print the same cards from their portal.

## Field jobs, shifts and who gets a job

**Cars**, then **Field jobs**, is the board Fleet uses, with every action Fleet has. Shifts are paused (release 50): none is published by itself (Program settings, Shifts published by themselves, off), the open shifts nobody claimed were cancelled, and the claimed ones stay with their jobs. **Publish shifts** still adds one by hand. A job goes on a shift somebody works first (a person on it who has passed the academy basics), else on an open shift; a job on a shift nobody works moves within the hour once a worked shift is near. A job with no shift near stays unassigned, and those with nobody to work them give Fleet one To do, **field job(s) have no shift anybody works**. Every job still goes on a shift and to its person (Who gets an automatic job: the least busy): a shift of its own day first; on a day without one, a pickup goes on the shift before it and a return on the shift after it; work not done when a shift ends moves to the next shift every hour. Switched back on, shifts are published by themselves from the shift template (one shift of 10:00 to 17:00 every second day by default, 14 days ahead, only forward from the latest shift), with a shift of its own for any handover or return no shift covers, and a shift you cancel is not published again. Field staff take them. **Missing check-in and check-out**, on the same page, lists every past rental without its photos and readings, with **Give to field staff**. Jobs go on shifts, not on people: each job is put on the shift covering its time (or that day''s), whoever holds the shift does it (several people share the jobs, least busy first), a shift nobody holds keeps its jobs for whoever claims it, and work lands only on days with shifts (work due on a day without shifts moves to the day before, or to the next day with shifts when it comes in on the day; the booking''s own times never change). A booking whose handover or return falls on a day with no shifts shows a warning on the board and on the booking. **To a shift** moves a job to another shift. You can give a job to a field person on a shift that day or to an Admin, take it off with **Unassign** (tick **Tell them** to let them know), and an Admin who holds a job opens it on the field portal. A person who has not passed the academy cannot be given a job or take a shift. A shift with jobs and nobody on it within 24 hours alerts Fleet and the Admins once.


### Shifts in your Google Calendar (release 50)

In Settings > **My profile** (and at the bottom of **Field jobs**), **Add shifts, townhalls, interviews and Admin calls to my calendar** gives you a private calendar link with every field shift, 14 days back to 60 days ahead: the day, the start and end (Toronto time), who claimed it or Open, the tasks on it and a link back to it. It also has the weekly townhall and the weekly Admin call (the next 8 of each) and every booked interview call with its time, the applicant''s first name, the role and the call link. Each booked interview call also comes to every Admin once as a calendar invite by email, and again only if its time changes.

1. Press **Add to my calendar**.
2. Press **Google Calendar**, then **Add** in Google. Or **Apple Calendar** or **Outlook**, or **Copy link** and add it in another calendar app by URL.
3. Google and Outlook refresh a subscribed calendar on its own schedule, every few hours, so a change can take that long to show.
4. Keep the link to yourself. **Regenerate link** makes a new one and stops the old one; **Turn off** stops it.

## Every view generated from the car''s photos (release 47)

Every car shows nine generated views in the order of the sample photos: front three-quarter (always first, the cover), side profile, rear three-quarter, front, rear, dashboard, front seats, rear seats and trunk. Gemini makes each car from references; the site puts it on the same dealership background, so every car stands in the same room.

- **What Gemini is sent.** The car''s listing photos (its exact colour, trim and wheels); when it has none of that side (outside or inside), its newest check-in and check-out photos instead (only as references: they are never shown on the site). Then the sample view of that angle (for the camera position only) and the stock photo of the model. Gemini makes the car alone on a flat key colour; it never draws the room. Plates taken off, no text, no logos added.
- **The check.** A second Gemini look compares the result with the real photos (same car, colour, wheels and trim, nothing warped, not a render) and with the angle. A refused view is made again, twice, told what was wrong; still refused, it is flagged (release 50: only views that passed are on the site).
- **The real photos.** They stay in the car''s record and on the Admin car page, marked as they were; the site shows the generated view of an angle in place of the real one only once it has passed. Generated views are marked **AI generated** for staff only.
- **By itself.** Every 5 minutes the job takes the front three-quarter of every car first (newest listed first), then the other angles, within the daily Gemini limit (about a day for the whole fleet). **Program settings** > **Listings**: the switch for the generated views.
- **Listings** > **Photo standard** shows each car''s **Generated set** (views made out of nine, being made, flagged, and "from check-in photos" when those were used). **Redo this car now** and **Redo every car** make the generated views again too; the views on the site stay until the new ones pass.
- **Showroom background plates** (**Program settings**, Admin): the room for front, side and rear views. Gemini made them once and a second look confirmed each looks like a real photo. Upload a real photo of a showroom (empty floor in the middle, no people, cars, signs or logos) to replace one or all three; **Make a new one** has Gemini make it again.

## The studio set: every car photographed the same way (release 48)

Every car gets the same nine views, as if all were photographed in one studio on one day: the same angle, camera height, lens and framing for each view, the car facing the same way as the sample covers (the front three-quarter and the side with the nose to the left), plates taken off cleanly, the car itself unchanged.

- The scene: every car stands in the same scene so the covers line up as you scroll: the dark dealership with the CarmaCars sign on the wall by default, with the model''s name on the wall behind the car on the first photo. **Program settings** > **Listings**: the scene for every car. On a car, **Studio photos** > **Scene** picks another for that car only (highway, brick building and the other marketing scenes).
- No photo of an angle? Gemini makes it from the car''s other photos. A car with no photo at all gets its outside views from the stock photo of its model, in its own colour.
- One set everywhere: once a car''s front three-quarter is made, the site shows only its made views, in the standard order, the front three-quarter first: the same photo on the home page, the search cards, the car page, the partner feeds and in the sitemap. The real photos stay in the car''s record.
- The check: Gemini checks each view against the car''s own photos: the same car (model, colour, wheels), the right angle, the nose the right way, the old background gone (the site also measures it), no readable plate. Smaller doubts (framing, a part the photos do not show) stop only the first two tries.
- On a car, **Studio photos** shows each view beside the car''s own photos of that angle, marked **AI**. **Make again** makes one view again; **Take off the site** and **Put on the site**.
- **Listings** > **Photo standard** shows the fleet''s progress: views made out of all, cars with their studio cover, and about how many days are left at Gemini''s daily limit.
- Marketing set: **Make the marketing set** uses the studio views (the same angle and cover as the site) in the scene you choose, plus up to three lifestyle shots: an adult model with the car, styled like a luxury car advert, always fully dressed and tasteful. Each is marked **AI**; tick **In the ZIP** for the photos you want in a post. A lifestyle shot Gemini declines is skipped.
- Background plates (**Program settings**, Admin): one set per scene. Choose the scene, then upload a real photo of the place to replace one or all three.

## Studio renders first (release 48)

- Every car gets the full studio set made from its own photos: same colour, wheels and trim, the same framing for every car.
- On the site the views come first, in the sample photos'' order: front three-quarter (the cover), side profile, rear three-quarter, front, rear, dashboard, front seats, rear seats, trunk. Up to six of the car''s real outside photos follow, each cut out on the same dealership background. The real photos themselves stay in the car''s record.
- A render goes live as soon as it passes the photo check. There is no approval step. To change one, open the car, **Studio photos**, then **Make again** or **Take off the site**. Taking the side profile off makes the next render the cover.
- The car page says **Rendered photos** above the gallery, with **See its real photos**.
- New cars get their renders by themselves. To do every published car now: **Listings**, **Photo standard**, **Render every published car**. The line beside it shows how many cars are done. It works within the image model''s daily limit.
- When a car''s set is live, the owner gets an email and an alert ("Your car has new studio photos"), and Fleet gets "Studio photos live" in the next digest. Look the photos over.
- The Cars filter lists one model per family (for example CLA-Class or 3 Series). The trim shows on the car. A car whose model family is not recognised is listed in **Data health**: fix the typo, or ask for the family to be added.

## One look: studio renders only (release 50)

- Once a car has a studio view that passed, the site shows its studio views: the car page, the cards, the landing and area pages, the partner feeds, the social preview image and the car picture in emails. The car''s own photos are shown only cut out on the studio background.
- The studio (R50 hotfix 2): the site checks that the background is one flat key colour and the whole car is in the frame, before anything else is paid. Then Gemini checks the car, the view, the way the nose points and the plates against the real photos. Then the site cuts the car out and puts it on the dealership background with the CarmaCars sign, at its view''s size and place. The background is one image, exactly the same for every view of every car (no car name on the wall).
- The views are exactly the sample photos'' angles, in the same order: front three-quarter (the cover), side, rear three-quarter, front, rear, dashboard, seats, wheel. A view the car has no photo of is made by Gemini from the car''s other photos (its listing photos, else its check-in and check-out photos), the same paint, rims and trim. Then up to six of the car''s real outside photos follow, each cut out on the same background. A refused view is made again, told why, after 20 minutes, then an hour; after three tries it is flagged with the reasons on **Photo standard**.
- Home, heroes and sample cards: where a section or a card shows a sample car, a real car takes its place only as a cutout (the car alone on the section''s own picture, or on the studio background on a card), never its full photo with its background.
- The cost guard: Each Gemini image counts in the daily photo budget (Program settings). One view gets at most 3 image calls a day. When the last 24 hours took more than 8 image calls for each view that passed, the studio pauses for a day and the Admins get an alert. **Photo standard** shows the calls, the spend and the pause; clear **Listing photo r48 paused at** in Program settings to start again sooner. A Gemini check that gives no verdict is recorded with its cause (the error Google sent, an answer cut off, or no answer in time).
- No view passed yet: the car shows its photos as before (its own photos, or the sample photos with their caption), never the empty studio. Its own photos stay in the car''s record, for the views and for staff.
- **Studio grid.** **Listings** > **Photo standard** > **Studio grid** shows every published car''s views side by side, with **Live**, **Being made**, **Gate refused** or **Flagged** and the reasons, so a view that drifts from the others is easy to spot. Use **Make again** on the car''s **Studio photos** to redo one..

## Add old photos
**Cars** > **Check-in visits** > **Add old photos** is the same screen field staff, Fleet and customer service use: photos of an earlier check-in or check-out onto its booking, for every booking picked up or returned in the last `old_photos_days` (60), whoever handled it. One booking at a time, or **A pile of photos** sorted by the time each was taken and the plate read from it. Each photo shows on the photo report as "added later by" the person with its capture time; nobody outside the team is told. The windows are in Settings > Program settings > Field jobs and handovers: `old_photos_days`, `old_photos_match_hours`, `old_photos_group_minutes`.
',
  '<p class="gd-p">Vehicles is the fleet. Listings turns a car into a page on carmacars.ca in four steps: photos, covered plates, a review, and live on the site.</p><section class="gd-task" id="fleet-and-listings-vehicles" data-gd-task><h2 class="gd-h2">Vehicles</h2><p class="gd-p"><b class="gd-ui">Cars</b> &gt; <b class="gd-ui">Vehicles</b></p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Filter by status; More filters has who supplies the car, retired cars and the mode. Each row shows the plate, class, owner, mode, status, listing and daily rate.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Search by plate, model or owner. <b class="gd-ui">Cars</b> &gt; <b class="gd-ui">Rates for many cars</b> changes the rates of many cars at once.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Open a car for its tabs: Overview, Rates, Fees and coverage, Calendar, Listing, and Owner, documents, tracker. The Tracker card links to Fleet tracking.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/vehicles</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/900"><img src="/guides/img/admin-08-vehicles-desktop-46461f49.jpg" alt="" loading="lazy" decoding="async" width="1440" height="900"><span class="gd-pin" style="left:74.3%;top:31.1%" aria-hidden="true">1</span><span class="gd-pin" style="left:37.5%;top:24.3%" aria-hidden="true">2</span><span class="gd-pin" style="left:48.6%;top:52.4%" aria-hidden="true">3</span></div></div></figure></div></section><section class="gd-task" id="fleet-and-listings-set-a-car-s-rates-and-kilometres" data-gd-task><h2 class="gd-h2">Set a car&#39;s rates and kilometres</h2><p class="gd-p">Open the car, then the <b class="gd-ui">Rates</b> tab. Everything on it saves together, in one step.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Type the four rates. Only the daily rate is needed: an empty weekend rate is the daily rate, an empty weekly rate is 6 days at the daily rate, and an empty monthly rate is 22 days.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Kilometres: keep <b class="gd-ui">Use the defaults</b> (the kilometres a day in Settings, Kilometre choices, and the extra kilometre rate in Fee defaults for the car&#39;s class), or choose <b class="gd-ui">Custom for this car</b> and type them.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Check the deposit (the class default is filled in), and the delivery and pickup fees: each is one way, an empty pickup fee is the delivery fee, and 0 means not offered.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Read What renters pay under the fields: real prices for a weekend, a few weekdays, a week and a month, worked out the way bookings are priced. Press <b class="gd-ui">Save the rates</b>.</div></li></ol></div><div class="gd-tablewrap" tabindex="0" role="region" aria-label="Table"><table class="gd-table"><thead><tr><th scope="col">Rate</th><th scope="col">What it means</th></tr></thead><tbody><tr><td>Daily rate</td><td>A price per day, for each day that starts on a Sunday, Monday, Tuesday, Wednesday or Thursday</td></tr><tr><td>Weekend rate</td><td>A price per day, not for the whole weekend: each day that starts on a Friday or Saturday. Friday 10 am to Sunday 10 am is 2 days at this rate; Sunday to Monday is a daily day</td></tr><tr><td>Weekly rate</td><td>The price for 7 days. Rentals of 7 to 29 days cost this for each 7 days, counted by the day. A 1 to 6 day rental never costs more</td></tr><tr><td>Monthly rate</td><td>The price for 30 days. A 7 to 29 day rental never costs more</td></tr></tbody></table></div><div class="gd-stepblock"><ol class="gd-ol" start="5"><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Lead-time pricing for this car, below the rates: <b class="gd-ui">Program settings</b> (the tiers there), <b class="gd-ui">Off for this car</b>, or <b class="gd-ui">Its own tiers</b> (a table like the one in Program settings). Press <b class="gd-ui">Save</b>.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Price limits</b>, beside them: the lowest and highest daily rate the owner accepts. <b class="gd-ui">This car</b> sets the car&#39;s own; the owner&#39;s line sets them for every car of that owner (a car&#39;s own come first, field by field). Empty is no limit. Press <b class="gd-ui">Save price limits</b>. Owners set the same limits in their portal.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Price limits hold the rental a day (after lead-time pricing, the non-refundable discount, a discount, a promo code or a price typed by hand; never fees, add-ons or tax) between the minimum and the maximum: one line, &quot;Minimum daily rate for this car&quot; or &quot;Maximum daily rate for this car&quot;, brings it back. Never on an Owner Booking or a booking billed to an insurer. To price one request outside them, open its review screen, <b class="gd-ui">More options</b>, tick <b class="gd-ui">Allow a price outside the car&#39;s price limits (Admin only)</b> and say why: it is kept on the booking and in the audit log. Untick it and the limits apply again.</div></aside><aside class="gd-box"><span class="gd-lbl">Tip</span><div>A problem shows on its own field, in words, as you type. When similar cars have rates, a line suggests them with Use these; it is only a hint. The same fields are on <b class="gd-ui">Add a car</b>, so a car can be added with its rates in one pass.</div></aside></section><section class="gd-task" id="fleet-and-listings-fleet-tracking" data-gd-task><h2 class="gd-h2">Fleet tracking</h2><p class="gd-p"><b class="gd-ui">Cars</b> &gt; <b class="gd-ui">Vehicles</b>, the <b class="gd-ui">Fleet tracking</b> tab. Fleet staff have the same map as <b class="gd-ui">Fleet map</b> in their menu; customer service, Sales and Finance open it from <b class="gd-ui">Find a car</b> (<b class="gd-ui">Car map</b>) and field staff under <b class="gd-ui">Map</b>, read only: every staff member sees where the cars are, and only Admins and fleet staff mark alerts as seen. Every car on the same map as the Live map, with who has it. A car&#39;s page and a booking&#39;s page show <b class="gd-ui">Where the car is</b> (or <b class="gd-ui">No tracker yet</b>). Each owner sees the location and trips of their own cars in the owner portal, never the renter or the booking.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The four numbers: cars on rent, moving, parked, and open alerts.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The map shows each car as its photo in a ring: green moving (the arrow is its heading), yellow engine on, blue parked, orange not reporting. The list beside it has every car with its renter, booking, when it is due back (late in red) and its state.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press a car on the map or in the list for its card: last report, odometer, fuel, tracker battery, whether the tracker has the car&#39;s power, and the trip under way.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Alerts</b>: speeding, left Ontario, left your zone, still driving after the return time, low tracker battery, unplugged and not reporting. Each also comes to the bell and, with phone alerts on, under Urgent alerts. Press <b class="gd-ui">Show</b> to see where, <b class="gd-ui">Seen</b> when it is handled, or <b class="gd-ui">Mark all as seen</b>.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Trips by booking</b>: each booking&#39;s trips, kilometres and top speed (red at the speeding level). Press the last trip to draw its route on the map.</div></li></ol></div></section><section class="gd-task" id="fleet-and-listings-pair-a-tracker-with-a-car" data-gd-task><h2 class="gd-h2">Pair a tracker with a car</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A new tracker that reports shows under <b class="gd-ui">Trackers</b>, &quot;Reporting, not on a car yet&quot;. Press <b class="gd-ui">Pair</b>, choose the car and the install date.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Or press <b class="gd-ui">Pair a tracker</b> and type its device ID (the IMEI or serial number on the tracker).</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The install date starts the Tracker Fee on the owner&#39;s invoice when the car has none yet. A replacement tracker keeps the car&#39;s first date; the old tracker is taken off by itself.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Remove</b> takes a tracker off a car (tick &quot;faulty&quot; for a broken one). The Tracker Fee is not changed.</div></li></ol></div></section><section class="gd-task" id="fleet-and-listings-tracking-settings" data-gd-task><h2 class="gd-h2">Tracking settings</h2><p class="gd-p">Below the trackers: the speeding level (140 km/h), the minutes of grace after the return time (15), the low battery level (20%), the hours before &quot;not reporting&quot; (6), the Ontario alert, and one optional zone (a name, its centre and a radius in km). History keeps a moving car&#39;s position once a minute for 90 days, trips and alerts for 365 days (at most 365: the privacy policy keeps tracker data 12 months).</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Demo mode (off): simulated cars drive the GTA&#39;s highways here and on the Live map, for a demonstration. Nothing is saved. Turn it off before the trackers go live.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Make the ingest key</b>: the relay or tracker service signs every batch of positions with it. It is shown once; making a new one stops the old one at once.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>The Live map shows the same cars with its Fleet layer (tick Fleet).</div></aside></section><section class="gd-task" id="fleet-and-listings-tracker-events-evidence-and-pound-flags-release-48" data-gd-task><h2 class="gd-h2">Tracker events, evidence and pound flags (release 48)</h2><p class="gd-p">Below the map on the <b class="gd-ui">Fleet tracking</b> tab of <b class="gd-ui">Cars</b>. It is off until the trackers are installed: an Admin turns on <b class="gd-ui">Tracker events</b> under <b class="gd-ui">Tracker event settings</b>.</p><p class="gd-p">On, each event makes one alert per car, kind and 30 minutes (never a flood), an evidence record, and a notice to the renter and to the car&#39;s owner:</p><ul class="gd-ul"><li><b class="gd-ui">Speeding over 180, 220 or 300 km/h</b>: one record per event, at the highest limit reached, with that limit&#39;s speeding charge of Settings &gt; Program ($500, $1,000 and $2,500 plus HST by default). One event is one charge: 226 km/h is $1,000, not $500 plus $1,000. The renter is told what the Tracker recorded, the charge and the clause (rental agreement 10.5).</li><li><b class="gd-ui">Over the speeding alert level</b> (140 km/h) and <b class="gd-ui">harsh driving</b>: a friendly heads-up to the renter, no charge.</li><li><b class="gd-ui">Left Ontario</b>, <b class="gd-ui">driving after the return time</b>, a tracker unplugged or tampered with: a notice with the clause. No set charge.</li><li><b class="gd-ui">Left Canada</b>: urgent, once per crossing. Admins and on-duty Fleet get an alert, an email and a text at once (always on), Fleet gets an urgent To do, and the renter is told that leaving Canada needs written approval (rental agreement 10.1). Leaving Ontario for another province or a state reaches the same people the same way.</li><li><b class="gd-ui">Driving at night</b> (off unless you turn it on): staff and the owner only. The agreement sets no curfew.</li><li><b class="gd-ui">At a pound</b>: see Pound flags below.</li></ul><p class="gd-p">The <b class="gd-ui">Tracker events</b> table shows each record: when, the car and booking, the speed and the map point, where it came from, how many readings it keeps, its seal (a SHA-256), the charge and the clause, and who was told.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">To bill a speeding record, press <b class="gd-ui">Charge</b> on its row (an Admin or Finance). The charge is added to the booking with the evidence record attached, and it is taken from the deposit first.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The record goes into the dispute pack by itself, with the notice the renter got.</div></li></ol></div><p class="gd-p"><b class="gd-ui">Pound flags</b>: a car whose tracker parks inside a pound lot&#39;s radius for 20 minutes is flagged. Fleet gets an urgent To do and alert, Fleet and Admins an email, and the renter is told to call.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Call the lot (its phone and hours are on the flag), then the renter. Keep the receipts.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Record the path</b>: the non-return charge ($1,000) or the theft recovery charge ($1,500) with the tow, impound and storage costs, <b class="gd-ui">Recovered, nothing to charge</b>, or <b class="gd-ui">Not a pound</b>. Write what happened.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A charge still waits for its other evidence (the final late notice, the receipt) like every fee.</div></li></ol></div><p class="gd-p"><b class="gd-ui">Pound lots</b>: the known Ontario lots, with name, address, phone and hours. It starts with the lots the Toronto and Peel police publish.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Find the pins from the addresses</b> once; a lot with no pin cannot flag a car.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Edit</b> a lot to add its hours, fix its details or type its pin, and tick <b class="gd-ui">I checked these details with the lot</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Add a lot</b> for any other pound you know of.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Note</span><div>The renter&#39;s notice about a charge is always sent. The renter can mute the heads-up, and the owner can mute their alerts, in their own notification settings.</div></aside></section><section class="gd-task" id="fleet-and-listings-the-listing-pipeline" data-gd-task><h2 class="gd-h2">The listing pipeline</h2><p class="gd-p">Open <b class="gd-ui">Cars</b> &gt; <b class="gd-ui">Listings</b>. A draft waiting for review shows Needs review.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Each row shows the car, plate, state, photos and the work done on it so far.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Start a listing</b> to begin one for a car that has none.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Open a car to review it.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/listings</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/560"><img src="/guides/img/admin-09-listings-desktop-970819b6.jpg" alt="" loading="lazy" decoding="async" width="1440" height="560"><span class="gd-pin" style="left:53.5%;top:37%" aria-hidden="true">1</span><span class="gd-pin" style="left:87.2%;top:21.1%" aria-hidden="true">2</span><span class="gd-pin" style="left:32.6%;top:37%" aria-hidden="true">3</span></div></div></figure></div></section><section class="gd-task" id="fleet-and-listings-review-a-listing" data-gd-task><h2 class="gd-h2">Review a listing</h2><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Steps to go live shows four numbered steps: <b class="gd-ui">1 Photos</b> (how many of the required photos are in, 14 for most cars, 13 for a two-seater with no rear seats), <b class="gd-ui">2 Cover plates</b>, <b class="gd-ui">3 Review</b> and <b class="gd-ui">4 Live on the site</b>. Each says what it needs and has one button to where it is done; the step to do now is in red. A step that stopped (a photo edit or the copy) shows under them with <b class="gd-ui">Retry</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Similar cars on file lists possible duplicates. Press <b class="gd-ui">Not a duplicate</b> or <b class="gd-ui">Same car</b>. An open flag does not keep the car off the site; only Same car does.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The copy is written by itself from the car&#39;s facts and published when it passes the checks: nothing to type. To change a line, press Change; that field is then locked and kept by every new version.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Under Photos, each public photo shows its plate state: Plate not checked, Plate covered or No plate visible.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/listings/704abf3d-8905-443d-a157-d52769cf7449</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/1100"><img src="/guides/img/admin-10-listing-review-desktop-352745fd.jpg" alt="" loading="lazy" decoding="async" width="1440" height="1100"><span class="gd-pin" style="left:20.6%;top:16.6%" aria-hidden="true">1</span><span class="gd-pin" style="left:86.1%;top:47.5%" aria-hidden="true">2</span><span class="gd-pin" style="left:19.9%;top:100%" aria-hidden="true">3</span><span class="gd-pin" style="left:74.9%;top:100%" aria-hidden="true">4</span></div></div></figure></div></section><section class="gd-task" id="fleet-and-listings-cover-the-licence-plate" data-gd-task><h2 class="gd-h2">Cover the licence plate</h2><p class="gd-p">The plates are checked by themselves. Every photo is looked at by the vision model within the day&#39;s free AI share: a plate it finds is blurred so no character can be read (the photo shows Covered automatically, with how sure it was), a photo with no plate is marked No plate visible (No plate seen automatically), and a photo it is not sure of stays Plate not checked for you. While photos wait, the Photos card says how many. A wrong decision: press <b class="gd-ui">Undo</b> on the photo (the photo as it was comes back, Plate not checked), or <b class="gd-ui">Not a plate: no plate visible</b> on a cover put where there is no plate.</p><p class="gd-p">To cover a plate yourself, press <b class="gd-ui">Cover the plate</b> on the photo. The editor opens right under it.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Check the box over the plate, or press <b class="gd-ui">Suggest the plate</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Drag over a plate to draw a box. Drag a box to move it, or its corner to resize it.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The plate is blurred so no character can be read, only over the plate itself, with rounded corners and a soft edge. Nothing is drawn on a plate. A car with no front plate gets no box there. The studio photos Gemini makes have no plate at all: it is taken off cleanly, and a bumper without a plate is left as it is.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Save the covered photo</b>. <b class="gd-ui">Clear the boxes</b> starts over.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">No plate in the shot? Press <b class="gd-ui">No plate visible on this photo</b>.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/listings/704abf3d-8905-443d-a157-d52769cf7449</span></div><div class="gd-imgwrap" style="aspect-ratio:690/703"><img src="/guides/img/admin-11-plate-editor-desktop-4219ad93.jpg" alt="" loading="lazy" decoding="async" width="690" height="703"><span class="gd-pin" style="left:42.5%;top:83.8%" aria-hidden="true">1</span><span class="gd-pin" style="left:49.6%;top:29.9%" aria-hidden="true">2</span><span class="gd-pin" style="left:4.3%;top:77.4%" aria-hidden="true">3</span><span class="gd-pin" style="left:15.5%;top:83.8%" aria-hidden="true">4</span><span class="gd-pin" style="left:18.1%;top:91.2%" aria-hidden="true">5</span></div></div></figure></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>The covered photo replaces the public one; the original is kept privately. Keyboard: N adds a box, the arrows move it, Shift and the arrows resize it, Delete removes it.</div></aside></section><section class="gd-task" id="fleet-and-listings-publish" data-gd-task><h2 class="gd-h2">Publish</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A real car that is not on the site is a line on To do: press <b class="gd-ui">Set rates and publish</b>. The daily rate is filled in (the car&#39;s own, or the suggested rate from similar cars or the class); change it if you like and press <b class="gd-ui">Publish now</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">On the car itself, the Listing tab has <b class="gd-ui">Publish now</b>; each open item of its checklist has a button to where it is done.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">From a listing review: press <b class="gd-ui">Approve and publish</b>, <b class="gd-ui">Approve, publish later</b>, or <b class="gd-ui">Send back</b> with what to fix.</div></li></ol></div><aside class="gd-box gd-box--warn"><span class="gd-lbl">Watch out</span><div>The plate check never holds a car back: a real photo whose plate is not checked stays private (the other photos, or the sample photos, show instead) and goes public by itself once its plate is covered or marked not visible. Listings already live show &quot;Plate not checked&quot; on such photos.</div></aside></section><section class="gd-task" id="fleet-and-listings-photos-filed-under-the-wrong-shot-and-interior-windows" data-gd-task><h2 class="gd-h2">Photos filed under the wrong shot, and interior windows</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On the Photos card, each shot lists its photos. A photo filed under the wrong shot: press <b class="gd-ui">Remove</b> under it, then <b class="gd-ui">Remove it</b>. The shot is free again: take or pick the right photo. The removed photo is kept privately and the removal is in the history. A live listing&#39;s photos change in the review instead (Reject).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Dashboard and seat photos: what shows through the windows is replaced by the studio background when the cut is clean (a quality check: some but not most of the frame seen through, high in the frame, a few clean regions, sharp edges). Otherwise the windows are blurred, and the photo is marked windows blurred. Nothing to do.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A car with 2 seats or fewer needs no Rear seats photo.</div></li></ol></div></section><section class="gd-task" id="fleet-and-listings-a-listing-without-photos-yet-sample-photos" data-gd-task><h2 class="gd-h2">A listing without photos yet: sample photos</h2><p class="gd-p">A car can be listed before its photos are taken. Until then the site shows a sample photo.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Submit the listing without photos. The listing copy is still written for you from the car&#39;s details.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The car page and the car&#39;s card show a sample photo, captioned &quot;Sample photo&quot;, so renters know it is not this car. Staff see &quot;Using sample photos&quot; on the car and in Listings.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Publishing does not wait for a plate check: a sample photo has no plate.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Add the real photos when they are taken. Once real photos are approved they replace the sample at once; nothing else to do.</div></li></ol></div></section><section class="gd-task" id="fleet-and-listings-sample-photos" data-gd-task><h2 class="gd-h2">Sample photos</h2><p class="gd-p"><b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Sample photos</b>. The pictures a car shows until its real photos are in.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Every body type has a built-in picture (sedan, SUV, truck, van, coupe, hatchback, electric car).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Add your own: choose the Body type, and a Make and Model if the photo is of that exact model, pick the Photo, and press <b class="gd-ui">Add the photo</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The most specific photo wins: make and model, then make and body type, then body type. <b class="gd-ui">Turn off</b> or <b class="gd-ui">Delete</b> a photo you no longer want.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Cars using sample photos lists the cars still waiting for real photos. Each real car showing sample photos is also a line on To do, with <b class="gd-ui">Add photos</b>.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/settings/sample-photos</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/812"><img src="/guides/img/admin-36-sample-photos-desktop-55c64070.jpg" alt="" loading="lazy" decoding="async" width="1440" height="812"><span class="gd-pin" style="left:26.8%;top:28.9%" aria-hidden="true">4</span></div></div></figure></div></section><section class="gd-task" id="fleet-and-listings-publish-now-and-new-cars-published-by-themselves" data-gd-task><h2 class="gd-h2">Publish now, and new cars published by themselves</h2><p class="gd-p">Nothing between a new car and the site has to be finished first: the car goes on the site, and what is still open shows on its checklist.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program</b>, <b class="gd-ui">Publish new cars automatically</b> (on by default): a new real car goes on the site by itself as soon as it has its year, make and model and its rates, when it is added with rates, when its rates are saved, when it is added for an owner, or when an owner&#39;s application is approved.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Otherwise open the car: its Listing tab says why it is not on the site and has <b class="gd-ui">Publish now</b>. A car with no rates yet is published with the suggested rates (similar cars, else the class defaults in Program settings); change them later on the Rates tab.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Every real car has its listing from the moment it is added, as a draft. It shows in Listings and in Not on the site yet until it is published.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">An owner&#39;s own application waits for your decision before its car is published by itself; Publish now still works.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">A car taken off the site by staff, or scheduled for a later date, is never published by itself: press <b class="gd-ui">Publish now</b>.</div></li></ol></div></section><section class="gd-task" id="fleet-and-listings-the-checklist-what-is-still-open-on-a-listed-car" data-gd-task><h2 class="gd-h2">The checklist: what is still open on a listed car</h2><p class="gd-p">Open items never stop publishing. They show as warnings on the car&#39;s Listing tab and after Publish now.</p><div class="gd-tablewrap" tabindex="0" role="region" aria-label="Table"><table class="gd-table"><thead><tr><th scope="col">Item</th><th scope="col">What it means</th></tr></thead><tbody><tr><td>Paperwork</td><td>Ownership permit, registry forms, agreements signed, Forms C and D, upfront payment, registry visit, tracker, safety certificate</td></tr><tr><td>Insurance</td><td>Not on the fleet insurance policy yet: the car can be booked, but not handed over</td></tr><tr><td>Details</td><td>Colour, body, seats, gearbox: the car page leaves out what is missing</td></tr><tr><td>Photos</td><td>No real photos: sample photos stand in. A photo whose plate is not checked stays private until it is</td></tr><tr><td>No VIN yet</td><td>A car added by its plate alone: add the VIN when you have it</td></tr><tr><td>Possible duplicate</td><td>An open flag in Similar cars. Only Same car keeps the car off the site</td></tr><tr><td>Owner terms</td><td>The management fee (Revenue Share) and fees not set: a request uses the owner&#39;s terms or the standard grid</td></tr></tbody></table></div></section><section class="gd-task" id="fleet-and-listings-the-fleet-policy-rule-at-handover" data-gd-task><h2 class="gd-h2">The fleet policy rule at handover</h2><p class="gd-p">A program owner&#39;s car is listed and can be requested, offered and paid for while its paperwork is open. It is never handed over until the insurer confirms in writing that it is on the fleet insurance policy.</p><ul class="gd-ul"><li>Staff see a warning on a request and an offer for a car not on the policy yet.</li><li>The handover refuses the car until the insurer&#39;s confirmation is recorded (Owners and onboarding). The field app says so on the job.</li><li>Only real states keep a car off the site: retired, left the program, out of service, Turo only, bookings turned off, a self-managed owner in arrears, or a paused listing.</li></ul></section><section class="gd-task" id="fleet-and-listings-cars-on-sample-photos" data-gd-task><h2 class="gd-h2">Cars on sample photos</h2><p class="gd-p"><b class="gd-ui">Cars</b>, <b class="gd-ui">Listings</b> ends with <b class="gd-ui">Cars on sample photos</b>: each real car whose page still shows sample photos, with its newest handover photos (the check-in and check-out photos field staff take).</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Where a handover photographed the car, press <b class="gd-ui">Use the handover photos</b>. They go into the car&#39;s listing as if taken on the capture screen.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">When every required shot is there, the listing is submitted: Gemini makes each photo from the original, then the listing waits for your review like any other.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A car with no handover photos yet gets them at its next handover, or press <b class="gd-ui">Start a listing</b> and take them.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>The listing photos use no Cloudflare image processing: Gemini makes every photo and the site makes the sizes.</div></aside></section><section class="gd-task" id="fleet-and-listings-a-car-s-registration-and-documents" data-gd-task><h2 class="gd-h2">A car&#39;s registration and documents</h2><p class="gd-p">Open the car, then <b class="gd-ui">Owner &amp; documents</b>. The <b class="gd-ui">Registration</b> card:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Correct the <b class="gd-ui">VIN</b> (it is checked: 17 characters, the check digit, not on another car; decoded again for the body style and trim), the <b class="gd-ui">Year</b> and the <b class="gd-ui">Body style</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Type the <b class="gd-ui">Ontario permit number</b> and the date the <b class="gd-ui">Plate sticker expires</b>. Fleet gets a task 30 days and 7 days before; save the new date after the renewal and the task closes.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Under <b class="gd-ui">Documents</b>, choose the kind (<b class="gd-ui">Ownership permit</b>, Safety Standards Certificate, owner&#39;s insurance, other), pick the photo or PDF and press <b class="gd-ui">Upload</b>. The ownership permit clears that item of the owner&#39;s checklist.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">For the <b class="gd-ui">Safety Standards Certificate</b>, also type its number, the date it was issued and the date it expires. Fleet gets a task 30 days and 7 days before it expires; upload the new certificate with its dates and the task closes. It is a document on the car, not a service record, and nothing is billed to the owner.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Add a car</b> takes the ownership permit and the Safety Standards Certificate too, under <b class="gd-ui">Documents (optional)</b>.</div></li></ol></div></section><section class="gd-task" id="fleet-and-listings-a-car-added-under-the-wrong-owner" data-gd-task><h2 class="gd-h2">A car added under the wrong owner</h2><p class="gd-p">Open the car, Overview, <b class="gd-ui">Who supplies the car</b>, <b class="gd-ui">Move to another owner</b>. Choose the owner, or <b class="gd-ui">CarmaCars (owner not known yet)</b>: the car becomes a company car, with no owner schedule or terms.</p><ul class="gd-ul"><li>The car&#39;s unsigned owner application and vehicle schedule are withdrawn (kept in the history), and its draft owner invoices are deleted. Nobody is notified.</li><li>It is refused once anything for the car is signed, issued, paid or on a statement.</li></ul><h3 class="gd-h3">The VIN from the car, not typed</h3><p class="gd-p">Every VIN field (Add a car, Add a car for an owner, the car&#39;s <b class="gd-ui">Registration</b>, <b class="gd-ui">Start a listing</b>) has <b class="gd-ui">Scan the barcode</b> and <b class="gd-ui">Photo of the VIN</b>. Scan the barcode in the driver&#39;s door frame or at the bottom of the windshield: the phone&#39;s camera reads it by itself. Or take a photo of the VIN plate or sticker: the barcode in it is read first, else the photo is read for the printed VIN. The VIN is checked (17 characters, the check digit; I, O and Q become 1 and 0) and decoded as when you type it. Check it against the car before saving.</p><h3 class="gd-h3">Photos in any order</h3><p class="gd-p"><b class="gd-ui">Add photos</b> on the listing takes any number of photos at once from the camera roll. Each is sorted to its shot by itself (front three-quarter, sides, rear, dashboard, seats and the rest); a shot that already has its photo sends the new one to the extra photos, so nothing is replaced by accident. The shots are a guide, not a rule: a listing is complete with 10 photos that can go on the site and one outside photo for the cover. Outside photos get the studio background: the car is cropped to its edges and placed big in the frame with its wheels on the floor and a soft shadow under the tyres, and any corner watermark or caption beside the car is left out. Inside and detail photos are kept as taken; when one has a watermark, a logo or caption text on it, the edge with the mark is cut off by itself, and a photo whose mark cannot be cut off (one in the middle) stays off the site until you replace it. <b class="gd-ui">Cover the plate</b> opens on every outside photo with the plate box suggested; check it and save.</p><p class="gd-p">Outside photos made before the newest framing (the car small in the frame, or without the model&#39;s name behind it) are made again with <b class="gd-ui">Frame the outside photos again</b> above the photos of the listing, then <b class="gd-ui">Yes, frame again</b>. The cover and the main outside views get the model&#39;s name lettered behind the car, as on the sample photos (for example CLA, C CLASS, AMG GT). The photos leave the site until their plates are checked again: the plate box is suggested on the new photos; check each and cover it. On a published listing each goes back on the site once its plate is checked.</p></section><section class="gd-task" id="fleet-and-listings-showroom-photos" data-gd-task><h2 class="gd-h2">Showroom photos</h2><p class="gd-p">Outside photos go in the CarmaCars showroom by themselves. When a real photographed room is stored (dealership or studio photos licensed for commercial use, fetched once from Wikimedia Commons with their author and licence kept), the car stands in it: about 70% of the width, its wheels on the room&#39;s floor, a soft shadow and a faint reflection under it, its light matched to the room, and no sign or lettering on the real wall. Program settings &gt; Listings has the switch (Photographed showroom rooms, on), the car&#39;s width and the cut-out quality floor: a cut-out that is not clean enough (pieces, a blurry or ragged edge) is never placed in a room, the real photo is used instead (its plate covered as usual) and the photo says so. Without a stored room it is the drawn dark showroom: a simple dark dealership with linear lights in the ceiling, a slatted wood wall between two light strips with a big lit CarmaCars sign, and a polished dark floor with the car&#39;s reflection and a shadow under each tyre. Every angle of a car is in the same room, and the cover has the model&#39;s name in metal letters on the wall under the sign. The image model may relight the car or turn it slightly; a photo that shows another car, model or colour is not used. <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program settings</b> &gt; <b class="gd-ui">Listings</b> has the switch (Showroom photos, on), the image model that makes the photos look photographed, and its daily limit. Past the limit, or when the image model is not available, the site makes the showroom itself for free, and the photo says why under it.</p><ul class="gd-ul"><li>A car whose photos were made on the black studio: press <b class="gd-ui">Apply showroom to this car</b> above its photos, then <b class="gd-ui">Yes, apply</b>.</li><li>Every car at once: <b class="gd-ui">Listings</b> &gt; <b class="gd-ui">Showroom photos</b> &gt; <b class="gd-ui">Apply showroom to every car</b>, then <b class="gd-ui">Yes, every car</b>.</li><li>Under a photo in the showroom: <b class="gd-ui">Redo</b> makes it again, <b class="gd-ui">Back to the original</b> puts back the version before the showroom.</li></ul><p class="gd-p">A car that stays where it was keeps its plate check. When the image model made the photo, check the plate again: the photo is off the site until you do. Photos made in the first showroom are made again in the new one with <b class="gd-ui">Apply showroom to this car</b> or <b class="gd-ui">Apply showroom to every car</b>.</p></section><section class="gd-task" id="fleet-and-listings-failed-photos" data-gd-task><h2 class="gd-h2">Failed photos</h2><p class="gd-p">The site makes the photo sizes itself: the image service is asked only to cut the car out (<b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program settings</b> &gt; <b class="gd-ui">Listings</b>: the switch to let the image service make every photo step is off). When the image service is busy or over its allowance, the photo still goes on the site from the original and is made again later. A listing marked Failed has <b class="gd-ui">Retry failed photos</b> in its note; <b class="gd-ui">Retry failed photos</b> at the top does every listing. They are made again a few at a time, and the listing leaves Failed when they are done.</p></section><section class="gd-task" id="fleet-and-listings-the-primary-photo-is-always-the-front-exterior-release-43" data-gd-task><h2 class="gd-h2">The primary photo is always the front exterior (release 43)</h2><p class="gd-p">The first photo of every car on the site, in the cards, the feeds and the Marketplace kit is its exterior at the standard angle (front three-quarter, in the dark showroom). An inside photo is never ahead of an outside one, and the cover mark follows by itself whenever photos are added, made again or reordered.</p><ul class="gd-ul"><li><b class="gd-ui">Primary photo is not exterior</b> is a flag and a filter in <b class="gd-ui">Cars</b> &gt; <b class="gd-ui">Vehicles</b>: it marks a car whose first photo is an inside one because its best outside photo is not on the site yet, or it has none. Add or approve an outside photo and the flag clears by itself.</li><li><b class="gd-ui">Redo photos with Gemini</b> on the car page makes every photo of the car again from its original with Gemini, and generates its missing angles. A photo Gemini cannot make well stays off the site, flagged. It needs the image model switched on in Program settings, Listings.</li><li>The same press checks the car&#39;s <b class="gd-ui">Other detail</b> photos again: an outside view filed there is moved to the outside photos (the front three-quarter becomes the first photo) and made in the showroom. This is what clears the flag on a car that showed nothing to redo.</li><li>Every outside photo has the same room behind it: Gemini replaces the whole background from the original photo.</li><li>Every plate is blurred; nothing is drawn on it and there is no text anywhere else. Inside photos stay sharp from front to back.</li><li><b class="gd-ui">Redo every car with Gemini</b> (Listings, Showroom photos; Admin and Fleet) is the same as <b class="gd-ui">Redo every car</b> on the Photo standard card.</li></ul></section><section class="gd-task" id="fleet-and-listings-the-photo-standard-every-photo-made-by-gemini-release-45" data-gd-task><h2 class="gd-h2">The photo standard: every photo made by Gemini (release 45)</h2><p class="gd-p">Every listing photo is made by Gemini from the original photo, never from a cut-out. Outside photos get their whole background replaced by the CarmaCars showroom, with nothing of the place they were taken in left. Inside photos are cleaned up (no clutter) and sharp from front to back. Every plate is blurred so no character can be read; no plate is drawn and there is no text anywhere else on the photo.</p><ul class="gd-ul"><li><b class="gd-ui">The check.</b> A second Gemini look compares each new photo with the original and refuses it when the old background shows, the car is warped, another colour or model, has parts added or missing, a plate can be read, or there is text anywhere. The site also checks the edges are the dark showroom. A refused photo is made again, twice; then it stays off the site and is counted as flagged.</li><li><b class="gd-ui">Missing angles.</b> Every car shows the standard set: front three-quarter, front, side profile, rear three-quarter, rear, dashboard, front seats, rear seats and trunk. An angle the car has no photo of is generated by Gemini from the car&#39;s own photos, in the same showroom, and marked <b class="gd-ui">AI generated</b> on the listing (staff only). A real photo of that angle replaces it by itself.</li><li><b class="gd-ui">The order.</b> The front three-quarter is always first, then the other outside photos, then the inside ones. A car whose first photo would be an inside one shows no photos and cannot be published until it has an outside one; its front three-quarter is generated first.</li><li><b class="gd-ui">By itself.</b> Every 5 minutes the job brings the next cars to the standard, newest listed cars first, until every car is done (about a day for the whole fleet). A photo already at the standard is never made again unless you ask. <b class="gd-ui">Program settings</b> &gt; <b class="gd-ui">Listings</b>: the daily Gemini limit (2000 calls), the calls kept for new uploads (50) and the switch.</li><li><b class="gd-ui">Listings</b> &gt; <b class="gd-ui">Photo standard</b> (Admin and Fleet) shows each car: photos at the standard out of all, AI angles, flagged photos and the last run. <b class="gd-ui">Redo this car now</b> makes all of its photos again at once; <b class="gd-ui">Redo every car</b> makes every photo of every car again. <b class="gd-ui">Redo photos with Gemini</b> on a car page does the same as Redo this car now.</li></ul></section><section class="gd-task" id="fleet-and-listings-the-first-photo-plain-with-a-model-or-a-flyer" data-gd-task><h2 class="gd-h2">The first photo: plain, with a model, or a flyer</h2><p class="gd-p">On a listing, under <b class="gd-ui">First photo</b>, choose what shows first on the site and in the Marketplace kit. Switch any time; the other photos stay as they are.</p><ul class="gd-ul"><li><b class="gd-ui">Plain car</b>: the cover photo as it is (the default).</li><li><b class="gd-ui">With a model</b>: a car-show photo made by the image model, with a fully clothed adult model beside the car. It needs the image model; until it is made (or when the image model is not there) the plain cover shows, and the listing says why.</li><li><b class="gd-ui">Flyer</b>: the cover photo with a band like a printed flyer: the car, the price a day from its live rates, the call to action, a badge and the logo. When the price, the words or the cover photo change, it is made again by itself within 10 minutes; the plain cover shows meanwhile.</li></ul><p class="gd-p"><b class="gd-ui">Make it again</b> makes the chosen one again. The words of the flyer and the description of the model are in <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program settings</b> &gt; <b class="gd-ui">Listings</b> (First photo &quot;flyer&quot; and First photo &quot;with a model&quot;); {car}, {price}, {weekly} and {monthly} are filled for each car.</p></section><section class="gd-task" id="fleet-and-listings-marketing-photos-in-other-scenes" data-gd-task><h2 class="gd-h2">Marketing photos in other scenes</h2><p class="gd-p">For Marketplace and social posts, a car&#39;s outside photos can be made again in other scenes. The website keeps its own photos in the dark showroom: a marketing set never replaces them.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On a listing, under <b class="gd-ui">Marketing photos</b>, choose a scene, or <b class="gd-ui">Mix: a different scene on each photo</b>, and press <b class="gd-ui">Make the marketing set</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The copies show as they are made. The dark showroom and the plain white studio are made by the site when the image model is not there; the photographic scenes (a bright showroom, a city street at night, the Toronto waterfront, a parking garage, Highway, a scenic road, Brick building) need the image model, and say so on the copy when it is not there.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Download (ZIP)</b> takes the set; the Marketplace kit&#39;s <b class="gd-ui">With scenes (ZIP)</b> takes the same set.</div></li></ol></div><p class="gd-p"><b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program settings</b> &gt; <b class="gd-ui">Marketing scenes</b> lists the scenes. A scene made in a real place has a photo of that place: Brick building picks its photo by itself: the widest outside photo, as taken, of the shareholders&#39; own cars. To use another, press <b class="gd-ui">Change the reference photo</b> and pick one (the shareholders&#39; cars&#39; photos come first), or upload one. The scenes&#39; names and words are in the <b class="gd-ui">Marketing scenes</b> setting.</p></section><section class="gd-task" id="fleet-and-listings-extra-photos" data-gd-task><h2 class="gd-h2">Extra photos</h2><p class="gd-p">A photo that fits no shot is an extra photo. Under the shots, <b class="gd-ui">Extra outside photos</b> (put on the studio background) and <b class="gd-ui">Extra inside and detail photos</b> (touched up) each take any number at once. They count toward the 10 photos, get the same plate check, and come after the standard shots on the car&#39;s page.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">In the review, <b class="gd-ui">Extra photos, in their order on the car page</b> lists them.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Drag a photo by its handle (⋮⋮), or press <b class="gd-ui">Earlier</b> or <b class="gd-ui">Later</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Save the order</b>.</div></li></ol></div></section><section class="gd-task" id="fleet-and-listings-fix-a-cut-out" data-gd-task><h2 class="gd-h2">Fix a cut-out</h2><p class="gd-p">When the background removal cuts badly (a mirror or a wheel missing, background left beside the car), press <b class="gd-ui">Edit the cut-out</b> under the outside photo.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Cut-out</b> shows the car over the photo as taken, shown faintly. Choose <b class="gd-ui">Erase</b> and brush over what should go, or <b class="gd-ui">Restore</b> and brush over what the cut-out took off. Set <b class="gd-ui">Brush size</b> and <b class="gd-ui">Zoom</b>; when zoomed, <b class="gd-ui">Move the view</b> pans. <b class="gd-ui">Undo</b> takes back the last stroke.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">On the studio</b> shows the car on the studio background. Drag the car to move it and use <b class="gd-ui">Size</b> to make it larger or smaller. <b class="gd-ui">Centre and full size</b> puts it back.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Save as a new version</b>. The photo is made again in about a minute; the version before and the photo as taken are kept. <b class="gd-ui">Reset to the automatic cut-out</b> starts again from the automatic one.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>If the car did not move, the plate check carries over: a photo marked no plate visible stays so, and a covered plate is covered again on the new photo when the review is open. If the car moved, check the plate again. A photo made before cut-outs were kept shows <b class="gd-ui">Make the cut-out</b> first; the editor opens by itself when it is ready.</div></aside><p class="gd-p">Every photo also gets a light touch-up by itself (exposure, levels, a little contrast and colour, mild sharpening), never enough to change the paint colour or hide a scratch. Turn it off for one photo with <b class="gd-ui">Use original colours</b> under it (the photo is made again; approve it again), or for every photo in Admin &gt; Settings &gt; <b class="gd-ui">Program settings</b> (Listings) with <b class="gd-ui">Auto-enhance listing photos</b>. The photo as uploaded is always kept.</p></section><section class="gd-task" id="fleet-and-listings-import-photos-from-a-google-drive-link" data-gd-task><h2 class="gd-h2">Import photos from a Google Drive link</h2><p class="gd-p">The owner often hands over a car&#39;s photos as a public Google Drive folder, or one big folder with a folder per make and then per car. You do not download them: paste the link.</p><p class="gd-p"><b class="gd-ui">One car.</b> On the car&#39;s listing, under the capture, <b class="gd-ui">Import photos from a Google Drive link</b>. Paste the folder link (shared with Anyone with the link) and press <b class="gd-ui">Import the photos</b>. Every photo in the folder, and in the folders inside it, is added to this car as if you had pressed Add photos: each is sorted to its shot (else filed as an extra photo, in file-name order), put on the studio background and checked for its plate. The box under the link, <b class="gd-ui">Submit the listing for processing when its photos are in</b>, is on by default.</p><p class="gd-p"><b class="gd-ui">Many cars.</b> <b class="gd-ui">Cars</b> &gt; <b class="gd-ui">Import photos from Drive</b> (a button on Vehicles). Paste the top folder&#39;s link and press <b class="gd-ui">Read the folder</b>. The page walks every folder and proposes a car for each folder that holds photos, from the year, make, model, colour and plate in the folder names (the make folder above counts; 01 Motors partner cars come first). Check the table: tick or untick <b class="gd-ui">Import</b>, change the car in the list (the likely cars come first), leave out a folder with <b class="gd-ui">Do not import this folder</b>. A line marked <b class="gd-ui">Check this one</b> matched two alike cars. Then press <b class="gd-ui">Import N photos from M folders</b>.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The page follows the import by itself. You can leave it and come back: it runs in the background.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The end shows the summary: imported, skipped and failed, and why for each (a file over 15 MB, a file that is not a photo, the same photo already on the car, a folder not shared).</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Try the failed photos again</b> takes only the ones that failed. Pressing Import on the same link again never adds a photo twice: a Drive file already on the car is skipped, and so is the same picture under another name. A photo you took off the car can be imported again.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>JPG, PNG, HEIC and WebP only (HEIC and WebP are made JPEG first). At most 15 MB a photo, 600 photos, 400 folders and 4 GB in one import. Drive is asked politely, one photo at a time; a big import takes a while.</div></aside><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Without a key, Drive shows only the first 50 files of a folder on its public page; a folder with more is read in full when Drive allows it. In <b class="gd-ui">Settings</b>, the <b class="gd-ui">Photo import from Google Drive</b> box takes a Google API key with the Drive API on (after it is saved only its last 4 characters are shown, and it is never written to the change log): with it, folders of any size are read and photos download without Drive&#39;s warning pages.</div></aside></section><section class="gd-task" id="fleet-and-listings-test-bookings-and-deleting-a-car" data-gd-task><h2 class="gd-h2">Test bookings and deleting a car</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On a booking made only to try the site, press <b class="gd-ui">Mark as a test booking</b> (Admins only; the reason is optional). <b class="gd-ui">Make it a real booking again</b> undoes it.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">A car whose bookings are all test bookings can be deleted: the test bookings and their test payments go with it, and a copy is kept in the archive of deleted requests.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A car with a real booking cannot be deleted.</div></li></ol></div></section><section class="gd-task" id="fleet-and-listings-pickup-from-owner-and-return-to-owner-release-28" data-gd-task><h2 class="gd-h2">Pickup from owner and return to owner (release 28)</h2><p class="gd-p">On a car&#39;s page, <b class="gd-ui">Pickup from owner and return to owner</b> records the car&#39;s condition when CarmaCars picks it up from its owner or gives it back: the date and time, km, fuel, many photos at once with the suggested angles, and notes. <b class="gd-ui">Add photos</b> adds more to a record later. The owner sees these records read only on the car&#39;s page in their portal. They are the baseline condition for any dispute.</p></section><section class="gd-task" id="fleet-and-listings-incident-cards-release-34" data-gd-task><h2 class="gd-h2">Incident cards (release 34)</h2><p class="gd-p"><b class="gd-ui">Cars</b> &gt; <b class="gd-ui">Vehicles</b> &gt; <b class="gd-ui">Incident cards</b> prints the card for each car: what to do in an accident or a breakdown, the support number from Settings, a roadside number when there is one, a QR code to report it in the app, and the fleet insurance slip. Open a car and press <b class="gd-ui">Incident card</b> to print only that car; on the list, <b class="gd-ui">Print all cars</b> prints them all, two cards to a Letter page with crop marks, ready to laminate. Under Fleet insurance policy press <b class="gd-ui">Add the policy</b> (the insurer, the policy number, the dates, the named insured, the roadside number on the slip) and choose the uploaded slip if you have one: it is printed as it is, otherwise the fields are. The card never shows a premium. Fleet staff print the same cards from their portal.</p></section><section class="gd-task" id="fleet-and-listings-field-jobs-shifts-and-who-gets-a-job" data-gd-task><h2 class="gd-h2">Field jobs, shifts and who gets a job</h2><p class="gd-p"><b class="gd-ui">Cars</b>, then <b class="gd-ui">Field jobs</b>, is the board Fleet uses, with every action Fleet has. Shifts are paused (release 50): none is published by itself (Program settings, Shifts published by themselves, off), the open shifts nobody claimed were cancelled, and the claimed ones stay with their jobs. <b class="gd-ui">Publish shifts</b> still adds one by hand. A job goes on a shift somebody works first (a person on it who has passed the academy basics), else on an open shift; a job on a shift nobody works moves within the hour once a worked shift is near. A job with no shift near stays unassigned, and those with nobody to work them give Fleet one To do, <b class="gd-ui">field job(s) have no shift anybody works</b>. Every job still goes on a shift and to its person (Who gets an automatic job: the least busy): a shift of its own day first; on a day without one, a pickup goes on the shift before it and a return on the shift after it; work not done when a shift ends moves to the next shift every hour. Switched back on, shifts are published by themselves from the shift template (one shift of 10:00 to 17:00 every second day by default, 14 days ahead, only forward from the latest shift), with a shift of its own for any handover or return no shift covers, and a shift you cancel is not published again. Field staff take them. <b class="gd-ui">Missing check-in and check-out</b>, on the same page, lists every past rental without its photos and readings, with <b class="gd-ui">Give to field staff</b>. Jobs go on shifts, not on people: each job is put on the shift covering its time (or that day&#39;s), whoever holds the shift does it (several people share the jobs, least busy first), a shift nobody holds keeps its jobs for whoever claims it, and work lands only on days with shifts (work due on a day without shifts moves to the day before, or to the next day with shifts when it comes in on the day; the booking&#39;s own times never change). A booking whose handover or return falls on a day with no shifts shows a warning on the board and on the booking. <b class="gd-ui">To a shift</b> moves a job to another shift. You can give a job to a field person on a shift that day or to an Admin, take it off with <b class="gd-ui">Unassign</b> (tick <b class="gd-ui">Tell them</b> to let them know), and an Admin who holds a job opens it on the field portal. A person who has not passed the academy cannot be given a job or take a shift. A shift with jobs and nobody on it within 24 hours alerts Fleet and the Admins once.</p><h3 class="gd-h3">Shifts in your Google Calendar (release 50)</h3><p class="gd-p">In Settings &gt; <b class="gd-ui">My profile</b> (and at the bottom of <b class="gd-ui">Field jobs</b>), <b class="gd-ui">Add shifts, townhalls, interviews and Admin calls to my calendar</b> gives you a private calendar link with every field shift, 14 days back to 60 days ahead: the day, the start and end (Toronto time), who claimed it or Open, the tasks on it and a link back to it. It also has the weekly townhall and the weekly Admin call (the next 8 of each) and every booked interview call with its time, the applicant&#39;s first name, the role and the call link. Each booked interview call also comes to every Admin once as a calendar invite by email, and again only if its time changes.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Add to my calendar</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Google Calendar</b>, then <b class="gd-ui">Add</b> in Google. Or <b class="gd-ui">Apple Calendar</b> or <b class="gd-ui">Outlook</b>, or <b class="gd-ui">Copy link</b> and add it in another calendar app by URL.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Google and Outlook refresh a subscribed calendar on its own schedule, every few hours, so a change can take that long to show.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Keep the link to yourself. <b class="gd-ui">Regenerate link</b> makes a new one and stops the old one; <b class="gd-ui">Turn off</b> stops it.</div></li></ol></div></section><section class="gd-task" id="fleet-and-listings-every-view-generated-from-the-car-s-photos-release-47" data-gd-task><h2 class="gd-h2">Every view generated from the car&#39;s photos (release 47)</h2><p class="gd-p">Every car shows nine generated views in the order of the sample photos: front three-quarter (always first, the cover), side profile, rear three-quarter, front, rear, dashboard, front seats, rear seats and trunk. Gemini makes each car from references; the site puts it on the same dealership background, so every car stands in the same room.</p><ul class="gd-ul"><li><b class="gd-ui">What Gemini is sent.</b> The car&#39;s listing photos (its exact colour, trim and wheels); when it has none of that side (outside or inside), its newest check-in and check-out photos instead (only as references: they are never shown on the site). Then the sample view of that angle (for the camera position only) and the stock photo of the model. Gemini makes the car alone on a flat key colour; it never draws the room. Plates taken off, no text, no logos added.</li><li><b class="gd-ui">The check.</b> A second Gemini look compares the result with the real photos (same car, colour, wheels and trim, nothing warped, not a render) and with the angle. A refused view is made again, twice, told what was wrong; still refused, it is flagged (release 50: only views that passed are on the site).</li><li><b class="gd-ui">The real photos.</b> They stay in the car&#39;s record and on the Admin car page, marked as they were; the site shows the generated view of an angle in place of the real one only once it has passed. Generated views are marked <b class="gd-ui">AI generated</b> for staff only.</li><li><b class="gd-ui">By itself.</b> Every 5 minutes the job takes the front three-quarter of every car first (newest listed first), then the other angles, within the daily Gemini limit (about a day for the whole fleet). <b class="gd-ui">Program settings</b> &gt; <b class="gd-ui">Listings</b>: the switch for the generated views.</li><li><b class="gd-ui">Listings</b> &gt; <b class="gd-ui">Photo standard</b> shows each car&#39;s <b class="gd-ui">Generated set</b> (views made out of nine, being made, flagged, and &quot;from check-in photos&quot; when those were used). <b class="gd-ui">Redo this car now</b> and <b class="gd-ui">Redo every car</b> make the generated views again too; the views on the site stay until the new ones pass.</li><li><b class="gd-ui">Showroom background plates</b> (<b class="gd-ui">Program settings</b>, Admin): the room for front, side and rear views. Gemini made them once and a second look confirmed each looks like a real photo. Upload a real photo of a showroom (empty floor in the middle, no people, cars, signs or logos) to replace one or all three; <b class="gd-ui">Make a new one</b> has Gemini make it again.</li></ul></section><section class="gd-task" id="fleet-and-listings-the-studio-set-every-car-photographed-the-same-way-release-4" data-gd-task><h2 class="gd-h2">The studio set: every car photographed the same way (release 48)</h2><p class="gd-p">Every car gets the same nine views, as if all were photographed in one studio on one day: the same angle, camera height, lens and framing for each view, the car facing the same way as the sample covers (the front three-quarter and the side with the nose to the left), plates taken off cleanly, the car itself unchanged.</p><ul class="gd-ul"><li>The scene: every car stands in the same scene so the covers line up as you scroll: the dark dealership with the CarmaCars sign on the wall by default, with the model&#39;s name on the wall behind the car on the first photo. <b class="gd-ui">Program settings</b> &gt; <b class="gd-ui">Listings</b>: the scene for every car. On a car, <b class="gd-ui">Studio photos</b> &gt; <b class="gd-ui">Scene</b> picks another for that car only (highway, brick building and the other marketing scenes).</li><li>No photo of an angle? Gemini makes it from the car&#39;s other photos. A car with no photo at all gets its outside views from the stock photo of its model, in its own colour.</li><li>One set everywhere: once a car&#39;s front three-quarter is made, the site shows only its made views, in the standard order, the front three-quarter first: the same photo on the home page, the search cards, the car page, the partner feeds and in the sitemap. The real photos stay in the car&#39;s record.</li><li>The check: Gemini checks each view against the car&#39;s own photos: the same car (model, colour, wheels), the right angle, the nose the right way, the old background gone (the site also measures it), no readable plate. Smaller doubts (framing, a part the photos do not show) stop only the first two tries.</li><li>On a car, <b class="gd-ui">Studio photos</b> shows each view beside the car&#39;s own photos of that angle, marked <b class="gd-ui">AI</b>. <b class="gd-ui">Make again</b> makes one view again; <b class="gd-ui">Take off the site</b> and <b class="gd-ui">Put on the site</b>.</li><li><b class="gd-ui">Listings</b> &gt; <b class="gd-ui">Photo standard</b> shows the fleet&#39;s progress: views made out of all, cars with their studio cover, and about how many days are left at Gemini&#39;s daily limit.</li><li>Marketing set: <b class="gd-ui">Make the marketing set</b> uses the studio views (the same angle and cover as the site) in the scene you choose, plus up to three lifestyle shots: an adult model with the car, styled like a luxury car advert, always fully dressed and tasteful. Each is marked <b class="gd-ui">AI</b>; tick <b class="gd-ui">In the ZIP</b> for the photos you want in a post. A lifestyle shot Gemini declines is skipped.</li><li>Background plates (<b class="gd-ui">Program settings</b>, Admin): one set per scene. Choose the scene, then upload a real photo of the place to replace one or all three.</li></ul></section><section class="gd-task" id="fleet-and-listings-studio-renders-first-release-48" data-gd-task><h2 class="gd-h2">Studio renders first (release 48)</h2><ul class="gd-ul"><li>Every car gets the full studio set made from its own photos: same colour, wheels and trim, the same framing for every car.</li><li>On the site the views come first, in the sample photos&#39; order: front three-quarter (the cover), side profile, rear three-quarter, front, rear, dashboard, front seats, rear seats, trunk. Up to six of the car&#39;s real outside photos follow, each cut out on the same dealership background. The real photos themselves stay in the car&#39;s record.</li><li>A render goes live as soon as it passes the photo check. There is no approval step. To change one, open the car, <b class="gd-ui">Studio photos</b>, then <b class="gd-ui">Make again</b> or <b class="gd-ui">Take off the site</b>. Taking the side profile off makes the next render the cover.</li><li>The car page says <b class="gd-ui">Rendered photos</b> above the gallery, with <b class="gd-ui">See its real photos</b>.</li><li>New cars get their renders by themselves. To do every published car now: <b class="gd-ui">Listings</b>, <b class="gd-ui">Photo standard</b>, <b class="gd-ui">Render every published car</b>. The line beside it shows how many cars are done. It works within the image model&#39;s daily limit.</li><li>When a car&#39;s set is live, the owner gets an email and an alert (&quot;Your car has new studio photos&quot;), and Fleet gets &quot;Studio photos live&quot; in the next digest. Look the photos over.</li><li>The Cars filter lists one model per family (for example CLA-Class or 3 Series). The trim shows on the car. A car whose model family is not recognised is listed in <b class="gd-ui">Data health</b>: fix the typo, or ask for the family to be added.</li></ul></section><section class="gd-task" id="fleet-and-listings-one-look-studio-renders-only-release-50" data-gd-task><h2 class="gd-h2">One look: studio renders only (release 50)</h2><ul class="gd-ul"><li>Once a car has a studio view that passed, the site shows its studio views: the car page, the cards, the landing and area pages, the partner feeds, the social preview image and the car picture in emails. The car&#39;s own photos are shown only cut out on the studio background.</li><li>The studio (R50 hotfix 2): the site checks that the background is one flat key colour and the whole car is in the frame, before anything else is paid. Then Gemini checks the car, the view, the way the nose points and the plates against the real photos. Then the site cuts the car out and puts it on the dealership background with the CarmaCars sign, at its view&#39;s size and place. The background is one image, exactly the same for every view of every car (no car name on the wall).</li><li>The views are exactly the sample photos&#39; angles, in the same order: front three-quarter (the cover), side, rear three-quarter, front, rear, dashboard, seats, wheel. A view the car has no photo of is made by Gemini from the car&#39;s other photos (its listing photos, else its check-in and check-out photos), the same paint, rims and trim. Then up to six of the car&#39;s real outside photos follow, each cut out on the same background. A refused view is made again, told why, after 20 minutes, then an hour; after three tries it is flagged with the reasons on <b class="gd-ui">Photo standard</b>.</li><li>Home, heroes and sample cards: where a section or a card shows a sample car, a real car takes its place only as a cutout (the car alone on the section&#39;s own picture, or on the studio background on a card), never its full photo with its background.</li><li>The cost guard: Each Gemini image counts in the daily photo budget (Program settings). One view gets at most 3 image calls a day. When the last 24 hours took more than 8 image calls for each view that passed, the studio pauses for a day and the Admins get an alert. <b class="gd-ui">Photo standard</b> shows the calls, the spend and the pause; clear <b class="gd-ui">Listing photo r48 paused at</b> in Program settings to start again sooner. A Gemini check that gives no verdict is recorded with its cause (the error Google sent, an answer cut off, or no answer in time).</li><li>No view passed yet: the car shows its photos as before (its own photos, or the sample photos with their caption), never the empty studio. Its own photos stay in the car&#39;s record, for the views and for staff.</li><li><b class="gd-ui">Studio grid.</b> <b class="gd-ui">Listings</b> &gt; <b class="gd-ui">Photo standard</b> &gt; <b class="gd-ui">Studio grid</b> shows every published car&#39;s views side by side, with <b class="gd-ui">Live</b>, <b class="gd-ui">Being made</b>, <b class="gd-ui">Gate refused</b> or <b class="gd-ui">Flagged</b> and the reasons, so a view that drifts from the others is easy to spot. Use <b class="gd-ui">Make again</b> on the car&#39;s <b class="gd-ui">Studio photos</b> to redo one..</li></ul></section><section class="gd-task" id="fleet-and-listings-add-old-photos" data-gd-task><h2 class="gd-h2">Add old photos</h2><p class="gd-p"><b class="gd-ui">Cars</b> &gt; <b class="gd-ui">Check-in visits</b> &gt; <b class="gd-ui">Add old photos</b> is the same screen field staff, Fleet and customer service use: photos of an earlier check-in or check-out onto its booking, for every booking picked up or returned in the last <span class="gd-url">old_photos_days</span> (60), whoever handled it. One booking at a time, or <b class="gd-ui">A pile of photos</b> sorted by the time each was taken and the plate read from it. Each photo shows on the photo report as &quot;added later by&quot; the person with its capture time; nobody outside the team is told. The windows are in Settings &gt; Program settings &gt; Field jobs and handovers: <span class="gd-url">old_photos_days</span>, <span class="gd-url">old_photos_match_hours</span>, <span class="gd-url">old_photos_group_minutes</span>.</p></section>');
select app.guide_release_section('va', 'fleet', 'chapter', 'finance', 'You keep the cars moving: field jobs, daily checks, photo reviews after returns, and the listings with their duplicate check and plate covering. There is no commission for Fleet, but your help is credited on the booking (Helped by) and on your scorecard.

Your rail: Queue, Today, Field jobs, Field hours, Daily checks, Photo reviews, Calendar, Listings, Similar cars, Find a renter and Scorecard.

## Schedule field jobs

Every confirmed booking gets its handover (or delivery) and return (or pickup) jobs by itself, at the booking''s times and place, and put on a shift: the shift covering its time, or that day''s (see Shifts and who gets a job). The people on the shift share its jobs, least busy first. You check and change them.

1. Jobs, next three days: each with its place, its shift, its field staff and whether they acknowledged it. "Made from the booking" marks the ones made by themselves; when the booking moves, they move too, unless you changed them.
2. Change a job with **To a shift** (another shift), **Assign** or **Reassign** (a field person on a shift that day when the day has shifts, or an Admin), **Move** (time and place) or **Cancel**.
3. Handovers and returns without a job (when the automatic jobs are off, or one was cancelled) are listed first: press **Schedule**, the place filled in from the booking.
4. An Admin turns the automatic jobs or the assignment off in Settings > Program.

![](/guides/img/va-fleet-02-field-jobs-desktop-8e721230.jpg "desktop; size: 1230 565; address: carmacars.ca/va/fleet; pins: 1 17.9 51.3")


### Shifts in your Google Calendar

At the bottom of **Field jobs** (and on your **Profile**), **Add shifts, townhalls and interviews to Google Calendar** gives you a private link with every field shift, 14 days back to 60 days ahead: who claimed it or Open, the tasks and a link to it, and the weekly townhall. Press **Make my calendar link**, then **Add to Google Calendar** and **Add** in Google. Google refreshes it every few hours on its own. **Regenerate link** stops the old link; **Turn off** stops it.

## Shifts and who gets a job

Field staff take their shifts from the schedule published by itself: every hour, up to 14 days ahead, from the shift template in Program settings (one shift of 10:00 to 17:00 for one person, every second day), only forward from the latest shift already published. A handover or return no shift covers gets a shift of its own (90 minutes either side). A job is given by itself only to a field person who passed the academy and holds a shift that day, and work lands only on days with shifts.

1. On **Field jobs**, **Shifts, next seven days** shows each day and how many people are on a shift, and each shift its jobs (**Jobs on it**). A shift with jobs and nobody on it is marked; within 24 hours of its start you get an alert and a To do, once.
2. Need more? Press **Publish shifts**: the first day''s start and end, how many people, and for how many days the same hours repeat. A shift you cancel is not published again. Field staff take them on their phones.
3. **Add a person** puts someone on a shift and **Remove** takes them off. A person who has not passed the academy cannot take shifts or be given a job.
4. A shift nobody claimed keeps its jobs: field staff see them when they look for shifts to claim, and the one who claims it gets them. A shift given up or swapped takes its jobs along; a cancelled shift sends them to another shift.
5. Work due on a day with no shifts moves to the day before when it is known in advance, or to the next day with shifts when it comes in on the day. The job shows its planned day and keeps the booking''s real time; the renter''s times never change. A booking whose handover or return falls on a day with no shifts shows a warning: cover it, or move the booking time.
6. **Unassign** takes a job off its person and its shift; tick **Tell them** only if they should know. The Admins can be given a job too (no shift needed).

## Missing check-ins and check-outs

1. **Missing check-in and check-out** on Field jobs lists every past rental without its photos and readings (odometer, fuel, damage photos), closed bookings included.
2. Press **Give to field staff** and choose the person: they add the photos and readings from their Today page.

## Fleet map

At the top of **Field jobs**: every car on the map with its renter, booking, due-back time and state, the alerts, and the trips by booking, the same as the Admin''s. Every staff member sees the cars'' positions: customer service, Sales and Finance open the same map from **Find a car** (**Car map**), read only, and field staff under **Map**. Every car page and booking page shows **Where the car is**: moving or parked, when it last reported and **Open on the map**, or **No tracker yet**. Only Admins and fleet staff press **Seen** on an alert. Each owner sees where their own cars are, never the renter or the booking.

1. Press a car for its card: last report, odometer, fuel, tracker battery and the trip under way.
2. An alert (speeding, left Ontario or the zone, still driving after the return time, low or unplugged tracker, not reporting) also comes to your bell and as an urgent phone alert. Call the renter, then press **Seen**.
3. A car still driving after its return time: call, send the late notice and offer a paid extension, as for any late return.

## Field hours

Field staff clock in and out on their phones. You see who is clocked in and every shift of the two-week pay period, and you fix what they cannot.

1. Open **Field hours**. **Clocked in now** lists who is on, since when. **Earlier period** and **Later period** move between pay periods.
2. Someone forgot to clock out: press **Clock out for them**, set the time they finished and write the reason.
3. Someone forgot to clock in, or a time is wrong: **Add hours** enters a shift, **Change** fixes one and **Remove** takes one out. Each needs a reason; the change is kept in a log with what it was before.
4. Once an Admin approves the pay run of a period, its shifts are locked: ask the Admin. You see hours only, not rates or pay.

### Where they clocked in
The hours list shows where each person clocked in and out: a map link and the distance from the lot. A clock in or out over 500 m away, or with the location refused, is shown in bold with the reason the person wrote. Their location is asked only at those two moments, never in between.

## Daily checks

Twice a day: the opening check by 9:00 and the closing check by 18:00.

1. Open **Daily checks** and choose **Opening check** or **Closing check**.
2. Each line shows what was found. Tick OK, or Problem with a note.
3. Press **Save the opening check** (or **Save the closing check**). You can save it again.

![](/guides/img/va-fleet-03-daily-checks-desktop-be06d6c0.jpg "desktop; size: 1230 820; address: carmacars.ca/va/checks; pins: 1 6.5 15.4, 2 44.7 42.0, 3 64.2 94.0")

## Check a car out or in

Fleet, Sales and Customer service check cars out and in from the booking.

1. On a confirmed booking press **Check in (pickup)**; on a booking on rent, **Check out (return)**. Today lists the ones due, each with its button.
2. The checklist field staff use opens: readings (km and fuel or charge), the photo set with the plate and the gauges, damage close-ups and both signatures.
3. Afterwards press **Photo report**: times, Late by, kilometres, fuel, photos and the return charges. Fleet waives a charge with **Waive** and a reason.

## Photo reviews after a return

After each return, the field photo set waits under **Photo reviews**. Compare it with the pickup set. Press **Review done**, or **Ask for a re-shoot** if a photo is missing or unclear.

## Similar cars

A possible duplicate never keeps a car off the site: it shows on the car''s checklist until you decide. Only Same car takes it off.

1. Each flag shows the car, what it looks like (same VIN, plate, photo or specs) and the other car.
2. Compare the permit, the plate and the photos.
3. Press **Not a duplicate** with a note when they are different cars, or **Same car** when they are.

![](/guides/img/va-fleet-06-similar-cars-desktop-562b0382.jpg "desktop; size: 1230 460; address: carmacars.ca/va/similar-cars; pins: 1 23.6 30.4, 3 94.8 30.4")

## Rates and kilometres

From a listing, press **The car and its rates**, or open the car from Field jobs and its **Rates & fees** tab.

1. Type the rates an Admin set. Only the daily rate is needed; the others follow from it when empty. The weekend rate is a price per day for each day that starts on a Friday or Saturday.
2. Keep **Use the defaults** for the kilometres, or choose **Custom for this car**.
3. Check What renters pay under the fields, then press **Save the rates**. Rates, kilometres and deposit save together.
4. **Price limits**, below: the lowest and highest daily rate the owner accepts, read only. Offers, promo codes and lead-time pricing stay between them; an Admin or the owner changes them, and only an Admin allows one booking outside them.

## Listings and covering plates

1. Open **Listings**. A draft waiting shows Needs review. Open it.
2. The copy is written by itself (change a line only if you must: it is then kept). Check the photos: on each public photo, cover the plate or mark it not visible.

![](/guides/img/va-fleet-05-listings-desktop-d2672e0a.jpg "desktop; size: 1230 340; address: carmacars.ca/va/listings; pins: 1 54.5 49.1")

3. The listing''s Steps to go live says what is next: 1 Photos, 2 Cover plates, 3 Review, 4 Live on the site, each with its button. The plates are checked by themselves: a plate found is blurred (Covered automatically), a photo with none is marked No plate visible, and a photo the check is not sure of stays Plate not checked. **Undo** on a photo takes an automatic decision back. To cover one yourself, press **Cover the plate**: the editor opens under the photo; **Suggest the plate** asks for the box. A photo filed under the wrong shot: **Remove** under it on the Photos card, then take the right one.
4. Drag over a plate to draw a box; drag a box to move it, its corner to resize it.
5. Only a plate that is there is blurred, tight to the plate with a soft edge, so no character can be read (nothing is drawn on it; a car with no front plate gets no box there), then **Save the covered photo**.
6. No plate in the shot? **No plate visible on this photo**.

![](/guides/img/admin-11-plate-editor-phone-95d5afd2.jpg "phone; size: 390 776; pins: 3 52.6 78.9, 4 50.0 43.8, 5 61.5 62.1, 6 43.1 92.3")

> Watch out: The plate check never holds a car back: a photo whose plate is not checked stays private, and goes public by itself once it is covered or marked. The covered photo replaces the public one; the original is kept privately.

## Missing angles and short videos

On a listing, below First photo (Sales: in the Marketplace kit of the car).

1. A required angle with no photo? Fleet and Sales press **Make** and the angle (for example **Make Rear**): the image model makes the view from the car''s photos, within its free daily use. Check it is the same car, then **Approve** or **Reject**.
2. Press **Make a short video** for a 9:16 video of the car''s approved photos with the price and the call to action. Keep the tab in front until it says Saved, then **Download** it or schedule it on your Marketing page (Scheduled posts).

> Watch out: An AI view shows on the site after the real photos, labelled AI view. It is never the cover and never damage or condition evidence. A real photo always replaces it.

## Publish now

Customer service and fleet publish a car themselves; nothing has to be finished first.

1. Open the car from Listings or Field jobs. Its listing says why it is not on the site yet; press **Publish now**. With no rates yet it uses the suggested rates (similar cars, else the class defaults).
2. What is still open (paperwork, details, photos, No VIN yet for a car added by its plate, a possible duplicate) shows as warnings after Publish now and on the car. None of them stops publishing.
3. New cars with their rates usually go on the site by themselves (Publish new cars automatically, on by default). A car taken off the site by staff waits for Publish now.

> Tip: A car not on the fleet insurance policy yet can be requested, offered and paid for, but never handed over until the insurer confirms it. Requests and offers for such a car show a warning.

## Calendar sync with Turo and other platforms

**Fleet** > **Listings** > **Calendar sync**: a car listed on Turo or Getaround must never be booked twice.

1. Turo has no calendar link: Turo''s trip emails come in by themselves, find their car by themselves (Turo car number, plate, VIN, year, make, model, trim, colour, what earlier emails taught) and block it with the turnaround. Nothing to set up per car.
2. An email the reader cannot place waits as "Which car is this?": press **Which car is this?** and press the right car (best guesses first). It is remembered for that car''s next emails. If the dates or trip number are missing: **Add as a Turo trip** (choose the car, check the dates) or **Dismiss**. A trip whose email did not come: **Add a Turo trip** on the car.
3. Each Turo trip shows the guest''s name and phone when Turo''s email includes them. Contact a Turo guest only about their trip, never with promotions.
4. Turo cannot read our calendar: under "Block on Turo", block each CarmaCars booking on the car''s Turo calendar, then press **Done on Turo**. Dates that changed or a booking cancelled here show the dates to free on Turo.
5. Getaround, Google Calendar or another platform with a calendar (iCal) link: open **Add a calendar link**, choose the platform, paste it and press **Add the link**. Copy the car''s CarmaCars link for that platform with **Copy** and paste it into the platform''s calendar import.
6. A double booking raises an urgent task for you and an email: move, swap or cancel one trip. A link that stops working raises a task after 3 failed reads: copy it from the platform again.

### Add the photos and readings
A pickup or return recorded with the details later gives Fleet the task **Add the photos and readings for CC-...**. Open the booking and press **Add the check-in (or check-out) photos and readings**: the usual checklist opens without the ready check or the renter''s signature. Take the photos, the odometer, fuel, keys (and cleanliness at a return), sign and save. The task closes by itself; it cannot be closed by hand before.

## Bookings now

**Rentals** > **Bookings** opens on Now for fleet and customer service: the cars out with their renter and due-back countdown, coming back today and tomorrow (overdue first, in red), going out in the next 72 hours with what is ready, the money due in 7 days and the free cars. It refreshes by itself every 30 seconds. A booking listed as **Out (pickup not recorded)** left without a check-in: press **Mark picked up**, then add the photos, km and fuel from the task. A car overdue or due back today has **Returned** (here, on Today and at the top of the booking): give the return time (now, or earlier; lateness follows it) and the km and fuel if known. The overdue messages stop and the task for the photos is yours. The search above it finds any booking.

### The renter says the car is back

An urgent To do "The renter says the car is back" means the renter pressed **I''ve returned the car** on an overdue booking. Their overdue notices are paused. Open the booking, check the car (place, tracker, the renter''s photos), then press **Confirm** (correct the odometer, fuel or time first if needed; the trip is completed) or **Deny** with the reason (the renter is told and the notices start again).

**Start a listing** takes the VIN from the car: **Scan the barcode** in the door frame or under the windshield, or **Photo of the VIN**.

**Add photos** on a listing takes any number of photos at once, in any order: each is sorted to its shot. A photo that fits no shot goes in with **Extra outside photos** or **Extra inside and detail photos**; drag the extras into their order in the review and press **Save the order**. 10 photos and one outside photo complete the listing. Outside photos are framed big on the studio floor with a shadow under the tyres; a watermark or caption at a photo''s edge is cut off by itself. **Cover the plate** opens with the plate box suggested: check it and save. A car small in the frame, or no model name behind it: press **Frame the outside photos again** (then check the plates again). A bad cut-out (a mirror missing, background left): press **Edit the cut-out**, erase or restore with the brush, move or size the car on the studio, then **Save as a new version**. The version before is kept; if the car did not move, the plate check carries over. Every photo gets a light touch-up by itself; tick **Use original colours** under a photo to make it again without it. Outside photos go in the CarmaCars showroom: a real photographed dealership room when one is stored (the car about 70% of the width, its wheels on the floor, a soft shadow and a faint reflection; no logo on a real wall), else the dark drawn showroom (the logo on the wall, the model''s name behind the car on the cover). A cut-out that is not clean enough is never placed in a room: the real photo is used instead (its plate covered as usual), noted on the photo. A car still on the black studio: press **Apply showroom to this car**; **Listings** > **Apply showroom to every car** does every car. Under a photo, **Redo** makes it again and **Back to the original** puts back the version before. **Marketing photos** on a listing makes copies in other scenes for Marketplace and social posts (choose a scene or **Mix: a different scene on each photo**, then **Make the marketing set**); the website''s photos stay as they are. **First photo** on a listing chooses what shows first on the site and in the Marketplace kit: **Plain car**, **With a model** (the image model''s car-show photo, a fully clothed adult model beside the car) or **Flyer** (the price a day from the live rates, the call to action and the logo on the cover). Switch any time; until the chosen one is made the plain cover shows.
## One screen, many photos (release 28)

**Import photos from a Google Drive link** on a listing adds the photos of a public Drive folder to the car, sorted and processed like Add photos. **Listings** > **Import photos from Drive** reads a whole folder of folders (one per make, then per car), proposes the car for each folder, and imports once you confirm the table. The page follows the import and ends with what was imported, skipped and failed, and why. The same Drive file is never added twice. Customer service can import into a car whose listing is already started; Fleet and Admin can start one.

Check-in and check-out are one screen on the booking page: the time, km, fuel, many photos at once (tag angles if you like) and a note. The renter''s own photos join the same report; each photo shows who took it. On a car''s page, record **Pickup from owner** and **Return to owner** with photos: the owner sees them.

## Repair costs on a car

On a car''s page, **Kickbacks and repairs** lists its repair costs and the kickbacks partners paid on it. **Add a repair cost**: the date, the shop or another vendor, what was done, the amount and tax, who paid (CarmaCars, the owner or the insurer), the claim and a photo or PDF of the receipt.

## When a check stops the pickup or the return (release 33)
On the booking page, **What stops the pickup now** (or the return) lists each check that stops it, in plain words. When the trip must go ahead anyway, press **Ask an Admin to override the pickup** (or the return), give the actual time, the km and fuel if you know them, and why. An Admin gets an alert and approves in one tap; the pickup (or the return) is then recorded with the time you entered, and the booking''s history says who asked and who approved. You can cancel your request while it waits. A trip that happened and was never recorded: **Ask to record a past trip** with both times; once an Admin approves, the booking lands in Returned so the deposit can be settled.

## Incident cards (release 34)
**Cars**, then **Incident cards**, prints the card for the visor or the glovebox: what to do in an accident or a breakdown, our support and roadside numbers, a QR code to report it in the app, and the fleet insurance slip. On a car''s page, **Incident card** prints that car; on the list, **Print all cars** prints every car, two cards to a Letter page with crop marks. Laminate it and put one in each car. The insurance policy on the card is set by an Admin; until it is, the card tells the renter to ask for the slip. No price is ever printed on it.

## Government forms (release 35)
The official ServiceOntario forms of each owner''s car are on the owner''s page and the car''s page, under **Government forms**. Open a form, press **Change a value**, choose the box, type the value and the reason, and **Save**: the form is made again as a new version, and the earlier versions stay under **Versions** with their downloads. **Back to the records** undoes a change. A form signed in ink or filed is never changed. **Make again** keeps the values changed by hand unless you tick **Discard the values changed by hand**. **Owners**, then **Government forms**, opens the forms'' mapping (which value goes in which box): preview it on a sample car, write what you changed and save; every save is kept under **Earlier mappings**. Only the boxes are filled: the form''s own text and layout never change.

## Odometer and fuel at every check-in and check-out

Every check-in and check-out on one screen asks for two photos besides the others:

1. **Photo of the dashboard**: the odometer and the fuel gauge, from the camera roll or the camera. The site reads it and asks, for example, "Odometer 45,210 km, fuel 3/4: correct?". Press **Yes, correct**, or **No, I will type it** and type the odometer and pick the fuel in eighths.
2. **Selfie in front of the car**: taken now with the camera, never from the camera roll. A selfie without a fresh capture time is noted on the report for you to check; it never stops the check-in.

At the return the site compares with the pickup: km driven, km over the included allowance and the fuel difference. The extra km (the booking''s rate per km) are added to the booking by themselves. The fuel is prepared as a suggested line: the car''s tank x the fuel missing x the local pump price of its grade x 1.25, plus the $20 refuelling fee (an electric car: battery kWh x the charge missing x $0.40, plus the fee). You and Finance confirm it on the deposit review; no card is charged by it. The photo report shows both dashboard photos side by side with the readings and these charges.

## Change the car of a confirmed booking

A car with a problem before pickup? On the booking, press **Change the car**, choose a car free for the dates and say why. The price comes from the new car''s rate sheet; more to pay is left open for the renter, less becomes a refund for approval. The jobs move to the new car and the renter gets one email.

## An accident reported by a renter

A renter can report an accident from the accident card on their booking. It opens the incident with its first-response steps and your To do, and sends you an urgent alert (on duty) and to Admins: what happened, where, the photos and videos, the other party, the police report number, whether anyone is hurt and whether the car can be driven. Call the renter at once; a car that cannot be driven is already out of service with its calendar blocked.
## Payments and calls (release 35)
Fleet takes payments on a booking''s **Money** tab: text or email a pay link, charge the saved card when the renter agreed, hold the deposit, or record cash or an e-Transfer received (within your single limit; Finance gets a To do to check it). Refunds, captures and voids stay with Finance and the Admins.

Calls and texts about pickups, returns, deliveries and cars on rent come to Fleet first: the caller pop-up shows them, and **Field jobs** > **Calls and texts** is your inbox. A car late back has **Returning now** on its late panel: press it when the renter says they are on the way, and they get no more overdue reminders for that return time.

The official ServiceOntario forms of each owner''s car are on the owner''s page and the car''s page, under **Government forms**. Open a form, press **Change a value**, choose the box, type the value and the reason, and **Save**: the form is made again as a new version, and the earlier versions stay under **Versions** with their downloads. **Back to the records** undoes a change. A form signed in ink or filed is never changed. **Make again** keeps the values changed by hand unless you tick **Discard the values changed by hand**. **Owners**, then **Government forms**, opens the forms'' mapping (which value goes in which box): preview it on a sample car, write what you changed and save; every save is kept under **Earlier mappings**. Only the boxes are filled: the form''s own text and layout never change. The owner signs each form on screen: the page shows **Owner''s signature** beside the form (who, when, the version) and **Download the print-ready form** has no signature on it. A value changed after signing shows **Changed since signed** and the owner is asked to sign again.

## Close ended trips

A back-dated close sends the renter no email or text. Fleet gets a To do when a trip is still open 2 hours after its return time, and the morning digest lists how many are open.

**Field jobs** > **Close ended trips**: tick the trips that ended and were never closed, mark them returned on time or late (with the time), choose the deposit decision (deduct the balance owed, deduct the late fee, or release in full) and press **Close**. An expired card hold is settled by expiry at once. An Admin presses Release for the rest. On a booking, an expired hold after the return has **Mark settled (released by expiry)**.

## The primary photo (release 43)

The first photo of a car is always its front exterior. When a car shows the flag **Primary photo is not exterior** on the Vehicles list, its best outside photo is not on the site yet: add or approve one. **Redo photos with Gemini** on the car page makes every photo of the car again from its original with Gemini (the background replaced by the showroom, inside photos cleaned up and sharp, a plate blurred only where the car has one, tight to the plate) and generates the angles the car has no photo of, marked **AI generated**. A photo the check refuses three times stays off the site, flagged. Fleet also has the **Photo standard** card on Listings: each car''s photos at the standard, AI angles, flagged photos and last run, with **Redo this car now** and **Redo every car**. The whole fleet is brought to the standard by itself every 5 minutes, newest listed cars first.

## Field applicant calls (release 35)

Field applicants who pass the AI interview book a 10-minute interview date in the hour before the weekly townhall. **Field applicant calls** on your home page lists the six slots and who took each one.

## Value and fuel on the car page (release 35)

**Cars** > the car > **Overview** > **Value and fuel**:

- **Canadian Black Book value** (with the date checked) or an **Estimated value (when no Black Book)**: renters on credit card coverage are checked against it. With neither, they go to staff review.
- **Tank (litres)** and **Fuel grade** (regular, premium or diesel; empty uses the class), or **Battery (kWh)** for an electric car. Empty uses the default in Program settings.

Press **Save**. Customer service sees the card; only Fleet and an Admin change it.

## Shifts, delivery and fuel (release 35)

- The shift board shows each field person''s availability, the standing weekly shifts, who is under the minimum, and for each slot the people to ask. A shift nobody claimed 48 hours ahead alerts you.
- You can approve new staff at the fourth onboarding step, or reject with a reason.
- Delivery is priced by distance from 1940 Eglinton Ave E; the fuel line at the return is a suggestion from the tank and the pump price for you to check on the deposit review.
- An Admin can delete a car that has only test bookings; a car with a real booking stays.

## Calls first, texts after (release 37)

Your main priority is always to be on the phone with people.

1. Answer a ringing call before anything else, and return a missed call at once.
2. **Call before you text.** On a lead, a renter or a booking, **Call** is the first button and **Text** the second.
3. A text is a follow-up: after a call attempt (no answer, a voicemail left), or when the person asked for a text.
4. On your To do and on **Unanswered**, missed calls and call-backs are listed above unanswered texts.

## A lead you handle on a call (release 37)

When you answer or place a call with a lead, add a note on it, or create it from a call, the lead is yours for a limited time (15 minutes, as a Sales claim; an Admin can change it in **Settings** > **Sales**). Every call you handle adds the time again.

- Sales see **Being handled by** your first name and your function with the time, on the lead and in every list. They cannot claim it, call, text or email it, or set an outcome meanwhile, and **Next lead** skips it.
- Another customer service or Fleet person can still work it; their call or note takes the hold over.
- When it ends, the lead goes back to the salesperson who had a claim on it or who brought it, else to the open list. An Admin can **Release hold** earlier.
- A booking made from the lead is credited as always: customer service and Fleet get no sales commission for it.
- Nobody who has not finished onboarding holds a lead.

## Check-in and check-out on one screen (release 42)

**Start the check-in (pickup)** and **Start the check-out (return)** on the booking, and **Check in** or **Check out** on the To do list, open the same screen field staff use, made for a phone held in one hand:

1. Every part is on one page in the order you do it, with a green tick once it is complete: the ready check, the renter, licence and card (one tap each), the odometer, fuel and keys, the photos, damage, the tracker, then the signatures.
2. What is known is filled in: the odometer and fuel from the Tracker when it reported in the last 30 minutes (else from the car''s last report), the keys, and Standard for the cleanliness of a return. Check each against the car and change what differs.
3. Photos are one tap each: **Take this photo** always shows the next angle.
4. What is optional is folded away: new damage, a note, belongings, a renter who is not there or will not sign.
5. The button at the bottom says what is still needed (for example "Next: Odometer") and takes you to it. When everything is in, press **Hand over the keys** or **Complete the return**.

Nothing was dropped: the condition report still needs every photo, the readings and the signatures, and the database refuses a handover with anything missing. Leave the page and come back: your answers and photos are still there.

**Check in with photos already taken (from the gallery)** is still under the button, for a car that was photographed earlier.

## A late return is a choice (release 42)

A car that comes back after the grace period is never charged by itself. The booking shows **Late return** with how late the car was and five choices, each with what it costs:

1. **Charge as an extension**: every started day late at the booking''s daily rate, as an extension would have cost.
2. **Charge extra days**: you choose the days, from 1 up to the started days, at the daily rate.
3. **Charge the late return fee**: the fee of the rental terms (whole days at the daily rate, the started hours after them at the hourly fee, capped a day).
4. **Charge a custom amount**: type the amount before tax and what it is for. The renter sees the reason.
5. **Waive it**: no charge, with the reason.

Press **Save the late return charge**. The charge goes on the return statement and is taken as every return charge is: from the deposit, then the card on file, then a pay link. The renter gets a message on the booking that says what was chosen, and the booking history keeps who chose and why.

Until someone chooses, nothing is charged for the late return and Fleet has the To do "Late return: choose the charge". Field staff can choose on the return screen as they complete the return.

> Good to know: A custom amount above your single limit, and a waiver by anyone other than an Admin, Finance or Fleet, waits for an Admin: they get the To do "Late return: approve the charge" and press **Approve as asked**, or choose another way. Only an Admin changes a late return that is already decided, and not once it is on a statement or paid.

## Every view generated from the car''s photos (release 47)

Every car now shows nine views generated by Gemini (in the order of the sample photos: front three-quarter first, then side, rear three-quarter, front, rear, dashboard, front seats, rear seats, trunk), made from the car''s own photos, the sample view of the angle and the stock photo of the model, then cut out on the dealership background. A car with no listing photo of that side uses its check-in and check-out photos as references (never shown on the site). A view the check refuses three times is flagged (release 50: only views that passed are on the site). The real photos stay on the car''s record. On **Photo standard**, **Generated set** shows each car''s views made out of nine; **Redo this car now** makes them again.

## Picked up, deposit pending (release 48)
When the renter cannot place the deposit hold at the pickup (the card is declined, the bank wants a call) and the car must go, you can let it go with the deposit owed. On the job, under the deposit line, open **Let the car go with the deposit owed**, say why, and go on with the check-in. On a booking, **Record the pickup now** has the box **Deposit not taken yet: let the car go owing it, because**, and the check-in panel has **Deposit not taken: let the car go owing it**. The booking then shows **Deposit pending $X** everywhere. Each morning the renter''s saved card is tried once; if that fails, the renter gets the deposit link by text (or email). After 48 hours an Admin gets a To do. You do nothing more: once the deposit is taken the chip changes by itself.

## Studio renders (release 48)

- Every car''s first photos are studio views made from its own photos, the front three-quarter first. Its real outside photos come after them, cut out on the same background.
- Renders go live by themselves. You get "Studio photos live" in your next digest: check the colour, wheels and trim, and that the side profile faces left.
- Something is off: open the car, **Studio photos**, then **Make again** or **Take off the site**.
- To render every published car now: **Listings**, **Photo standard**, **Render every published car**.
## Evidence for every fee (release 48)

Every fee is charged only with its evidence. On a booking''s Money tab, **Evidence for every fee** lists each fee with what it needs, what was found by itself and what is missing.

1. A fee that Needs evidence has a To do in the Fleet queue (titled "Field:" when the field staff capture it) saying exactly what to take: the guided cleanliness photos and description, a damage close-up, photos of where the car was left, a receipt.
2. Press **Attach evidence** on the line, choose what it is and add the photo or PDF (or a note). It is checked again at once; the To do closes by itself.
3. After a return the car is available again at once. It goes to cleaning only when the return report says it needs cleaning (Cleaning, Heavy, Pet or Smoking), until its detail job is done. The return checklist does not complete a return that is not clean without 3 guided photos and a description. The smoking or cleaning fee it drafts waits for your review of the return, then Finance.
4. **Add a return charge**: non-return, improper return, theft recovery, a flat tire or a roadside call-out (cost plus $50; not for a mechanical fault that is not the renter''s). Add each actual cost with its receipt.

## Tracker events and pound flags (release 48)

On the **Fleet map**, below the map and the alerts. It shows once an Admin has turned Tracker events on.

**Tracker events** lists each event with its evidence: when, the car and booking, the speed and the map point, the charge and the clause, and who was told. One event per car, kind and 30 minutes. The renter and the car''s owner are told by themselves; you do not need to message them about the event itself.

- A speeding record over 180, 220 or 300 km/h carries one charge, at the highest limit reached in the event. An Admin or Finance presses **Charge**; you do not.
- Harsh driving and a speed over the alert level are a heads-up only.
- A Tracker unplugged or tampered with, or a car outside Ontario: call the renter.

**A car that leaves Ontario or Canada**: you get an alert, an email and a text at once. Call the renter. For Canada there is an urgent To do: leaving Canada needs written approval, so with no approval and no answer, tell an Admin.

**Pound flags**: a car parked at a known pound.

1. You get an urgent To do and alert. Open **Pound flags**: the lot''s phone and hours are on the row.
2. Call the lot to confirm the car is there and what releases it. Call the renter. Keep every receipt.
3. Press **Record the path** and choose: the non-return charge with the costs, the theft recovery charge with the costs (add the police report number), **Recovered, nothing to charge**, or **Not a pound**. Write what happened in a sentence.

> Tip: Not sure which charge applies? Non-return is for a car not back after the final late notice. Theft recovery is for a car stolen, or recovered by the police or a repossession. Ask an Admin when it is neither.

**Pound lots** are listed below, read only. Tell an Admin when a lot''s phone or hours are wrong, or a pound is missing.

## One look: studio renders only (release 50)

Once a car has a studio view that passed, the site shows its studio views: each car is cut out and put on the same dealership background with the CarmaCars sign, one image exactly the same for every view of every car. The views are the sample photos'' angles in the same order (front three-quarter, side, rear three-quarter, front, rear, dashboard, seats, wheel); a view the car has no photo of is made by Gemini from its other photos. Its real outside photos follow, cut out the same way. Where the home page, a hero or a sample card showed a sample car, a real car takes its place only as a cutout, never its full photo. A car with none yet shows its photos as before. Its own photos stay on the car''s record. **Photo standard** > **Studio grid** shows every car''s views side by side with **Live**, **Gate refused** or **Flagged** and why.

## Sign first, then cars

An owner''s cars move only once the owner has signed their agreement and each car''s Schedule A entry. On the owner''s page, Agreements before cars lists what is missing and who it waits on; Send reminder emails the owner with the in-app notice and the push. A fleet supplier can add cars from a list of VINs too, with each car''s tier and plate.

A confirmed booking whose pickup was never recorded shows as "Pickup not recorded, car presumed out": record the handover (or the return, or a no-show) from the booking. Until then the car takes no new offer.

## Check-in visits (release 50)

A renter on a long rental (28 days or more, a long-term weekly rental, or a rideshare driver) is asked to bring the car in about once a month. It is a suggestion, never a requirement and never a fee.

1. Open **Checks** > **Check-in visits**. **Booked** comes first, then **Due**, **Overdue** (soft: a friendly call is fine) and **Done**. You get an email and a notice when a renter picks a time, and the morning of a visit.
2. Press **Do the visit**: take the five photos (front, rear, left side, right side, odometer), type the odometer, say whether there is new damage (where and what), the tire tread in mm, whether the fluids look right and any warning light, and notes.
3. Press **Save the visit**. The reading and the tread go into the car''s maintenance, which shows the next service due. Anything to look after (a service due, tread under 3 mm, fluids, a warning light) becomes a Fleet To do; damage is logged on the Damage tab with an Admin To do.
4. **Book a time for the renter** picks an office slot for them; **Skip this month** needs the reason; **Start a visit now** is for a renter who drops by.

On the booking page, **Check-in visits** shows the next one and turns them on for any rental, off for this one, or back to the rule.


## Log an expense from the receipt

**Maintenance** > **Expenses**, on a phone or a computer.

1. Press **Take a photo** (or **Upload photos**). Add more photos of the same receipt if it is long.
2. The amount before tax, the HST, the date, the shop, the category and the car are read from the photo. Check each one; anything not read clearly is said above the fields.
3. Who pays: the car''s owner (it goes on their next statement as a cost, with the receipt in their documents, and they get an email) or CarmaCars (a company expense on the car). Tick **I paid with my own money** to be paid back.
4. Press **Save**. The expense is listed under Logged from receipts, with its photos.

## Ownership documents in bulk

**Fleet** > **Listings** > **Ownership documents**

1. Press **Choose the files** and pick every permit photo or PDF at once.
2. Each file is read for its VIN and plate and filed on the car with that VIN. A file whose plate matches a car but whose VIN does not waits below with that car chosen: check it and press **File it on this car**. The owner sees it in their portal under Documents and gets an email.
3. A file that matched no car waits under Waiting for a car: open the file, choose the car and press **File it on this car**, or set it aside with the reason. Fleet has a To do while any file waits.

## Add old photos
**Add old photos** (a tab beside **Check-in visits**: Fleet under **Checks**, customer service under its **Check-in visits** link) puts photos of an earlier check-in or check-out on its booking: every booking picked up or returned in the last 60 days (`old_photos_days`), searchable by plate, car, renter or number. Choose **Check-in** or **Check-out** and pick many photos at once; they upload in the background and resume after a bad signal. **A pile of photos** groups a pile by the time each was taken (`old_photos_group_minutes`), reads the plate where it can, and suggests the check-in or check-out within `old_photos_match_hours` of it; one tap confirms a group. The photos show on the booking''s photo report as "added later by" the person, with the time they were taken. No email or text goes to the renter or the owner, and the booking does not change.
', 'Fleet', 'Field jobs, daily checks, photo reviews, similar cars and listings.',
  'You keep the cars moving: field jobs, daily checks, photo reviews after returns, and the listings with their duplicate check and plate covering. There is no commission for Fleet, but your help is credited on the booking (Helped by) and on your scorecard.

Your rail: Queue, Today, Field jobs, Field hours, Daily checks, Photo reviews, Calendar, Listings, Similar cars, Find a renter and Scorecard.

## Schedule field jobs

Every confirmed booking gets its handover (or delivery) and return (or pickup) jobs by itself, at the booking''s times and place, and put on a shift: the shift covering its time, or that day''s (see Shifts and who gets a job). The people on the shift share its jobs, least busy first. You check and change them.

1. Jobs, next three days: each with its place, its shift, its field staff and whether they acknowledged it. "Made from the booking" marks the ones made by themselves; when the booking moves, they move too, unless you changed them.
2. Change a job with **To a shift** (another shift), **Assign** or **Reassign** (a field person on a shift that day when the day has shifts, or an Admin), **Move** (time and place) or **Cancel**.
3. Handovers and returns without a job (when the automatic jobs are off, or one was cancelled) are listed first: press **Schedule**, the place filled in from the booking.
4. An Admin turns the automatic jobs or the assignment off in Settings > Program.

![](/guides/img/va-fleet-02-field-jobs-desktop-8e721230.jpg "desktop; size: 1230 565; address: carmacars.ca/va/fleet; pins: 1 17.9 51.3")


### Shifts in your Google Calendar

On your **Profile** (and at the bottom of **Field jobs** for Fleet), **Add to my calendar** gives you a private link: for Fleet, every field shift, 14 days back to 60 days ahead, who claimed it or Open, the tasks and a link to it; for everyone, the weekly townhall. Press **Add to my calendar**, then **Google Calendar** (or **Apple Calendar** or **Outlook**) and **Add** in Google. Google refreshes it every few hours on its own. **Regenerate link** stops the old link; **Turn off** stops it.

## Shifts and who gets a job

Field staff take their shifts from the schedule published by itself: every hour, up to 14 days ahead, from the shift template in Program settings (one shift of 10:00 to 17:00 for one person, every second day), only forward from the latest shift already published. A handover or return no shift covers gets a shift of its own (90 minutes either side). A job is given by itself only to a field person who passed the academy and holds a shift that day, and work lands only on days with shifts.

1. On **Field jobs**, **Shifts, next seven days** shows each day and how many people are on a shift, and each shift its jobs (**Jobs on it**). A shift with jobs and nobody on it is marked; within 24 hours of its start you get an alert and a To do, once.
2. Need more? Press **Publish shifts**: the first day''s start and end, how many people, and for how many days the same hours repeat. A shift you cancel is not published again. Field staff take them on their phones.
3. **Add a person** puts someone on a shift and **Remove** takes them off. A person who has not passed the academy cannot take shifts or be given a job.
4. A shift nobody claimed keeps its jobs: field staff see them when they look for shifts to claim, and the one who claims it gets them. A shift given up or swapped takes its jobs along; a cancelled shift sends them to another shift.
5. Work due on a day with no shifts moves to the day before when it is known in advance, or to the next day with shifts when it comes in on the day. The job shows its planned day and keeps the booking''s real time; the renter''s times never change. A booking whose handover or return falls on a day with no shifts shows a warning: cover it, or move the booking time.
6. **Unassign** takes a job off its person and its shift; tick **Tell them** only if they should know. The Admins can be given a job too (no shift needed).

## Missing check-ins and check-outs

1. **Missing check-in and check-out** on Field jobs lists every past rental without its photos and readings (odometer, fuel, damage photos), closed bookings included.
2. Press **Give to field staff** and choose the person: they add the photos and readings from their Today page.

## Fleet map

At the top of **Field jobs**: every car on the map with its renter, booking, due-back time and state, the alerts, and the trips by booking, the same as the Admin''s. Every staff member sees the cars'' positions: customer service, Sales and Finance open the same map from **Find a car** (**Car map**), read only, and field staff under **Map**. Every car page and booking page shows **Where the car is**: moving or parked, when it last reported and **Open on the map**, or **No tracker yet**. Only Admins and fleet staff press **Seen** on an alert. Each owner sees where their own cars are, never the renter or the booking.

1. Press a car for its card: last report, odometer, fuel, tracker battery and the trip under way.
2. An alert (speeding, left Ontario or the zone, still driving after the return time, low or unplugged tracker, not reporting) also comes to your bell and as an urgent phone alert. Call the renter, then press **Seen**.
3. A car still driving after its return time: call, send the late notice and offer a paid extension, as for any late return.

## Field hours

Field staff clock in and out on their phones. You see who is clocked in and every shift of the two-week pay period, and you fix what they cannot.

1. Open **Field hours**. **Clocked in now** lists who is on, since when. **Earlier period** and **Later period** move between pay periods.
2. Someone forgot to clock out: press **Clock out for them**, set the time they finished and write the reason.
3. Someone forgot to clock in, or a time is wrong: **Add hours** enters a shift, **Change** fixes one and **Remove** takes one out. Each needs a reason; the change is kept in a log with what it was before.
4. Once an Admin approves the pay run of a period, its shifts are locked: ask the Admin. You see hours only, not rates or pay.

### Where they clocked in
The hours list shows where each person clocked in and out: a map link and the distance from the lot. A clock in or out over 500 m away, or with the location refused, is shown in bold with the reason the person wrote. Their location is asked only at those two moments, never in between.

## Daily checks

Twice a day: the opening check by 9:00 and the closing check by 18:00.

1. Open **Daily checks** and choose **Opening check** or **Closing check**.
2. Each line shows what was found. Tick OK, or Problem with a note.
3. Press **Save the opening check** (or **Save the closing check**). You can save it again.

![](/guides/img/va-fleet-03-daily-checks-desktop-be06d6c0.jpg "desktop; size: 1230 820; address: carmacars.ca/va/checks; pins: 1 6.5 15.4, 2 44.7 42.0, 3 64.2 94.0")

## Check a car out or in

Fleet, Sales and Customer service check cars out and in from the booking.

1. On a confirmed booking press **Check in (pickup)**; on a booking on rent, **Check out (return)**. Today lists the ones due, each with its button.
2. The checklist field staff use opens: readings (km and fuel or charge), the photo set with the plate and the gauges, damage close-ups and both signatures.
3. Afterwards press **Photo report**: times, Late by, kilometres, fuel, photos and the return charges. Fleet waives a charge with **Waive** and a reason.

## Photo reviews after a return

After each return, the field photo set waits under **Photo reviews**. Compare it with the pickup set. Press **Review done**, or **Ask for a re-shoot** if a photo is missing or unclear.

## Similar cars

A possible duplicate never keeps a car off the site: it shows on the car''s checklist until you decide. Only Same car takes it off.

1. Each flag shows the car, what it looks like (same VIN, plate, photo or specs) and the other car.
2. Compare the permit, the plate and the photos.
3. Press **Not a duplicate** with a note when they are different cars, or **Same car** when they are.

![](/guides/img/va-fleet-06-similar-cars-desktop-562b0382.jpg "desktop; size: 1230 460; address: carmacars.ca/va/similar-cars; pins: 1 23.6 30.4, 3 94.8 30.4")

## Rates and kilometres

From a listing, press **The car and its rates**, or open the car from Field jobs and its **Rates & fees** tab.

1. Type the rates an Admin set. Only the daily rate is needed; the others follow from it when empty. The weekend rate is a price per day for each day that starts on a Friday or Saturday.
2. Keep **Use the defaults** for the kilometres, or choose **Custom for this car**.
3. Check What renters pay under the fields, then press **Save the rates**. Rates, kilometres and deposit save together.
4. **Price limits**, below: the lowest and highest daily rate the owner accepts, read only. Offers, promo codes and lead-time pricing stay between them; an Admin or the owner changes them, and only an Admin allows one booking outside them.

## Listings and covering plates

1. Open **Listings**. A draft waiting shows Needs review. Open it.
2. The copy is written by itself (change a line only if you must: it is then kept). Check the photos: on each public photo, cover the plate or mark it not visible.

![](/guides/img/va-fleet-05-listings-desktop-d2672e0a.jpg "desktop; size: 1230 340; address: carmacars.ca/va/listings; pins: 1 54.5 49.1")

3. The listing''s Steps to go live says what is next: 1 Photos, 2 Cover plates, 3 Review, 4 Live on the site, each with its button. The plates are checked by themselves: a plate found is blurred (Covered automatically), a photo with none is marked No plate visible, and a photo the check is not sure of stays Plate not checked. **Undo** on a photo takes an automatic decision back. To cover one yourself, press **Cover the plate**: the editor opens under the photo; **Suggest the plate** asks for the box. A photo filed under the wrong shot: **Remove** under it on the Photos card, then take the right one.
4. Drag over a plate to draw a box; drag a box to move it, its corner to resize it.
5. Only a plate that is there is blurred, tight to the plate with a soft edge, so no character can be read (nothing is drawn on it; a car with no front plate gets no box there), then **Save the covered photo**.
6. No plate in the shot? **No plate visible on this photo**.

![](/guides/img/admin-11-plate-editor-phone-95d5afd2.jpg "phone; size: 390 776; pins: 3 52.6 78.9, 4 50.0 43.8, 5 61.5 62.1, 6 43.1 92.3")

> Watch out: The plate check never holds a car back: a photo whose plate is not checked stays private, and goes public by itself once it is covered or marked. The covered photo replaces the public one; the original is kept privately.

## Missing angles and short videos

On a listing, below First photo (Sales: in the Marketplace kit of the car).

1. A required angle with no photo? Fleet and Sales press **Make** and the angle (for example **Make Rear**): the image model makes the view from the car''s photos, within its free daily use. Check it is the same car, then **Approve** or **Reject**.
2. Press **Make a short video** for a 9:16 video of the car''s approved photos with the price and the call to action. Keep the tab in front until it says Saved, then **Download** it or schedule it on your Marketing page (Scheduled posts).

> Watch out: An AI view shows on the site after the real photos, labelled AI view. It is never the cover and never damage or condition evidence. A real photo always replaces it.

## Publish now

Customer service and fleet publish a car themselves; nothing has to be finished first.

1. Open the car from Listings or Field jobs. Its listing says why it is not on the site yet; press **Publish now**. With no rates yet it uses the suggested rates (similar cars, else the class defaults).
2. What is still open (paperwork, details, photos, No VIN yet for a car added by its plate, a possible duplicate) shows as warnings after Publish now and on the car. None of them stops publishing.
3. New cars with their rates usually go on the site by themselves (Publish new cars automatically, on by default). A car taken off the site by staff waits for Publish now.

> Tip: A car not on the fleet insurance policy yet can be requested, offered and paid for, but never handed over until the insurer confirms it. Requests and offers for such a car show a warning.

## Calendar sync with Turo and other platforms

**Fleet** > **Listings** > **Calendar sync**: a car listed on Turo or Getaround must never be booked twice.

1. Turo has no calendar link: Turo''s trip emails come in by themselves, find their car by themselves (Turo car number, plate, VIN, year, make, model, trim, colour, what earlier emails taught) and block it with the turnaround. Nothing to set up per car.
2. An email the reader cannot place waits as "Which car is this?": press **Which car is this?** and press the right car (best guesses first). It is remembered for that car''s next emails. If the dates or trip number are missing: **Add as a Turo trip** (choose the car, check the dates) or **Dismiss**. A trip whose email did not come: **Add a Turo trip** on the car.
3. Each Turo trip shows the guest''s name and phone when Turo''s email includes them. Contact a Turo guest only about their trip, never with promotions.
4. Turo cannot read our calendar: under "Block on Turo", block each CarmaCars booking on the car''s Turo calendar, then press **Done on Turo**. Dates that changed or a booking cancelled here show the dates to free on Turo.
5. Getaround, Google Calendar or another platform with a calendar (iCal) link: open **Add a calendar link**, choose the platform, paste it and press **Add the link**. Copy the car''s CarmaCars link for that platform with **Copy** and paste it into the platform''s calendar import.
6. A double booking raises an urgent task for you and an email: move, swap or cancel one trip. A link that stops working raises a task after 3 failed reads: copy it from the platform again.

### Add the photos and readings
A pickup or return recorded with the details later gives Fleet the task **Add the photos and readings for CC-...**. Open the booking and press **Add the check-in (or check-out) photos and readings**: the usual checklist opens without the ready check or the renter''s signature. Take the photos, the odometer, fuel, keys (and cleanliness at a return), sign and save. The task closes by itself; it cannot be closed by hand before.

## Bookings now

**Rentals** > **Bookings** opens on Now for fleet and customer service: the cars out with their renter and due-back countdown, coming back today and tomorrow (overdue first, in red), going out in the next 72 hours with what is ready, the money due in 7 days and the free cars. It refreshes by itself every 30 seconds. A booking listed as **Out (pickup not recorded)** left without a check-in: press **Mark picked up**, then add the photos, km and fuel from the task. A car overdue or due back today has **Returned** (here, on Today and at the top of the booking): give the return time (now, or earlier; lateness follows it) and the km and fuel if known. The overdue messages stop and the task for the photos is yours. The search above it finds any booking.

### The renter says the car is back

An urgent To do "The renter says the car is back" means the renter pressed **I''ve returned the car** on an overdue booking. Their overdue notices are paused. Open the booking, check the car (place, tracker, the renter''s photos), then press **Confirm** (correct the odometer, fuel or time first if needed; the trip is completed) or **Deny** with the reason (the renter is told and the notices start again).

**Start a listing** takes the VIN from the car: **Scan the barcode** in the door frame or under the windshield, or **Photo of the VIN**.

**Add photos** on a listing takes any number of photos at once, in any order: each is sorted to its shot. A photo that fits no shot goes in with **Extra outside photos** or **Extra inside and detail photos**; drag the extras into their order in the review and press **Save the order**. 10 photos and one outside photo complete the listing. Outside photos are framed big on the studio floor with a shadow under the tyres; a watermark or caption at a photo''s edge is cut off by itself. **Cover the plate** opens with the plate box suggested: check it and save. A car small in the frame, or no model name behind it: press **Frame the outside photos again** (then check the plates again). A bad cut-out (a mirror missing, background left): press **Edit the cut-out**, erase or restore with the brush, move or size the car on the studio, then **Save as a new version**. The version before is kept; if the car did not move, the plate check carries over. Every photo gets a light touch-up by itself; tick **Use original colours** under a photo to make it again without it. Outside photos go in the CarmaCars showroom: a real photographed dealership room when one is stored (the car about 70% of the width, its wheels on the floor, a soft shadow and a faint reflection; no logo on a real wall), else the dark drawn showroom (the logo on the wall, the model''s name behind the car on the cover). A cut-out that is not clean enough is never placed in a room: the real photo is used instead (its plate covered as usual), noted on the photo. A car still on the black studio: press **Apply showroom to this car**; **Listings** > **Apply showroom to every car** does every car. Under a photo, **Redo** makes it again and **Back to the original** puts back the version before. **Marketing photos** on a listing makes copies in other scenes for Marketplace and social posts (choose a scene or **Mix: a different scene on each photo**, then **Make the marketing set**); the website''s photos stay as they are. **First photo** on a listing chooses what shows first on the site and in the Marketplace kit: **Plain car**, **With a model** (the image model''s car-show photo, a fully clothed adult model beside the car) or **Flyer** (the price a day from the live rates, the call to action and the logo on the cover). Switch any time; until the chosen one is made the plain cover shows.
## One screen, many photos (release 28)

**Import photos from a Google Drive link** on a listing adds the photos of a public Drive folder to the car, sorted and processed like Add photos. **Listings** > **Import photos from Drive** reads a whole folder of folders (one per make, then per car), proposes the car for each folder, and imports once you confirm the table. The page follows the import and ends with what was imported, skipped and failed, and why. The same Drive file is never added twice. Customer service can import into a car whose listing is already started; Fleet and Admin can start one.

Check-in and check-out are one screen on the booking page: the time, km, fuel, many photos at once (tag angles if you like) and a note. The renter''s own photos join the same report; each photo shows who took it. On a car''s page, record **Pickup from owner** and **Return to owner** with photos: the owner sees them.

## Repair costs on a car

On a car''s page, **Kickbacks and repairs** lists its repair costs and the kickbacks partners paid on it. **Add a repair cost**: the date, the shop or another vendor, what was done, the amount and tax, who paid (CarmaCars, the owner or the insurer), the claim and a photo or PDF of the receipt.

## When a check stops the pickup or the return (release 33)
On the booking page, **What stops the pickup now** (or the return) lists each check that stops it, in plain words. When the trip must go ahead anyway, press **Ask an Admin to override the pickup** (or the return), give the actual time, the km and fuel if you know them, and why. An Admin gets an alert and approves in one tap; the pickup (or the return) is then recorded with the time you entered, and the booking''s history says who asked and who approved. You can cancel your request while it waits. A trip that happened and was never recorded: **Ask to record a past trip** with both times; once an Admin approves, the booking lands in Returned so the deposit can be settled.

## Incident cards (release 34)
**Cars**, then **Incident cards**, prints the card for the visor or the glovebox: what to do in an accident or a breakdown, our support and roadside numbers, a QR code to report it in the app, and the fleet insurance slip. On a car''s page, **Incident card** prints that car; on the list, **Print all cars** prints every car, two cards to a Letter page with crop marks. Laminate it and put one in each car. The insurance policy on the card is set by an Admin; until it is, the card tells the renter to ask for the slip. No price is ever printed on it.

## Government forms (release 35)
The official ServiceOntario forms of each owner''s car are on the owner''s page and the car''s page, under **Government forms**. Open a form, press **Change a value**, choose the box, type the value and the reason, and **Save**: the form is made again as a new version, and the earlier versions stay under **Versions** with their downloads. **Back to the records** undoes a change. A form signed in ink or filed is never changed. **Make again** keeps the values changed by hand unless you tick **Discard the values changed by hand**. **Owners**, then **Government forms**, opens the forms'' mapping (which value goes in which box): preview it on a sample car, write what you changed and save; every save is kept under **Earlier mappings**. Only the boxes are filled: the form''s own text and layout never change.

## Odometer and fuel at every check-in and check-out

Every check-in and check-out on one screen asks for two photos besides the others:

1. **Photo of the dashboard**: the odometer and the fuel gauge, from the camera roll or the camera. The site reads it and asks, for example, "Odometer 45,210 km, fuel 3/4: correct?". Press **Yes, correct**, or **No, I will type it** and type the odometer and pick the fuel in eighths.
2. **Selfie in front of the car**: taken now with the camera, never from the camera roll. A selfie without a fresh capture time is noted on the report for you to check; it never stops the check-in.

At the return the site compares with the pickup: km driven, km over the included allowance and the fuel difference. The extra km (the booking''s rate per km) are added to the booking by themselves. The fuel is prepared as a suggested line: the car''s tank x the fuel missing x the local pump price of its grade x 1.25, plus the $20 refuelling fee (an electric car: battery kWh x the charge missing x $0.40, plus the fee). You and Finance confirm it on the deposit review; no card is charged by it. The photo report shows both dashboard photos side by side with the readings and these charges.

## Change the car of a confirmed booking

A car with a problem before pickup? On the booking, press **Change the car**, choose a car free for the dates and say why. The price comes from the new car''s rate sheet; more to pay is left open for the renter, less becomes a refund for approval. The jobs move to the new car and the renter gets one email.

## An accident reported by a renter

A renter can report an accident from the accident card on their booking. It opens the incident with its first-response steps and your To do, and sends you an urgent alert (on duty) and to Admins: what happened, where, the photos and videos, the other party, the police report number, whether anyone is hurt and whether the car can be driven. Call the renter at once; a car that cannot be driven is already out of service with its calendar blocked.
## Payments and calls (release 35)
Fleet takes payments on a booking''s **Money** tab: text or email a pay link, charge the saved card when the renter agreed, hold the deposit, or record cash or an e-Transfer received (within your single limit; Finance gets a To do to check it). Refunds, captures and voids stay with Finance and the Admins.

Calls and texts about pickups, returns, deliveries and cars on rent come to Fleet first: the caller pop-up shows them, and **Field jobs** > **Calls and texts** is your inbox. A car late back has **Returning now** on its late panel: press it when the renter says they are on the way, and they get no more overdue reminders for that return time.

The official ServiceOntario forms of each owner''s car are on the owner''s page and the car''s page, under **Government forms**. Open a form, press **Change a value**, choose the box, type the value and the reason, and **Save**: the form is made again as a new version, and the earlier versions stay under **Versions** with their downloads. **Back to the records** undoes a change. A form signed in ink or filed is never changed. **Make again** keeps the values changed by hand unless you tick **Discard the values changed by hand**. **Owners**, then **Government forms**, opens the forms'' mapping (which value goes in which box): preview it on a sample car, write what you changed and save; every save is kept under **Earlier mappings**. Only the boxes are filled: the form''s own text and layout never change. The owner signs each form on screen: the page shows **Owner''s signature** beside the form (who, when, the version) and **Download the print-ready form** has no signature on it. A value changed after signing shows **Changed since signed** and the owner is asked to sign again.

## Close ended trips

A back-dated close sends the renter no email or text. Fleet gets a To do when a trip is still open 2 hours after its return time, and the morning digest lists how many are open.

**Field jobs** > **Close ended trips**: tick the trips that ended and were never closed, mark them returned on time or late (with the time), choose the deposit decision (deduct the balance owed, deduct the late fee, or release in full) and press **Close**. An expired card hold is settled by expiry at once. An Admin presses Release for the rest. On a booking, an expired hold after the return has **Mark settled (released by expiry)**.

## The primary photo (release 43)

The first photo of a car is always its front exterior. When a car shows the flag **Primary photo is not exterior** on the Vehicles list, its best outside photo is not on the site yet: add or approve one. **Redo photos with Gemini** on the car page makes every photo of the car again from its original with Gemini (the background replaced by the showroom, inside photos cleaned up and sharp, a plate blurred only where the car has one, tight to the plate) and generates the angles the car has no photo of, marked **AI generated**. A photo the check refuses three times stays off the site, flagged. Fleet also has the **Photo standard** card on Listings: each car''s photos at the standard, AI angles, flagged photos and last run, with **Redo this car now** and **Redo every car**. The whole fleet is brought to the standard by itself every 5 minutes, newest listed cars first.

## Field applicant calls (release 35)

Field applicants who pass the AI interview book a 10-minute interview date in the hour before the weekly townhall. **Field applicant calls** on your home page lists the six slots and who took each one.

## Value and fuel on the car page (release 35)

**Cars** > the car > **Overview** > **Value and fuel**:

- **Canadian Black Book value** (with the date checked) or an **Estimated value (when no Black Book)**: renters on credit card coverage are checked against it. With neither, they go to staff review.
- **Tank (litres)** and **Fuel grade** (regular, premium or diesel; empty uses the class), or **Battery (kWh)** for an electric car. Empty uses the default in Program settings.

Press **Save**. Customer service sees the card; only Fleet and an Admin change it.

## Shifts, delivery and fuel (release 35)

- The shift board shows each field person''s availability, the standing weekly shifts, who is under the minimum, and for each slot the people to ask. A shift nobody claimed 48 hours ahead alerts you.
- You can approve new staff at the fourth onboarding step, or reject with a reason.
- Delivery is priced by distance from 1940 Eglinton Ave E; the fuel line at the return is a suggestion from the tank and the pump price for you to check on the deposit review.
- An Admin can delete a car that has only test bookings; a car with a real booking stays.

## Calls first, texts after (release 37)

Your main priority is always to be on the phone with people.

1. Answer a ringing call before anything else, and return a missed call at once.
2. **Call before you text.** On a lead, a renter or a booking, **Call** is the first button and **Text** the second.
3. A text is a follow-up: after a call attempt (no answer, a voicemail left), or when the person asked for a text.
4. On your To do and on **Unanswered**, missed calls and call-backs are listed above unanswered texts.

## A lead you handle on a call (release 37)

When you answer or place a call with a lead, add a note on it, or create it from a call, the lead is yours for a limited time (15 minutes, as a Sales claim; an Admin can change it in **Settings** > **Sales**). Every call you handle adds the time again.

- Sales see **Being handled by** your first name and your function with the time, on the lead and in every list. They cannot claim it, call, text or email it, or set an outcome meanwhile, and **Next lead** skips it.
- Another customer service or Fleet person can still work it; their call or note takes the hold over.
- When it ends, the lead goes back to the salesperson who had a claim on it or who brought it, else to the open list. An Admin can **Release hold** earlier.
- A booking made from the lead is credited as always: customer service and Fleet get no sales commission for it.
- Nobody who has not finished onboarding holds a lead.

## Check-in and check-out on one screen (release 42)

**Start the check-in (pickup)** and **Start the check-out (return)** on the booking, and **Check in** or **Check out** on the To do list, open the same screen field staff use, made for a phone held in one hand:

1. Every part is on one page in the order you do it, with a green tick once it is complete: the ready check, the renter, licence and card (one tap each), the odometer, fuel and keys, the photos, damage, the tracker, then the signatures.
2. What is known is filled in: the odometer and fuel from the Tracker when it reported in the last 30 minutes (else from the car''s last report), the keys, and Standard for the cleanliness of a return. Check each against the car and change what differs.
3. Photos are one tap each: **Take this photo** always shows the next angle.
4. What is optional is folded away: new damage, a note, belongings, a renter who is not there or will not sign.
5. The button at the bottom says what is still needed (for example "Next: Odometer") and takes you to it. When everything is in, press **Hand over the keys** or **Complete the return**.

Nothing was dropped: the condition report still needs every photo, the readings and the signatures, and the database refuses a handover with anything missing. Leave the page and come back: your answers and photos are still there.

**Check in with photos already taken (from the gallery)** is still under the button, for a car that was photographed earlier.

## A late return is a choice (release 42)

A car that comes back after the grace period is never charged by itself. The booking shows **Late return** with how late the car was and five choices, each with what it costs:

1. **Charge as an extension**: every started day late at the booking''s daily rate, as an extension would have cost.
2. **Charge extra days**: you choose the days, from 1 up to the started days, at the daily rate.
3. **Charge the late return fee**: the fee of the rental terms (whole days at the daily rate, the started hours after them at the hourly fee, capped a day).
4. **Charge a custom amount**: type the amount before tax and what it is for. The renter sees the reason.
5. **Waive it**: no charge, with the reason.

Press **Save the late return charge**. The charge goes on the return statement and is taken as every return charge is: from the deposit, then the card on file, then a pay link. The renter gets a message on the booking that says what was chosen, and the booking history keeps who chose and why.

Until someone chooses, nothing is charged for the late return and Fleet has the To do "Late return: choose the charge". Field staff can choose on the return screen as they complete the return.

> Good to know: A custom amount above your single limit, and a waiver by anyone other than an Admin, Finance or Fleet, waits for an Admin: they get the To do "Late return: approve the charge" and press **Approve as asked**, or choose another way. Only an Admin changes a late return that is already decided, and not once it is on a statement or paid.

## Every view generated from the car''s photos (release 47)

Every car now shows nine views generated by Gemini (in the order of the sample photos: front three-quarter first, then side, rear three-quarter, front, rear, dashboard, front seats, rear seats, trunk), made from the car''s own photos, the sample view of the angle and the stock photo of the model, then cut out on the dealership background. A car with no listing photo of that side uses its check-in and check-out photos as references (never shown on the site). A view the check refuses three times is flagged (release 50: only views that passed are on the site). The real photos stay on the car''s record. On **Photo standard**, **Generated set** shows each car''s views made out of nine; **Redo this car now** makes them again.

## Picked up, deposit pending (release 48)
When the renter cannot place the deposit hold at the pickup (the card is declined, the bank wants a call) and the car must go, you can let it go with the deposit owed. On the job, under the deposit line, open **Let the car go with the deposit owed**, say why, and go on with the check-in. On a booking, **Record the pickup now** has the box **Deposit not taken yet: let the car go owing it, because**, and the check-in panel has **Deposit not taken: let the car go owing it**. The booking then shows **Deposit pending $X** everywhere. Each morning the renter''s saved card is tried once; if that fails, the renter gets the deposit link by text (or email). After 48 hours an Admin gets a To do. You do nothing more: once the deposit is taken the chip changes by itself.

## Studio renders (release 48)

- Every car''s first photos are studio views made from its own photos, the front three-quarter first. Its real outside photos come after them, cut out on the same background.
- Renders go live by themselves. You get "Studio photos live" in your next digest: check the colour, wheels and trim, and that the side profile faces left.
- Something is off: open the car, **Studio photos**, then **Make again** or **Take off the site**.
- To render every published car now: **Listings**, **Photo standard**, **Render every published car**.
## Evidence for every fee (release 48)

Every fee is charged only with its evidence. On a booking''s Money tab, **Evidence for every fee** lists each fee with what it needs, what was found by itself and what is missing.

1. A fee that Needs evidence has a To do in the Fleet queue (titled "Field:" when the field staff capture it) saying exactly what to take: the guided cleanliness photos and description, a damage close-up, photos of where the car was left, a receipt.
2. Press **Attach evidence** on the line, choose what it is and add the photo or PDF (or a note). It is checked again at once; the To do closes by itself.
3. After a return the car is available again at once. It goes to cleaning only when the return report says it needs cleaning (Cleaning, Heavy, Pet or Smoking), until its detail job is done. The return checklist does not complete a return that is not clean without 3 guided photos and a description. The smoking or cleaning fee it drafts waits for your review of the return, then Finance.
4. **Add a return charge**: non-return, improper return, theft recovery, a flat tire or a roadside call-out (cost plus $50; not for a mechanical fault that is not the renter''s). Add each actual cost with its receipt.

## Tracker events and pound flags (release 48)

On the **Fleet map**, below the map and the alerts. It shows once an Admin has turned Tracker events on.

**Tracker events** lists each event with its evidence: when, the car and booking, the speed and the map point, the charge and the clause, and who was told. One event per car, kind and 30 minutes. The renter and the car''s owner are told by themselves; you do not need to message them about the event itself.

- A speeding record over 180, 220 or 300 km/h carries one charge, at the highest limit reached in the event. An Admin or Finance presses **Charge**; you do not.
- Harsh driving and a speed over the alert level are a heads-up only.
- A Tracker unplugged or tampered with, or a car outside Ontario: call the renter.

**A car that leaves Ontario or Canada**: you get an alert, an email and a text at once. Call the renter. For Canada there is an urgent To do: leaving Canada needs written approval, so with no approval and no answer, tell an Admin.

**Pound flags**: a car parked at a known pound.

1. You get an urgent To do and alert. Open **Pound flags**: the lot''s phone and hours are on the row.
2. Call the lot to confirm the car is there and what releases it. Call the renter. Keep every receipt.
3. Press **Record the path** and choose: the non-return charge with the costs, the theft recovery charge with the costs (add the police report number), **Recovered, nothing to charge**, or **Not a pound**. Write what happened in a sentence.

> Tip: Not sure which charge applies? Non-return is for a car not back after the final late notice. Theft recovery is for a car stolen, or recovered by the police or a repossession. Ask an Admin when it is neither.

**Pound lots** are listed below, read only. Tell an Admin when a lot''s phone or hours are wrong, or a pound is missing.

## One look: studio renders only (release 50)

Once a car has a studio view that passed, the site shows its studio views: each car is cut out and put on the same dealership background with the CarmaCars sign, one image exactly the same for every view of every car. The views are the sample photos'' angles in the same order (front three-quarter, side, rear three-quarter, front, rear, dashboard, seats, wheel); a view the car has no photo of is made by Gemini from its other photos. Its real outside photos follow, cut out the same way. Where the home page, a hero or a sample card showed a sample car, a real car takes its place only as a cutout, never its full photo. A car with none yet shows its photos as before. Its own photos stay on the car''s record. **Photo standard** > **Studio grid** shows every car''s views side by side with **Live**, **Gate refused** or **Flagged** and why.

## Sign first, then cars

An owner''s cars move only once the owner has signed their agreement and each car''s Schedule A entry. On the owner''s page, Agreements before cars lists what is missing and who it waits on; Send reminder emails the owner with the in-app notice and the push. A fleet supplier can add cars from a list of VINs too, with each car''s tier and plate.

A confirmed booking whose pickup was never recorded shows as "Pickup not recorded, car presumed out": record the handover (or the return, or a no-show) from the booking. Until then the car takes no new offer.

## Check-in visits (release 50)

A renter on a long rental (28 days or more, a long-term weekly rental, or a rideshare driver) is asked to bring the car in about once a month. It is a suggestion, never a requirement and never a fee.

1. Open **Checks** > **Check-in visits**. **Booked** comes first, then **Due**, **Overdue** (soft: a friendly call is fine) and **Done**. You get an email and a notice when a renter picks a time, and the morning of a visit.
2. Press **Do the visit**: take the five photos (front, rear, left side, right side, odometer), type the odometer, say whether there is new damage (where and what), the tire tread in mm, whether the fluids look right and any warning light, and notes.
3. Press **Save the visit**. The reading and the tread go into the car''s maintenance, which shows the next service due. Anything to look after (a service due, tread under 3 mm, fluids, a warning light) becomes a Fleet To do; damage is logged on the Damage tab with an Admin To do.
4. **Book a time for the renter** picks an office slot for them; **Skip this month** needs the reason; **Start a visit now** is for a renter who drops by.

On the booking page, **Check-in visits** shows the next one and turns them on for any rental, off for this one, or back to the rule.


## Log an expense from the receipt

**Maintenance** > **Expenses**, on a phone or a computer.

1. Press **Take a photo** (or **Upload photos**). Add more photos of the same receipt if it is long.
2. The amount before tax, the HST, the date, the shop, the category and the car are read from the photo. Check each one; anything not read clearly is said above the fields.
3. Who pays: the car''s owner (it goes on their next statement as a cost, with the receipt in their documents, and they get an email) or CarmaCars (a company expense on the car). Tick **I paid with my own money** to be paid back.
4. Press **Save**. The expense is listed under Logged from receipts, with its photos.

## Ownership documents in bulk

**Fleet** > **Listings** > **Ownership documents**

1. Press **Choose the files** and pick every permit photo or PDF at once.
2. Each file is read for its VIN and plate and filed on the car with that VIN. A file whose plate matches a car but whose VIN does not waits below with that car chosen: check it and press **File it on this car**. The owner sees it in their portal under Documents and gets an email.
3. A file that matched no car waits under Waiting for a car: open the file, choose the car and press **File it on this car**, or set it aside with the reason. Fleet has a To do while any file waits.

## Add old photos
**Add old photos** (a tab beside **Check-in visits**: Fleet under **Checks**, customer service under its **Check-in visits** link) puts photos of an earlier check-in or check-out on its booking: every booking picked up or returned in the last 60 days (`old_photos_days`), searchable by plate, car, renter or number. Choose **Check-in** or **Check-out** and pick many photos at once; they upload in the background and resume after a bad signal. **A pile of photos** groups a pile by the time each was taken (`old_photos_group_minutes`), reads the plate where it can, and suggests the check-in or check-out within `old_photos_match_hours` of it; one tap confirms a group. The photos show on the booking''s photo report as "added later by" the person, with the time they were taken. No email or text goes to the renter or the owner, and the booking does not change.
',
  '<p class="gd-p">You keep the cars moving: field jobs, daily checks, photo reviews after returns, and the listings with their duplicate check and plate covering. There is no commission for Fleet, but your help is credited on the booking (Helped by) and on your scorecard.</p><p class="gd-p">Your rail: Queue, Today, Field jobs, Field hours, Daily checks, Photo reviews, Calendar, Listings, Similar cars, Find a renter and Scorecard.</p><section class="gd-task" id="fleet-schedule-field-jobs" data-gd-task><h2 class="gd-h2">Schedule field jobs</h2><p class="gd-p">Every confirmed booking gets its handover (or delivery) and return (or pickup) jobs by itself, at the booking&#39;s times and place, and put on a shift: the shift covering its time, or that day&#39;s (see Shifts and who gets a job). The people on the shift share its jobs, least busy first. You check and change them.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Jobs, next three days: each with its place, its shift, its field staff and whether they acknowledged it. &quot;Made from the booking&quot; marks the ones made by themselves; when the booking moves, they move too, unless you changed them.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Change a job with <b class="gd-ui">To a shift</b> (another shift), <b class="gd-ui">Assign</b> or <b class="gd-ui">Reassign</b> (a field person on a shift that day when the day has shifts, or an Admin), <b class="gd-ui">Move</b> (time and place) or <b class="gd-ui">Cancel</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Handovers and returns without a job (when the automatic jobs are off, or one was cancelled) are listed first: press <b class="gd-ui">Schedule</b>, the place filled in from the booking.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">An Admin turns the automatic jobs or the assignment off in Settings &gt; Program.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/fleet</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/565"><img src="/guides/img/va-fleet-02-field-jobs-desktop-8e721230.jpg" alt="" loading="lazy" decoding="async" width="1230" height="565"><span class="gd-pin" style="left:17.9%;top:51.3%" aria-hidden="true">1</span></div></div></figure></div><h3 class="gd-h3">Shifts in your Google Calendar</h3><p class="gd-p">On your <b class="gd-ui">Profile</b> (and at the bottom of <b class="gd-ui">Field jobs</b> for Fleet), <b class="gd-ui">Add to my calendar</b> gives you a private link: for Fleet, every field shift, 14 days back to 60 days ahead, who claimed it or Open, the tasks and a link to it; for everyone, the weekly townhall. Press <b class="gd-ui">Add to my calendar</b>, then <b class="gd-ui">Google Calendar</b> (or <b class="gd-ui">Apple Calendar</b> or <b class="gd-ui">Outlook</b>) and <b class="gd-ui">Add</b> in Google. Google refreshes it every few hours on its own. <b class="gd-ui">Regenerate link</b> stops the old link; <b class="gd-ui">Turn off</b> stops it.</p></section><section class="gd-task" id="fleet-shifts-and-who-gets-a-job" data-gd-task><h2 class="gd-h2">Shifts and who gets a job</h2><p class="gd-p">Field staff take their shifts from the schedule published by itself: every hour, up to 14 days ahead, from the shift template in Program settings (one shift of 10:00 to 17:00 for one person, every second day), only forward from the latest shift already published. A handover or return no shift covers gets a shift of its own (90 minutes either side). A job is given by itself only to a field person who passed the academy and holds a shift that day, and work lands only on days with shifts.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On <b class="gd-ui">Field jobs</b>, <b class="gd-ui">Shifts, next seven days</b> shows each day and how many people are on a shift, and each shift its jobs (<b class="gd-ui">Jobs on it</b>). A shift with jobs and nobody on it is marked; within 24 hours of its start you get an alert and a To do, once.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Need more? Press <b class="gd-ui">Publish shifts</b>: the first day&#39;s start and end, how many people, and for how many days the same hours repeat. A shift you cancel is not published again. Field staff take them on their phones.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Add a person</b> puts someone on a shift and <b class="gd-ui">Remove</b> takes them off. A person who has not passed the academy cannot take shifts or be given a job.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">A shift nobody claimed keeps its jobs: field staff see them when they look for shifts to claim, and the one who claims it gets them. A shift given up or swapped takes its jobs along; a cancelled shift sends them to another shift.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Work due on a day with no shifts moves to the day before when it is known in advance, or to the next day with shifts when it comes in on the day. The job shows its planned day and keeps the booking&#39;s real time; the renter&#39;s times never change. A booking whose handover or return falls on a day with no shifts shows a warning: cover it, or move the booking time.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Unassign</b> takes a job off its person and its shift; tick <b class="gd-ui">Tell them</b> only if they should know. The Admins can be given a job too (no shift needed).</div></li></ol></div></section><section class="gd-task" id="fleet-missing-check-ins-and-check-outs" data-gd-task><h2 class="gd-h2">Missing check-ins and check-outs</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Missing check-in and check-out</b> on Field jobs lists every past rental without its photos and readings (odometer, fuel, damage photos), closed bookings included.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Give to field staff</b> and choose the person: they add the photos and readings from their Today page.</div></li></ol></div></section><section class="gd-task" id="fleet-fleet-map" data-gd-task><h2 class="gd-h2">Fleet map</h2><p class="gd-p">At the top of <b class="gd-ui">Field jobs</b>: every car on the map with its renter, booking, due-back time and state, the alerts, and the trips by booking, the same as the Admin&#39;s. Every staff member sees the cars&#39; positions: customer service, Sales and Finance open the same map from <b class="gd-ui">Find a car</b> (<b class="gd-ui">Car map</b>), read only, and field staff under <b class="gd-ui">Map</b>. Every car page and booking page shows <b class="gd-ui">Where the car is</b>: moving or parked, when it last reported and <b class="gd-ui">Open on the map</b>, or <b class="gd-ui">No tracker yet</b>. Only Admins and fleet staff press <b class="gd-ui">Seen</b> on an alert. Each owner sees where their own cars are, never the renter or the booking.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press a car for its card: last report, odometer, fuel, tracker battery and the trip under way.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">An alert (speeding, left Ontario or the zone, still driving after the return time, low or unplugged tracker, not reporting) also comes to your bell and as an urgent phone alert. Call the renter, then press <b class="gd-ui">Seen</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A car still driving after its return time: call, send the late notice and offer a paid extension, as for any late return.</div></li></ol></div></section><section class="gd-task" id="fleet-field-hours" data-gd-task><h2 class="gd-h2">Field hours</h2><p class="gd-p">Field staff clock in and out on their phones. You see who is clocked in and every shift of the two-week pay period, and you fix what they cannot.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Field hours</b>. <b class="gd-ui">Clocked in now</b> lists who is on, since when. <b class="gd-ui">Earlier period</b> and <b class="gd-ui">Later period</b> move between pay periods.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Someone forgot to clock out: press <b class="gd-ui">Clock out for them</b>, set the time they finished and write the reason.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Someone forgot to clock in, or a time is wrong: <b class="gd-ui">Add hours</b> enters a shift, <b class="gd-ui">Change</b> fixes one and <b class="gd-ui">Remove</b> takes one out. Each needs a reason; the change is kept in a log with what it was before.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Once an Admin approves the pay run of a period, its shifts are locked: ask the Admin. You see hours only, not rates or pay.</div></li></ol></div><h3 class="gd-h3">Where they clocked in</h3><p class="gd-p">The hours list shows where each person clocked in and out: a map link and the distance from the lot. A clock in or out over 500 m away, or with the location refused, is shown in bold with the reason the person wrote. Their location is asked only at those two moments, never in between.</p></section><section class="gd-task" id="fleet-daily-checks" data-gd-task><h2 class="gd-h2">Daily checks</h2><p class="gd-p">Twice a day: the opening check by 9:00 and the closing check by 18:00.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Daily checks</b> and choose <b class="gd-ui">Opening check</b> or <b class="gd-ui">Closing check</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Each line shows what was found. Tick OK, or Problem with a note.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Save the opening check</b> (or <b class="gd-ui">Save the closing check</b>). You can save it again.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/checks</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/820"><img src="/guides/img/va-fleet-03-daily-checks-desktop-be06d6c0.jpg" alt="" loading="lazy" decoding="async" width="1230" height="820"><span class="gd-pin" style="left:6.5%;top:15.4%" aria-hidden="true">1</span><span class="gd-pin" style="left:44.7%;top:42%" aria-hidden="true">2</span><span class="gd-pin" style="left:64.2%;top:94%" aria-hidden="true">3</span></div></div></figure></div></section><section class="gd-task" id="fleet-check-a-car-out-or-in" data-gd-task><h2 class="gd-h2">Check a car out or in</h2><p class="gd-p">Fleet, Sales and Customer service check cars out and in from the booking.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On a confirmed booking press <b class="gd-ui">Check in (pickup)</b>; on a booking on rent, <b class="gd-ui">Check out (return)</b>. Today lists the ones due, each with its button.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The checklist field staff use opens: readings (km and fuel or charge), the photo set with the plate and the gauges, damage close-ups and both signatures.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Afterwards press <b class="gd-ui">Photo report</b>: times, Late by, kilometres, fuel, photos and the return charges. Fleet waives a charge with <b class="gd-ui">Waive</b> and a reason.</div></li></ol></div></section><section class="gd-task" id="fleet-photo-reviews-after-a-return" data-gd-task><h2 class="gd-h2">Photo reviews after a return</h2><p class="gd-p">After each return, the field photo set waits under <b class="gd-ui">Photo reviews</b>. Compare it with the pickup set. Press <b class="gd-ui">Review done</b>, or <b class="gd-ui">Ask for a re-shoot</b> if a photo is missing or unclear.</p></section><section class="gd-task" id="fleet-similar-cars" data-gd-task><h2 class="gd-h2">Similar cars</h2><p class="gd-p">A possible duplicate never keeps a car off the site: it shows on the car&#39;s checklist until you decide. Only Same car takes it off.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Each flag shows the car, what it looks like (same VIN, plate, photo or specs) and the other car.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Compare the permit, the plate and the photos.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Not a duplicate</b> with a note when they are different cars, or <b class="gd-ui">Same car</b> when they are.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/similar-cars</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/460"><img src="/guides/img/va-fleet-06-similar-cars-desktop-562b0382.jpg" alt="" loading="lazy" decoding="async" width="1230" height="460"><span class="gd-pin" style="left:23.6%;top:30.4%" aria-hidden="true">1</span><span class="gd-pin" style="left:94.8%;top:30.4%" aria-hidden="true">3</span></div></div></figure></div></section><section class="gd-task" id="fleet-rates-and-kilometres" data-gd-task><h2 class="gd-h2">Rates and kilometres</h2><p class="gd-p">From a listing, press <b class="gd-ui">The car and its rates</b>, or open the car from Field jobs and its <b class="gd-ui">Rates &amp; fees</b> tab.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Type the rates an Admin set. Only the daily rate is needed; the others follow from it when empty. The weekend rate is a price per day for each day that starts on a Friday or Saturday.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Keep <b class="gd-ui">Use the defaults</b> for the kilometres, or choose <b class="gd-ui">Custom for this car</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Check What renters pay under the fields, then press <b class="gd-ui">Save the rates</b>. Rates, kilometres and deposit save together.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Price limits</b>, below: the lowest and highest daily rate the owner accepts, read only. Offers, promo codes and lead-time pricing stay between them; an Admin or the owner changes them, and only an Admin allows one booking outside them.</div></li></ol></div></section><section class="gd-task" id="fleet-listings-and-covering-plates" data-gd-task><h2 class="gd-h2">Listings and covering plates</h2><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Listings</b>. A draft waiting shows Needs review. Open it.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The copy is written by itself (change a line only if you must: it is then kept). Check the photos: on each public photo, cover the plate or mark it not visible.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/listings</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/340"><img src="/guides/img/va-fleet-05-listings-desktop-d2672e0a.jpg" alt="" loading="lazy" decoding="async" width="1230" height="340"><span class="gd-pin" style="left:54.5%;top:49.1%" aria-hidden="true">1</span></div></div></figure></div><div class="gd-stepblock gd-stepblock--side"><div class="gd-stepcol"><ol class="gd-ol" start="3"><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The listing&#39;s Steps to go live says what is next: 1 Photos, 2 Cover plates, 3 Review, 4 Live on the site, each with its button. The plates are checked by themselves: a plate found is blurred (Covered automatically), a photo with none is marked No plate visible, and a photo the check is not sure of stays Plate not checked. <b class="gd-ui">Undo</b> on a photo takes an automatic decision back. To cover one yourself, press <b class="gd-ui">Cover the plate</b>: the editor opens under the photo; <b class="gd-ui">Suggest the plate</b> asks for the box. A photo filed under the wrong shot: <b class="gd-ui">Remove</b> under it on the Photos card, then take the right one.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Drag over a plate to draw a box; drag a box to move it, its corner to resize it.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Only a plate that is there is blurred, tight to the plate with a soft edge, so no character can be read (nothing is drawn on it; a car with no front plate gets no box there), then <b class="gd-ui">Save the covered photo</b>.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">No plate in the shot? <b class="gd-ui">No plate visible on this photo</b>.</div></li></ol></div><figure class="gd-fig gd-fig--phone"><div class="gd-phone"><div class="gd-imgwrap" style="aspect-ratio:390/776"><img src="/guides/img/admin-11-plate-editor-phone-95d5afd2.jpg" alt="" loading="lazy" decoding="async" width="390" height="776"><span class="gd-pin" style="left:52.6%;top:78.9%" aria-hidden="true">3</span><span class="gd-pin" style="left:50%;top:43.8%" aria-hidden="true">4</span><span class="gd-pin" style="left:61.5%;top:62.1%" aria-hidden="true">5</span><span class="gd-pin" style="left:43.1%;top:92.3%" aria-hidden="true">6</span></div></div></figure></div><aside class="gd-box gd-box--warn"><span class="gd-lbl">Watch out</span><div>The plate check never holds a car back: a photo whose plate is not checked stays private, and goes public by itself once it is covered or marked. The covered photo replaces the public one; the original is kept privately.</div></aside></section><section class="gd-task" id="fleet-missing-angles-and-short-videos" data-gd-task><h2 class="gd-h2">Missing angles and short videos</h2><p class="gd-p">On a listing, below First photo (Sales: in the Marketplace kit of the car).</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A required angle with no photo? Fleet and Sales press <b class="gd-ui">Make</b> and the angle (for example <b class="gd-ui">Make Rear</b>): the image model makes the view from the car&#39;s photos, within its free daily use. Check it is the same car, then <b class="gd-ui">Approve</b> or <b class="gd-ui">Reject</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Make a short video</b> for a 9:16 video of the car&#39;s approved photos with the price and the call to action. Keep the tab in front until it says Saved, then <b class="gd-ui">Download</b> it or schedule it on your Marketing page (Scheduled posts).</div></li></ol></div><aside class="gd-box gd-box--warn"><span class="gd-lbl">Watch out</span><div>An AI view shows on the site after the real photos, labelled AI view. It is never the cover and never damage or condition evidence. A real photo always replaces it.</div></aside></section><section class="gd-task" id="fleet-publish-now" data-gd-task><h2 class="gd-h2">Publish now</h2><p class="gd-p">Customer service and fleet publish a car themselves; nothing has to be finished first.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open the car from Listings or Field jobs. Its listing says why it is not on the site yet; press <b class="gd-ui">Publish now</b>. With no rates yet it uses the suggested rates (similar cars, else the class defaults).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">What is still open (paperwork, details, photos, No VIN yet for a car added by its plate, a possible duplicate) shows as warnings after Publish now and on the car. None of them stops publishing.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">New cars with their rates usually go on the site by themselves (Publish new cars automatically, on by default). A car taken off the site by staff waits for Publish now.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>A car not on the fleet insurance policy yet can be requested, offered and paid for, but never handed over until the insurer confirms it. Requests and offers for such a car show a warning.</div></aside></section><section class="gd-task" id="fleet-calendar-sync-with-turo-and-other-platforms" data-gd-task><h2 class="gd-h2">Calendar sync with Turo and other platforms</h2><p class="gd-p"><b class="gd-ui">Fleet</b> &gt; <b class="gd-ui">Listings</b> &gt; <b class="gd-ui">Calendar sync</b>: a car listed on Turo or Getaround must never be booked twice.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Turo has no calendar link: Turo&#39;s trip emails come in by themselves, find their car by themselves (Turo car number, plate, VIN, year, make, model, trim, colour, what earlier emails taught) and block it with the turnaround. Nothing to set up per car.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">An email the reader cannot place waits as &quot;Which car is this?&quot;: press <b class="gd-ui">Which car is this?</b> and press the right car (best guesses first). It is remembered for that car&#39;s next emails. If the dates or trip number are missing: <b class="gd-ui">Add as a Turo trip</b> (choose the car, check the dates) or <b class="gd-ui">Dismiss</b>. A trip whose email did not come: <b class="gd-ui">Add a Turo trip</b> on the car.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Each Turo trip shows the guest&#39;s name and phone when Turo&#39;s email includes them. Contact a Turo guest only about their trip, never with promotions.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Turo cannot read our calendar: under &quot;Block on Turo&quot;, block each CarmaCars booking on the car&#39;s Turo calendar, then press <b class="gd-ui">Done on Turo</b>. Dates that changed or a booking cancelled here show the dates to free on Turo.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Getaround, Google Calendar or another platform with a calendar (iCal) link: open <b class="gd-ui">Add a calendar link</b>, choose the platform, paste it and press <b class="gd-ui">Add the link</b>. Copy the car&#39;s CarmaCars link for that platform with <b class="gd-ui">Copy</b> and paste it into the platform&#39;s calendar import.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">A double booking raises an urgent task for you and an email: move, swap or cancel one trip. A link that stops working raises a task after 3 failed reads: copy it from the platform again.</div></li></ol></div><h3 class="gd-h3">Add the photos and readings</h3><p class="gd-p">A pickup or return recorded with the details later gives Fleet the task <b class="gd-ui">Add the photos and readings for CC-...</b>. Open the booking and press <b class="gd-ui">Add the check-in (or check-out) photos and readings</b>: the usual checklist opens without the ready check or the renter&#39;s signature. Take the photos, the odometer, fuel, keys (and cleanliness at a return), sign and save. The task closes by itself; it cannot be closed by hand before.</p></section><section class="gd-task" id="fleet-bookings-now" data-gd-task><h2 class="gd-h2">Bookings now</h2><p class="gd-p"><b class="gd-ui">Rentals</b> &gt; <b class="gd-ui">Bookings</b> opens on Now for fleet and customer service: the cars out with their renter and due-back countdown, coming back today and tomorrow (overdue first, in red), going out in the next 72 hours with what is ready, the money due in 7 days and the free cars. It refreshes by itself every 30 seconds. A booking listed as <b class="gd-ui">Out (pickup not recorded)</b> left without a check-in: press <b class="gd-ui">Mark picked up</b>, then add the photos, km and fuel from the task. A car overdue or due back today has <b class="gd-ui">Returned</b> (here, on Today and at the top of the booking): give the return time (now, or earlier; lateness follows it) and the km and fuel if known. The overdue messages stop and the task for the photos is yours. The search above it finds any booking.</p><h3 class="gd-h3">The renter says the car is back</h3><p class="gd-p">An urgent To do &quot;The renter says the car is back&quot; means the renter pressed <b class="gd-ui">I&#39;ve returned the car</b> on an overdue booking. Their overdue notices are paused. Open the booking, check the car (place, tracker, the renter&#39;s photos), then press <b class="gd-ui">Confirm</b> (correct the odometer, fuel or time first if needed; the trip is completed) or <b class="gd-ui">Deny</b> with the reason (the renter is told and the notices start again).</p><p class="gd-p"><b class="gd-ui">Start a listing</b> takes the VIN from the car: <b class="gd-ui">Scan the barcode</b> in the door frame or under the windshield, or <b class="gd-ui">Photo of the VIN</b>.</p><p class="gd-p"><b class="gd-ui">Add photos</b> on a listing takes any number of photos at once, in any order: each is sorted to its shot. A photo that fits no shot goes in with <b class="gd-ui">Extra outside photos</b> or <b class="gd-ui">Extra inside and detail photos</b>; drag the extras into their order in the review and press <b class="gd-ui">Save the order</b>. 10 photos and one outside photo complete the listing. Outside photos are framed big on the studio floor with a shadow under the tyres; a watermark or caption at a photo&#39;s edge is cut off by itself. <b class="gd-ui">Cover the plate</b> opens with the plate box suggested: check it and save. A car small in the frame, or no model name behind it: press <b class="gd-ui">Frame the outside photos again</b> (then check the plates again). A bad cut-out (a mirror missing, background left): press <b class="gd-ui">Edit the cut-out</b>, erase or restore with the brush, move or size the car on the studio, then <b class="gd-ui">Save as a new version</b>. The version before is kept; if the car did not move, the plate check carries over. Every photo gets a light touch-up by itself; tick <b class="gd-ui">Use original colours</b> under a photo to make it again without it. Outside photos go in the CarmaCars showroom: a real photographed dealership room when one is stored (the car about 70% of the width, its wheels on the floor, a soft shadow and a faint reflection; no logo on a real wall), else the dark drawn showroom (the logo on the wall, the model&#39;s name behind the car on the cover). A cut-out that is not clean enough is never placed in a room: the real photo is used instead (its plate covered as usual), noted on the photo. A car still on the black studio: press <b class="gd-ui">Apply showroom to this car</b>; <b class="gd-ui">Listings</b> &gt; <b class="gd-ui">Apply showroom to every car</b> does every car. Under a photo, <b class="gd-ui">Redo</b> makes it again and <b class="gd-ui">Back to the original</b> puts back the version before. <b class="gd-ui">Marketing photos</b> on a listing makes copies in other scenes for Marketplace and social posts (choose a scene or <b class="gd-ui">Mix: a different scene on each photo</b>, then <b class="gd-ui">Make the marketing set</b>); the website&#39;s photos stay as they are. <b class="gd-ui">First photo</b> on a listing chooses what shows first on the site and in the Marketplace kit: <b class="gd-ui">Plain car</b>, <b class="gd-ui">With a model</b> (the image model&#39;s car-show photo, a fully clothed adult model beside the car) or <b class="gd-ui">Flyer</b> (the price a day from the live rates, the call to action and the logo on the cover). Switch any time; until the chosen one is made the plain cover shows.</p></section><section class="gd-task" id="fleet-one-screen-many-photos-release-28" data-gd-task><h2 class="gd-h2">One screen, many photos (release 28)</h2><p class="gd-p"><b class="gd-ui">Import photos from a Google Drive link</b> on a listing adds the photos of a public Drive folder to the car, sorted and processed like Add photos. <b class="gd-ui">Listings</b> &gt; <b class="gd-ui">Import photos from Drive</b> reads a whole folder of folders (one per make, then per car), proposes the car for each folder, and imports once you confirm the table. The page follows the import and ends with what was imported, skipped and failed, and why. The same Drive file is never added twice. Customer service can import into a car whose listing is already started; Fleet and Admin can start one.</p><p class="gd-p">Check-in and check-out are one screen on the booking page: the time, km, fuel, many photos at once (tag angles if you like) and a note. The renter&#39;s own photos join the same report; each photo shows who took it. On a car&#39;s page, record <b class="gd-ui">Pickup from owner</b> and <b class="gd-ui">Return to owner</b> with photos: the owner sees them.</p></section><section class="gd-task" id="fleet-repair-costs-on-a-car" data-gd-task><h2 class="gd-h2">Repair costs on a car</h2><p class="gd-p">On a car&#39;s page, <b class="gd-ui">Kickbacks and repairs</b> lists its repair costs and the kickbacks partners paid on it. <b class="gd-ui">Add a repair cost</b>: the date, the shop or another vendor, what was done, the amount and tax, who paid (CarmaCars, the owner or the insurer), the claim and a photo or PDF of the receipt.</p></section><section class="gd-task" id="fleet-when-a-check-stops-the-pickup-or-the-return-release-33" data-gd-task><h2 class="gd-h2">When a check stops the pickup or the return (release 33)</h2><p class="gd-p">On the booking page, <b class="gd-ui">What stops the pickup now</b> (or the return) lists each check that stops it, in plain words. When the trip must go ahead anyway, press <b class="gd-ui">Ask an Admin to override the pickup</b> (or the return), give the actual time, the km and fuel if you know them, and why. An Admin gets an alert and approves in one tap; the pickup (or the return) is then recorded with the time you entered, and the booking&#39;s history says who asked and who approved. You can cancel your request while it waits. A trip that happened and was never recorded: <b class="gd-ui">Ask to record a past trip</b> with both times; once an Admin approves, the booking lands in Returned so the deposit can be settled.</p></section><section class="gd-task" id="fleet-incident-cards-release-34" data-gd-task><h2 class="gd-h2">Incident cards (release 34)</h2><p class="gd-p"><b class="gd-ui">Cars</b>, then <b class="gd-ui">Incident cards</b>, prints the card for the visor or the glovebox: what to do in an accident or a breakdown, our support and roadside numbers, a QR code to report it in the app, and the fleet insurance slip. On a car&#39;s page, <b class="gd-ui">Incident card</b> prints that car; on the list, <b class="gd-ui">Print all cars</b> prints every car, two cards to a Letter page with crop marks. Laminate it and put one in each car. The insurance policy on the card is set by an Admin; until it is, the card tells the renter to ask for the slip. No price is ever printed on it.</p></section><section class="gd-task" id="fleet-government-forms-release-35" data-gd-task><h2 class="gd-h2">Government forms (release 35)</h2><p class="gd-p">The official ServiceOntario forms of each owner&#39;s car are on the owner&#39;s page and the car&#39;s page, under <b class="gd-ui">Government forms</b>. Open a form, press <b class="gd-ui">Change a value</b>, choose the box, type the value and the reason, and <b class="gd-ui">Save</b>: the form is made again as a new version, and the earlier versions stay under <b class="gd-ui">Versions</b> with their downloads. <b class="gd-ui">Back to the records</b> undoes a change. A form signed in ink or filed is never changed. <b class="gd-ui">Make again</b> keeps the values changed by hand unless you tick <b class="gd-ui">Discard the values changed by hand</b>. <b class="gd-ui">Owners</b>, then <b class="gd-ui">Government forms</b>, opens the forms&#39; mapping (which value goes in which box): preview it on a sample car, write what you changed and save; every save is kept under <b class="gd-ui">Earlier mappings</b>. Only the boxes are filled: the form&#39;s own text and layout never change.</p></section><section class="gd-task" id="fleet-odometer-and-fuel-at-every-check-in-and-check-out" data-gd-task><h2 class="gd-h2">Odometer and fuel at every check-in and check-out</h2><p class="gd-p">Every check-in and check-out on one screen asks for two photos besides the others:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Photo of the dashboard</b>: the odometer and the fuel gauge, from the camera roll or the camera. The site reads it and asks, for example, &quot;Odometer 45,210 km, fuel 3/4: correct?&quot;. Press <b class="gd-ui">Yes, correct</b>, or <b class="gd-ui">No, I will type it</b> and type the odometer and pick the fuel in eighths.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Selfie in front of the car</b>: taken now with the camera, never from the camera roll. A selfie without a fresh capture time is noted on the report for you to check; it never stops the check-in.</div></li></ol></div><p class="gd-p">At the return the site compares with the pickup: km driven, km over the included allowance and the fuel difference. The extra km (the booking&#39;s rate per km) are added to the booking by themselves. The fuel is prepared as a suggested line: the car&#39;s tank x the fuel missing x the local pump price of its grade x 1.25, plus the $20 refuelling fee (an electric car: battery kWh x the charge missing x $0.40, plus the fee). You and Finance confirm it on the deposit review; no card is charged by it. The photo report shows both dashboard photos side by side with the readings and these charges.</p></section><section class="gd-task" id="fleet-change-the-car-of-a-confirmed-booking" data-gd-task><h2 class="gd-h2">Change the car of a confirmed booking</h2><p class="gd-p">A car with a problem before pickup? On the booking, press <b class="gd-ui">Change the car</b>, choose a car free for the dates and say why. The price comes from the new car&#39;s rate sheet; more to pay is left open for the renter, less becomes a refund for approval. The jobs move to the new car and the renter gets one email.</p></section><section class="gd-task" id="fleet-an-accident-reported-by-a-renter" data-gd-task><h2 class="gd-h2">An accident reported by a renter</h2><p class="gd-p">A renter can report an accident from the accident card on their booking. It opens the incident with its first-response steps and your To do, and sends you an urgent alert (on duty) and to Admins: what happened, where, the photos and videos, the other party, the police report number, whether anyone is hurt and whether the car can be driven. Call the renter at once; a car that cannot be driven is already out of service with its calendar blocked.</p></section><section class="gd-task" id="fleet-payments-and-calls-release-35" data-gd-task><h2 class="gd-h2">Payments and calls (release 35)</h2><p class="gd-p">Fleet takes payments on a booking&#39;s <b class="gd-ui">Money</b> tab: text or email a pay link, charge the saved card when the renter agreed, hold the deposit, or record cash or an e-Transfer received (within your single limit; Finance gets a To do to check it). Refunds, captures and voids stay with Finance and the Admins.</p><p class="gd-p">Calls and texts about pickups, returns, deliveries and cars on rent come to Fleet first: the caller pop-up shows them, and <b class="gd-ui">Field jobs</b> &gt; <b class="gd-ui">Calls and texts</b> is your inbox. A car late back has <b class="gd-ui">Returning now</b> on its late panel: press it when the renter says they are on the way, and they get no more overdue reminders for that return time.</p><p class="gd-p">The official ServiceOntario forms of each owner&#39;s car are on the owner&#39;s page and the car&#39;s page, under <b class="gd-ui">Government forms</b>. Open a form, press <b class="gd-ui">Change a value</b>, choose the box, type the value and the reason, and <b class="gd-ui">Save</b>: the form is made again as a new version, and the earlier versions stay under <b class="gd-ui">Versions</b> with their downloads. <b class="gd-ui">Back to the records</b> undoes a change. A form signed in ink or filed is never changed. <b class="gd-ui">Make again</b> keeps the values changed by hand unless you tick <b class="gd-ui">Discard the values changed by hand</b>. <b class="gd-ui">Owners</b>, then <b class="gd-ui">Government forms</b>, opens the forms&#39; mapping (which value goes in which box): preview it on a sample car, write what you changed and save; every save is kept under <b class="gd-ui">Earlier mappings</b>. Only the boxes are filled: the form&#39;s own text and layout never change. The owner signs each form on screen: the page shows <b class="gd-ui">Owner&#39;s signature</b> beside the form (who, when, the version) and <b class="gd-ui">Download the print-ready form</b> has no signature on it. A value changed after signing shows <b class="gd-ui">Changed since signed</b> and the owner is asked to sign again.</p></section><section class="gd-task" id="fleet-close-ended-trips" data-gd-task><h2 class="gd-h2">Close ended trips</h2><p class="gd-p">A back-dated close sends the renter no email or text. Fleet gets a To do when a trip is still open 2 hours after its return time, and the morning digest lists how many are open.</p><p class="gd-p"><b class="gd-ui">Field jobs</b> &gt; <b class="gd-ui">Close ended trips</b>: tick the trips that ended and were never closed, mark them returned on time or late (with the time), choose the deposit decision (deduct the balance owed, deduct the late fee, or release in full) and press <b class="gd-ui">Close</b>. An expired card hold is settled by expiry at once. An Admin presses Release for the rest. On a booking, an expired hold after the return has <b class="gd-ui">Mark settled (released by expiry)</b>.</p></section><section class="gd-task" id="fleet-the-primary-photo-release-43" data-gd-task><h2 class="gd-h2">The primary photo (release 43)</h2><p class="gd-p">The first photo of a car is always its front exterior. When a car shows the flag <b class="gd-ui">Primary photo is not exterior</b> on the Vehicles list, its best outside photo is not on the site yet: add or approve one. <b class="gd-ui">Redo photos with Gemini</b> on the car page makes every photo of the car again from its original with Gemini (the background replaced by the showroom, inside photos cleaned up and sharp, a plate blurred only where the car has one, tight to the plate) and generates the angles the car has no photo of, marked <b class="gd-ui">AI generated</b>. A photo the check refuses three times stays off the site, flagged. Fleet also has the <b class="gd-ui">Photo standard</b> card on Listings: each car&#39;s photos at the standard, AI angles, flagged photos and last run, with <b class="gd-ui">Redo this car now</b> and <b class="gd-ui">Redo every car</b>. The whole fleet is brought to the standard by itself every 5 minutes, newest listed cars first.</p></section><section class="gd-task" id="fleet-field-applicant-calls-release-35" data-gd-task><h2 class="gd-h2">Field applicant calls (release 35)</h2><p class="gd-p">Field applicants who pass the AI interview book a 10-minute interview date in the hour before the weekly townhall. <b class="gd-ui">Field applicant calls</b> on your home page lists the six slots and who took each one.</p></section><section class="gd-task" id="fleet-value-and-fuel-on-the-car-page-release-35" data-gd-task><h2 class="gd-h2">Value and fuel on the car page (release 35)</h2><p class="gd-p"><b class="gd-ui">Cars</b> &gt; the car &gt; <b class="gd-ui">Overview</b> &gt; <b class="gd-ui">Value and fuel</b>:</p><ul class="gd-ul"><li><b class="gd-ui">Canadian Black Book value</b> (with the date checked) or an <b class="gd-ui">Estimated value (when no Black Book)</b>: renters on credit card coverage are checked against it. With neither, they go to staff review.</li><li><b class="gd-ui">Tank (litres)</b> and <b class="gd-ui">Fuel grade</b> (regular, premium or diesel; empty uses the class), or <b class="gd-ui">Battery (kWh)</b> for an electric car. Empty uses the default in Program settings.</li></ul><p class="gd-p">Press <b class="gd-ui">Save</b>. Customer service sees the card; only Fleet and an Admin change it.</p></section><section class="gd-task" id="fleet-shifts-delivery-and-fuel-release-35" data-gd-task><h2 class="gd-h2">Shifts, delivery and fuel (release 35)</h2><ul class="gd-ul"><li>The shift board shows each field person&#39;s availability, the standing weekly shifts, who is under the minimum, and for each slot the people to ask. A shift nobody claimed 48 hours ahead alerts you.</li><li>You can approve new staff at the fourth onboarding step, or reject with a reason.</li><li>Delivery is priced by distance from 1940 Eglinton Ave E; the fuel line at the return is a suggestion from the tank and the pump price for you to check on the deposit review.</li><li>An Admin can delete a car that has only test bookings; a car with a real booking stays.</li></ul></section><section class="gd-task" id="fleet-calls-first-texts-after-release-37" data-gd-task><h2 class="gd-h2">Calls first, texts after (release 37)</h2><p class="gd-p">Your main priority is always to be on the phone with people.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Answer a ringing call before anything else, and return a missed call at once.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Call before you text.</b> On a lead, a renter or a booking, <b class="gd-ui">Call</b> is the first button and <b class="gd-ui">Text</b> the second.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A text is a follow-up: after a call attempt (no answer, a voicemail left), or when the person asked for a text.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">On your To do and on <b class="gd-ui">Unanswered</b>, missed calls and call-backs are listed above unanswered texts.</div></li></ol></div></section><section class="gd-task" id="fleet-a-lead-you-handle-on-a-call-release-37" data-gd-task><h2 class="gd-h2">A lead you handle on a call (release 37)</h2><p class="gd-p">When you answer or place a call with a lead, add a note on it, or create it from a call, the lead is yours for a limited time (15 minutes, as a Sales claim; an Admin can change it in <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Sales</b>). Every call you handle adds the time again.</p><ul class="gd-ul"><li>Sales see <b class="gd-ui">Being handled by</b> your first name and your function with the time, on the lead and in every list. They cannot claim it, call, text or email it, or set an outcome meanwhile, and <b class="gd-ui">Next lead</b> skips it.</li><li>Another customer service or Fleet person can still work it; their call or note takes the hold over.</li><li>When it ends, the lead goes back to the salesperson who had a claim on it or who brought it, else to the open list. An Admin can <b class="gd-ui">Release hold</b> earlier.</li><li>A booking made from the lead is credited as always: customer service and Fleet get no sales commission for it.</li><li>Nobody who has not finished onboarding holds a lead.</li></ul></section><section class="gd-task" id="fleet-check-in-and-check-out-on-one-screen-release-42" data-gd-task><h2 class="gd-h2">Check-in and check-out on one screen (release 42)</h2><p class="gd-p"><b class="gd-ui">Start the check-in (pickup)</b> and <b class="gd-ui">Start the check-out (return)</b> on the booking, and <b class="gd-ui">Check in</b> or <b class="gd-ui">Check out</b> on the To do list, open the same screen field staff use, made for a phone held in one hand:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Every part is on one page in the order you do it, with a green tick once it is complete: the ready check, the renter, licence and card (one tap each), the odometer, fuel and keys, the photos, damage, the tracker, then the signatures.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">What is known is filled in: the odometer and fuel from the Tracker when it reported in the last 30 minutes (else from the car&#39;s last report), the keys, and Standard for the cleanliness of a return. Check each against the car and change what differs.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Photos are one tap each: <b class="gd-ui">Take this photo</b> always shows the next angle.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">What is optional is folded away: new damage, a note, belongings, a renter who is not there or will not sign.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">The button at the bottom says what is still needed (for example &quot;Next: Odometer&quot;) and takes you to it. When everything is in, press <b class="gd-ui">Hand over the keys</b> or <b class="gd-ui">Complete the return</b>.</div></li></ol></div><p class="gd-p">Nothing was dropped: the condition report still needs every photo, the readings and the signatures, and the database refuses a handover with anything missing. Leave the page and come back: your answers and photos are still there.</p><p class="gd-p"><b class="gd-ui">Check in with photos already taken (from the gallery)</b> is still under the button, for a car that was photographed earlier.</p></section><section class="gd-task" id="fleet-a-late-return-is-a-choice-release-42" data-gd-task><h2 class="gd-h2">A late return is a choice (release 42)</h2><p class="gd-p">A car that comes back after the grace period is never charged by itself. The booking shows <b class="gd-ui">Late return</b> with how late the car was and five choices, each with what it costs:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Charge as an extension</b>: every started day late at the booking&#39;s daily rate, as an extension would have cost.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Charge extra days</b>: you choose the days, from 1 up to the started days, at the daily rate.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Charge the late return fee</b>: the fee of the rental terms (whole days at the daily rate, the started hours after them at the hourly fee, capped a day).</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Charge a custom amount</b>: type the amount before tax and what it is for. The renter sees the reason.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Waive it</b>: no charge, with the reason.</div></li></ol></div><p class="gd-p">Press <b class="gd-ui">Save the late return charge</b>. The charge goes on the return statement and is taken as every return charge is: from the deposit, then the card on file, then a pay link. The renter gets a message on the booking that says what was chosen, and the booking history keeps who chose and why.</p><p class="gd-p">Until someone chooses, nothing is charged for the late return and Fleet has the To do &quot;Late return: choose the charge&quot;. Field staff can choose on the return screen as they complete the return.</p><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A custom amount above your single limit, and a waiver by anyone other than an Admin, Finance or Fleet, waits for an Admin: they get the To do &quot;Late return: approve the charge&quot; and press <b class="gd-ui">Approve as asked</b>, or choose another way. Only an Admin changes a late return that is already decided, and not once it is on a statement or paid.</div></aside></section><section class="gd-task" id="fleet-every-view-generated-from-the-car-s-photos-release-47" data-gd-task><h2 class="gd-h2">Every view generated from the car&#39;s photos (release 47)</h2><p class="gd-p">Every car now shows nine views generated by Gemini (in the order of the sample photos: front three-quarter first, then side, rear three-quarter, front, rear, dashboard, front seats, rear seats, trunk), made from the car&#39;s own photos, the sample view of the angle and the stock photo of the model, then cut out on the dealership background. A car with no listing photo of that side uses its check-in and check-out photos as references (never shown on the site). A view the check refuses three times is flagged (release 50: only views that passed are on the site). The real photos stay on the car&#39;s record. On <b class="gd-ui">Photo standard</b>, <b class="gd-ui">Generated set</b> shows each car&#39;s views made out of nine; <b class="gd-ui">Redo this car now</b> makes them again.</p></section><section class="gd-task" id="fleet-picked-up-deposit-pending-release-48" data-gd-task><h2 class="gd-h2">Picked up, deposit pending (release 48)</h2><p class="gd-p">When the renter cannot place the deposit hold at the pickup (the card is declined, the bank wants a call) and the car must go, you can let it go with the deposit owed. On the job, under the deposit line, open <b class="gd-ui">Let the car go with the deposit owed</b>, say why, and go on with the check-in. On a booking, <b class="gd-ui">Record the pickup now</b> has the box <b class="gd-ui">Deposit not taken yet: let the car go owing it, because</b>, and the check-in panel has <b class="gd-ui">Deposit not taken: let the car go owing it</b>. The booking then shows <b class="gd-ui">Deposit pending $X</b> everywhere. Each morning the renter&#39;s saved card is tried once; if that fails, the renter gets the deposit link by text (or email). After 48 hours an Admin gets a To do. You do nothing more: once the deposit is taken the chip changes by itself.</p></section><section class="gd-task" id="fleet-studio-renders-release-48" data-gd-task><h2 class="gd-h2">Studio renders (release 48)</h2><ul class="gd-ul"><li>Every car&#39;s first photos are studio views made from its own photos, the front three-quarter first. Its real outside photos come after them, cut out on the same background.</li><li>Renders go live by themselves. You get &quot;Studio photos live&quot; in your next digest: check the colour, wheels and trim, and that the side profile faces left.</li><li>Something is off: open the car, <b class="gd-ui">Studio photos</b>, then <b class="gd-ui">Make again</b> or <b class="gd-ui">Take off the site</b>.</li><li>To render every published car now: <b class="gd-ui">Listings</b>, <b class="gd-ui">Photo standard</b>, <b class="gd-ui">Render every published car</b>.</li></ul></section><section class="gd-task" id="fleet-evidence-for-every-fee-release-48" data-gd-task><h2 class="gd-h2">Evidence for every fee (release 48)</h2><p class="gd-p">Every fee is charged only with its evidence. On a booking&#39;s Money tab, <b class="gd-ui">Evidence for every fee</b> lists each fee with what it needs, what was found by itself and what is missing.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A fee that Needs evidence has a To do in the Fleet queue (titled &quot;Field:&quot; when the field staff capture it) saying exactly what to take: the guided cleanliness photos and description, a damage close-up, photos of where the car was left, a receipt.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Attach evidence</b> on the line, choose what it is and add the photo or PDF (or a note). It is checked again at once; the To do closes by itself.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">After a return the car is available again at once. It goes to cleaning only when the return report says it needs cleaning (Cleaning, Heavy, Pet or Smoking), until its detail job is done. The return checklist does not complete a return that is not clean without 3 guided photos and a description. The smoking or cleaning fee it drafts waits for your review of the return, then Finance.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Add a return charge</b>: non-return, improper return, theft recovery, a flat tire or a roadside call-out (cost plus $50; not for a mechanical fault that is not the renter&#39;s). Add each actual cost with its receipt.</div></li></ol></div></section><section class="gd-task" id="fleet-tracker-events-and-pound-flags-release-48" data-gd-task><h2 class="gd-h2">Tracker events and pound flags (release 48)</h2><p class="gd-p">On the <b class="gd-ui">Fleet map</b>, below the map and the alerts. It shows once an Admin has turned Tracker events on.</p><p class="gd-p"><b class="gd-ui">Tracker events</b> lists each event with its evidence: when, the car and booking, the speed and the map point, the charge and the clause, and who was told. One event per car, kind and 30 minutes. The renter and the car&#39;s owner are told by themselves; you do not need to message them about the event itself.</p><ul class="gd-ul"><li>A speeding record over 180, 220 or 300 km/h carries one charge, at the highest limit reached in the event. An Admin or Finance presses <b class="gd-ui">Charge</b>; you do not.</li><li>Harsh driving and a speed over the alert level are a heads-up only.</li><li>A Tracker unplugged or tampered with, or a car outside Ontario: call the renter.</li></ul><p class="gd-p"><b class="gd-ui">A car that leaves Ontario or Canada</b>: you get an alert, an email and a text at once. Call the renter. For Canada there is an urgent To do: leaving Canada needs written approval, so with no approval and no answer, tell an Admin.</p><p class="gd-p"><b class="gd-ui">Pound flags</b>: a car parked at a known pound.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">You get an urgent To do and alert. Open <b class="gd-ui">Pound flags</b>: the lot&#39;s phone and hours are on the row.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Call the lot to confirm the car is there and what releases it. Call the renter. Keep every receipt.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Record the path</b> and choose: the non-return charge with the costs, the theft recovery charge with the costs (add the police report number), <b class="gd-ui">Recovered, nothing to charge</b>, or <b class="gd-ui">Not a pound</b>. Write what happened in a sentence.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>Not sure which charge applies? Non-return is for a car not back after the final late notice. Theft recovery is for a car stolen, or recovered by the police or a repossession. Ask an Admin when it is neither.</div></aside><p class="gd-p"><b class="gd-ui">Pound lots</b> are listed below, read only. Tell an Admin when a lot&#39;s phone or hours are wrong, or a pound is missing.</p></section><section class="gd-task" id="fleet-one-look-studio-renders-only-release-50" data-gd-task><h2 class="gd-h2">One look: studio renders only (release 50)</h2><p class="gd-p">Once a car has a studio view that passed, the site shows its studio views: each car is cut out and put on the same dealership background with the CarmaCars sign, one image exactly the same for every view of every car. The views are the sample photos&#39; angles in the same order (front three-quarter, side, rear three-quarter, front, rear, dashboard, seats, wheel); a view the car has no photo of is made by Gemini from its other photos. Its real outside photos follow, cut out the same way. Where the home page, a hero or a sample card showed a sample car, a real car takes its place only as a cutout, never its full photo. A car with none yet shows its photos as before. Its own photos stay on the car&#39;s record. <b class="gd-ui">Photo standard</b> &gt; <b class="gd-ui">Studio grid</b> shows every car&#39;s views side by side with <b class="gd-ui">Live</b>, <b class="gd-ui">Gate refused</b> or <b class="gd-ui">Flagged</b> and why.</p></section><section class="gd-task" id="fleet-sign-first-then-cars" data-gd-task><h2 class="gd-h2">Sign first, then cars</h2><p class="gd-p">An owner&#39;s cars move only once the owner has signed their agreement and each car&#39;s Schedule A entry. On the owner&#39;s page, Agreements before cars lists what is missing and who it waits on; Send reminder emails the owner with the in-app notice and the push. A fleet supplier can add cars from a list of VINs too, with each car&#39;s tier and plate.</p><p class="gd-p">A confirmed booking whose pickup was never recorded shows as &quot;Pickup not recorded, car presumed out&quot;: record the handover (or the return, or a no-show) from the booking. Until then the car takes no new offer.</p></section><section class="gd-task" id="fleet-check-in-visits-release-50" data-gd-task><h2 class="gd-h2">Check-in visits (release 50)</h2><p class="gd-p">A renter on a long rental (28 days or more, a long-term weekly rental, or a rideshare driver) is asked to bring the car in about once a month. It is a suggestion, never a requirement and never a fee.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Checks</b> &gt; <b class="gd-ui">Check-in visits</b>. <b class="gd-ui">Booked</b> comes first, then <b class="gd-ui">Due</b>, <b class="gd-ui">Overdue</b> (soft: a friendly call is fine) and <b class="gd-ui">Done</b>. You get an email and a notice when a renter picks a time, and the morning of a visit.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Do the visit</b>: take the five photos (front, rear, left side, right side, odometer), type the odometer, say whether there is new damage (where and what), the tire tread in mm, whether the fluids look right and any warning light, and notes.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Save the visit</b>. The reading and the tread go into the car&#39;s maintenance, which shows the next service due. Anything to look after (a service due, tread under 3 mm, fluids, a warning light) becomes a Fleet To do; damage is logged on the Damage tab with an Admin To do.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Book a time for the renter</b> picks an office slot for them; <b class="gd-ui">Skip this month</b> needs the reason; <b class="gd-ui">Start a visit now</b> is for a renter who drops by.</div></li></ol></div><p class="gd-p">On the booking page, <b class="gd-ui">Check-in visits</b> shows the next one and turns them on for any rental, off for this one, or back to the rule.</p></section><section class="gd-task" id="fleet-log-an-expense-from-the-receipt" data-gd-task><h2 class="gd-h2">Log an expense from the receipt</h2><p class="gd-p"><b class="gd-ui">Maintenance</b> &gt; <b class="gd-ui">Expenses</b>, on a phone or a computer.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Take a photo</b> (or <b class="gd-ui">Upload photos</b>). Add more photos of the same receipt if it is long.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The amount before tax, the HST, the date, the shop, the category and the car are read from the photo. Check each one; anything not read clearly is said above the fields.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Who pays: the car&#39;s owner (it goes on their next statement as a cost, with the receipt in their documents, and they get an email) or CarmaCars (a company expense on the car). Tick <b class="gd-ui">I paid with my own money</b> to be paid back.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Save</b>. The expense is listed under Logged from receipts, with its photos.</div></li></ol></div></section><section class="gd-task" id="fleet-ownership-documents-in-bulk" data-gd-task><h2 class="gd-h2">Ownership documents in bulk</h2><p class="gd-p"><b class="gd-ui">Fleet</b> &gt; <b class="gd-ui">Listings</b> &gt; <b class="gd-ui">Ownership documents</b></p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Choose the files</b> and pick every permit photo or PDF at once.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Each file is read for its VIN and plate and filed on the car with that VIN. A file whose plate matches a car but whose VIN does not waits below with that car chosen: check it and press <b class="gd-ui">File it on this car</b>. The owner sees it in their portal under Documents and gets an email.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A file that matched no car waits under Waiting for a car: open the file, choose the car and press <b class="gd-ui">File it on this car</b>, or set it aside with the reason. Fleet has a To do while any file waits.</div></li></ol></div></section><section class="gd-task" id="fleet-add-old-photos" data-gd-task><h2 class="gd-h2">Add old photos</h2><p class="gd-p"><b class="gd-ui">Add old photos</b> (a tab beside <b class="gd-ui">Check-in visits</b>: Fleet under <b class="gd-ui">Checks</b>, customer service under its <b class="gd-ui">Check-in visits</b> link) puts photos of an earlier check-in or check-out on its booking: every booking picked up or returned in the last 60 days (<span class="gd-url">old_photos_days</span>), searchable by plate, car, renter or number. Choose <b class="gd-ui">Check-in</b> or <b class="gd-ui">Check-out</b> and pick many photos at once; they upload in the background and resume after a bad signal. <b class="gd-ui">A pile of photos</b> groups a pile by the time each was taken (<span class="gd-url">old_photos_group_minutes</span>), reads the plate where it can, and suggests the check-in or check-out within <span class="gd-url">old_photos_match_hours</span> of it; one tap confirms a group. The photos show on the booking&#39;s photo report as &quot;added later by&quot; the person, with the time they were taken. No email or text goes to the renter or the owner, and the booking does not change.</p></section>');
select app.guide_release_section('field', 'my-hours-and-pay', 'chapter', 'photo-shoots', 'Jobs are put on shifts: claim a shift and its jobs are yours. Your hours are paid every two weeks at your hourly rate (CA$18.00 an hour unless your agreement says another rate), with the commissions an Admin has approved.

## My shifts

Shifts are published by themselves, up to 14 days ahead: one shift of 10:00 to 17:00 every second day, and a shift of its own for a handover or return no shift covers. Fleet may add or cancel shifts too.

1. **Free to claim**: shifts someone gave up (first to claim takes it) and open shifts. Each shows the jobs already on it, for example "On it: 3 pickups, 1 return, 2 cleans". Press **Claim this shift**: its jobs are yours on **Today** and here. You can claim once you passed the academy.
2. **Coming up**: your shifts, each with the shift''s jobs and the work planned for you. It updates as bookings come in. Sharing a shift? Its jobs are split between you, least busy first; the others'' show on **Today** under **Also today**, and **Take it** takes one.
3. Cannot work one? Press **Give this shift up** and say why. It is offered at once to everyone free then, and its jobs go with it to whoever claims it. Under 24 hours before the start it is marked late on your record.
4. **Swap with someone**: choose their shift and press **Ask for the swap**. They press **Accept the swap** or **Decline**. Each of you takes the other shift''s jobs.
5. **Past shifts**: each day with your hours, the jobs, the photos and the money you spent.
6. **Money you spent**: each one with where it stands. No receipt yet? Take the photo and press **Add the receipt**.


### Your shifts in Google Calendar

On **My shifts** (and on **Profile**), **Add my shifts and townhalls to Google Calendar** gives you a private link with the shifts you claimed, the tasks given to you and the weekly townhall. Press **Make my calendar link**, then **Add to Google Calendar** and **Add** in Google. New and changed shifts show by themselves; Google refreshes every few hours. Keep the link to yourself: **Regenerate link** stops the old one.

## Clock in and out

Clock in and out on **Today**, with your shift. Forgot to clock out, or a time is wrong? Tell Fleet: they fix it, say why, and the change is written in a log.

## Pay details

Before your first pay, **My pay** asks for your pay details: your full legal name, email, phone, SIN and a photo of a void cheque. Press **Save my pay details**. Your SIN is kept encrypted: only Finance and Admin can see it, every look is recorded, and you see only its last 3 digits. How you are paid (bank, e-Transfer) is just below.

## Your pay and your pay statements

A pay period is two weeks, Sunday to Saturday. An Admin runs the pay after it ends.

1. The pay is your hours times your hourly rate, plus the commissions and referral fees an Admin approved by the end of the period (see Commissions). Overtime and vacation pay are added only if CarmaCars has switched them on.
2. An Admin approves the pay run, pays you (by e-Transfer, bank transfer or cash) and records it. You get an email with the amount and how you were paid.
3. A stub marked **Held** waits for the academy: your pay for hours and any commission are paid once you finish every section of your path (not only the basics). Nothing is lost: the first pay run after you pass pays it in full. The line says how many sections are passed.
4. Under Pay statements on **My pay**, press **PDF** for the statement of a period: your hours day by day, the amounts, the commissions in it and how it was paid.

> Tip: A pay statement shows no income tax, CPP or EI. They are not worked out in the portal: for your tax slips, ask CarmaCars or your accountant.

## Where you clock in and out

The phone asks for your location once when you clock in and once when you clock out, and never in between. Allow it. If it is off, or you are more than 500 m from the lot, you can still clock in or out: write why in the box that appears, and Fleet sees it.

## Availability, standing shifts and the minimum (release 35)

1. Set when you can work (mornings, afternoons and evenings for each weekday, plus a note) on Welcome; change it later on My shifts or Profile.
2. My shifts opens as a week calendar: tap a shift to claim it. The cards are on the List tab.
3. A standing weekly shift, such as every Saturday 10 to 6, claims each matching published shift by itself up to two weeks ahead. Drop one date (the give-up rules apply) or end it.
4. Hold at least the minimum (2 shifts in 7 days by default). Under it, you get a daily reminder and a To do.
5. Pay stubs come every two weeks under My pay, with a PDF and an email once paid.

## Your tips

**My pay** shows **My tips**: your half of each tip on a car you handed over (all of it when you also sold the rental). A tip given to you in cash: tell the office, they record it on the booking''s Money tab.

## Shift claims when you also do Sales (release 50)

When you also work in Sales, a shift you claim waits for an Admin: My shifts lists it under **Shift claims** as waiting. It is yours once approved; if it is denied, you see why. You get an alert either way.

## Shifts paused: the work still comes to you (release 50)

New shifts are not published by themselves for now. The shifts already claimed stay, with their jobs.

1. On a shift day, **Today** lists your work, then **Also today**: every other pickup and return of the day, whoever has it (or nobody yet). **Take it** takes one onto your shift.
2. **Before the next shift** lists the pickups and returns until the next shift''s day: prep those cars now (clean, fuel, photos).
3. A day with pickups or returns and no shift: a pickup goes on the shift before it, a return on the shift after it.
4. Work not done when your shift ends moves to the next shift by itself.
', 'My shifts and My pay', 'Claim, give up and swap shifts, what you did on each, your hours, pay statements and pay details.',
  'Jobs are put on shifts: claim a shift and its jobs are yours. Your hours are paid every two weeks at your hourly rate (CA$18.00 an hour unless your agreement says another rate), with the commissions an Admin has approved.

## My shifts

Shifts are published by themselves, up to 14 days ahead: one shift of 10:00 to 17:00 every second day, and a shift of its own for a handover or return no shift covers. Fleet may add or cancel shifts too.

1. **Free to claim**: shifts someone gave up (first to claim takes it) and open shifts. Each shows the jobs already on it, for example "On it: 3 pickups, 1 return, 2 cleans". Press **Claim this shift**: its jobs are yours on **Today** and here. You can claim once you passed the academy.
2. **Coming up**: your shifts, each with the shift''s jobs and the work planned for you. It updates as bookings come in. Sharing a shift? Its jobs are split between you, least busy first; the others'' show on **Today** under **Also today**, and **Take it** takes one.
3. Cannot work one? Press **Give this shift up** and say why. It is offered at once to everyone free then, and its jobs go with it to whoever claims it. Under 24 hours before the start it is marked late on your record.
4. **Swap with someone**: choose their shift and press **Ask for the swap**. They press **Accept the swap** or **Decline**. Each of you takes the other shift''s jobs.
5. **Past shifts**: each day with your hours, the jobs, the photos and the money you spent.
6. **Money you spent**: each one with where it stands. No receipt yet? Take the photo and press **Add the receipt**.


### Your shifts in Google Calendar

On **My shifts** (and on **Profile**), **Add my shifts and townhalls to my calendar** gives you a private link with your shifts, the tasks given to you and the weekly townhall. Press **Add to my calendar**, then **Google Calendar** (or **Apple Calendar** or **Outlook**) and **Add** in Google. New and changed shifts show by themselves; Google refreshes every few hours. Each shift you have also comes once as a calendar invite by email, and again only if its time changes. Keep the link to yourself: **Regenerate link** stops the old one.

## Clock in and out

Clock in and out on **Today**, with your shift. Forgot to clock out, or a time is wrong? Tell Fleet: they fix it, say why, and the change is written in a log.

## Pay details

Before your first pay, **My pay** asks for your pay details: your full legal name, email, phone, SIN and a photo of a void cheque. Press **Save my pay details**. Your SIN is kept encrypted: only Finance and Admin can see it, every look is recorded, and you see only its last 3 digits. How you are paid (bank, e-Transfer) is just below.

## Your pay and your pay statements

A pay period is two weeks, Sunday to Saturday. An Admin runs the pay after it ends.

1. The pay is your hours times your hourly rate, plus the commissions and referral fees an Admin approved by the end of the period (see Commissions). Overtime and vacation pay are added only if CarmaCars has switched them on.
2. An Admin approves the pay run, pays you (by e-Transfer, bank transfer or cash) and records it. You get an email with the amount and how you were paid.
3. A stub marked **Held** waits for the academy: your pay for hours and any commission are paid once you finish every section of your path (not only the basics). Nothing is lost: the first pay run after you pass pays it in full. The line says how many sections are passed.
4. Under Pay statements on **My pay**, press **PDF** for the statement of a period: your hours day by day, the amounts, the commissions in it and how it was paid.

> Tip: A pay statement shows no income tax, CPP or EI. They are not worked out in the portal: for your tax slips, ask CarmaCars or your accountant.

## Where you clock in and out

The phone asks for your location once when you clock in and once when you clock out, and never in between. Allow it. If it is off, or you are more than 500 m from the lot, you can still clock in or out: write why in the box that appears, and Fleet sees it.

## Availability, standing shifts and the minimum (release 35)

1. Set when you can work (mornings, afternoons and evenings for each weekday, plus a note) on Welcome; change it later on My shifts or Profile.
2. My shifts opens as a week calendar: tap a shift to claim it. The cards are on the List tab.
3. A standing weekly shift, such as every Saturday 10 to 6, claims each matching published shift by itself up to two weeks ahead. Drop one date (the give-up rules apply) or end it.
4. Hold at least the minimum (2 shifts in 7 days by default). Under it, you get a daily reminder and a To do.
5. Pay stubs come every two weeks under My pay, with a PDF and an email once paid.

## Your tips

**My pay** shows **My tips**: your half of each tip on a car you handed over (all of it when you also sold the rental). A tip given to you in cash: tell the office, they record it on the booking''s Money tab.

## Shift claims when you also do Sales (release 50)

When you also work in Sales, a shift you claim waits for an Admin: My shifts lists it under **Shift claims** as waiting. It is yours once approved; if it is denied, you see why. You get an alert either way.

## Shifts paused: the work still comes to you (release 50)

New shifts are not published by themselves for now. The shifts already claimed stay, with their jobs.

1. On a shift day, **Today** lists your work, then **Also today**: every other pickup and return of the day, whoever has it (or nobody yet). **Take it** takes one onto your shift.
2. **Before the next shift** lists the pickups and returns until the next shift''s day: prep those cars now (clean, fuel, photos).
3. A day with pickups or returns and no shift: a pickup goes on the shift before it, a return on the shift after it.
4. Work not done when your shift ends moves to the next shift by itself.
',
  '<p class="gd-p">Jobs are put on shifts: claim a shift and its jobs are yours. Your hours are paid every two weeks at your hourly rate (CA$18.00 an hour unless your agreement says another rate), with the commissions an Admin has approved.</p><section class="gd-task" id="my-hours-and-pay-my-shifts" data-gd-task><h2 class="gd-h2">My shifts</h2><p class="gd-p">Shifts are published by themselves, up to 14 days ahead: one shift of 10:00 to 17:00 every second day, and a shift of its own for a handover or return no shift covers. Fleet may add or cancel shifts too.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Free to claim</b>: shifts someone gave up (first to claim takes it) and open shifts. Each shows the jobs already on it, for example &quot;On it: 3 pickups, 1 return, 2 cleans&quot;. Press <b class="gd-ui">Claim this shift</b>: its jobs are yours on <b class="gd-ui">Today</b> and here. You can claim once you passed the academy.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Coming up</b>: your shifts, each with the shift&#39;s jobs and the work planned for you. It updates as bookings come in. Sharing a shift? Its jobs are split between you, least busy first; the others&#39; show on <b class="gd-ui">Today</b> under <b class="gd-ui">Also today</b>, and <b class="gd-ui">Take it</b> takes one.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Cannot work one? Press <b class="gd-ui">Give this shift up</b> and say why. It is offered at once to everyone free then, and its jobs go with it to whoever claims it. Under 24 hours before the start it is marked late on your record.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Swap with someone</b>: choose their shift and press <b class="gd-ui">Ask for the swap</b>. They press <b class="gd-ui">Accept the swap</b> or <b class="gd-ui">Decline</b>. Each of you takes the other shift&#39;s jobs.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Past shifts</b>: each day with your hours, the jobs, the photos and the money you spent.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Money you spent</b>: each one with where it stands. No receipt yet? Take the photo and press <b class="gd-ui">Add the receipt</b>.</div></li></ol></div><h3 class="gd-h3">Your shifts in Google Calendar</h3><p class="gd-p">On <b class="gd-ui">My shifts</b> (and on <b class="gd-ui">Profile</b>), <b class="gd-ui">Add my shifts and townhalls to my calendar</b> gives you a private link with your shifts, the tasks given to you and the weekly townhall. Press <b class="gd-ui">Add to my calendar</b>, then <b class="gd-ui">Google Calendar</b> (or <b class="gd-ui">Apple Calendar</b> or <b class="gd-ui">Outlook</b>) and <b class="gd-ui">Add</b> in Google. New and changed shifts show by themselves; Google refreshes every few hours. Each shift you have also comes once as a calendar invite by email, and again only if its time changes. Keep the link to yourself: <b class="gd-ui">Regenerate link</b> stops the old one.</p></section><section class="gd-task" id="my-hours-and-pay-clock-in-and-out" data-gd-task><h2 class="gd-h2">Clock in and out</h2><p class="gd-p">Clock in and out on <b class="gd-ui">Today</b>, with your shift. Forgot to clock out, or a time is wrong? Tell Fleet: they fix it, say why, and the change is written in a log.</p></section><section class="gd-task" id="my-hours-and-pay-pay-details" data-gd-task><h2 class="gd-h2">Pay details</h2><p class="gd-p">Before your first pay, <b class="gd-ui">My pay</b> asks for your pay details: your full legal name, email, phone, SIN and a photo of a void cheque. Press <b class="gd-ui">Save my pay details</b>. Your SIN is kept encrypted: only Finance and Admin can see it, every look is recorded, and you see only its last 3 digits. How you are paid (bank, e-Transfer) is just below.</p></section><section class="gd-task" id="my-hours-and-pay-your-pay-and-your-pay-statements" data-gd-task><h2 class="gd-h2">Your pay and your pay statements</h2><p class="gd-p">A pay period is two weeks, Sunday to Saturday. An Admin runs the pay after it ends.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The pay is your hours times your hourly rate, plus the commissions and referral fees an Admin approved by the end of the period (see Commissions). Overtime and vacation pay are added only if CarmaCars has switched them on.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">An Admin approves the pay run, pays you (by e-Transfer, bank transfer or cash) and records it. You get an email with the amount and how you were paid.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A stub marked <b class="gd-ui">Held</b> waits for the academy: your pay for hours and any commission are paid once you finish every section of your path (not only the basics). Nothing is lost: the first pay run after you pass pays it in full. The line says how many sections are passed.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Under Pay statements on <b class="gd-ui">My pay</b>, press <b class="gd-ui">PDF</b> for the statement of a period: your hours day by day, the amounts, the commissions in it and how it was paid.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>A pay statement shows no income tax, CPP or EI. They are not worked out in the portal: for your tax slips, ask CarmaCars or your accountant.</div></aside></section><section class="gd-task" id="my-hours-and-pay-where-you-clock-in-and-out" data-gd-task><h2 class="gd-h2">Where you clock in and out</h2><p class="gd-p">The phone asks for your location once when you clock in and once when you clock out, and never in between. Allow it. If it is off, or you are more than 500 m from the lot, you can still clock in or out: write why in the box that appears, and Fleet sees it.</p></section><section class="gd-task" id="my-hours-and-pay-availability-standing-shifts-and-the-minimum-release-35" data-gd-task><h2 class="gd-h2">Availability, standing shifts and the minimum (release 35)</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Set when you can work (mornings, afternoons and evenings for each weekday, plus a note) on Welcome; change it later on My shifts or Profile.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">My shifts opens as a week calendar: tap a shift to claim it. The cards are on the List tab.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A standing weekly shift, such as every Saturday 10 to 6, claims each matching published shift by itself up to two weeks ahead. Drop one date (the give-up rules apply) or end it.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Hold at least the minimum (2 shifts in 7 days by default). Under it, you get a daily reminder and a To do.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Pay stubs come every two weeks under My pay, with a PDF and an email once paid.</div></li></ol></div></section><section class="gd-task" id="my-hours-and-pay-your-tips" data-gd-task><h2 class="gd-h2">Your tips</h2><p class="gd-p"><b class="gd-ui">My pay</b> shows <b class="gd-ui">My tips</b>: your half of each tip on a car you handed over (all of it when you also sold the rental). A tip given to you in cash: tell the office, they record it on the booking&#39;s Money tab.</p></section><section class="gd-task" id="my-hours-and-pay-shift-claims-when-you-also-do-sales-release-50" data-gd-task><h2 class="gd-h2">Shift claims when you also do Sales (release 50)</h2><p class="gd-p">When you also work in Sales, a shift you claim waits for an Admin: My shifts lists it under <b class="gd-ui">Shift claims</b> as waiting. It is yours once approved; if it is denied, you see why. You get an alert either way.</p></section><section class="gd-task" id="my-hours-and-pay-shifts-paused-the-work-still-comes-to-you-release-50" data-gd-task><h2 class="gd-h2">Shifts paused: the work still comes to you (release 50)</h2><p class="gd-p">New shifts are not published by themselves for now. The shifts already claimed stay, with their jobs.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On a shift day, <b class="gd-ui">Today</b> lists your work, then <b class="gd-ui">Also today</b>: every other pickup and return of the day, whoever has it (or nobody yet). <b class="gd-ui">Take it</b> takes one onto your shift.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Before the next shift</b> lists the pickups and returns until the next shift&#39;s day: prep those cars now (clean, fuel, photos).</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A day with pickups or returns and no shift: a pickup goes on the shift before it, a return on the shift after it.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Work not done when your shift ends moves to the next shift by itself.</div></li></ol></div></section>');
-- GUIDES 5472 END

-- ================================================================ privileges
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname = any (array['staff_calendar_when', 'staff_calendar_events', 'staff_calendar_send', 'staff_calendar_sweep',
                    'staff_calendar_now', 'job_townhall_pre5472', 'staff_email_own_pre5472']) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- ================================================================ 5. the invites that went out with a file name for a body
-- (the Admin call invite of Nov 28): each such person's latest invite of that kind goes again, as an update
create function app.calendar_invites_resend_broken() returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r record;
  n integer := 0;
begin
  for r in select distinct on (m.user_id, m.template_code) m.user_id, m.template_code, m.body
             from messages m where m.template_code in ('admin_call_invite', 'staff_townhall_invite') and m.user_id is not null
            order by m.user_id, m.template_code, m.created_at desc loop
    continue when r.body is null or r.body not like 'templates/%';
    if r.template_code = 'admin_call_invite' then
      n := n + (select count(app.admin_call_invite_send(i.user_id, i.email, i.name, i.first_name, 'REQUEST', app.admin_call_series(now())))
                  from app.admin_call_invitees() i where i.user_id = r.user_id and app.admin_call_series(now()) is not null);
    else
      n := n + (select count(app.townhall_invite_send(i.user_id, i.email, i.name, i.first_name, 'REQUEST', null, app.townhall_series(now())))
                  from app.townhall_invitees() i where i.user_id = r.user_id and app.townhall_series(now()) is not null);
    end if;
  end loop;
  return n;
end $$;
revoke all on function app.calendar_invites_resend_broken() from public, anon, authenticated;
grant execute on function app.calendar_invites_resend_broken() to service_role;
select app.calendar_invites_resend_broken();
