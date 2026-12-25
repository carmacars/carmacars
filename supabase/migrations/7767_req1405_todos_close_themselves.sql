-- 7767 (REQ-1405, the owner Dec 25 2026): To dos that a person had to close by hand although nothing was left to do.
-- The hourly sweep closes each with its reason. Never one about money, a claim or a car that is not back.
--   1. "Schedule the detail": the car went out again after that return.
--   2. "A renter is waiting at pickup": the renter has the car, or the booking is over.
--   3. "Safety certificate window": the renewal To do for the same car says the same. It is not raised beside that one either.
--   4. "Extension requested": the request was confirmed, declined or lapsed.
--   5. "Pickup recorded late": the rental is over, nothing is owed, and the licence check has its own To do.
--   6. "Suggest a similar real car": the dates they wanted are over, or they have booked since.
--   7. "Unfinished request": they sent a request after all.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7767: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

create function app.dh_resolved_tasks_7767() returns table(task_id uuid, why text)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select t.id, 'The car went out again after this return'
    from tasks t join bookings b on b.id = t.booking_id
   where t.status in ('open', 'in_progress', 'waiting') and t.task_type = 'schedule_detail'
     and exists (select 1 from bookings n where n.vehicle_id = t.vehicle_id and n.id <> b.id and n.status::text in ('on_rent', 'returned', 'closed')
                   and n.handed_over_at > coalesce(b.checked_in_at, t.created_at))
  union all
  select t.id, case when b.handed_over_at is not null then 'The renter has the car' else 'The booking is over (' || replace(b.status::text, '_', ' ') || ')' end
    from tasks t join bookings b on b.id = t.booking_id
   where t.status in ('open', 'in_progress', 'waiting') and t.task_type = 'renter_waiting_pickup'
     and (b.handed_over_at is not null or b.status::text in ('returned', 'closed', 'cancelled', 'expired', 'declined', 'no_show'))
  union all
  select t.id, 'The certificate renewal To do of this car covers it'
    from tasks t
   where t.status in ('open', 'in_progress', 'waiting') and t.task_type = 'safety_certificate_window'
     and exists (select 1 from tasks s where s.task_type = 'ssc_renewal' and s.vehicle_id = t.vehicle_id and s.status in ('open', 'in_progress', 'waiting'))
  union all
  select t.id, 'The extension request is ' || e.status
    from tasks t join booking_extensions e on e.id = t.related_id
   where t.status in ('open', 'in_progress', 'waiting') and t.task_type = 'review_extension' and t.related_table = 'booking_extensions'
     and e.status in ('confirmed', 'declined', 'lapsed')
  union all
  select t.id, 'The rental is over and nothing is owed'
    from tasks t join bookings b on b.id = t.booking_id
   where t.status in ('open', 'in_progress', 'waiting') and t.task_type = 'pickup_not_recorded' and b.status::text in ('returned', 'closed')
     and app.booking_owed_cents(b.id) = 0
     -- the licence is the only thing that may be left, and only while its own To do is open; a deposit or a signature stays
     and not exists (select 1 from unnest(app.pickup_outstanding(b.id)) x
                      where x not like '%licence and selfie%'
                         or not exists (select 1 from tasks d where d.booking_id = b.id and d.task_type = 'docs_review_after_return'
                                           and d.status in ('open', 'in_progress', 'waiting')))
  union all
  select t.id, case when x.over then 'The dates they wanted are over' else 'They booked' end
    from tasks t join leads l on l.id = t.related_id
    cross join lateral (select case when l.payload ->> 'return_at' ~ '^\d{4}-\d\d-\d\d' then (l.payload ->> 'return_at')::timestamptz < now() else false end as over) x
   where t.status in ('open', 'in_progress', 'waiting') and t.task_type = 'sample_car_enquiry' and t.related_table = 'leads'
     and (x.over
          or exists (select 1 from renters r join bookings b on b.renter_id = r.id
                      where lower(r.email) = lower(l.email) and b.created_at > l.created_at and b.status::text in ('confirmed', 'on_rent', 'returned', 'closed')))
  union all
  select t.id, 'They sent a request'
    from tasks t join contact_captures c on c.id = t.related_id
   where t.status in ('open', 'in_progress', 'waiting') and t.task_type = 'capture_follow_up' and t.related_table = 'contact_captures'
     and c.form = 'booking_request'
     and exists (select 1 from renters r join bookings b on b.renter_id = r.id
                  where (r.id = c.renter_id or lower(r.email) = c.email) and b.created_at >= c.first_at)
$$;
revoke all on function app.dh_resolved_tasks_7767() from public, anon, authenticated;
grant execute on function app.dh_resolved_tasks_7767() to service_role;

select pg_temp.patch_fn('app.dh_resolved_tasks()'::regprocedure,
$o$  select * from app.dh_resolved_tasks_pre7654()
$o$,
$n$  select * from app.dh_resolved_tasks_pre7654()
  union all
  select * from app.dh_resolved_tasks_7767()
$n$);

-- the daily check would raise the closed one again the next morning
select pg_temp.patch_fn('app.job_expiry_watch_pre0237(timestamptz)'::regprocedure,
$o$                and o.safety_certificate_expires_on <= v_day + v_set.turo_expiry_notice_days
$o$,
$n$                and o.safety_certificate_expires_on <= v_day + v_set.turo_expiry_notice_days
                and not exists (select 1 from tasks s where s.task_type = 'ssc_renewal' and s.vehicle_id = o.vehicle_id and s.status in ('open', 'in_progress', 'waiting'))
$n$);
