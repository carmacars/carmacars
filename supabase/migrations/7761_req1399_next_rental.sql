-- 7761 (REQ-1399, the owner Dec 25 2026): every car coming back has its next rental lined up, by the agents, all the time. In order:
--   1. A rental ends within 72 hours: Customer service asks the renter whether they keep the car (To do extend_ask, round 1).
--      The renter writes back, or 6 hours pass (2 hours when the car is due within 12): another round reads the answer, chases
--      once, then tells a person. The agent closes each round with a note; RETURNING or EXTENDING ends the asking.
--   2. Only a car whose renter is RETURNING, with no rental in the 3 days after, gets the Sales To do next_rental.
-- The agents only ask, offer and write as they already may: nothing here messages, accepts or charges anyone by itself. The To
-- dos close themselves when the return moves or a rental follows. No applied migration is edited: app.agent_todo_role is
-- patched from its live definition.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7761: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description, auto_close, auto_close_note) values
  ('extend_ask', 'cs', 'Ask: keeping the car or bringing it back?', 'high', 'opening_minutes', 240,
   'REQ-1399: a car is due back within 72 hours. Ask the renter whether they keep it, read the answer, chase once. Close with a note that starts with RETURNING, EXTENDING, ASKED or CHASED.', 'person', 'Closes itself when the return moves'),
  ('next_rental', 'sales', 'Line up the next rental', 'high', 'opening_minutes', 240,
   'REQ-1399: the renter confirmed the return and no rental follows. Offer the car to an open request or a lead that asked for such a car. Never accept an offer for a renter.', 'person', 'Closes itself when a rental follows or the return moves')
on conflict (task_type) do update set queue = excluded.queue, title = excluded.title, priority = excluded.priority,
  due_kind = excluded.due_kind, due_amount = excluded.due_amount, description = excluded.description,
  auto_close = excluded.auto_close, auto_close_note = excluded.auto_close_note;

-- the Sales agent lines up the next rental; with Sales off it stays in the sales queue for a person
select pg_temp.patch_fn('app.agent_todo_role(text, text)'::regprocedure,
  $o$case when p_type = 'booking_request' then 'sales'$o$, $n$case when p_type in ('booking_request', 'next_rental') then 'sales'$n$);

-- the cars due back within 72 hours. A rolling weekly rental goes on by itself and an owner's own use is not ours to fill.
-- followed: an offer, request or booking of the same car starts within 3 days of the return.
create function app.cars_due_back(p_now timestamptz default now())
returns table (booking_id uuid, vehicle_id uuid, renter_id uuid, booking_number text, return_at timestamptz, key text, followed boolean)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select b.id, b.vehicle_id, b.renter_id, b.booking_number, b.return_at, b.id || ':' || floor(extract(epoch from b.return_at))::bigint,
         exists (select 1 from bookings n where n.vehicle_id = b.vehicle_id and n.id <> b.id
                  and n.status in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed', 'on_rent')
                  and n.return_at > b.return_at and n.pickup_at < b.return_at + interval '3 days')
    from bookings b join vehicles v on v.id = b.vehicle_id
   where b.status in ('confirmed', 'on_rent') and b.return_at > p_now and b.return_at <= p_now + interval '72 hours'
     and b.booking_type <> 'owner' and not coalesce(b.is_placeholder, false)
     and v.retired_at is null and v.bookings_enabled and not v.is_sample and v.status in ('available', 'on_rent')
     and not exists (select 1 from rolling_rentals r where r.booking_id = b.id and r.stopped_at is null and r.end_at is null)
$$;

create function app.job_next_rental(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r record; l tasks; v_n integer := 0; v_round integer; v_car text; v_answer text;
begin
  -- close what no longer applies: the return moved or the booking ended, or a rental now follows
  update tasks t set status = 'done', completed_at = now(), completion_note = 'No longer needed: the return moved or a rental follows (7761).'
   where t.task_type in ('extend_ask', 'next_rental') and t.status in ('open', 'in_progress', 'waiting')
     and not exists (select 1 from app.cars_due_back(p_now) c
                      where t.dedupe_key like t.task_type || ':' || c.key || '%' and (t.task_type = 'extend_ask' or not c.followed));

  -- an agent run that ended without closing its To do would stall the asking: close it so the next round starts (a hand-back stays)
  update tasks t set status = 'done', completion_note = 'The agent run ended without an answer (7761).',
         completed_at = coalesce((select max(e.finished_at) from agent_escalations e where e.source = 'todo' and e.source_ref = t.id::text), p_now)
   where t.task_type = 'extend_ask' and t.status = 'open' and t.assigned_to is null
     and exists (select 1 from agent_escalations e where e.source = 'todo' and e.source_ref = t.id::text
                  and e.status in ('done', 'failed') and e.finished_at < p_now - interval '6 hours');

  for r in select * from app.cars_due_back(p_now) order by return_at limit 60 loop
    v_car := coalesce(app.vehicle_name(r.vehicle_id), 'car');
    select upper(substring(btrim(t.completion_note) from '^[A-Za-z]+')) into v_answer from tasks t
     where t.dedupe_key like 'extend_ask:' || r.key || ':%' and t.status = 'done'
       and btrim(t.completion_note) ~* '^(returning|extending)'
       -- an extension counts once it is paid (the return then moves): unpaid for 12 hours, ask again
       and (btrim(t.completion_note) ~* '^returning' or t.completed_at > p_now - interval '12 hours') order by t.completed_at desc limit 1;

    if v_answer = 'RETURNING' and not r.followed
       -- once a day while nothing follows: an offer that expires brings it back
       and not exists (select 1 from tasks t where t.dedupe_key = 'next_rental:' || r.key
                        and (t.status <> 'done' or (t.completion_note not like 'No longer needed%' and t.completed_at > p_now - interval '24 hours'))) then
      perform app.raise_task(p_type => 'next_rental',
        p_title => left(format('%s: %s is back %s and nothing follows', r.booking_number, v_car, app.fmt_at(r.return_at)), 200),
        p_detail => format('The renter confirmed the return of %s (vehicle_id %s) on %s, booking %s, and no rental follows within 3 days. Offer it to an open request or a recent lead for such a car (office-agent brief "NEXT RENTAL").',
                           v_car, r.vehicle_id, app.fmt_at(r.return_at), r.booking_number),
        p_booking => r.booking_id, p_vehicle => r.vehicle_id, p_dedupe => 'next_rental:' || r.key);
      v_n := v_n + 1;
    end if;
    continue when v_answer is not null;

    select * into l from tasks t where t.dedupe_key like 'extend_ask:' || r.key || ':%' order by t.created_at desc, t.dedupe_key desc limit 1;
    v_round := case when l.id is null then 1 else split_part(l.dedupe_key, ':', 4)::integer + 1 end;
    -- the next round: the last one is closed, and the renter wrote since or has had time to. Four rounds at most.
    continue when l.id is not null and (l.status <> 'done' or v_round > 4
      or not (l.completed_at < p_now - case when r.return_at < p_now + interval '12 hours' then interval '2 hours' else interval '6 hours' end
              or exists (select 1 from app.msg_items('r:' || r.renter_id, 30) i where i.dir = 'in' and i.at > l.completed_at)));
    perform app.raise_task(p_type => 'extend_ask',
      p_title => left(format('%s: keeping the %s after %s?', r.booking_number, v_car, app.fmt_at(r.return_at)), 200),
      p_detail => format('Round %s of 4. %s (vehicle_id %s) is due back %s on booking %s. Read the renter''s messages and follow the office-agent brief "EXTEND OR RETURNING". Close this To do with a note that starts with RETURNING, EXTENDING, ASKED or CHASED.',
                         v_round, v_car, r.vehicle_id, app.fmt_at(r.return_at), r.booking_number),
      p_booking => r.booking_id, p_vehicle => r.vehicle_id, p_renter => r.renter_id, p_dedupe => 'extend_ask:' || r.key || ':' || v_round);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

revoke all on function app.cars_due_back(timestamptz), app.job_next_rental(timestamptz) from public, anon, authenticated;
grant execute on function app.cars_due_back(timestamptz), app.job_next_rental(timestamptz) to service_role;

do $$
begin
  if to_regclass('cron.job') is not null then
    perform cron.schedule('carmacars-next-rental', '*/15 * * * *', $q$select app.job_next_rental()$q$);
  end if;
end $$;
