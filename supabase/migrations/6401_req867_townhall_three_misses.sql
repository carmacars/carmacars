-- 6401 (REQ-867): three townhalls missed in a row lock a staff account, not two.
-- The owner, Dec 7: "make the town hall booting thing a bit more flexible. Maybe make it so 3 missed town halls in a row boots
-- you instead of 2."
-- app.townhall_lockouts (2863) looked at the last two held meetings; it now looks at the last three. A meeting that was not held
-- never counts (unchanged). Someone locked earlier under the two-miss rule stays locked until an Admin presses Unlock.
set local check_function_bodies = off;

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
              and coalesce(sp.inactive_unlocked_at, '-infinity'::timestamptz) < m1.meeting_at loop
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
