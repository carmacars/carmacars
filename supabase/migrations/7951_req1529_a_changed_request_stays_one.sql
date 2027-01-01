-- REQ-1529 (the owner, Jan 1 2027): "every time an agent is changing a request, it shows up as a new request, which isn't correct either."
-- Cause: an agent (or staff) moving a renter to another car used "Make an offer", which always made a second booking beside the
-- request, and the alert for a new request goes out for every booking made. So one renter had two or more entries, each announced
-- as new. Now an offer for a renter whose request is still open changes that request, and only a request a renter sends is "new".

create function pg_temp.patch_fn(p_fn text, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn::regprocedure);
begin
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '7951: % does not hold once: %', p_fn, left(p_old, 90); end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1. "New request" is for a request that came in: not for an offer staff made, nor for one that went back to requested for an edit
select pg_temp.patch_fn('app.booking_requested_alert()', $o$if tg_op = 'UPDATE' and old.status::text = 'requested' then return null; end if;$o$,
  $n$if tg_op = 'UPDATE' or coalesce(current_setting('app.offer_direct', true), '') = 'on' then return null; end if;$n$);

-- 2. the request or offer of this renter that an offer for these dates is about: the same trip (the dates meet, or the pickup
-- moves by three days at most). An accepted offer waiting for payment is left alone: staff change that one from the booking
create function app.renter_open_request(p_renter uuid, p_vehicle uuid, p_pickup timestamptz, p_return timestamptz) returns uuid
language sql stable security definer set search_path = public, app, pg_temp as $$
  select b.id from bookings b
   where b.renter_id = p_renter and b.booking_type = 'standard' and b.bill_to = 'renter' and not coalesce(b.is_placeholder, false)
     and b.status in ('requested', 'offered')
     and (tstzrange(b.pickup_at, b.return_at, '[)') && tstzrange(p_pickup, p_return, '[)') or abs(extract(epoch from b.pickup_at - p_pickup)) <= 3 * 86400)
   order by tstzrange(b.pickup_at, b.return_at, '[)') && tstzrange(p_pickup, p_return, '[)') desc, (b.vehicle_id = p_vehicle) desc, b.requested_at desc nulls last
   limit 1
$$;
revoke all on function app.renter_open_request(uuid, uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function app.renter_open_request(uuid, uuid, timestamptz, timestamptz) to service_role;

-- 3. an offer for that renter changes the open request (same number, its history kept); separate_rental true makes a second one
create function app.staff_offer_change_or_create(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_from timestamptz := nullif(p ->> 'pickup_at', '')::timestamptz;
  v_to timestamptz := nullif(p ->> 'return_at', '')::timestamptz;
  v_car uuid := nullif(p ->> 'vehicle_id', '')::uuid;
  v_renter uuid := nullif(p ->> 'renter_id', '')::uuid;
  v_role text := app.offer_role(p_by);
  b bookings;
  v_changes jsonb;
  v_out jsonb;
  v_was text;
  v_quote uuid := case when jsonb_typeof(p #> '{line_overrides,coverage_sold}') = 'number' then null else nullif(p ->> 'rentalcover_quote_id', '')::uuid end;
  v_send jsonb;
  v_preview boolean := coalesce((p ->> 'preview')::boolean, false);
  v_option integer := nullif(p ->> 'coverage_option', '')::integer;
begin
  -- a price preview of a change is priced as the change it will be (the request's own fees and discounts stay), then rolled back
  p := p - 'preview';
  if (coalesce((p ->> 'draft')::boolean, false) and not v_preview) or coalesce((p ->> 'separate_rental')::boolean, false) or v_role is null or v_car is null or v_from is null or v_to is null then
    return app.staff_offer_create_pre2370(p_by, p - 'separate_rental');
  end if;
  if v_renter is null then v_renter := (app.renter_match(lower(nullif(btrim(coalesce(p #>> '{renter,email}', '')), '')), nullif(btrim(coalesce(p #>> '{renter,mobile}', '')), ''))).id; end if;
  select * into b from bookings where id = app.renter_open_request(v_renter, v_car, v_from, v_to) for update;
  if b.id is null then return app.staff_offer_create_pre2370(p_by, p - 'separate_rental'); end if;
  if exists (select 1 from renters r where r.id = v_renter and r.is_blocked) then
    raise exception 'This renter is blocked from renting: an Admin must lift the block first' using errcode = '23514'; end if;
  if v_role <> 'admin' and (p ? 'deposit_cents' or coalesce(p -> 'changes', '{}'::jsonb) ? 'deposit_cents') then raise exception 'Only an Admin changes the deposit' using errcode = '42501'; end if;
  if v_role <> 'admin' then perform app.va_guard_booking_edit(v_role, p); perform app.va_delegate(p_by); end if;

  v_was := format('%s, %s to %s', app.vehicle_name(b.vehicle_id), app.fmt_time(b.pickup_at), app.fmt_time(b.return_at));
  perform set_config('app.offer_revising', 'on', true);
  perform app.offer_reopen_for_edit(b.id, p_by);
  if v_option is not null and v_option is distinct from b.coverage_option then
    update bookings set coverage_option = v_option, coverage_confirmed_at = null where id = b.id;
  end if;
  v_changes := coalesce(p -> 'changes', '{}'::jsonb) || jsonb_build_object('vehicle_id', v_car, 'pickup_at', v_from, 'return_at', v_to)
    || case when p ? 'deposit_cents' then jsonb_build_object('deposit_cents', (p ->> 'deposit_cents')::bigint) else '{}'::jsonb end
    || case when nullif(p ->> 'rental_charge_cents', '') is not null
            then jsonb_strip_nulls(jsonb_build_object('rental_charge_cents', p -> 'rental_charge_cents', 'price_tax', p -> 'price_tax', 'price_reason', p -> 'price_reason')) else '{}'::jsonb end;
  v_send := jsonb_strip_nulls((p - 'rentalcover_quote_id' - 'renter' - 'renter_id' - 'vehicle_id' - 'pickup_at' - 'return_at' - 'changes' - 'deposit_cents' - 'rental_charge_cents' - 'price_tax'
      - 'price_reason' - 'pickup_location' - 'return_location' - 'separate_rental' - 'sales_choice' - 'source' - 'coverage_option' - 'draft')
    || jsonb_build_object('booking', b.id, 'changes', v_changes, 'send', not v_preview, 'internal_note', case when nullif(btrim(coalesce(p ->> 'note', '')), '') is not null then concat_ws(E'\n', nullif(btrim(b.notes), ''), btrim(p ->> 'note')) end,
      'places', case when p ? 'pickup_location' or p ? 'return_location' then jsonb_strip_nulls(jsonb_build_object('pickup_location', p -> 'pickup_location', 'return_location', p -> 'return_location')) end,
      'lead_time', case when coalesce(current_setting('app.short_notice_waive', true), '') <> '' then jsonb_build_object('bps', 0) end,
      'note', left('The request was changed. Before: ' || v_was, 400),
      'expires_at', coalesce((p ->> 'expires_at')::timestamptz, now() + make_interval(hours => (app.settings()).offer_expiry_hours))));
  if v_quote is not null then  -- priced from the quote before it goes out, as a new offer is
    perform app.offer_revise(p_by, v_send || jsonb_build_object('send', false, 'notify', false));
    perform app.rentalcover_apply(b.id, v_quote);
    v_send := (v_send - 'internal_note' - 'places' - 'lead_time') || jsonb_build_object('changes', '{}'::jsonb);
  end if;
  v_out := app.offer_revise(p_by, v_send);
  if v_preview then return v_out; end if;
  if nullif(p ->> 'sales_choice', '') is not null then perform app.offer_sales_choice(p_by, b.id, p ->> 'sales_choice'); end if;
  -- an offer is out: nobody is asked to review the request any more
  update tasks set status = 'done', completed_at = now(), completed_by = p_by
   where booking_id = b.id and task_type = 'booking_request' and status in ('open', 'in_progress', 'waiting');
  select * into b from bookings where id = b.id;
  return v_out || jsonb_build_object('renter_id', b.renter_id, 'total_cents', b.total_due_at_booking_cents, 'due_cents', b.renter_due_at_booking_cents, 'expires_at', b.offer_expires_at,
    'renter_existing', true, 'sales_sourced', b.sales_sourced, 'price_flags', to_jsonb(b.price_flags), 'changed_request', true, 'request_before', v_was);
end $$;
revoke all on function app.staff_offer_change_or_create(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.staff_offer_change_or_create(uuid, jsonb) to service_role;
do $do$
declare d text := pg_get_functiondef('app.staff_offer_create_pre5770(uuid,jsonb)'::regprocedure);
begin
  if position('app.staff_offer_create_pre2370(' in d) = 0 then raise exception '7951: staff_offer_create_pre5770 changed'; end if;
  execute replace(d, 'app.staff_offer_create_pre2370(', 'app.staff_offer_change_or_create(');
end $do$;

select pg_temp.patch_fn('app.staff_offer_preview(uuid,jsonb)', $o$jsonb_build_object('draft', true, 'sales_choice'$o$, $n$jsonb_build_object('draft', true, 'preview', true, 'sales_choice'$n$);

-- 4. The owner, Jan 1 2027: "Why am I getting a bunch of agent answered alerts". Every task given to an agent told whoever gave it
-- that the agent was finished, on the phone too, and threads gave many under the Admin's sign-in. A finished task now only shows on
-- the Agent desk. One that needs a person makes its To do, as before, and that is the one alert.
do $do$
declare
  v_fn text := (select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'app' and p.prokind = 'f' and p.prosrc ~ 'insert into notifications[^;]*staff_agent_answer');
  d text := pg_get_functiondef(v_fn::regprocedure);
  e text := regexp_replace(d, E'\\n  if e\\.source in \\(''staff'', ''undo''\\) and e\\.asked_by is not null then\\s+insert into notifications[^;]*staff_agent_answer[^;]*;\\s+end if;', '');
begin
  if v_fn is null or e = d then raise exception '7951: the agent answer notice was not found'; end if;
  execute e;
end $do$;
update notification_catalogue set is_enabled = false, trigger_text = 'Off since 7951: a finished agent task shows on the Agent desk only' where code = 'staff_agent_answer';

-- 5. the task after "It's taken" (7935) said to decline the old request after the new offer: that is the same booking now
select pg_temp.patch_fn('app.partner_car_answer(uuid,jsonb)', $o$ Then decline_request the old request with silent true (withdraw_offer first when it has an open offer). None fits$o$,
  $n$ That changes their request to the new car under the same booking number: never decline or withdraw it. None fits$n$);
