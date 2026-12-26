-- 7779 (REQ-1405, staff bug report BR-506, Dec 25 2026): a car came back and the Check-in page did not list its check-out,
-- because nobody had recorded the pickup: the booking was still "confirmed", and only "on rent" bookings were listed.
-- The check-out is listed too once the pickup time has passed and the return is due today or late, marked "unrecorded":
-- the page then records the pickup at the booked time (4730's one tap, with its own checks) before the check-out opens.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7779: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.field_check_list(uuid)'::regprocedure,
  $q$b.checked_in_at is null and b.status::text = 'on_rent'))$q$,
  $q$b.checked_in_at is null and (b.status::text = 'on_rent'
             or (b.status::text = 'confirmed' and b.handed_over_at is null and b.pickup_at < now() and app.local_date(j.scheduled_at) <= app.today()))))$q$);
select pg_temp.patch_fn('app.field_check_list(uuid)'::regprocedure,
  $q$'booking_number', b.booking_number,$q$,
  $q$'booking_number', b.booking_number,
           'unrecorded', j.kind in ('return_check_in', 'pickup_from_renter') and b.handed_over_at is null,$q$);
