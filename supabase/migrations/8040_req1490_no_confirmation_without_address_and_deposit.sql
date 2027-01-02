-- 8040 (REQ-1490, the owner, Dec 30 2026: "Make sure these mistakes don't happen and correct it urself"): a delivery booking was entered without
-- its address; four minutes later the renter had our office as the pickup place and a deposit link.
--   1. While a delivery booking has no address, or no deposit amount, its confirmation, its pickup emails and texts and its deposit link wait.
--      Staff get one To do that says what is missing. When it is saved they go out by themselves, with the right place, and the To do closes.
--      The pay page and a payment on this device are not touched, nor is any other booking.
--   2. A new deposit on an insurer rental no longer adds a line. The daily licence fee (VLF) of Program settings is kept on the rental from its
--      start without a line; the next edit of any kind priced the booking again and billed it. An edit of the deposit alone prices nothing now.
-- Sends nothing and changes no booking by itself.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '8040: % is not where it was: %', p_sig, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

-- what a delivery still misses before the renter is told anything about the pickup; null when nothing, or when it is not a delivery.
-- A deposit of $0 counts as given once an Admin waived it or chose "no deposit" (the rule of the handover, 0019).
create function app.delivery_missing(b bookings) returns text
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select nullif(concat_ws(' and ',
      case when not (b.pickup_location_kind is not distinct from 'airport' and b.pickup_airport_id is not null)
             and (btrim(coalesce(b.pickup_place, '')) = '' or lower(btrim(b.pickup_place)) = lower(btrim(coalesce((app.settings()).company_address, '')))) then 'the delivery address' end,
      case when coalesce(b.deposit_cents, 0) <= 0 and b.deposit_waived_at is null and b.deposit_pay_method is distinct from 'none' then 'the deposit amount' end), '')
   where b.pickup_method = 'delivered' and b.status in ('offered', 'tentative', 'pending_payment', 'confirmed')
     and b.booking_type <> 'owner' and not coalesce(b.is_placeholder, false)
$$;

-- the one To do of a booking, kept in step with what is missing
create function app.delivery_todo(b bookings) returns void
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  v_missing text := app.delivery_missing(b);
  v_key text := 'delivery_details:' || b.id;
  v_title text := format('Delivery %s: add %s', b.booking_number, v_missing);
  v_detail text := format('The renter has no confirmation, pickup message or deposit link yet, because this delivery has no %s. Add it with Edit booking: they then go out by themselves.%s',
                          replace(replace(v_missing, 'the ', ''), ' and ', ' and no '),
                          case when v_missing like '%deposit%' then ' An Admin sets the deposit, or waives it.' else '' end);
begin
  if v_missing is null then
    update tasks set status = 'done', completed_at = now(), completion_note = 'The delivery details are on the booking'
     where dedupe_key = v_key and status in ('open', 'in_progress', 'waiting');
  elsif exists (select 1 from tasks where dedupe_key = v_key and status in ('open', 'in_progress', 'waiting')) then
    update tasks set title = v_title, detail = v_detail where dedupe_key = v_key and status in ('open', 'in_progress', 'waiting') and title <> v_title;
  else
    perform app.raise_task(p_type => 'staff_task', p_title => v_title, p_detail => v_detail, p_booking => b.id, p_renter => b.renter_id, p_related_table => 'bookings', p_related_id => b.id,
      p_due_at => now(), p_priority => 'high', p_dedupe => v_key, p_queue => case when v_missing = 'the delivery address' then 'cs' else 'admin' end);
  end if;
end $$;

-- 1. the messages: the event waits, so the email and the text are written with the place that is right by then
select pg_temp.patch_fn('app.process_events_pre0827(integer,timestamptz)'::regprocedure, $o$    v_base := coalesce(e.dedupe_key,$o$,
  $n$    if e.entity = 'booking' and e.code in ('renter_booking_confirmed', 'renter_rental_added', 'renter_booking_reminder', 'renter_pickup_soon', 'renter_pickup_details')
       and exists (select 1 from bookings b where b.id = e.entity_id and app.delivery_missing(b) is not null) then   -- 8040
      perform app.delivery_todo(b) from bookings b where b.id = e.entity_id;
      update app_events set processed_at = p_now, process_note = 'waits for the delivery details' where id = e.id;
      v_n := v_n + 1;
      continue;
    end if;
    v_base := coalesce(e.dedupe_key,$n$);

create function app.delivery_details_follow() returns trigger
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  if app.delivery_missing(old) is null then return null; end if;
  if app.delivery_missing(new) is null and new.status = 'confirmed' and new.pickup_at > now() - interval '1 day' then
    -- the confirmation always, also just after a pickup of today; the pickup details until the pickup; a reminder only while it is fresh
    -- ("tomorrow" is not said the next day)
    update app_events set processed_at = null, process_note = null
     where entity = 'booking' and entity_id = new.id and process_note = 'waits for the delivery details'
       and (code in ('renter_booking_confirmed', 'renter_rental_added') or new.pickup_at > now() and (code = 'renter_pickup_details' or created_at > now() - interval '6 hours'));
  end if;
  if app.delivery_missing(new) is null or exists (select 1 from tasks where dedupe_key = 'delivery_details:' || new.id and status in ('open', 'in_progress', 'waiting')) then
    perform app.delivery_todo(new);
  end if;
  return null;
end $$;

-- the deposit link: the automatic one, and one that staff text, email or copy. On this device and on the reader the card is taken as before
select pg_temp.patch_fn('public.server_deposit_link_payreq(uuid,text)'::regprocedure, $o$  if exists (select 1 from payment_requests q where q.booking_id = b.id and q.channel = 'auto'$o$,
  $n$  if app.delivery_missing(b) is not null then   -- 8040
    perform app.delivery_todo(b);
    return jsonb_build_object('ok', false, 'reason', 'the delivery details are missing');
  end if;
  if exists (select 1 from payment_requests q where q.booking_id = b.id and q.channel = 'auto'$n$);
select pg_temp.patch_fn('app.payreq_create(uuid,jsonb)'::regprocedure, $o$begin
$o$, $n$declare v_missing text;
begin
  if p ->> 'kind' = 'hold' and p ->> 'channel' in ('text', 'email', 'link') then   -- 8040
    select app.delivery_missing(b) into v_missing from bookings b where b.id::text = coalesce(p ->> 'booking_id', p ->> 'booking') or b.booking_number = upper(btrim(coalesce(p ->> 'booking', '')));
    if v_missing is not null then
      raise exception 'This is a delivery: add % to the booking first (Edit booking), then send the deposit link', v_missing using errcode = '23514';
    end if;
  end if;
$n$);

-- 2. an edit of the deposit alone prices nothing
select pg_temp.patch_fn('app.booking_staff_edit_pre1066(uuid,jsonb)'::regprocedure, $o$  perform app.sync_booking_price(b.id);
  -- each fee$o$, $n$  if c - 'deposit_cents' - 'notes' <> '{}'::jsonb or not c ? 'deposit_cents' then perform app.sync_booking_price(b.id); end if;   -- 8040
  -- each fee$n$);

revoke all on function app.delivery_missing(bookings), app.delivery_todo(bookings), app.delivery_details_follow() from public, anon, authenticated;
grant execute on function app.delivery_missing(bookings), app.delivery_todo(bookings), app.delivery_details_follow() to service_role;

create trigger bookings_delivery_details after update of pickup_place, pickup_method, pickup_location_kind, pickup_airport_id, deposit_cents, deposit_waived_at, deposit_pay_method, status on bookings
  for each row when (old.pickup_method = 'delivered') execute function app.delivery_details_follow();
