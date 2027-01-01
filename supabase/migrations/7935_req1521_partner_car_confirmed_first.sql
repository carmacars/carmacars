-- 7935 (REQ-1521, the owner, Jan 1 2027): "Yes, check with the partner first", his answer to "Should someone check a partner car is free
-- before an agent offers it?". Our calendar does not show a partner's other rentals: on Dec 31 a renter drove in for a car that was gone.
--   1. An agent's offer on a partner's car needs an Admin's answer that it is free, for that car and those dates. The table of offers refuses
--      it without one, whatever tool or job sends it.
--   2. A request for such a car opens one To do for the Admins, one a car and dates, with "It's free" and "It's taken".
--   3. The answer wakes the Sales agent: it sends the offer, or offers one of our own cars.
-- A person's own offer needs no answer, and counts as one: that person checked. Nobody writes to the partner. No booking is changed here.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7935: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

create table public.partner_car_checks (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles(id) on delete cascade,
  pickup_at timestamptz not null,
  return_at timestamptz not null,
  renter_note text,               -- who asked, when there is no request yet (an agent's create_offer); more than one: split by "; "
  booking_ids uuid[] not null default '{}',   -- the bookings an agent was stopped on: each gets the answer, also when it has other dates or another car now
  asked_at timestamptz not null default now(),
  free boolean,                   -- null: nobody answered yet
  answered_by uuid references public.users(id) on delete set null,
  answered_at timestamptz,
  constraint partner_car_checks_dates check (return_at > pickup_at),
  constraint partner_car_checks_answered check ((free is null) = (answered_at is null))
);
comment on table public.partner_car_checks is '7935 (REQ-1521): is a partner''s car free for these dates? Asked by the site, answered by an Admin who asked the partner. An agent''s offer needs a yes.';
create unique index partner_car_checks_open on public.partner_car_checks (vehicle_id, pickup_at, return_at) where free is null;
create index partner_car_checks_vehicle on public.partner_car_checks (vehicle_id, answered_at desc);
create index partner_car_checks_answered_by on public.partner_car_checks (answered_by);
alter table public.partner_car_checks enable row level security;
create policy admin_all on public.partner_car_checks to authenticated using (app.is_admin()) with check (app.is_admin());
create trigger audit_partner_car_checks after insert or update or delete on public.partner_car_checks for each row execute function app.audit_row();

create function app.is_partner_car(p_vehicle uuid) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select exists (select 1 from vehicles v where v.id = p_vehicle and v.supply_type = 'partner' and not coalesce(v.is_sample, false))
$$;

-- no: the last answer that touches these dates says taken. Yes: an answer that covers them says free, or a person already sent this booking's
-- offer for this car and these dates
create function app.partner_car_confirmed(p_booking uuid, p_vehicle uuid, p_pickup timestamptz, p_return timestamptz) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select coalesce((select c.free from partner_car_checks c
                    where c.vehicle_id = p_vehicle and c.free is not null and c.pickup_at < p_return and c.return_at > p_pickup
                    order by c.answered_at desc limit 1), true)
     and (exists (select 1 from partner_car_checks c where c.vehicle_id = p_vehicle and c.free and c.pickup_at <= p_pickup and c.return_at >= p_return)
          or exists (select 1 from booking_offers o where o.booking_id = p_booking and o.vehicle_id = p_vehicle and o.pickup_at <= p_pickup and o.return_at >= p_return
                       and o.sent_by is not null and not app.is_agent_user(o.sent_by)))
$$;

-- the partner said taken for these dates, and nobody heard otherwise since: nothing to ask, another car is the answer
create function app.partner_car_taken(p_vehicle uuid, p_pickup timestamptz, p_return timestamptz) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select coalesce((select not c.free and c.pickup_at >= p_pickup and c.return_at <= p_return from partner_car_checks c
                    where c.vehicle_id = p_vehicle and c.free is not null and c.pickup_at < p_return and c.return_at > p_pickup
                    order by c.answered_at desc limit 1), false)
$$;

-- 1. the table refuses it
create function app.offer_partner_confirmed() returns trigger
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  if app.is_partner_car(new.vehicle_id) and app.is_agent_user(new.sent_by)
     and not app.agent_item_by_admin(new.sent_by)   -- a rental that an Admin told the Sales agent to enter (add_rental); the connector stops every other tool first
     and not app.partner_car_confirmed(new.booking_id, new.vehicle_id, new.pickup_at, new.return_at) then
    raise exception 'REQ-1521: nobody has confirmed yet that this car is free for these dates, so no offer goes out on it. An Admin has the To do' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger booking_offers_partner_confirmed before insert on public.booking_offers
  for each row when (new.sent_by is not null) execute function app.offer_partner_confirmed();

-- a booking moved to such a car or to other dates is the same promise, with no offer written. The car a renter drives now stays with them (REQ-1518)
create function app.booking_partner_confirmed() returns trigger
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  if app.is_agent_user(app.uid()) and new.status in ('offered', 'pending_payment', 'confirmed', 'on_rent') and app.is_partner_car(new.vehicle_id)
     and not (new.vehicle_id = old.vehicle_id and (old.status = 'on_rent' or (new.pickup_at >= old.pickup_at and new.return_at <= old.return_at)))
     and not app.agent_item_by_admin(app.uid())
     and not app.partner_car_confirmed(new.id, new.vehicle_id, new.pickup_at, new.return_at) then
    raise exception 'REQ-1521: nobody has confirmed yet that this car is free for these dates, so the booking does not move to it. An Admin has the To do' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger bookings_partner_confirmed before update of vehicle_id, pickup_at, return_at on public.bookings for each row
  when (new.vehicle_id is distinct from old.vehicle_id or new.pickup_at is distinct from old.pickup_at or new.return_at is distinct from old.return_at)
  execute function app.booking_partner_confirmed();
-- an offer that went out before the answer is not booked by an agent either
select pg_temp.patch_fn('app.offer_book_now(uuid,uuid,text)'::regprocedure, $o$  update booking_overrides set status = 'cancelled', decision_note = 'Replaced by a new request'$o$,
  $n$  if app.is_agent_user(p_by) and app.is_partner_car(b.vehicle_id) and not app.partner_car_confirmed(b.id, b.vehicle_id, b.pickup_at, b.return_at) then   -- 7935
    raise exception 'REQ-1521: nobody has confirmed yet that this car is free for these dates, so it is not booked. An Admin has the To do' using errcode = '23514';
  end if;
  update booking_overrides set status = 'cancelled', decision_note = 'Replaced by a new request'$n$);

-- a car that an Admin confirmed is with us, as far as an agent's offer goes: 7889 refused a partner's car inside 7 days whatever anybody knew
select pg_temp.patch_fn('app.send_offer(uuid,uuid,text,timestamptz)'::regprocedure, $o$and not app.car_with_us(b.vehicle_id, b.pickup_at) then$o$,
  $n$and not app.car_with_us(b.vehicle_id, b.pickup_at)
     and not (app.is_partner_car(b.vehicle_id) and app.partner_car_confirmed(b.id, b.vehicle_id, b.pickup_at, b.return_at)) then   -- 7935$n$);
-- the cars an agent may offer instead: a partner's only when it is confirmed
select pg_temp.patch_fn('app.other_cars_words(uuid)'::regprocedure, $o$and app.car_type_keeps(b, c.vehicle_id)$o$,
  $n$and app.car_type_keeps(b, c.vehicle_id)
             and (v.supply_type is distinct from 'partner' or app.partner_car_confirmed(b.id, c.vehicle_id, b.pickup_at, b.return_at))   -- 7935$n$);
-- an accepted offer that was not paid: "the car is still free" is said of a partner's car only when somebody confirmed it
select pg_temp.patch_fn('app.expire_unpaid(timestamptz,boolean)'::regprocedure, $o$and coalesce(app.vehicle_bookable(r.vehicle_id), false);$o$,
  $n$and coalesce(app.vehicle_bookable(r.vehicle_id), false)
              and (not app.is_partner_car(r.vehicle_id) or app.partner_car_confirmed(r.id, r.vehicle_id, r.pickup_at, r.return_at));   -- 7935$n$);

-- 2. the question and its To do
insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description, auto_close, auto_close_note, admin_only) values
  ('partner_car_check', 'admin', 'Is a partner''s car free?', 'high', 'none', null,
   'REQ-1521: a renter wants a partner''s car. Ask the partner if it is free for these dates, then press It''s free or It''s taken. The Sales agent does the rest.', 'person',
   'Closes with the answer, or when nobody wants the car for those dates any more', 'Only an Admin speaks with the partner about a car.');
insert into staff_alert_rules (rule, label, grp, who, tier, topic, enabled, wired, hint, sort, pref_type, over_when) values
  ('partner_car_check', 'A partner''s car to confirm', 'Requests', '{admin}', 'normal', 'requests', true, true,
   '7935 (REQ-1521): a renter wants a partner''s car. Ask the partner if it is free, then answer on To do.', 136, 'staff_system', 'task');

create function app.partner_car_ask(p_vehicle uuid, p_pickup timestamptz, p_return timestamptz, p_booking uuid, p_note text default null, p_held uuid default null) returns uuid
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare v_id uuid; v_new boolean; v_note text := left(nullif(btrim(p_note), ''), 200); v_task uuid; v_days text; b bookings;
begin
  if not app.is_partner_car(p_vehicle) or p_pickup is null or p_return is null or p_return <= p_pickup or p_pickup <= now()
     or app.partner_car_taken(p_vehicle, p_pickup, p_return) or app.partner_car_confirmed(p_booking, p_vehicle, p_pickup, p_return) then return null; end if;
  insert into partner_car_checks as c (vehicle_id, pickup_at, return_at, renter_note, booking_ids) values (p_vehicle, p_pickup, p_return, v_note, array_remove(array[p_held], null))
  on conflict (vehicle_id, pickup_at, return_at) where free is null do update   -- already asked: one more waits for the same answer
    set renter_note = case when v_note is null or v_note = any(string_to_array(c.renter_note, '; ')) then c.renter_note else concat_ws('; ', c.renter_note, v_note) end,
        booking_ids = case when p_held is null or p_held = any(c.booking_ids) then c.booking_ids else c.booking_ids || p_held end
  returning id, xmax = 0 into v_id, v_new;
  if not v_new then return null; end if;
  select * into b from bookings where id = p_booking;
  v_days := to_char(p_pickup at time zone 'America/Toronto', 'Dy Mon FMDD FMHH12:MI a.m.') || ' to ' || to_char(p_return at time zone 'America/Toronto', 'Dy Mon FMDD FMHH12:MI a.m.');
  v_task := app.raise_task(p_type => 'partner_car_check', p_queue => 'admin',
    p_title => left(format('Is the %s free, %s?', app.vehicle_name(p_vehicle), v_days), 200),
    p_detail => format('Ask %s if this car is free for these dates, then press It''s free or It''s taken. %sThe Sales agent sends the offer, or offers one of our own cars.',
      coalesce((select pr.business_name from vehicles v join partners pr on pr.id = v.partner_id where v.id = p_vehicle), 'the partner'),
      coalesce('The renter waits on ' || b.booking_number || '. ', '')),
    p_booking => p_booking, p_vehicle => p_vehicle, p_related_table => 'partner_car_checks', p_related_id => v_id,
    p_dedupe => 'partner_car_check:' || v_id);
  begin
    perform app.staff_alert('partner_car_check', 'task', v_task, v_id::text, left(format('Is the %s free?', app.vehicle_name(p_vehicle)), 140), v_days,
      jsonb_build_object('path_admin', '/admin'));
  exception when others then raise warning 'partner car alert: %', sqlerrm;
  end;
  return v_id;
end $$;

-- who waits on a car and dates: who has them, and who an agent was stopped on
create function app.partner_car_waiting(p_check uuid) returns setof bookings
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select b.* from partner_car_checks c join bookings b on (b.vehicle_id = c.vehicle_id and b.pickup_at = c.pickup_at and b.return_at = c.return_at) or b.id = any(c.booking_ids)
   where c.id = p_check and b.status in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed', 'on_rent') order by b.created_at
$$;

-- the To do closes with the answer, or here, when none is needed any more
create function app.partner_car_drop(p_check uuid, p_why text) returns void
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  update tasks set status = 'cancelled', completed_at = now(), completion_note = p_why
   where related_table = 'partner_car_checks' and related_id = p_check and task_type = 'partner_car_check' and status in ('open', 'in_progress', 'waiting');
  delete from partner_car_checks where id = p_check and free is null;
end $$;

create function app.booking_partner_car() returns trigger
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare x record;
begin
  if tg_op = 'UPDATE' then   -- the question about the car or the dates they left, or a request that is over
    for x in select c.id from partner_car_checks c
              where c.free is null and c.renter_note is null   -- with a name: somebody with no request waits too
                and ((c.vehicle_id = old.vehicle_id and c.pickup_at = old.pickup_at and c.return_at = old.return_at) or new.id = any(c.booking_ids))
                and not exists (select 1 from app.partner_car_waiting(c.id) w where not app.partner_car_confirmed(w.id, c.vehicle_id, c.pickup_at, c.return_at)) loop
      perform app.partner_car_drop(x.id, 'No answer is needed any more: the offer is out, or nobody waits for this car on these dates');
    end loop;
  end if;
  if new.status = 'requested' and new.booking_type <> 'owner' and not coalesce(new.is_placeholder, false) and not app.booking_is_test(new.id) then
    perform app.partner_car_ask(new.vehicle_id, new.pickup_at, new.return_at, new.id);
  end if;
  return null;
end $$;
create trigger bookings_partner_car after insert or update of status, vehicle_id, pickup_at, return_at on public.bookings
  for each row execute function app.booking_partner_car();

-- 3. the answer: an Admin's, never an agent's
create function app.partner_car_answer(p_user uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare c partner_car_checks; w bookings; v_free boolean := (p ->> 'free')::boolean; v_car text; v_what text; v_days text; v_same boolean; n integer := 0; v_told integer := 0;
begin
  if not coalesce(app.user_is_admin(p_user), false) or app.is_agent_user(p_user) then
    raise exception 'Only an Admin who asked the partner answers this' using errcode = '42501';
  end if;
  if v_free is null then raise exception 'Say whether the car is free or taken' using errcode = '22023'; end if;
  select * into c from partner_car_checks where id = (p ->> 'id')::uuid for update;
  if c.id is null then raise exception 'Nobody waits for this car on these dates any more' using errcode = 'P0002'; end if;
  if c.free is not null then raise exception 'This is already answered: the car is %', case when c.free then 'free' else 'taken' end using errcode = '23514'; end if;
  update partner_car_checks set free = v_free, answered_by = p_user, answered_at = clock_timestamp() where id = c.id;
  perform set_config('app.partner_car_close', 'on', true);
  update tasks set status = 'done', completed_at = now(), completed_by = p_user, completion_note = case when v_free then 'It''s free' else 'It''s taken' end, wake_at = null
   where related_table = 'partner_car_checks' and related_id = c.id and task_type = 'partner_car_check' and status in ('open', 'in_progress', 'waiting');
  perform set_config('app.partner_car_close', '', true);
  v_car := app.vehicle_name(c.vehicle_id);
  v_days := to_char(c.pickup_at at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI') || ' to ' || to_char(c.return_at at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI') || ' Toronto';
  for w in select * from app.partner_car_waiting(c.id) loop
    n := n + 1;
    v_same := w.vehicle_id = c.vehicle_id and w.pickup_at = c.pickup_at and w.return_at = c.return_at;
    perform app.log_booking_event(w.id, 'adjusted', null, null, null, format('An Admin %s that the %s is %s for %s', case when v_free then 'confirmed' else 'was told' end, v_car, case when v_free then 'free' else 'taken' end, v_days), p_user, 'system');
    -- an offer that is out needs nothing from a yes, and a paid booking is a person's, unless an agent was stopped on it and waits
    continue when w.id <> all (c.booking_ids) and (w.status in ('confirmed', 'on_rent') or v_free and w.status <> 'requested');
    v_what := case
      when not v_same and v_free then format('The %s is confirmed free for %s, which %s asked for. Read the conversation, then make that change on %s itself (vehicle_id %s and those dates): send_offer or revise_offer before it is paid, change_booking after. Never open a second booking for it.',
                  v_car, v_days, w.booking_number, w.booking_number, c.vehicle_id)
      when not v_same then format('The %s is taken for %s: do not move %s to it. Offer the renter one of these for what they asked, or keep the booking as it is: %s.',
                  v_car, v_days, w.booking_number, coalesce(app.other_cars_words(w.id), 'look at OUR CARS for one of a similar class and price'))
      when v_free and w.status <> 'requested' then format('The %s on %s is confirmed free for its dates. Make the change you were stopped on now. Nothing left to change: finish saying so and write nothing to the renter.', v_car, w.booking_number)
      when v_free
      then format('The %s on %s is confirmed free for its dates. Read the conversation, then send its offer now with send_offer. If somebody already sent it, finish saying so.', v_car, w.booking_number)
      else format('The %s on %s is taken for its dates: never offer it for them and never say that it is free. Send the renter an offer now for one of these, with one line in message (the first car is not available, this one is): %s. Then decline_request the old request with silent true (withdraw_offer first when it has an open offer). None fits: write that to them with the next days that a car like it is free.',
                  v_car, w.booking_number, coalesce(app.other_cars_words(w.id), 'look at OUR CARS for one of a similar class and price')) end;
    if app.agent_enqueue('sales', 'todo', c.id::text || ':' || w.booking_number, left(format('%s: the %s is %s', w.booking_number, v_car, case when v_free then 'free, send the offer' else 'taken, offer another' end), 200), v_what, null, 2) is not null
    then v_told := v_told + 1; end if;
  end loop;
  if c.renter_note is not null then   -- asked for people with no request yet
    if app.agent_enqueue('sales', 'todo', c.id::text, left(format('The %s is %s: answer the person who asked', v_car, case when v_free then 'free' else 'taken' end), 200),
         format('%s asked for the %s, %s. An Admin answered: the car is %s. %s', c.renter_note, v_car, v_days,
           case when v_free then 'free' else 'taken' end, case when v_free then 'Make the offer now with create_offer, to the first who still wants it.' else 'Offer one of our own cars of a similar class and price instead.' end), null, 2) is not null
    then v_told := v_told + 1; end if;
  end if;
  return jsonb_build_object('free', v_free, 'waiting', n, 'agent_told', v_told);
end $$;

-- a question whose pickup has passed is over
create function app.partner_car_sweep(p_now timestamptz) returns void
language sql security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select app.partner_car_drop(c.id, 'The pickup time has passed') from partner_car_checks c where c.free is null and c.pickup_at <= p_now
$$;
select pg_temp.patch_fn('app.job_todo_sweep(timestamptz)'::regprocedure, $o$  begin perform app.insurer_days_sweep(p_now);   -- 7674$o$,
  $n$  begin perform app.partner_car_sweep(p_now);   -- 7935
  exception when others then raise warning 'partner car questions failed: %', sqlerrm; end;
  begin perform app.insurer_days_sweep(p_now);   -- 7674$n$);

-- nobody closes the question by hand without an answer; a job that closes it takes the question away with it, so it can be asked again
create function app.partner_car_task_answered() returns trigger
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  if coalesce(current_setting('app.partner_car_close', true), '') = 'on' then return new; end if;
  if new.completed_by is not null then
    raise exception 'Answer it on To do on the website: It''s free or It''s taken' using errcode = '23514';
  end if;
  delete from partner_car_checks where id = new.related_id and free is null;
  return new;
end $$;
create trigger tasks_partner_car_answered before update on public.tasks for each row
  when (old.task_type = 'partner_car_check' and new.status in ('done', 'cancelled') and old.status not in ('done', 'cancelled')) execute function app.partner_car_task_answered();

-- the answer's own branch at the start of the live door, no level deeper (scripts/check-migrations.mjs)
do $door$
declare d text := replace(pg_get_functiondef('app.door(uuid,text,text,text,jsonb)'::regprocedure), chr(13), ''); i int;
begin
  i := strpos(d, E'\nbegin\n');
  if i = 0 then raise exception '7935: app.door has no begin line'; end if;
  execute overlay(d placing E'\nbegin\n  if p_call = ''ops_do'' and p_name = ''partner_car_answer'' then\n    perform app.door_begin(p_user, p_aal);\n    return app.partner_car_answer(p_user, coalesce(p, ''{}''::jsonb));\n  end if;\n' from i for length(E'\nbegin\n'));
end $door$;

-- what the connector tells an agent, before the tool runs: what to write instead. It opens the question when nobody did.
create function public.server_agent_partner_hold(p_hash text, p_tool text, p_args jsonb) returns text
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare ch jsonb := coalesce(case when jsonb_typeof(p_args -> 'changes') = 'object' then p_args -> 'changes' end, '{}'::jsonb) || (coalesce(p_args, '{}'::jsonb) - 'changes');
  b bookings; v_car uuid; v_from timestamptz; v_to timestamptz; v_ref text := lower(btrim(p_args ->> 'booking'));
begin
  if p_tool not in ('send_offer', 'create_offer', 'revise_offer', 'reopen_offer', 'change_booking', 'book_offer_now') then return null; end if;
  if not exists (select 1 from api_keys a join agent_roles ar on ar.user_id = a.user_id where a.key_hash = p_hash and a.revoked_at is null) then return null; end if;
  select * into b from bookings where booking_number = upper(v_ref) or id::text = v_ref;
  begin
    v_car := coalesce((ch ->> 'vehicle_id')::uuid, b.vehicle_id);
    v_from := coalesce((ch ->> 'pickup_at')::timestamptz, b.pickup_at);
    v_to := coalesce((ch ->> 'return_at')::timestamptz, b.return_at);
  exception when others then return null;   -- the tool says what is wrong with them
  end;
  if v_car is null or v_from is null or v_to is null or not app.is_partner_car(v_car) then return null; end if;
  if p_tool = 'change_booking' and v_car = b.vehicle_id and (b.status = 'on_rent' or (b.status in ('pending_payment', 'confirmed') and v_from >= b.pickup_at and v_to <= b.return_at)) then
    return null;   -- the car they drive, or nothing more of it than they have
  end if;
  if app.partner_car_confirmed(b.id, v_car, v_from, v_to) then return null; end if;
  if app.partner_car_taken(v_car, v_from, v_to) then
    return format('REQ-1521: not sent. The %s is taken for these dates: do not offer it and do not ask again. Offer one of ours now: %s. Never say partner.', app.vehicle_name(v_car),
      coalesce(app.other_cars_words(b.id), 'look at OUR CARS for one of a similar class and price'));
  end if;
  if b.id is null or not app.booking_is_test(b.id) then
    perform app.partner_car_ask(v_car, v_from, v_to, b.id,
      case when b.id is null then coalesce(p_args #>> '{renter,full_name}', (select r.legal_name from renters r where r.id::text = p_args ->> 'renter_id'), 'Somebody') end, b.id);
  end if;
  return format('REQ-1521: not sent. Nobody has confirmed yet that the %s is free for these dates; an Admin has the To do and you get the answer by itself. Do not promise this car and do not open another alert. '
    'Write the renter one short message now: we are checking that the car is free for their dates and write again today. Never say partner. %sThen finish as done.',
    app.vehicle_name(v_car), coalesce('Name one of our own cars as a choice they can have now: ' || app.other_cars_words(b.id) || '. ', ''));
end $$;

-- a request that waits for our own answer is not followed up as if the renter were silent
select pg_temp.patch_fn('app.chase_rows(timestamptz)'::regprocedure, $o$and b.created_at > p_now - interval '45 days' and not app.booking_is_test(b.id)$o$,
  $n$and b.created_at > p_now - interval '45 days' and not app.booking_is_test(b.id)
       and not (b.status = 'requested' and exists (select 1 from partner_car_checks c where c.free is null and c.vehicle_id = b.vehicle_id and c.pickup_at = b.pickup_at and c.return_at = b.return_at))   -- 7935$n$);

do $$
declare f text;
begin
  foreach f in array array['app.is_partner_car(uuid)', 'app.partner_car_confirmed(uuid,uuid,timestamptz,timestamptz)', 'app.partner_car_taken(uuid,timestamptz,timestamptz)', 'app.offer_partner_confirmed()',
      'app.booking_partner_confirmed()', 'app.partner_car_sweep(timestamptz)', 'app.partner_car_ask(uuid,timestamptz,timestamptz,uuid,text,uuid)',
      'app.partner_car_waiting(uuid)', 'app.partner_car_drop(uuid,text)', 'app.booking_partner_car()', 'app.partner_car_answer(uuid,jsonb)', 'app.partner_car_task_answered()',
      'public.server_agent_partner_hold(text,text,jsonb)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- the requests, offers and unpaid bookings on such cars that are open now and that nobody confirmed
select app.partner_car_ask(b.vehicle_id, b.pickup_at, b.return_at, b.id) from bookings b
 where b.status in ('requested', 'offered', 'tentative', 'pending_payment') and b.pickup_at > now() and b.booking_type <> 'owner'
   and not coalesce(b.is_placeholder, false) and not app.booking_is_test(b.id) and app.is_partner_car(b.vehicle_id);
