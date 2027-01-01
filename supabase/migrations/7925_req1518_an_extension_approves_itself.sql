-- REQ-1518 (the owner, Dec 31 2026: "Approve his request that is a bad workflow. It should be auto approved"). A renter who had the car and a
-- card asked for three more days at 5:18 am. No licence date was on file, so the request waited for a person, the page showed the price with
-- no way to pay, and the agent said that no price was set. Now the request is approved at once and paid on the same page.

create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn); n integer := (length(d) - length(replace(d, p_old, ''))) / length(p_old);
begin
  if n <> 1 then raise exception '7925: % is there % times in %', left(p_old, 80), n, p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. what still waits
-- A deposit hold lasts up to 30 days and is renewed before it ends (0541), so a longer rental does not wait for it. An unpaid balance stays owed
-- and is asked for as before. A licence that is not on file is asked for while the renter keeps the car. A licence or cover that we KNOW ends
-- before the new return still waits: the insurance would not hold.
select pg_temp.patch_fn('app.extension_auto_refusal(uuid,jsonb)'::regprocedure, $o$    when coalesce((p_preview ->> 'deposit_hold_capture_needed')::boolean, false) then 'The deposit hold must be captured first'
    when b.card_on_file_id is null and coalesce(app.booking_part_open(b.id, 'balance'), 0) > 0 then 'An unpaid balance and no card on file'
    when exists (select 1 from booking_drivers d where d.booking_id = b.id and (d.licence_expiry is null or d.licence_expiry < v_until))
      or (not exists (select 1 from booking_drivers d where d.booking_id = b.id)
          and not exists (select 1 from drivers d where d.renter_id = b.renter_id and d.is_account_holder and d.licence_expiry >= v_until))
      then$o$, $n$    when exists (select 1 from booking_drivers d where d.booking_id = b.id and d.licence_expiry < v_until)   -- 7925
      or (not exists (select 1 from booking_drivers d where d.booking_id = b.id)
          and exists (select 1 from drivers d where d.renter_id = b.renter_id and d.is_account_holder and d.licence_expiry < v_until))
      then$n$);
select pg_temp.patch_fn('app.confirm_extension_payment(uuid,jsonb,bigint,timestamptz,uuid)'::regprocedure, $o$
    when e.new_days > v_set.deposit_hold_max_days
         and exists (select 1 from deposits d where d.booking_id = b.id and d.method = 'card_hold' and d.status = 'held') then 'capture_deposit_first'
  end;$o$, $n$
  end;   -- 7925: a hold is renewed before it ends, it never refuses a payment$n$);

-- the licence that is not on file is asked for, once, while the rental goes on
create function app.extension_licence_todo(p_booking uuid) returns void
language sql security definer set search_path = public, app, pg_temp as $$
  select app.raise_task(p_type => 'live_rental_identity', p_queue => 'cs', p_priority => 'high',
           p_title => format('Verify the drivers of %s: the rental is already underway', b.booking_number),
           p_detail => 'The renter keeps the car longer and no licence date is on file. Ask them to upload the licence photos and a selfie from their booking, or have an Admin verify the licence in person. The extension does not wait for this.',
           p_booking => b.id, p_vehicle => b.vehicle_id, p_renter => b.renter_id, p_dedupe => 'live_rental_identity:' || b.id)
    from bookings b
   where b.id = p_booking and (exists (select 1 from booking_drivers d where d.booking_id = b.id and d.licence_expiry is null)
      or not exists (select 1 from booking_drivers d where d.booking_id = b.id)
         and not exists (select 1 from drivers d where d.renter_id = b.renter_id and d.is_account_holder and d.licence_expiry is not null))
     and not exists (select 1 from tasks t where t.dedupe_key = 'live_rental_identity:' || b.id and t.status in ('open', 'in_progress', 'waiting'))
$$;
select pg_temp.patch_fn('app.request_extension(uuid,uuid,timestamptz,text)'::regprocedure, $o$    -- the renter pays in the same panel; the confirmation follows the payment$o$,
  $n$    perform app.extension_licence_todo(p_booking);   -- 7925
    -- the renter did not ask on the page (staff or an agent did it for them): they are told it is ready to pay, as when a person approves it
    if not app.is_booking_renter(p_booking, p_by) then
      perform app.emit_event('renter_extension_approved', 'booking_extension', v_id,
        jsonb_build_object('booking_id', p_booking, 'booking_number', b.booking_number, 'new_return_at', p_new_return,
                           'previous_return_at', b.return_at, 'total_cents', (v ->> 'total_cents')::bigint,
                           'pay_before', case when b.return_at > now() then b.return_at else p_new_return end),
        'renter_extension_approved:' || v_id || ':approved');
    end if;
    -- the renter pays in the same panel; the confirmation follows the payment$n$);

-- ================================================================ 2. a request that waited is approved as soon as nothing stands in its way
create function app.extensions_recheck(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r record; v jsonb; n integer := 0; v_by uuid := (select a.user_id from agent_roles a where a.role = 'cs');
begin
  perform app.extensions_drop_delivery(p_now);
  if v_by is null then return 0; end if;
  for r in select e.id, e.booking_id, e.new_return_at from booking_extensions e join bookings b on b.id = e.booking_id
            where e.status = 'requested' and not coalesce(e.rolling, false) and b.bill_to = 'renter' and b.status in ('confirmed', 'on_rent') and e.previous_return_at = b.return_at
              and not exists (select 1 from tasks t where t.dedupe_key = 'review_extension:' || e.id and t.title like 'Move % to a similar car, so that %' and t.status in ('open', 'in_progress', 'waiting')) loop
    begin
      v := app.extension_or_move(r.booking_id, app.preview_extension(r.booking_id, r.new_return_at, p_now));
      continue when not coalesce((v ->> 'ok')::boolean, false) or app.extension_auto_refusal(r.booking_id, v) is not null;
      perform app.approve_extension(r.id, v_by);
      perform app.extension_licence_todo(r.booking_id);
      update tasks set status = 'done', completed_at = now(), completion_note = 'Approved by the site: nothing stands in its way (7925)' where dedupe_key = 'review_extension:' || r.id and status in ('open', 'in_progress', 'waiting');
      n := n + 1;
    exception when others then raise warning 'extension % checked again: %', r.id, sqlerrm;
    end;
  end loop;
  return n;
end $$;

-- ================================================================ 3. the car of a renter who asks to keep it is not offered to somebody else
-- until when the renter who has the car asked to keep it: the new return of the open request, else the day of the return. Null once the answer is over.
-- A request holds the days after the return for a day, and again in the last day before the return: an unpaid one from long before does not (first to pay gets the car).
create function app.extension_asked_until(p_booking uuid, p_now timestamptz default now()) returns timestamptz
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when k.until is not null then greatest(b.return_at, coalesce((select max(e.new_return_at) from booking_extensions e
                 where e.booking_id = b.id and e.status in ('requested', 'approved') and not coalesce(e.rolling, false) and e.previous_return_at = b.return_at
                   and (e.requested_at > p_now - interval '1 day' or b.return_at < p_now + interval '1 day')), k.until)) end
    from bookings b cross join lateral (select app.keeping_until(b.id, p_now) as until) k where b.id = p_booking
$$;
create function app.car_kept_by(p_vehicle uuid, p_from timestamptz, p_to timestamptz, p_ignore uuid default null) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select format('%s has the car and asked to keep it until %s', b.booking_number, app.fmt_at(x.until))
    from bookings b cross join lateral (select app.extension_asked_until(b.id) as until offset 0) x
   where b.vehicle_id = p_vehicle and b.status in ('on_rent', 'confirmed') and b.pickup_at <= now() and b.checked_in_at is null and not coalesce(b.is_placeholder, false)
     and b.id is distinct from p_ignore and p_to > b.return_at and x.until + make_interval(mins => coalesce(app.turnaround_minutes(p_vehicle), 0)) > p_from
     -- a booking on this car that is paid already is moved with its renter's yes (REQ-1489), not refused here; an Admin's overlap is the Admin's word
     and not exists (select 1 from bookings p where p.id = p_ignore and (p.overlap_override_at is not null
                       or p.vehicle_id = p_vehicle and p.status in ('confirmed', 'on_rent') and p.pickup_at < p_to and p.return_at > p_from))
   order by x.until desc limit 1
$$;
select pg_temp.patch_fn('app.vehicle_is_available(uuid,timestamptz,timestamptz,uuid)'::regprocedure, $o$  return app.vehicle_is_available_pre7366($o$,
  $n$  if p_to > now() and not app.offer_override_on() and app.car_kept_by(p_vehicle, p_from, p_to, p_ignore_booking) is not null then return false; end if;   -- 7925
  return app.vehicle_is_available_pre7366($n$);
select pg_temp.patch_fn('app.vehicle_blocker(uuid,timestamptz,timestamptz,uuid)'::regprocedure, $o$  return v;
end$o$, $n$  return coalesce(v, case when p_to > now() then app.car_kept_by(p_vehicle, p_from, p_to, p_ignore_booking) end);   -- 7925
end$n$);
select pg_temp.patch_fn('app.vehicle_blocker(uuid,timestamptz,timestamptz,uuid)'::regprocedure, 'then return app.car_out_blocker(p_vehicle, p_ignore_booking); end if;', 'then v := app.car_out_blocker(p_vehicle, p_ignore_booking); end if;');
-- the lists of cars count from the new return
select pg_temp.patch_fn('app.cars_free(timestamptz,interval)'::regprocedure, $o$b.return_at, app.agreed_return(b.id) as agreed,$o$, $n$b.return_at, greatest(app.agreed_return(b.id), app.extension_asked_until(b.id, p_now)) as agreed,$n$);
-- an offer that is out on those days: its renter is offered another car
select pg_temp.patch_fn('app.offers_on_cars_out(timestamptz)'::regprocedure, $o$(b.status not in ('offered', 'tentative', 'pending_payment') or app.car_out_blocker(b.vehicle_id, b.id) is null or app.back_by_word(b.vehicle_id, b.pickup_at, b.id));$o$,
  $n$(b.status not in ('offered', 'tentative', 'pending_payment')
          or app.car_kept_by(b.vehicle_id, b.pickup_at, b.return_at, b.id) is null and (app.car_out_blocker(b.vehicle_id, b.id) is null or app.back_by_word(b.vehicle_id, b.pickup_at, b.id)));$n$);
select pg_temp.patch_fn('app.offers_on_cars_out(timestamptz)'::regprocedure, $o$b.pickup_at, app.car_out_blocker(b.vehicle_id, b.id) as why$o$,
  $n$b.pickup_at, k.kept, coalesce(k.kept, app.car_out_blocker(b.vehicle_id, b.id)) as why$n$);
select pg_temp.patch_fn('app.offers_on_cars_out(timestamptz)'::regprocedure, $o$             from bookings b
            where b.status in ('offered', 'tentative', 'pending_payment') and$o$, $n$             from bookings b cross join lateral (select app.car_kept_by(b.vehicle_id, b.pickup_at, b.return_at, b.id) as kept offset 0) k
            where b.status in ('offered', 'tentative', 'pending_payment') and$n$);
select pg_temp.patch_fn('app.offers_on_cars_out(timestamptz)'::regprocedure, $o$and b.pickup_at between p_now - interval '2 hours' and p_now + interval '24 hours' and$o$,
  $n$and b.pickup_at > p_now - interval '2 hours' and (b.pickup_at <= p_now + interval '24 hours' or k.kept is not null) and$n$);
select pg_temp.patch_fn('app.offers_on_cars_out(timestamptz)'::regprocedure, $o$continue when r.why is null or app.back_by_word($o$, $n$continue when r.why is null or r.kept is null and app.back_by_word($n$);
select pg_temp.patch_fn('app.offers_on_cars_out(timestamptz)'::regprocedure, $o$format('Offer another car for %s: the %s is not back', r.booking_number, app.vehicle_name(r.vehicle_id))$o$,
  $n$format(case when r.kept is null then 'Offer another car for %s: the %s is not back' else 'Offer another car for %s: the renter of the %s keeps it' end, r.booking_number, app.vehicle_name(r.vehicle_id))$n$);

-- ================================================================ 4. one price for the page, the renter and the agents
-- what the renter reads while a request still waits
create function app.extension_wait_words(p_booking uuid) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when w.why is null then null
              when v.p ? 'needs_move' then 'You keep the car. Somebody is booked on it after you, so we are moving them to a similar car first. Then you pay here.'
              when w.why like 'A licence%' then 'The driver''s licence we have on file ends before your new return. Upload the new one on your booking page, and we approve this.'
              when w.why like 'The coverage%' then 'The insurance proof we have on file ends before your new return. Upload the new one on your booking page, and we approve this.'
              else 'Our team is looking at it now. You pay here as soon as it is approved.' end
    from booking_extensions e
    cross join lateral (select app.extension_or_move(p_booking, app.preview_extension(p_booking, e.new_return_at)) as p offset 0) v
    cross join lateral (select app.extension_auto_refusal(p_booking, v.p) as why offset 0) w
   where e.booking_id = p_booking and e.status = 'requested' order by e.seq desc limit 1
$$;
select pg_temp.patch_fn('app.extension_offers(uuid,timestamptz)'::regprocedure, $o$  if v is null or b.id is null or$o$,
  $n$  if v -> 'open' ->> 'status' = 'requested' then v := jsonb_set(v, '{open,waits}', coalesce(to_jsonb(app.extension_wait_words(p_booking)), '"We are approving it now. Open this page again in a few minutes to pay."'::jsonb)); end if;   -- 7925
  if v is null or b.id is null or$n$);

-- get_booking: the open request and the price of each length, as the extend page shows them
create function app.booking_extension_facts(p_booking uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when b.status in ('on_rent', 'confirmed') and b.bill_to = 'renter' and b.booking_type <> 'owner' and (b.pickup_at <= now() or x.o -> 'open' <> 'null'::jsonb) then jsonb_build_object(
           'page', 'carmacars.ca/account/bookings/' || b.booking_number || '/extend', 'per_day_cents', x.o -> 'per_day_cents', 'refused', x.o -> 'message',
           'open', case when jsonb_typeof(x.o -> 'open') = 'object' then jsonb_build_object('new_return_at', x.o #> '{open,new_return_at}', 'total_cents', x.o #> '{open,total_cents}',
                          'state', case x.o #>> '{open,status}' when 'approved' then 'approved: the renter pays this amount on the page now' else 'waits: ' || (x.o #>> '{open,waits}') end) end,
           'prices', (select jsonb_agg(jsonb_build_object('length', p ->> 'label', 'new_return_at', p -> 'new_return_at', 'total_cents', p -> 'total_cents')) from jsonb_array_elements(x.o -> 'options') p
                       where (p ->> 'available')::boolean and p ->> 'fallback_to' is null)) end
    from bookings b cross join lateral (select app.extension_offers(b.id) as o offset 0) x where b.id = p_booking
$$;
select pg_temp.patch_fn('app.api_call_pre0732(text,text,jsonb,text)'::regprocedure, $o$      v_target := 'booking ' || (a ->> 'booking_number');
      v_result := app.api_booking_row(v_id);

    when 'update_booking', 'update_request' then$o$, $n$      v_target := 'booking ' || (a ->> 'booking_number');
      v_result := app.api_booking_row(v_id) || jsonb_build_object('extension', app.booking_extension_facts(v_id));   -- 7925

    when 'update_booking', 'update_request' then$n$);

-- ================================================================ 4b. delivery is never charged again on an extension (REQ-1474; the owner, Dec 29: "obviously don't charge delivery again")
-- the price of an added day: the booked price a day without the delivery and the pickup of the car, which happen once
create function app.booking_day_price(p_booking uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select a || jsonb_build_object('total_cents', t.total, 'hst_cents', (a ->> 'hst_cents')::bigint - o.hst, 'per_day_cents', round(t.total::numeric / greatest((a ->> 'days')::integer, 1))::bigint)
    from app.booking_all_in(p_booking) a
    cross join lateral (select coalesce(sum(x.amount_cents + x.hst_cents), 0)::bigint as total, coalesce(sum(x.hst_cents), 0)::bigint as hst from booking_line_items x
                         where x.booking_id = p_booking and x.charge_type in ('delivery', 'pickup') and x.stage = 'booking' and x.voided_at is null and x.charged_to_renter and x.extension_id is null) o
    cross join lateral (select greatest((a ->> 'total_cents')::bigint - o.total, 0) as total) t
$$;
revoke all on function app.booking_day_price(uuid) from public, anon, authenticated;
grant execute on function app.booking_day_price(uuid) to service_role;
select pg_temp.patch_fn('app.extension_all_in(uuid,numeric)'::regprocedure, 'a jsonb := app.booking_all_in(p_booking);', 'a jsonb := app.booking_day_price(p_booking);   -- 7925');
select pg_temp.patch_fn('app.extension_offers(uuid,timestamptz)'::regprocedure, '(app.booking_all_in(p_booking) ->> ''per_day_cents'')', '(app.booking_day_price(p_booking) ->> ''per_day_cents'')');
select pg_temp.patch_fn('app.preview_booking_change(uuid,jsonb)'::regprocedure, 'jsonb_build_object(''per_day_cents'', (a ->> ''per_day_cents'')::bigint', 'jsonb_build_object(''per_day_cents'', (app.booking_day_price(p_booking) ->> ''per_day_cents'')::bigint');
select pg_temp.patch_fn('app.booking_staff_edit_pre2370(uuid,jsonb)'::regprocedure, '(app.booking_all_in(b.id) ->> ''per_day_cents'')', '(app.booking_day_price(b.id) ->> ''per_day_cents'')');

-- an extension approved before this change and not paid yet gets the price without the delivery. A pay link that still works keeps the amount
-- the renter was shown (the card processor holds it); once it has lapsed, the next round of extensions_recheck lowers the price.
do $do$ begin execute format($f$
create function app.extensions_drop_delivery(p_now timestamptz default now()) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r record; v jsonb;
begin
  for r in select e.id, e.booking_id, e.new_return_at, e.total_cents from booking_extensions e join bookings b on b.id = e.booking_id
            where e.status = 'approved' and e.approved_at < %L and not coalesce(e.rolling, false) and b.bill_to = 'renter' and b.status in ('confirmed', 'on_rent') and b.return_at = e.previous_return_at
              and exists (select 1 from booking_line_items x where x.booking_id = b.id and x.charge_type in ('delivery', 'pickup') and x.stage = 'booking' and x.voided_at is null and x.charged_to_renter and x.amount_cents > 0)
              and not exists (select 1 from payment_requests p where p.extension_id = e.id and p.status = 'open' and p.expires_at > p_now) loop
    begin
      v := app.preview_extension(r.booking_id, r.new_return_at);
      if coalesce((v ->> 'total_cents')::bigint, 0) between 1 and r.total_cents - 1 then
        update booking_extensions set new_rental_charge_cents = (v ->> 'new_rental_charge_cents')::bigint, rental_difference_cents = (v ->> 'rental_difference_cents')::bigint, fees_difference_cents = (v ->> 'fees_difference_cents')::bigint,
          hst_cents = (v ->> 'hst_cents')::bigint, total_cents = (v ->> 'total_cents')::bigint, lines = v -> 'lines', regular_total_cents = (v ->> 'regular_total_cents')::bigint where id = r.id;
      end if;
    exception when others then raise warning '7925: an approved extension kept its price: %%', sqlerrm;
    end;
  end loop;
end $$ $f$, now()); end $do$;
revoke all on function app.extensions_drop_delivery(timestamptz) from public, anon, authenticated;
grant execute on function app.extensions_drop_delivery(timestamptz) to service_role;
select app.extensions_drop_delivery();

-- ================================================================ 5. a request left waiting, or one nobody can pay, is an error somebody sees
create function app.extension_watch(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r record; n integer := 0;
begin
  update tasks t set status = 'done', completed_at = now(), completion_note = 'The extension is approved, paid or over (7925)'
    from booking_extensions e
   where t.dedupe_key = 'extension_stuck:' || e.id and t.status in ('open', 'in_progress', 'waiting') and not (e.status = 'requested' or e.status = 'approved' and coalesce(e.total_cents, 0) <= 0);
  for r in select e.id, e.booking_id, b.booking_number, b.vehicle_id, b.renter_id, e.status, e.requested_by, e.requested_at, null::text as waits
             from booking_extensions e join bookings b on b.id = e.booking_id
            where not coalesce(e.rolling, false) and b.bill_to = 'renter' and b.booking_type <> 'owner' and not app.booking_is_test(b.id)
              and (e.status = 'requested' and e.requested_at < p_now - interval '10 minutes' or e.status = 'approved' and coalesce(e.total_cents, 0) <= 0)
              and not exists (select 1 from tasks t where t.dedupe_key = 'extension_stuck:' || e.id) loop
    begin
      r.waits := app.extension_wait_words(r.booking_id);
    exception when others then raise warning 'extension %: its reason could not be read: %', r.id, sqlerrm;
    end;
    -- the next renter is being moved, or the renter has to upload a paper: an hour
    continue when r.waits like any (array['You keep the car.%', 'The driver''s licence%', 'The insurance proof%'])
              and r.requested_at > p_now - interval '1 hour';
    perform app.raise_task(p_type => 'site_alert', p_title => format('%s cannot pay for its extension', r.booking_number),
      p_detail => case when r.status = 'approved' then 'It is approved with no price, so the page has nothing to pay. Approve it again with a price on the booking.'
                       else format('The request still waits for approval. The page tells the renter: "%s" Approve it on the booking, or settle what it names.', coalesce(r.waits, 'We are approving it now.')) end,
      p_booking => r.booking_id, p_vehicle => r.vehicle_id, p_renter => r.renter_id, p_due_at => p_now, p_priority => 'urgent', p_dedupe => 'extension_stuck:' || r.id);
    insert into client_errors (path, message, ua, user_id, kind)
    values ('/account/bookings/' || r.booking_number || '/extend', 'extension stuck: ' || case when r.status = 'approved' then 'approved with no price' else 'the request still waits for approval' end, 'server',
            (select u.id from users u where u.id = r.requested_by), 'server');
    n := n + 1;
  end loop;
  -- approved, a payment failed (the website logged it) and 10 minutes later it is still not paid, or the card page was opened and half an hour later
  -- nothing was paid: a person helps
  update tasks t set status = 'done', completed_at = now(), completion_note = 'The extension is paid or over (7925)'
    from booking_extensions e where t.dedupe_key = 'extension_pay:' || e.id and t.status in ('open', 'in_progress', 'waiting') and e.status <> 'approved';
  for r in select e.id, e.booking_id, b.booking_number, b.vehicle_id, b.renter_id, f.message
             from booking_extensions e join bookings b on b.id = e.booking_id
             cross join lateral (select * from (select substr(c.message, 23) as message, c.created_at from client_errors c where c.path = '/account/bookings/' || b.booking_number || '/extend' and c.message like 'extension pay failed: %'
                                    and c.created_at >= e.requested_at and c.created_at > p_now - interval '1 day'
                                  union all select 'The card page was opened and not finished.', p.created_at + interval '20 minutes' from payment_requests p
                                    where p.extension_id = e.id and p.completed_at is null and p.created_at > p_now - interval '1 day') y order by y.created_at limit 1) f
            where e.status = 'approved' and not app.booking_is_test(b.id) and f.created_at < p_now - interval '10 minutes'
              and not exists (select 1 from tasks t where t.dedupe_key = 'extension_pay:' || e.id) loop
    perform app.raise_task(p_type => 'site_alert', p_title => format('%s tried to pay for its extension and could not', r.booking_number),
      p_detail => format('The extension is approved and still unpaid. What happened: "%s" Send the renter a pay link or take an e-Transfer.', left(r.message, 200)),
      p_booking => r.booking_id, p_vehicle => r.vehicle_id, p_renter => r.renter_id, p_due_at => p_now, p_priority => 'urgent', p_dedupe => 'extension_pay:' || r.id);
    n := n + 1;
  end loop;
  return n;
end $$;
select pg_temp.patch_fn('app.offers_on_cars_out(timestamptz)'::regprocedure, $o$  perform app.extensions_after_move();   -- 7900$o$, $n$  perform app.extensions_after_move();   -- 7900
  perform app.extensions_recheck(p_now);   -- 7925
  perform app.extension_watch(p_now);$n$);

revoke all on function app.extension_licence_todo(uuid), app.extensions_recheck(timestamptz), app.extension_asked_until(uuid, timestamptz), app.car_kept_by(uuid, timestamptz, timestamptz, uuid),
  app.extension_wait_words(uuid), app.booking_extension_facts(uuid), app.extension_watch(timestamptz) from public, anon, authenticated;
grant execute on function app.extension_licence_todo(uuid), app.extensions_recheck(timestamptz), app.extension_asked_until(uuid, timestamptz), app.car_kept_by(uuid, timestamptz, timestamptz, uuid),
  app.extension_wait_words(uuid), app.booking_extension_facts(uuid), app.extension_watch(timestamptz) to service_role;
