-- 6402 (REQ-878): the townhall on an Admin's calendar shows the right time.
-- The owner, Dec 9: "Why does my calendar still say the wrong time for the townhall".
-- Found Dec 11: the schedule is right (Wednesday 6:30 pm Toronto, Program settings townhall_time 18:30 since 5072, the feed, the
-- invite and townhall_status agree). Copies made before the move to the evening still sit on calendars, and an invite is sent
-- again only when its signature changes. Each Admin's last townhall series invite is marked stale once, so the next sweep sends the
-- series again with a higher SEQUENCE and the calendar app replaces the old event. Staff other than Admins are left alone (no
-- extra email to the team).
update calendar_invites x set sig = 'stale-6402'
 where x.kind = 'townhall' and x.recurrence_id is null and x.method = 'REQUEST'
   and app.user_is_admin(x.user_id)
   and x.id in (select distinct on (y.user_id) y.id from calendar_invites y where y.kind = 'townhall' and y.recurrence_id is null order by y.user_id, y.created_at desc, y.seq desc);
