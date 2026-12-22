-- 7367 (REQ-1268): the To do "out and the renter has not signed" (7366) is raised once for a rental. A person who marked it done got
-- it back within the hour, also where the owner had decided not to ask the renter to sign again. The text now says to read the
-- booking notes first. The open To dos get the new text. The To do closes itself once the renter signs or the car is back.
-- CC-10856: closed for good (Abbas Dec 22: signing was broken at the pickup and the renter has the car, "Don't make him sign it
-- again"). The alert of 7392 (REQ-1275) covers a pickup that is near and not handed over; this one starts 2 days after the
-- handover, so a booking never has both.
create or replace function app.job_unsigned_out(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r record; v_n integer := 0;
begin
  update tasks t set status = 'done', completed_at = p_now,
         completion_note = case when b.status = 'on_rent' then 'The renter signed the agreement' else 'The rental is ' || replace(b.status::text, '_', ' ') end
    from bookings b
   where t.task_type = 'rental_out_unsigned' and t.status in ('open', 'in_progress', 'waiting') and b.id = t.booking_id
     and (b.status <> 'on_rent' or exists (select 1 from rental_agreements a where a.booking_id = b.id and a.status in ('signed', 'completed') and a.renter_signed_at is not null));
  for r in
    select b.id, b.booking_number, b.vehicle_id, b.renter_id, coalesce(b.handed_over_at, b.pickup_at) as out_at
      from bookings b
     where b.status = 'on_rent' and b.booking_type <> 'owner' and b.bill_to = 'renter' and b.insurer_id is null
       and b.insurer_adjuster_id is null and b.insurer_rate_id is null and not coalesce(b.is_placeholder, false) and coalesce(b.handed_over_at, b.pickup_at) < p_now - interval '2 days'
       and not exists (select 1 from rental_agreements a where a.booking_id = b.id and a.status in ('signed', 'completed') and a.renter_signed_at is not null)
       and not exists (select 1 from tasks t where t.dedupe_key = 'rental_out_unsigned:' || b.id)
     order by 5 limit 100
  loop
    perform app.raise_task(p_type => 'rental_out_unsigned',
      p_title => left(format('%s: out since %s and the renter has not signed', r.booking_number, app.fmt_at(r.out_at)), 200),
      p_detail => 'The signing link may have gone out once or twice and been missed. Read the booking notes first. Unless they say not to ask again, call the renter and resend it from the booking. Mark this done and it does not come back.',
      p_booking => r.id, p_vehicle => r.vehicle_id, p_renter => r.renter_id, p_dedupe => 'rental_out_unsigned:' || r.id);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke all on function app.job_unsigned_out(timestamptz) from public, anon, authenticated;
grant execute on function app.job_unsigned_out(timestamptz) to service_role;

update tasks set detail = 'The signing link may have gone out once or twice and been missed. Read the booking notes first. Unless they say not to ask again, call the renter and resend it from the booking. Mark this done and it does not come back.'
 where task_type = 'rental_out_unsigned' and status in ('open', 'in_progress', 'waiting');
update tasks t set status = 'done', completed_at = now(), completion_note = 'Abbas Dec 22: the renter has the car and signing was broken at the pickup. Do not ask for a signature.'
  from bookings b
 where b.id = t.booking_id and b.booking_number = 'CC-10856' and t.task_type = 'rental_out_unsigned' and t.status in ('open', 'in_progress', 'waiting');
