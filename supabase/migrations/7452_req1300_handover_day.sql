-- 7452 (REQ-1300, Dec 24): the handover day.
--   1. A reading typed wrong at the check-out no longer makes a bill. 410,000 km typed for 41,000 was taken and wrote an overage line
--      of six figures. A reading that means more than 1,500 km a day is refused, in words, until the person confirms it.
--   2. A check-in nobody recorded stays on the field person's Today for a week. It showed on its own day only, so yesterday's missed
--      check-in vanished from the phone of the one person who could record it.
--   3. The check-ins and check-outs list says what each one still needs, and a late check-in no longer drops off it after 7 days.
--   4. A deposit in cash or by e-Transfer is twice the card deposit (3052 app.deposit_for_method). The field person's screen, and
--      Finance's task to collect the cash, said the card amount: $300 was asked for and $600 was recorded as received.
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '7452: the text to change was not found in %', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

create function app.odometer_doubt(p_booking uuid, p_km integer, p_at timestamptz default now()) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when p_km - b.odometer_out_km > 1500 * x.days then
           format('The odometer reads %s km more than at check-in, in %s day%s. Check the number. Is the check-in reading the wrong one? Tell Fleet',
                  to_char(p_km - b.odometer_out_km, 'FM999,999,999'), x.days, case when x.days = 1 then '' else 's' end) end
    from bookings b
    cross join lateral (select greatest(1, ceil(extract(epoch from (p_at - coalesce(b.handed_over_at, b.pickup_at))) / 86400))::integer as days) x
   where b.id = p_booking and b.odometer_out_km is not null
     and not exists (select 1 from booking_vehicle_swaps s where s.booking_id = b.id)
$$;
comment on function app.odometer_doubt(uuid, integer, timestamptz) is 'Why a check-out odometer reading is not believable (over 1,500 km a day), or null (7452, REQ-1300).';
revoke all on function app.odometer_doubt(uuid, integer, timestamptz) from public, anon, authenticated;
grant execute on function app.odometer_doubt(uuid, integer, timestamptz) to service_role;

select pg_temp.patch_fn('app.complete_return(uuid,uuid,jsonb,uuid,timestamptz)'::regprocedure, $o$  if d ->> 'cleanliness' = 'needs_cleaning'$o$, $n$  if coalesce(d ->> 'odometer_confirmed', '') <> 'true' and not app.override_skips(p_booking, 'odometer') then
    v_why := app.odometer_doubt(p_booking, coalesce(nullif(d ->> 'odometer_km', '')::numeric::integer,
               (select r.odometer_km from condition_reports r where r.booking_id = p_booking and r.kind = 'return' order by r.created_at desc limit 1)), p_now);
    if v_why is not null then raise exception '%', v_why using errcode = '23514'; end if;
  end if;
  if d ->> 'cleanliness' = 'needs_cleaning'$n$);

select pg_temp.patch_fn('app.handover_record_now(uuid,jsonb)'::regprocedure, $o$errcode = '23514'; end if;
    end if;
  else
    if b.status <> 'confirmed'$o$, $n$errcode = '23514'; end if;
    end if;
    if coalesce(p ->> 'odometer_confirmed', '') <> 'true' and not app.override_skips(b.id, 'odometer') and app.odometer_doubt(b.id, v_km, v_at) is not null then
      raise exception '%, or leave the odometer empty', app.odometer_doubt(b.id, v_km, v_at) using errcode = '23514';
    end if;
  else
    if b.status <> 'confirmed'$n$);

-- the renter's own return report, confirmed by staff: the same tick keeps a reading that was checked
select pg_temp.patch_fn('app.return_claim_decide_pre4730(uuid,jsonb)'::regprocedure, $o$'fuel_pct', v_fuel,$o$, $n$'fuel_pct', v_fuel, 'odometer_confirmed', p ->> 'odometer_confirmed',$n$);
-- the check-out compares its reading with the check-in's: only when that was this car (after a swap it is another car's odometer,
-- and the checklist would refuse a right reading as "below the check-in")
select pg_temp.patch_fn('app.field_read_0031(uuid,text,jsonb)'::regprocedure, $o$jsonb_build_object('odometer_km', v_pickup.odometer_km,$o$,
  $n$jsonb_build_object('odometer_km', case when v_pickup.vehicle_id = j.vehicle_id then v_pickup.odometer_km end,$n$);

select pg_temp.patch_fn('app.fx_today_pre1051(uuid,date)'::regprocedure, $o$from field_jobs j where j.assigned_to = p_user and j.status <> 'cancelled' and app.fx_job_day(j) = d;$o$,
$n$from field_jobs j where j.assigned_to = p_user and j.status <> 'cancelled'
     and (app.fx_job_day(j) = d
          -- not recorded yet: it stays on Today for a week (7452)
          or (d = app.today() and app.fx_job_day(j) between d - 7 and d - 1 and j.status <> 'done'
              and exists (select 1 from bookings b where b.id = j.booking_id
                            and ((b.status = 'confirmed' and j.kind in ('handover', 'delivery')) or (b.status = 'on_rent' and j.kind in ('return_check_in', 'pickup_from_renter'))))));$n$);

-- 4. the amount the renter hands over, on the screen and in Finance's task: the one that is recorded
select pg_temp.patch_fn('app.field_resolve_facts(uuid,uuid)'::regprocedure, $o$'deposit_cents', b.deposit_cents,$o$,
  $n$'deposit_cents', b.deposit_cents, 'deposit_offline_cents', app.deposit_for_method(b, 'cash'),$n$);
select pg_temp.patch_fn('app.fx_help_booking(uuid,jsonb)'::regprocedure, $o$'deposit_cents', b.deposit_cents,$o$,
  $n$'deposit_cents', b.deposit_cents, 'deposit_offline_cents', app.deposit_for_method(b, 'e_transfer'),$n$);
select pg_temp.patch_fn('app.field_deposit_offline(uuid,jsonb)'::regprocedure, 'app.fmt_money(b.deposit_cents)', $n$app.fmt_money(coalesce((v_out ->> 'amount_cents')::bigint, app.deposit_for_method(b, v_method)))$n$);
select pg_temp.patch_fn('app.field_deposit_offline(uuid,jsonb)'::regprocedure, $o$'amount_cents', b.deposit_cents$o$, $n$'amount_cents', coalesce((v_out ->> 'amount_cents')::bigint, app.deposit_for_method(b, v_method))$n$);

-- What stands between a booking and its check-in, as codes the screens put in words.
create function app.pickup_needs(p_booking uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select to_jsonb(array_remove(array[
           case when exists (select 1 from bookings o where o.vehicle_id = b.vehicle_id and o.id <> b.id and o.status = 'on_rent') then 'car_out' end,
           case when app.maint_handover_block(b.vehicle_id) is not null then 'service' end,
           case when not (e.x ->> 'agreement')::boolean then 'signature' end,
           case when not (e.x ->> 'licence')::boolean then 'id' end,
           case when not (e.x ->> 'deposit')::boolean then 'deposit' end,
           case when not exists (select 1 from field_jobs j where j.booking_id = b.id and j.kind in ('handover', 'delivery') and j.status <> 'cancelled' and j.assigned_to is not null) then 'nobody' end], null))
    from bookings b cross join lateral (select app.handover_essentials(b.id) x) e where b.id = p_booking
$$;
comment on function app.pickup_needs(uuid) is 'What a confirmed booking still needs before its check-in: car_out, service, signature, id, deposit, nobody (7452, REQ-1300).';
revoke all on function app.pickup_needs(uuid) from public, anon, authenticated;
grant execute on function app.pickup_needs(uuid) to service_role;

create or replace function app.handovers_due(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_days integer := least(14, greatest(0, coalesce(nullif(p ->> 'days', '')::integer, 3)));
begin
  if not app.user_may_handover(p_by) then raise exception 'Not permitted' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(t.x order by t.ts) from (
    select b.pickup_at ts, jsonb_build_object('booking_number', b.booking_number, 'kind', 'pickup', 'at', b.pickup_at, 'vehicle', app.vehicle_name(b.vehicle_id),
                              'plate', (select v.plate from vehicles v where v.id = b.vehicle_id),
                              'renter', (select r.legal_name from renters r where r.id = b.renter_id), 'late', b.pickup_at < now(),
                              'minutes_late', greatest(0, floor(extract(epoch from (now() - b.pickup_at)) / 60))::integer,
                              'ended', b.return_at < now(), 'needs', case when b.return_at < now() then '[]'::jsonb else app.pickup_needs(b.id) end) x
      from bookings b
     where b.status = 'confirmed' and not coalesce(b.is_placeholder, false) and b.pickup_at > now() - interval '60 days' and app.local_date(b.pickup_at) <= app.today() + v_days
    union all
    select b.return_at ts, jsonb_build_object('booking_number', b.booking_number, 'kind', 'return', 'at', b.return_at, 'vehicle', app.vehicle_name(b.vehicle_id),
                              'plate', (select v.plate from vehicles v where v.id = b.vehicle_id),
                              'renter', (select r.legal_name from renters r where r.id = b.renter_id), 'late', b.return_at < now(),
                              'minutes_late', greatest(0, floor(extract(epoch from (now() - b.return_at)) / 60))::integer,
                              'ended', false,
                              'needs', to_jsonb(array_remove(array[
                                -- the car is promised to the next renter within a day of this return
                                case when exists (select 1 from bookings n where n.vehicle_id = b.vehicle_id and n.id <> b.id and n.status = 'confirmed'
                                                    and n.pickup_at < greatest(b.return_at, now()) + interval '24 hours' and n.return_at > now()) then 'next_soon' end,
                                case when app.local_date(b.return_at) <= app.today() + 1 and not exists (select 1 from field_jobs j where j.booking_id = b.id
                                                    and j.kind in ('return_check_in', 'pickup_from_renter') and j.status <> 'cancelled' and j.assigned_to is not null) then 'nobody' end], null)))
      from bookings b
     where b.status = 'on_rent' and not coalesce(b.is_placeholder, false)) t), '[]'::jsonb);
end $$;
