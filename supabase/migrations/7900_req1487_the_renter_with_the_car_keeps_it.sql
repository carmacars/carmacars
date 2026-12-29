-- REQ-1487 (the owner, Dec 29 2026: "if a customer has a car and they want to extend it, but somebody else is booking in it, the priority should
-- be to swap out the person that does not already have the car"). An extension was refused as soon as another booking followed. Now the site
-- takes the request, customer service moves the next renter to a similar car at the same price, and the extension is approved by itself.

create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn); n integer := (length(d) - length(replace(d, p_old, ''))) / length(p_old);
begin
  if n <> 1 then raise exception '7900: % is there % times in %', p_old, n, p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- the one booking that is in the way of a longer rental, when it can move: paid, not picked up, a renter's own. Null when anything else is in the way.
create function app.next_renter_in_way(p_booking uuid, p_new_return timestamptz) returns uuid
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when count(*) = 1 and bool_and(n.booking_type <> 'owner' and n.bill_to = 'renter' and n.status = 'confirmed' and n.pickup_at > now() and not coalesce(n.is_placeholder, false))
                then min(n.id::text)::uuid end
    from bookings b join bookings n on n.vehicle_id = b.vehicle_id and n.id <> b.id and n.status in ('pending_payment', 'confirmed', 'on_rent') and not app.unpaid_hold_over(n) and n.blocks_calendar
     and n.pickup_at < p_new_return + make_interval(mins => app.turnaround_minutes(b.vehicle_id)) and n.return_at > b.return_at
   where b.id = p_booking and (b.status = 'on_rent' or app.booking_still_out(b)) and b.bill_to = 'renter' and b.booking_type <> 'owner'
     and not exists (select 1 from vehicle_calendar_blocks k where k.vehicle_id = b.vehicle_id and k.removed_at is null and k.source is distinct from 'turnaround' and k.starts_at < p_new_return and (k.ends_at is null or k.ends_at > b.return_at))
$$;

-- a preview refused only for that booking is taken as a request (needs_move names the booking)
create function app.extension_or_move(p_booking uuid, p_preview jsonb) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when p_preview -> 'problems' -> 0 ->> 'code' = 'not_available' and jsonb_array_length(p_preview -> 'problems') = 1 and n.booking_number is not null
              then p_preview || jsonb_build_object('ok', true, 'available', true, 'problems', '[]'::jsonb, 'needs_move', n.booking_number) else p_preview end
    from (select 1) x left join bookings n on n.id = app.next_renter_in_way(p_booking, (p_preview ->> 'new_return_at')::timestamptz)
$$;

select pg_temp.patch_fn('public.my_extension_preview(uuid,timestamptz)'::regprocedure, $o$from app.preview_extension(p_booking, p_new_return) v)$o$,
  $n$from (select app.extension_or_move(p_booking, app.preview_extension(p_booking, p_new_return)) - 'needs_move' as v) w /* 7900 */)$n$);
select pg_temp.patch_fn('app.extension_offers_pre1201(uuid,timestamptz)'::regprocedure, $o$      p := app.preview_extension(b.id, v_new, p_now);$o$,
  $n$      p := app.extension_or_move(b.id, app.preview_extension(b.id, v_new, p_now));   -- 7900$n$);
select pg_temp.patch_fn('app.request_extension(uuid,uuid,timestamptz,text)'::regprocedure, $o$  v := app.preview_extension(p_booking, p_new_return);$o$,
  $n$  v := app.extension_or_move(p_booking, app.preview_extension(p_booking, p_new_return));   -- 7900$n$);
select pg_temp.patch_fn('app.extension_auto_refusal(uuid,jsonb)'::regprocedure, $o$  return case
$o$, $n$  return case
    when p_preview ? 'needs_move' then format('%s is booked after: that renter moves to a similar car first', p_preview ->> 'needs_move')   -- 7900
$n$);
-- the review To do says what to do instead
select pg_temp.patch_fn('app.request_extension(uuid,uuid,timestamptz,text)'::regprocedure, $o$  -- customer service's task (review_extension) is raised by the booking_extensions trigger of migration 0020$o$,
  $n$  -- customer service's task (review_extension) is raised by the booking_extensions trigger of migration 0020
  if v ? 'needs_move' then perform app.extension_move_todo(v_id, v ->> 'needs_move', app.extension_auto_refusal(p_booking, v - 'needs_move')); end if;   -- 7900$n$);

create function app.extension_move_todo(p_extension uuid, p_next text, p_check text) returns void
language sql security definer set search_path = public, app, pg_temp as $$
  update tasks t set priority = 'urgent', due_at = now(), title = format('Move %s to a similar car, so that %s keeps the %s', n.booking_number, b.booking_number, app.vehicle_name(b.vehicle_id)),
         detail = format('The renter of %s has the car and asked to keep it until %s. %s is booked on it from %s. The renter who has the car keeps it: never tell them to bring it back for this. '
           || '%s'
           || '1. Write to the renter of %s in one message and offer a similar car for the same days at the price they already have: %s. '
           || '2. They say yes: change_booking %s with changes.vehicle_id, the reason, and tell_renter true. The site then approves the extension and tells the renter of %s what to pay. Do not approve it yourself. '
           || '3. They say no: offer them another car of the list, then hand back.',
           b.booking_number, app.fmt_at(e.new_return_at), n.booking_number, app.fmt_at(n.pickup_at),
           coalesce('First settle this with them, before you write to anybody else: ' || p_check || '. ', ''), n.booking_number,
           coalesce(app.other_cars_words(n.id) || ' (these totals are for a new booking: theirs stays as it is)', 'no similar car is free now, so ask which other car or days work for them'), n.booking_number, b.booking_number)
    from booking_extensions e join bookings b on b.id = e.booking_id join bookings n on n.booking_number = p_next
   where e.id = p_extension and t.dedupe_key = 'review_extension:' || e.id
$$;

-- every 5 minutes: the next renter moved, so the extension that waited for it is approved
create function app.extensions_after_move() returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r record; v jsonb; v_why text; n integer := 0; v_by uuid := (select a.user_id from agent_roles a where a.role = 'cs');
begin
  if v_by is null then return 0; end if;
  for r in select e.id, e.booking_id, e.new_return_at, t.id as todo, b.booking_number,
                  exists (select 1 from bookings n where n.booking_number = split_part(t.title, ' ', 2) and n.vehicle_id = b.vehicle_id and n.status in ('pending_payment', 'confirmed', 'on_rent')) as still_there
             from booking_extensions e join bookings b on b.id = e.booking_id join tasks t on t.dedupe_key = 'review_extension:' || e.id
            where e.status = 'requested' and t.title like 'Move % to a similar car, so that %' loop
    continue when r.still_there;
    begin
      v := app.preview_extension(r.booking_id, r.new_return_at);
      v_why := coalesce(case when not (v ->> 'ok')::boolean then v -> 'problems' -> 0 ->> 'message' end, app.extension_auto_refusal(r.booking_id, v));
      if v_why is null then
        perform app.approve_extension(r.id, v_by);
        update tasks set status = 'done', completed_at = now(), completion_note = 'The next renter moved, and the extension is approved (7900)' where id = r.todo and status in ('open', 'in_progress', 'waiting');
        n := n + 1;
      else   -- something else needs a look: the ordinary review, once
        update tasks set status = 'open', completed_at = null, title = format('Booking %s: extension requested', r.booking_number), detail = 'The next renter moved. Still to check: ' || v_why where id = r.todo;
      end if;
    exception when others then raise warning 'extension % after the move: %', r.id, sqlerrm;
    end;
  end loop;
  return n;
end $$;
select pg_temp.patch_fn('app.offers_on_cars_out(timestamptz)'::regprocedure, $o$  return n;$o$, $n$  perform app.extensions_after_move();   -- 7900
  return n;$n$);

-- a renter who drives another car now writes about that one, not about the car they brought back (7896 looked at both)
select pg_temp.patch_fn('app.complaint_checks(timestamptz)'::regprocedure, $o$       and app.renter_says_fault(b.id)$o$,
  $n$       and not exists (select 1 from bookings o where o.renter_id = b.renter_id and o.status = 'on_rent' and o.pickup_at > b.pickup_at)   -- 7900
       and app.renter_says_fault(b.id)$n$);
-- an agent that gives a renter another car does not take the first one off: it goes to cleaning, which stays on offer
select pg_temp.patch_fn('app.booking_staff_edit_pre1066(uuid,jsonb)'::regprocedure, $o$update vehicles set status = 'out_of_service' where id = b.vehicle_id and status = 'on_rent';$o$,
  $n$update vehicles set status = case when app.is_agent_user(p_by) and not app.agent_item_by_admin(p_by) then 'cleaning' else 'out_of_service' end::vehicle_status where id = b.vehicle_id and status = 'on_rent';$n$);

revoke all on function app.next_renter_in_way(uuid, timestamptz), app.extension_or_move(uuid, jsonb), app.extension_move_todo(uuid, text, text), app.extensions_after_move() from public, anon, authenticated;
grant execute on function app.next_renter_in_way(uuid, timestamptz), app.extension_or_move(uuid, jsonb), app.extension_move_todo(uuid, text, text), app.extensions_after_move() to service_role;
