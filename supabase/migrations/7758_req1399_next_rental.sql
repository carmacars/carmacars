-- 7758 (REQ-1399, Abbas Dec 25 2026): every car coming back has its next rental lined up. Once a car's rental ends within 48
-- hours and nothing follows it, the Sales agent gets a To do to line one up (office-agent/briefs/sales.md, "NEXT RENTAL").
-- The agents only list, offer and write as they already may: nothing here accepts an offer, charges or messages anyone.
-- One To do a booking and return time, never raised again once closed; it closes itself when a rental follows or the return
-- moves. No applied migration is edited: app.agent_todo_role is patched from its live definition.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7758: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description, auto_close, auto_close_note) values
  ('next_rental', 'sales', 'Line up the next rental', 'high', 'opening_minutes', 240,
   'REQ-1399: a car comes back within 48 hours and no rental follows. Offer it to an open request or a lead that asked for such a car. Never accept an offer for a renter.', 'person', 'Closes itself when a rental follows or the return moves')
on conflict (task_type) do update set queue = excluded.queue, title = excluded.title, priority = excluded.priority,
  due_kind = excluded.due_kind, due_amount = excluded.due_amount, description = excluded.description,
  auto_close = excluded.auto_close, auto_close_note = excluded.auto_close_note;

-- the Sales agent does them; with Sales off they stay in the sales queue for a person
select pg_temp.patch_fn('app.agent_todo_role(text, text)'::regprocedure,
  $o$case when p_type = 'booking_request' then 'sales'$o$, $n$case when p_type in ('booking_request', 'next_rental') then 'sales'$n$);

-- the cars due back within 48 hours with nothing after them: an offer, request or booking starting within 3 days of the return
-- counts as lined up. A rolling weekly rental goes on by itself and an owner's own use is not ours to fill.
create function app.cars_without_next_rental(p_now timestamptz default now())
returns table (booking_id uuid, vehicle_id uuid, booking_number text, return_at timestamptz)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select b.id, b.vehicle_id, b.booking_number, b.return_at
    from bookings b join vehicles v on v.id = b.vehicle_id
   where b.status in ('confirmed', 'on_rent') and b.return_at > p_now and b.return_at <= p_now + interval '48 hours'
     and b.booking_type <> 'owner' and not coalesce(b.is_placeholder, false)
     and v.retired_at is null and v.bookings_enabled and not v.is_sample and v.status in ('available', 'on_rent')
     and not exists (select 1 from rolling_rentals r where r.booking_id = b.id and r.stopped_at is null and r.end_at is null)
     and not exists (select 1 from bookings n where n.vehicle_id = b.vehicle_id and n.id <> b.id
                       and n.status in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed', 'on_rent')
                       and n.return_at > b.return_at and n.pickup_at < b.return_at + interval '3 days')
$$;

create function app.job_next_rental(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r record; v_n integer := 0; v_key text; v_car text;
begin
  -- close what is done: a rental now follows, or the booking ended earlier, moved or was cancelled
  update tasks t set status = 'done', completed_at = now(), completion_note = 'A rental follows, or the return moved (7758).'
   where t.task_type = 'next_rental' and t.status in ('open', 'in_progress', 'waiting')
     and not exists (select 1 from app.cars_without_next_rental(p_now) c
                      where t.dedupe_key = 'next_rental:' || c.booking_id || ':' || floor(extract(epoch from c.return_at))::bigint);

  for r in select * from app.cars_without_next_rental(p_now) order by return_at limit 40 loop
    v_key := 'next_rental:' || r.booking_id || ':' || floor(extract(epoch from r.return_at))::bigint;
    continue when exists (select 1 from tasks t where t.dedupe_key = v_key);   -- once, also after it was closed
    v_car := coalesce(app.vehicle_name(r.vehicle_id), 'car');
    perform app.raise_task(p_type => 'next_rental',
      p_title => left(format('%s: nothing after %s is back %s', r.booking_number, v_car, app.fmt_at(r.return_at)), 200),
      p_detail => format('Line up the next rental of %s (vehicle_id %s). %s returns %s and nothing follows within 3 days. Read the renter''s messages first: if they asked to keep the car, no offer to anyone else. Then offer it to an open request or a recent lead for such a car (office-agent brief "NEXT RENTAL").',
                         v_car, r.vehicle_id, r.booking_number, app.fmt_at(r.return_at)),
      p_booking => r.booking_id, p_vehicle => r.vehicle_id, p_dedupe => v_key);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

revoke all on function app.cars_without_next_rental(timestamptz), app.job_next_rental(timestamptz) from public, anon, authenticated;
grant execute on function app.cars_without_next_rental(timestamptz), app.job_next_rental(timestamptz) to service_role;

do $$
begin
  if to_regclass('cron.job') is not null then
    perform cron.schedule('carmacars-next-rental', '11 * * * *', $q$select app.job_next_rental()$q$);
  end if;
end $$;
