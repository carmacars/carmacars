-- 7260 (REQ-1204): staff were locked out for missing townhalls that did not count.
-- The owner, Dec 18: "we were supposed to implement the rule that if a town hall has less than a certain amount of people,
-- then it doesn't count as a missed town hall. So you need to undo all the staff suspensions due to the missing town hall
-- thing ... make sure the rules are working properly for the missed town hall stuff and suspensions."
-- Causes:
--   1. REQ-559 (5670) recorded a meeting as not held only when 1 to 3 staff attended (v_n > 0). With 0 attended it relied on
--      2863 ("no attendance row at all"), but since 5263 a join writes an attendance row even for someone in the call for
--      under its share, so a meeting with rows and 0 counted attendees was recorded HELD with everyone absent.
--   2. townhall_lockouts (6401) needed only the newest of the three missed meetings to be after an Admin's unlock, so a
--      person unlocked once was locked again after one more miss (the two older misses still counted).
-- Fix: (1) fewer than townhall_min_attendees attended (0 included) = not held. (2) all three missed meetings must be after
-- the last unlock. (3) Once: every past held meeting under the minimum is marked not held (absences cleared, alerts closed),
-- and every account locked for townhalls is unlocked (the staff_access_restored email goes by the existing trigger).
-- (4) Once: the weekly townhall invite is sent again to everyone (Wednesday 6:30 pm Toronto, REQ-323) so every calendar
-- holds the current time. No applied migration is edited: job_townhall_pre6040 (the 5670 body) is patched in place.
-- Tests: 99_r50_in_site_calls (REQ-1204 block).
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7260: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. under the minimum, 0 attendees included, does not count
select pg_temp.patch_fn('app.job_townhall_pre6040(timestamptz)'::regprocedure,
  'if v_n > 0 and v_n < s.townhall_min_attendees and',
  'if v_n < s.townhall_min_attendees and');

-- ================================================================ 2. three misses in a row, all after the last unlock
create or replace function app.townhall_lockouts(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  m1 townhall_meetings; m2 townhall_meetings; m3 townhall_meetings;
  r record;
  n integer := 0;
begin
  select * into m1 from townhall_meetings where not not_held order by meeting_at desc limit 1;
  select * into m2 from townhall_meetings where not not_held and meeting_at < m1.meeting_at order by meeting_at desc limit 1;
  select * into m3 from townhall_meetings where not not_held and meeting_at < m2.meeting_at order by meeting_at desc limit 1;
  if m1.meeting_at is null or m2.meeting_at is null or m3.meeting_at is null then return 0; end if;
  for r in select sp.user_id from staff_profiles sp
            where sp.user_id = any (m1.absent) and sp.user_id = any (m2.absent) and sp.user_id = any (m3.absent)
              and sp.inactive_locked_at is null and app.staff_is_member(sp.user_id)
              and coalesce(sp.inactive_unlocked_at, '-infinity'::timestamptz) < m3.meeting_at loop
    update staff_profiles set inactive_locked_at = p_now, lock_reason = 'townhall' where user_id = r.user_id;
    insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
    values (null, 'staff_locked_townhall', 'staff_profiles', r.user_id::text, jsonb_build_object('meetings', jsonb_build_array(m3.meeting_at, m2.meeting_at, m1.meeting_at)));
    perform app.staff_alert('townhall_absent', 'user', r.user_id, 'locked:' || r.user_id || ':' || to_char(m1.meeting_at, 'YYYYMMDDHH24MI'),
      (select coalesce(nullif(btrim(u.greeting_name), ''), u.full_name, u.email) from users u where u.id = r.user_id) || ' is locked out: three townhalls missed in a row',
      'Unlock them on the staff list once you have spoken to them.', jsonb_build_object('path_admin', '/admin/settings/staff'));
    n := n + 1;
  end loop;
  return n;
end $$;

-- ================================================================ 3. once: past meetings under the minimum, and every townhall lock
do $$
declare
  s program_settings := app.settings();
  m record;
  v_n integer;
begin
  -- as the job does (5670, 5676): only when the team has at least the minimum, and only meetings with attendance rows
  -- (a meeting with none was already recorded not held by 2863)
  if s.townhall_min_attendees > 1
     and (select count(*) from staff_profiles x where x.is_active and not app.staff_is_test(x.user_id)) >= s.townhall_min_attendees then
    for m in select t.meeting_at from townhall_meetings t where not t.not_held
                and exists (select 1 from townhall_attendance a where a.meeting_at = t.meeting_at) order by t.meeting_at loop
      select count(*) into v_n from staff_profiles sp where not app.staff_is_test(sp.user_id) and app.townhall_attended(m.meeting_at, sp.user_id);
      if v_n < s.townhall_min_attendees then
        perform app.townhall_not_held_apply(m.meeting_at, null, format('Fewer than %s attended (%s): does not count (REQ-1204)', s.townhall_min_attendees, v_n));
      end if;
    end loop;
  end if;
end $$;

insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
select null, 'staff_unlocked', 'staff_profiles', sp.user_id::text, jsonb_build_object('reason', 'REQ-1204: townhall locks undone (owner, Dec 18)', 'locked_at', sp.inactive_locked_at)
  from staff_profiles sp where sp.inactive_locked_at is not null and sp.lock_reason = 'townhall';
update staff_profiles set inactive_locked_at = null, inactive_unlocked_at = now(), inactive_warned_at = null, last_seen_at = now()
 where inactive_locked_at is not null and lock_reason = 'townhall';

-- ================================================================ 4. once: the townhall invite again, to everyone, at the current time
do $$
declare
  v_series jsonb := app.townhall_series(now());
  r record;
begin
  if v_series is null then return; end if;
  for r in select * from app.townhall_invitees() loop
    perform app.townhall_invite_send(r.user_id, r.email, r.name, r.first_name, 'REQUEST', null, v_series);
  end loop;
end $$;
