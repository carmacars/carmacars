-- REQ-1231, REQ-1447 (the owner Dec 26): "We can't be returning a single deposit until you have checked tickets and tools across all cars."
-- The first live read of the coverage list (Dec 26) showed 20 returned rentals the Monday, Wednesday, Friday sweep never listed: it read
-- the deposit reviews, and a rental with no deposit, a waived one, or one paid after the return has none. Three of them hold a deposit.
-- One more review was made before its car had a plate, so it was listed without one. The sweep now reads the rentals.

create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '% does not hold once: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

-- a search is kept for a rental without a deposit review too
alter table public.deposit_review_ticket_checks drop constraint deposit_review_ticket_checks_booking_id_fkey;
alter table public.deposit_review_ticket_checks add constraint deposit_review_ticket_checks_booking_id_fkey foreign key (booking_id) references public.bookings(id) on delete cascade;
-- they went with the review when a return was undone; they still do, unless the review is signed, which is kept as before
select pg_temp.patch_fn('app.booking_undo_return(uuid,jsonb)', $o$  if exists (select 1 from deposit_reviews r where r.booking_id = b.id and r.fleet_done_at is null and r.finance_done_at is null) then$o$,
  $n$  delete from deposit_review_ticket_checks c where c.booking_id = b.id
     and not exists (select 1 from deposit_reviews r where r.booking_id = b.id and (r.fleet_done_at is not null or r.finance_done_at is not null));
  if exists (select 1 from deposit_reviews r where r.booking_id = b.id and r.fleet_done_at is null and r.finance_done_at is null) then$n$);

-- every returned rental: new since the last sweep, still inside the window, its review not finished, its deposit still held, or (120 days,
-- as the coverage list) a city that can be searched was not searched late enough
create or replace function app.drr_sweep_rows(p_since timestamptz, p_now timestamptz default now()) returns jsonb
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select coalesce(jsonb_agg(jsonb_build_object('plate', y.plate, 'vehicle', y.vehicle, 'bookings', y.bookings) order by y.plate), '[]'::jsonb) from (
    select q.plate, min(app.vehicle_name(q.vehicle_id)) as vehicle,
           jsonb_agg(jsonb_build_object('booking_number', q.booking_number, 'returned_at', q.back, 'new', p_since is null or q.back > p_since,
                                        'in_window', q.in_window, 'stage', app.drr_state(q.id) ->> 'stage') order by q.back) as bookings
      from (select b.id, b.booking_number, coalesce(r.vehicle_id, b.vehicle_id) as vehicle_id, coalesce(r.plate, v.plate, '(no plate)') as plate, k.back,
                   app.local_date(k.back) + (app.settings()).deposit_toll_window_days >= app.local_date(p_now) as in_window,
                   r.booking_id is not null and r.finance_done_at is null as review_open
              from bookings b join vehicles v on v.id = b.vehicle_id left join deposit_reviews r on r.booking_id = b.id
              cross join lateral (select coalesce(r.returned_at, b.checked_in_at, b.return_at) as back) k
             where k.back <= p_now and (r.booking_id is not null or (b.status in ('returned', 'closed') and not coalesce(b.is_test, false)))) q
     where q.back > p_since or q.in_window or q.review_open
        or exists (select 1 from deposits d where d.booking_id = q.id and d.status not in ('pending', 'failed', 'carried_forward') and d.amount_cents - d.applied_cents - d.released_cents > 0)
        or (q.back > p_now - interval '120 days' and exists (select 1 from app.booking_ticket_places(q.id) p where p.lookup <> 'number' and not p.clear))
     group by q.plate) y
$$;

-- the places are the ones of the settings, as the coverage list reads them, not the ones a review was made with
create or replace function app.ticket_sweep_pairs(p_sweep uuid) returns table(place_key text, place jsonb, lookup text, plate text, booking_id uuid, booking_number text, checked boolean)
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select pl.x ->> 'key', pl.x, coalesce(nullif(pl.x ->> 'lookup', ''), 'unknown'), y.v ->> 'plate', b.id, b.booking_number,
         -- a page that did not work is over for this sweep, and tried again on the next one
         w.place_results #>> array[pl.x ->> 'key', 'result'] is not distinct from 'blocked'
           or exists (select 1 from deposit_review_ticket_checks c where c.booking_id = b.id and c.place_key = pl.x ->> 'key' and c.checked_at >= w.created_at)
    from deposit_review_sweeps w
    cross join lateral jsonb_array_elements(w.plates) y(v)
    cross join lateral jsonb_array_elements(y.v -> 'bookings') k(v)
    join bookings b on b.booking_number = k.v ->> 'booking_number'
    cross join lateral jsonb_array_elements((app.settings()).deposit_review_ticket_places) pl(x)
   where w.id = p_sweep and y.v ->> 'plate' <> '(no plate)'
$$;

-- "(last one )" was said when there was no search at all
select pg_temp.patch_fn('app.booking_ticket_places(uuid)', $o$coalesce(format(' (last one %s)', to_char(q.checked_on, 'Mon FMDD')), '')$o$,
  $n$coalesce(' (last one ' || to_char(q.checked_on, 'Mon FMDD') || ')', '')$n$);
