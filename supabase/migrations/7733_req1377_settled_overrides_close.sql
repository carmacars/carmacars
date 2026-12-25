-- 7733 (REQ-1377): an "approve the override" To do closes by itself once there is nothing left to approve. Staff ask an Admin to
-- record a pickup or a return past its checks (0770); when it was recorded another way, or the booking was cancelled, the request
-- and its To do stayed on the Admin list for good (two of them for returned bookings on Dec 25). Nothing is approved here: the
-- request is cancelled, so it can no longer be used. A request being applied (status applying) is left alone.
create function app.override_settled() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  c_note constant text := 'Nothing left to approve: it was recorded another way, or the booking is over';
begin
  with gone as (
    update booking_overrides o set status = 'cancelled', decided_at = now(), decision_note = c_note
     where o.booking_id = new.id and o.status = 'requested'
       and (new.status::text in ('returned', 'closed', 'cancelled', 'no_show', 'expired', 'declined')
            or (o.action = 'pickup' and new.handed_over_at is not null))
    returning o.id)
  update tasks t set status = 'done', completed_at = now(), completion_note = c_note
    from gone where t.task_type = 'override_approve' and t.related_table = 'booking_overrides' and t.related_id = gone.id
     and t.status in ('open', 'in_progress', 'waiting');
  return null;
end $$;
revoke all on function app.override_settled() from public, anon, authenticated;
grant execute on function app.override_settled() to service_role;
create trigger bookings_override_settled after update of status, handed_over_at on bookings
  for each row when (old.status is distinct from new.status or old.handed_over_at is distinct from new.handed_over_at)
  execute function app.override_settled();

-- the requests already left behind; their To dos close with them
with gone as (
  update booking_overrides o set status = 'cancelled', decided_at = now(), decision_note = 'Nothing left to approve: the booking is over'
    from bookings b
   where b.id = o.booking_id and o.status = 'requested'
     and (b.status::text in ('returned', 'closed', 'cancelled', 'no_show', 'expired', 'declined') or (o.action = 'pickup' and b.handed_over_at is not null))
  returning o.id)
update tasks t set status = 'done', completed_at = now(), completion_note = 'Nothing left to approve: the booking is over'
  from gone where t.task_type = 'override_approve' and t.related_table = 'booking_overrides' and t.related_id = gone.id
   and t.status in ('open', 'in_progress', 'waiting');
