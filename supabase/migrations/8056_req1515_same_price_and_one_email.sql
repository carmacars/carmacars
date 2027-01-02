-- 8056. REQ-1515: a request made by type promises "a similar car at the same price". The site's own move (app.car_type_move)
-- kept the price; a car changed by an agent or a person (app.adjust_booking) was priced at the new car's rates and the offer
-- went out dearer. Now the change keeps the first rates, deposit and kilometres when the new car costs more, unless a person types a price.
-- REQ-1420: "We have your request, get your offer now" waited a few minutes to be joined with other emails, and the ready
-- offer was joined to it. The offer now replaces the waiting request email (and its waiting text).
create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '8056: % is not as expected near: %', p_fn, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.adjust_booking_0016(uuid,uuid,jsonb,text)'::regprocedure,
$o$  v_owner boolean; v_confirmed boolean;
begin$o$, $n$  v_owner boolean; v_confirmed boolean; v_same boolean := false;
begin$n$);
select pg_temp.patch_fn('app.adjust_booking_0016(uuid,uuid,jsonb,text)'::regprocedure,
$o$      raise exception 'The vehicle has no rates set' using errcode = '23514';
    end if;
    if rc.id is not null then$o$, $n$      raise exception 'The vehicle has no rates set' using errcode = '23514';
    end if;
    -- 8056: booked by type, another car of the type: the first price stays when the new car costs more
    v_same := rc.id is not null and not v_owner and b.status = 'requested' and b.bill_to = 'renter' and v_vehicle <> b.vehicle_id
      and b.request_details ->> 'category' is not null and app.car_type_keeps(b, v_vehicle)
      and (rc.deposit_cents > b.deposit_cents
           or (select c.rental_charge_cents from public.calc_rental_charge(v_pickup, public.calc_billable_days(v_pickup, v_return), rc.daily_rate_cents, rc.weekend_rate_cents, rc.weekly_rate_cents, rc.monthly_rate_cents, 'America/Toronto', rc.multi_day_rate_cents) c)
            > (select c.rental_charge_cents from public.calc_rental_charge(v_pickup, public.calc_billable_days(v_pickup, v_return), b.daily_rate_cents, b.weekend_rate_cents, b.weekly_rate_cents, b.monthly_rate_cents, 'America/Toronto', b.multi_day_rate_cents) c));
    if rc.id is not null and not v_same then$n$);
select pg_temp.patch_fn('app.adjust_booking_0016(uuid,uuid,jsonb,text)'::regprocedure,
$o$  perform app.log_booking_event(p_booking, 'adjusted',$o$, $n$  if v_same then
    update bookings set request_details = request_details || jsonb_build_object('category_moved', v_vehicle, 'category_first_car', coalesce(b.request_details ->> 'category_first_car', app.vehicle_name(b.vehicle_id))) where id = p_booking;
  end if;
  perform app.log_booking_event(p_booking, 'adjusted',$n$);

-- a price typed before stays too, and an agent never makes it dearer for the same days (the fees of another car)
select pg_temp.patch_fn('app.adjust_booking(uuid,uuid,jsonb,text)'::regprocedure,
$o$    if b.vehicle_id = b0.vehicle_id and b.pickup_at$o$, $n$    if (b.vehicle_id = b0.vehicle_id or b0.request_details ->> 'category' is not null and app.car_type_keeps(b0, b.vehicle_id) and b.rental_charge_cents > b0.rental_charge_cents) /* 8056 */ and b.pickup_at$n$);
select pg_temp.patch_fn('app.adjust_booking(uuid,uuid,jsonb,text)'::regprocedure,
$o$jsonb_build_object('cleared', true));
    end if;
  end if;
end$o$, $n$jsonb_build_object('cleared', true));
    end if;
  end if;
  -- 8056
  if b0.request_details ->> 'category' is not null and b.vehicle_id <> b0.vehicle_id and b.pickup_at = b0.pickup_at and b.return_at = b0.return_at and app.is_agent_user(p_by)
     and (select x.total_due_at_booking_cents > b0.total_due_at_booking_cents from bookings x where x.id = p_booking) then
    raise exception 'This renter booked by type at %, and this car would cost more. Choose another car of that type', app.fmt_money(b0.total_due_at_booking_cents) using errcode = '23514';
  end if;
end$n$);

-- the waiting text of a request, when its offer is ready: not sent; texts joined to it go on their own
create function app.request_text_drop(p_booking uuid) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v uuid;
begin
  for v in select id from phone_outbox where booking_id = p_booking and sms_kind = 'renter_request_received' and status = 'queued' for update loop
    update phone_outbox set status = 'skipped', status_reason = 'not sent: no longer relevant: the offer is ready' where id = v;
    update phone_outbox set status = 'queued', merged_into = null, hold_until = null, send_after = greatest(send_after, now()), status_reason = null where merged_into = v and status = 'merged';
  end loop;
end $$;
revoke all on function app.request_text_drop(uuid) from public, anon, authenticated;
grant execute on function app.request_text_drop(uuid) to service_role;

select pg_temp.patch_fn('app.outbox_merge_hold()'::regprocedure,
$o$  if new.status <> 'queued' or nullif(btrim$o$, $n$  if new.code = 'renter_offer_ready' and new.booking_id is not null and (new.sms_planned or new.status = 'queued' and nullif(btrim(coalesce(new.to_address, '')), '') is not null) then
    perform app.request_text_drop(new.booking_id);   -- 8056
  end if;
  if new.status <> 'queued' or nullif(btrim$n$);
select pg_temp.patch_fn('app.outbox_merge_hold()'::regprocedure,
$o$  if h.id is not null then
    new.status := 'merged'; new.merged_into := h.id;
    new.status_reason := format('Sent in one email with %s', h.code);$o$, $n$  -- 8056: the offer says it all: a request email still waiting is not sent beside it (and one that comes after the offer is not either)
  if h.id is not null and new.code = 'renter_request_received' and exists (select 1 from notification_outbox o
       where o.code = 'renter_offer_ready' and (o.id = h.id or o.merged_into = h.id) and o.status in ('queued', 'merged') and o.sent_at is null) then
    new.status := 'skipped'; new.sms_planned := false; new.status_reason := 'The offer is ready: the offer email says it';
    return new;
  end if;
  if h.id is not null and new.code = 'renter_offer_ready' then
    update notification_outbox o set status = 'skipped', merged_into = null, status_reason = 'The offer is ready: the offer email says it', updated_at = now()
     where o.code = 'renter_request_received' and (o.id = h.id or o.merged_into = h.id) and o.status in ('queued', 'merged') and o.sent_at is null;
    if h.code = 'renter_request_received' then   -- it led the email: what waited with it goes on its own
      perform app.outbox_merge_detach(o.id) from notification_outbox o where o.merged_into = h.id and o.status = 'merged' and o.sent_at is null;
      h := null;
    end if;
  end if;
  if h.id is not null then
    new.status := 'merged'; new.merged_into := h.id;
    new.status_reason := format('Sent in one email with %s', h.code);$n$);
