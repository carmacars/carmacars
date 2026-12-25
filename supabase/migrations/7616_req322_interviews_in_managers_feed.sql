-- 7616 (REQ-322): the calendar feed carries the booked interview calls for every person the interview invites go to
-- (app.interview_invitees: Admins and managers), not only for Admins. A manager's link is /staff/interview/<id>, as in the emailed
-- invite (app.staff_calendar_events), since /admin/hiring is closed to them. The event still holds the applicant's first name, the
-- role, the time and the call link only: never a phone, an email or a score.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7616: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.shift_feed_ics(text, timestamptz)'::regprocedure,
  $o$  if v_admin then
    for e in
      select a.id, s.starts_at$o$,
  $n$  -- 7616: the people the interview invites go to
  if exists (select 1 from app.interview_invitees() i where i.user_id = f.user_id) then
    for e in
      select a.id, s.starts_at$n$);
select pg_temp.patch_fn('app.shift_feed_ics(text, timestamptz)'::regprocedure,
  $o$v_base || '/admin/hiring/' || e.id$o$,
  $n$v_base || case when v_admin then '/admin/hiring/' else '/staff/interview/' end || e.id$n$);
