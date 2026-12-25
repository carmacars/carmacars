-- 7310 (REQ-1108, owner Dec 12 17:23Z): "a bunch of bookings that weren't checked out ... so that it marks the bookings as complete,
-- and payment can be issued to owners." Built as 6705 on Dec 12, then taken out with the whole c642qt merge when train4z11 was
-- reverted (b29a8f7e8, Dec 14) and never put back: the live site has no auto check-out (missed-requests sweep, Dec 19).
-- Same rule as 6705, on today's functions:
--   an hourly job inside the To do sweep (app.job_todo_sweep): a rental still on rent 24 hours after its return time
--   - when a later rental of the same car has been picked up: its return is recorded by itself (app.handover_record_now, silent),
--     at the return time or that pickup, whichever is earlier, with the note "auto-completed: next rental on this car started";
--   - otherwise one Admin To do "Check out CC-x", which closes once the booking is no longer on rent.
-- Never for an owner booking, an insurer rental, a booking off the calendar, a placeholder, or one with an open claim.
-- The To do type gets its auto-close rule when the REQ-1091 guard (7308) is in the database, whichever runs first.
-- SCHEMA_MARKER 7310.
set local check_function_bodies = off;

do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'task_rules' and column_name = 'auto_close') then
    execute $i$insert into task_rules (task_type, queue, title, priority, due_kind, description, auto_close, auto_close_note)
      values ('checkout_needed', 'admin', 'Check out the booking: it never was', 'high', 'none',
              'REQ-1108: a rental still on rent a day after its return time; closes when the booking is returned', 'expires', null)
      on conflict (task_type) do nothing$i$;
  else
    insert into task_rules (task_type, queue, title, priority, due_kind, description)
    values ('checkout_needed', 'admin', 'Check out the booking: it never was', 'high', 'none',
            'REQ-1108: a rental still on rent a day after its return time; closes when the booking is returned')
    on conflict (task_type) do nothing;
  end if;
end $$;

create function app.job_auto_checkout(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r record;
  v_admin uuid;
  v_next timestamptz;
  v_at timestamptz;
  n integer := 0;
begin
  select u.id into v_admin from users u where app.user_is_admin(u.id) and u.status = 'active' order by u.created_at limit 1;
  if v_admin is null then return 0; end if;
  for r in
    select b.id, b.booking_number, b.vehicle_id, b.renter_id, b.return_at, b.pickup_at, b.handed_over_at
      from bookings b
     where b.status = 'on_rent' and b.booking_type <> 'owner' and b.return_at < p_now - interval '24 hours'
       and b.insurer_adjuster_id is null and b.insurer_rate_id is null and coalesce(b.blocks_calendar, true)
       and not coalesce(b.is_placeholder, false)
       and not exists (select 1 from incidents i join claims c on c.incident_id = i.id
                        where i.booking_id = b.id and c.status not in ('closed', 'withdrawn', 'distributed'))
     -- rentals already holding an open Check out To do go last, so 50 old ones never keep a newer one from its silent return
     order by exists (select 1 from tasks t where t.booking_id = b.id and t.task_type = 'checkout_needed'
                        and t.status in ('open', 'in_progress', 'waiting')), b.return_at
     limit 50
  loop
    select min(coalesce(x.handed_over_at, x.pickup_at)) into v_next
      from bookings x
     where x.vehicle_id = r.vehicle_id and x.id <> r.id and x.status in ('on_rent', 'returned', 'closed')
       and coalesce(x.handed_over_at, x.pickup_at) > coalesce(r.handed_over_at, r.pickup_at) and coalesce(x.handed_over_at, x.pickup_at) <= p_now;
    if v_next is not null then
      v_at := greatest(least(r.return_at, v_next), coalesce(r.handed_over_at, r.pickup_at));
      begin
        perform set_config('app.silent', 'on', true);
        perform app.handover_record_now(v_admin, jsonb_build_object('booking', r.id::text, 'kind', 'return', 'at', v_at,
                  'reason', 'auto-completed: next rental on this car started'));
        perform set_config('app.silent', 'off', true);
        n := n + 1;
        continue;
      exception when others then
        perform set_config('app.silent', 'off', true);
        raise warning 'auto check-out of % failed: %', r.booking_number, sqlerrm;
      end;
    end if;
    perform app.raise_task(p_type => 'checkout_needed', p_title => format('Check out %s', r.booking_number),
        p_detail => format('The return was due %s (Toronto) and the car was never checked in. Record the return so the booking completes and the owner can be paid.',
                           to_char(r.return_at at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI')),
        p_booking => r.id, p_vehicle => r.vehicle_id, p_renter => r.renter_id, p_due_at => p_now, p_dedupe => 'checkout_needed:' || r.id);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function app.job_auto_checkout(timestamptz) from public, anon, authenticated;
grant execute on function app.job_auto_checkout(timestamptz) to service_role;

-- the hourly sweep calls it; a Check out To do closes once its booking is no longer on rent
alter function app.job_todo_sweep(timestamptz) rename to job_todo_sweep_pre7310;
create function app.job_todo_sweep(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb := app.job_todo_sweep_pre7310(p_now); n integer := 0;
begin
  begin n := app.job_auto_checkout(p_now);
  exception when others then raise warning 'auto check-out job failed: %', sqlerrm; end;
  update tasks t set status = 'cancelled', completed_at = p_now, completion_note = 'The booking is no longer on rent'
   where t.task_type = 'checkout_needed' and t.status in ('open', 'in_progress', 'waiting')
     and exists (select 1 from bookings b where b.id = t.booking_id and b.status <> 'on_rent');
  return coalesce(v, '{}'::jsonb) || jsonb_build_object('auto_checkout', n);
end $$;
revoke all on function app.job_todo_sweep_pre7310(timestamptz) from public, anon, authenticated;
grant execute on function app.job_todo_sweep_pre7310(timestamptz) to service_role;
revoke all on function app.job_todo_sweep(timestamptz) from public, anon, authenticated;
grant execute on function app.job_todo_sweep(timestamptz) to service_role;
