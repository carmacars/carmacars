-- REQ-1447, REQ-1231 (the owner Dec 26): "Let's keep the automatic releases off for now because you haven't fully checked all of the
-- tickets and tools yet. I want you to make sure that you nail that process down."
-- Until now one 407 date counted for the whole fleet (a car that is not on the account passed unseen), and a city search counted even
-- when the ticket could not show yet. Each check now counts only for what it could show, and one read says it for each rental.

-- ------------------------------------------------------------------ 407: which plates the account showed
alter table public.toll_account_checks add column checked_from date, add column plates text[] not null default '{}';
comment on column public.toll_account_checks.plates is 'REQ-1447 (7871): the plates the account listed for the whole time from checked_from to checked_through. A car that is not here was not checked.';
-- the checks before this: only a plate with a trip on file is known to be on the account
update public.toll_account_checks c set
  checked_from = (select max(o.checked_through) + 1 from toll_account_checks o where o.voided_at is null and o.checked_through < c.checked_through),
  plates = coalesce((select array_agg(distinct app.norm_plate(t.plate)) from toll_tickets t
     where t.kind = 'toll_invoice' and t.authority like '%407%' and app.norm_plate(t.plate) is not null and app.local_date(t.occurred_at) <= c.checked_through + 1), '{}');

create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '% does not hold once: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.toll_account_check(uuid,jsonb)', $o$  v_last date;
begin$o$, $n$  v_last date;
  v_plates text[];
begin$n$);
select pg_temp.patch_fn('app.toll_account_check(uuid,jsonb)', $o$  -- 407 shows a trip up to three days after it was driven$o$,
  $n$  select array_agg(distinct app.norm_plate(x)) into v_plates from jsonb_array_elements_text(case when jsonb_typeof(p -> 'plates') = 'array' then p -> 'plates' else '[]'::jsonb end) x where app.norm_plate(x) is not null;
  if v_plates is null then raise exception '407: give plates, every plate the account lists. A car that is not on it is not checked' using errcode = '22023'; end if;
  -- 407 shows a trip up to three days after it was driven$n$);
select pg_temp.patch_fn('app.toll_account_check(uuid,jsonb)', $o$(checked_through, newest_trip_on, trips, note, checked_by) values (v_through, v_newest, v_trips, v_note, p_user)$o$,
  $n$(checked_from, checked_through, newest_trip_on, trips, note, checked_by, plates) values (v_from, v_through, v_newest, v_trips, v_note, p_user, v_plates)$n$);

-- a plate that was on the account in a time already checked (nobody wrote that down before this) is added to those checks
select pg_temp.patch_fn('app.toll_account_check(uuid,jsonb)', $o$  if v_result <> 'complete' then$o$, $n$  if v_result = 'plates' then
    if not app.user_is_admin(p_user) then raise exception 'An Admin adds plates to a 407 check already made: it can let deposits go' using errcode = '42501'; end if;
    select array_agg(distinct app.norm_plate(x)) into v_plates from jsonb_array_elements_text(case when jsonb_typeof(p -> 'plates') = 'array' then p -> 'plates' else '[]'::jsonb end) x where app.norm_plate(x) is not null;
    if v_plates is null or v_note is null or (nullif(p ->> 'since', '') is null and coalesce((p ->> 'all_along')::boolean, false) is not true) then
      raise exception '407 plates: give plates, a note of what the account showed, and since (the day they were put on the account) or all_along' using errcode = '22023'; end if;
    update toll_account_checks c set plates = (select array_agg(distinct x) from unnest(c.plates || v_plates) x), note = left(c.note || '. Plates added: ' || v_note, 1000)
     where c.voided_at is null and (nullif(p ->> 'since', '') is null or c.checked_from >= (p ->> 'since')::date);
    get diagnostics v_have = row_count;
    return jsonb_build_object('place', '407', 'result', 'plates', 'checks_changed', v_have, 'tolls_checked_until', app.tolls_checked_until());
  end if;
  if v_result <> 'complete' then$n$);

-- every car the renter drove: the booking's car, and one changed for another between the pickup and the return (a car put right on the
-- record before the pickup or after the return was never driven)
create function app.booking_driven_cars(p_booking uuid) returns setof uuid
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select b.vehicle_id from bookings b where b.id = p_booking
  union
  select s.from_vehicle_id from bookings b join booking_vehicle_swaps s on s.booking_id = b.id
   where b.id = p_booking and (s.dated or s.swapped_at >= coalesce(b.handed_over_at, b.pickup_at)) and s.swapped_at <= coalesce(b.checked_in_at, b.return_at)
$$;

-- why the tolls of a rental are not known; null when they are. Every car the rental had counts (a car changed on the way too)
create function app.booking_tolls_open(p_booking uuid) returns text
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  with b as (
    select b.id, b.vehicle_id, app.local_date(coalesce(b.handed_over_at, b.pickup_at)) as went, app.local_date(coalesce(b.checked_in_at, b.return_at)) as back,
           app.tolls_checked_until() as until
      from bookings b where b.id = p_booking),
  cars as (
    select v.id, app.vehicle_name(v.id) as name, app.norm_plate(coalesce(case when v.id = b.vehicle_id then (select r.plate from deposit_reviews r where r.booking_id = b.id) end, v.plate)) as plate
      from b join vehicles v on v.id in (select app.booking_driven_cars(b.id)))
  select case
    when b.until is null then 'The 407 account was never checked'
    when b.back > b.until then format('407 tolls are checked up to %s and the car came back %s', to_char(b.until, 'Mon FMDD'), to_char(b.back, 'Mon FMDD'))
    else (select case when c.plate is null then format('407: the %s has no plate on file, so its tolls cannot be checked', c.name)
                      else format('407: plate %s was not on the account when it was read, so its tolls were not seen', c.plate) end
            from cars c
           where c.plate is null or exists (select 1 from toll_account_checks k where k.voided_at is null and k.checked_through >= b.went and coalesce(k.checked_from, '-infinity') <= b.back
                                               and not c.plate = any (k.plates))
           order by c.plate nulls first limit 1) end
    from b
$$;
comment on function app.booking_tolls_open(uuid) is 'REQ-1447 (7871): why the 407 tolls of this rental are not known, or null.';

-- the hold on a deposit reads the same answer. No check on record: 407 was never used here (7830), so it holds nothing
create or replace function app.deposit_blockers_pre7846(p_booking uuid) returns jsonb
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select app.deposit_blockers_pre7830(p_booking)
    || coalesce((select jsonb_build_array(jsonb_build_object('kind', 'toll_data', 'label', t.why))
       from bookings b
       join deposits d on d.booking_id = b.id and d.status not in ('pending', 'failed', 'carried_forward') and d.amount_cents - d.applied_cents - d.released_cents > 0
       cross join lateral (select app.booking_tolls_open(b.id) why offset 0) t
      where b.id = p_booking and b.status in ('returned', 'closed') and app.tolls_checked_until() is not null and t.why is not null), '[]'::jsonb)
$$;

-- ------------------------------------------------------------------ tickets: a search counts when the ticket could show
-- The owner, Dec 26, on Toronto's 16 days: "They give that long of a timeline just to be safe, but in reality it actually shows up much
-- faster than that." So every city that can be searched is searched on or after the fifth business day; the sweep goes on for 30 days after
-- the return, and a ticket found later is still billed.

-- each ticket place for one rental: is it clear, when was it checked, and if not, why
create function app.booking_ticket_places(p_booking uuid) returns table (place_key text, name text, lookup text, checked_on date, clear boolean, why text)
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select q.k, q.name, q.lookup, q.checked_on,
         case q.lookup when 'number' then q.today >= q.bd5
                       else coalesce(q.checked_on >= q.bd5, false) end,
         case q.lookup when 'number' then format('Only a mailed notice shows a ticket: waits until %s', to_char(q.bd5, 'Mon FMDD'))
                       else format('Needs a search on or after %s', to_char(q.bd5, 'Mon FMDD')) || coalesce(format(' (last one %s)', to_char(q.checked_on, 'Mon FMDD')), '') end
    from (select pl.x ->> 'key' as k, pl.x ->> 'name' as name, coalesce(nullif(pl.x ->> 'lookup', ''), 'unknown') as lookup, d.back, d.bd5, app.today() as today,
                 (select app.local_date(c.checked_at) from deposit_review_ticket_checks c where c.booking_id = b.id and c.place_key = pl.x ->> 'key' and c.checked_at >= b.checked_in_at and c.result <> 'number_only') as checked_on
            from bookings b
            cross join lateral (select app.local_date(b.checked_in_at) as back, app.add_business_days(app.local_date(b.checked_in_at), 5) as bd5 offset 0) d
            cross join lateral jsonb_array_elements((app.settings()).deposit_review_ticket_places) pl(x)
           where b.id = p_booking and b.checked_in_at is not null) q
$$;
comment on function app.booking_ticket_places(uuid) is 'REQ-1231 (7871): each ticket place for a returned rental. One that can be searched: a search five business days after the return or later. By ticket number only: no notice after five business days.';

create or replace function app.tickets_clear(p_booking uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce((
    select b.checked_in_at is not null
       and coalesce((select bool_and(p.clear) from app.booking_ticket_places(b.id) p), false)
       -- the sweep searches the booking's car only: a rental with two cars is looked at by a person
       and (select count(*) from app.booking_driven_cars(b.id)) = 1
       and not exists (
         select 1 from toll_tickets t where t.kind <> 'toll_invoice' and t.status in ('logged', 'matched', 'disputed')
            and (t.booking_id = b.id or (t.vehicle_id in (select app.booking_driven_cars(b.id))
                 and t.occurred_at between coalesce(b.handed_over_at, b.pickup_at) and b.checked_in_at)))
      from bookings b where b.id = p_booking), false) $$;

select pg_temp.patch_fn('app.money_auto_deposit_checks(uuid)', $o$'Toronto and every city with a plate search were checked after the return; for the others, no notice received by five business days'$o$,
  $n$'Every city that can be searched was searched five business days after the return or later; for those that need the ticket number, no notice received by five business days'$n$);
select pg_temp.patch_fn('app.money_auto_deposit_checks(uuid)', $o$'The 407 trips are known up to the day the car came back', app.money_auto_tolls_known(b.checked_in_at)$o$,
  $n$'The 407 trips are known up to the day the car came back', b.checked_in_at is not null and app.booking_tolls_open(b.id) is null$n$);
drop function app.money_auto_tolls_known(timestamptz);

-- ------------------------------------------------------------------ the agent's sweep
select pg_temp.patch_fn('app.agent_finance_steps(text)', $o$newest_trip_on and a note. Deposits are held until then.$o$,
  $n$newest_trip_on, plates (every plate the account listed for that whole time; read them on the account, never from our list) and a note. Deposits are held until then, and a car that is not in plates stays held.$n$);

-- ------------------------------------------------------------------ what was checked, for each rental
create function app.ticket_coverage(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  if not app.user_runs_finance(p_user) then raise exception 'Finance or an Admin reads the ticket and toll checks' using errcode = '42501'; end if;
  return (
    with r as (
      select b.booking_number, app.vehicle_name(b.vehicle_id) as car, coalesce(dr.plate, v.plate) as plate, app.local_date(coalesce(b.handed_over_at, b.pickup_at)) as went, app.local_date(b.checked_in_at) as back,
             coalesce((select sum(d.amount_cents - d.applied_cents - d.released_cents) from deposits d where d.booking_id = b.id and d.status not in ('pending', 'failed', 'carried_forward')), 0) as held,
             (select count(*) from app.booking_driven_cars(b.id)) as cars_driven,
             (select count(*) from toll_tickets t where t.booking_id = b.id and t.kind <> 'toll_invoice') as tickets_on_file,
             (select g.registered_as from vehicle_registrations g where g.vehicle_id = b.vehicle_id and g.registered_on <= app.local_date(b.checked_in_at) and (g.retransferred_on is null or g.retransferred_on > app.local_date(b.checked_in_at)) order by g.registered_on desc limit 1) as registered_as,
             exists (select 1 from vehicle_registrations g where g.vehicle_id = b.vehicle_id and g.permit_document_id is not null) as ownership_on_file,
             app.booking_tolls_open(b.id) as tolls_open, app.tickets_clear(b.id) as tickets_clear, p.places_open, p.searched
        from bookings b join vehicles v on v.id = b.vehicle_id left join deposit_reviews dr on dr.booking_id = b.id
        cross join lateral (select coalesce(jsonb_agg(jsonb_build_object('place', q.name, 'why', q.why) order by q.lookup desc, q.name) filter (where not q.clear), '[]'::jsonb) as places_open,
                                   coalesce(jsonb_object_agg(q.name, q.checked_on) filter (where q.checked_on is not null), '{}'::jsonb) as searched
                              from app.booking_ticket_places(b.id) q) p
       where b.checked_in_at > now() - interval '120 days' and b.status in ('returned', 'closed') and not coalesce(b.is_test, false))
    select jsonb_build_object('tolls_checked_until', app.tolls_checked_until(),
      'plates_on_the_407_account', (select to_jsonb(c.plates) from toll_account_checks c where c.voided_at is null order by c.checked_through desc limit 1),
      'rentals', count(*), 'fully_checked', count(*) filter (where r.tolls_open is null and r.tickets_clear),
      'deposits_held', count(*) filter (where r.held > 0), 'deposits_held_fully_checked', count(*) filter (where r.held > 0 and r.tolls_open is null and r.tickets_clear),
      'rows', coalesce(jsonb_agg(jsonb_build_object('booking', r.booking_number, 'car', r.car, 'plate', r.plate, 'from', r.went, 'to', r.back, 'deposit_held_cents', r.held,
        'registered_as', r.registered_as, 'ownership_on_file', r.ownership_on_file, 'tolls_open', r.tolls_open, 'tickets_clear', r.tickets_clear, 'cars_driven', r.cars_driven, 'tickets_on_file', r.tickets_on_file, 'searched', r.searched, 'places_open', r.places_open)
        order by (r.held > 0) desc, r.back desc), '[]'::jsonb))
      from r);
end $$;
comment on function app.ticket_coverage(uuid) is 'REQ-1231, REQ-1447 (7871): for each rental returned in the last 120 days, what was checked for tolls and tickets, up to when, and what is open.';
select pg_temp.patch_fn('app.api_call_pre7411(text,text,jsonb,text)', $o$v_result := app.ticket_sweep_state(k.user_id);$o$,
  $n$v_result := case when a ->> 'view' = 'coverage' then app.ticket_coverage(k.user_id) else app.ticket_sweep_state(k.user_id) end;$n$);

revoke all on function app.booking_driven_cars(uuid), app.booking_tolls_open(uuid), app.booking_ticket_places(uuid), app.ticket_coverage(uuid) from public, anon, authenticated;
grant execute on function app.booking_driven_cars(uuid), app.booking_tolls_open(uuid), app.booking_ticket_places(uuid), app.ticket_coverage(uuid) to service_role;
