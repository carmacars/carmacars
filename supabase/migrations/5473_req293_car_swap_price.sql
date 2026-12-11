-- 5473 (REQ-293; Nov 29): a car swap keeps the booked price, or adjusts it.
-- The owner (Nov 29 13:25): "When swapping a car, u should be able to keep the same price or adjust the price."
-- Before: app.car_change (0910, "Change the car" before pickup, Admin and staff) always took the new car's rate sheet, so a
-- swap to a cheaper or dearer car changed the rental, the per-trip fees (the Protection Plan) and the total; on CC-10600
-- the Protection Plan was reset by hand.
-- Now p.price:
--   keep    (the default) the booking keeps its rates, its rental charge and every per-trip fee; the total does not move.
--           If anything would still move the total, the change is refused and nothing is saved.
--   adjust  the new car's rate sheet (as before), or p.rental_charge_cents: a rental charge typed for the whole trip (kept
--           as the booking's custom price, with who and why).
-- The choice goes to the audit log, the booking history and the result. The renter's one email is as before (a new offer,
-- or the "Booking updated" email of a confirmed booking). A lower total on a paid booking only prepares the refund that
-- waits for approval and its To do (0910): money never goes out by itself.
-- app.car_change_preview: the same change, rolled back, for the form's "new total" line (ops_read car_change_preview).
-- No applied migration is edited: app.car_change is patched from its live definition (Nov 29). SCHEMA_MARKER 5473.
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '5473: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. app.car_change: keep or adjust
select pg_temp.patch_fn('app.car_change(uuid, jsonb)'::regprocedure,
  $o$  v_to_name text;
begin$o$,
  $n$  v_to_name text;
  -- 5473 (REQ-293): keep the same price (the default) or adjust it
  v_keep boolean := coalesce(nullif(btrim(coalesce(p ->> 'price', '')), ''), 'keep') = 'keep';
  v_typed bigint := nullif(btrim(coalesce(p ->> 'rental_charge_cents', '')), '')::bigint;
  v_fees0 jsonb;
  v_fees1 jsonb;
  v_fix jsonb;
begin
  if coalesce(nullif(btrim(coalesce(p ->> 'price', '')), ''), 'keep') not in ('keep', 'adjust') then
    raise exception 'Keep the same price or adjust it' using errcode = '22023';
  end if;
  if v_keep and v_typed is not null then raise exception 'Keep the same price takes no rental charge: choose Adjust the price to type one' using errcode = '22023'; end if;
  if v_typed is not null and v_typed < 0 then raise exception 'The rental charge is 0 or more' using errcode = '22023'; end if;$n$);

select pg_temp.patch_fn('app.car_change(uuid, jsonb)'::regprocedure,
  $o$  r := app.car_change_rental(b, v_to);$o$,
  $n$  r := case when v_keep then jsonb_build_object('rental_charge_cents', b.rental_charge_cents)
             when v_typed is not null then coalesce(app.car_change_rental(b, v_to), '{}'::jsonb) || jsonb_build_object('rental_charge_cents', v_typed)
             else app.car_change_rental(b, v_to) end;
  v_fees0 := (select coalesce(jsonb_object_agg(x.charge_type, x.amount_cents), '{}'::jsonb) from app.booking_per_trip_fees(b.id) x);$n$);

-- keep: the non-refundable discount is not worked out again (the rental does not change)
select pg_temp.patch_fn('app.car_change(uuid, jsonb)'::regprocedure,
  $o$      discount_cents = case when booking_type = 'non_refundable' then$o$,
  $n$      discount_cents = case when booking_type = 'non_refundable' and not v_keep then$n$);

-- adjust with a typed rental: kept as the booking's custom price (a later change of dates keeps its price a day)
select pg_temp.patch_fn('app.car_change(uuid, jsonb)'::regprocedure,
  $o$  perform set_config('app.car_change', '', true);
  perform app.sync_booking_price(b.id);$o$,
  $n$  if v_typed is not null then
    update bookings set custom_price_reason = 'Car changed: ' || v_reason, custom_price_by = p_by, custom_price_at = now() where id = b.id;
  end if;
  perform set_config('app.car_change', '', true);
  perform app.sync_booking_price(b.id);
  -- keep: each per-trip fee (the Protection Plan, say) back to what was booked, and the total must not have moved
  if v_keep then
    v_fees1 := (select coalesce(jsonb_object_agg(x.charge_type, x.amount_cents), '{}'::jsonb) from app.booking_per_trip_fees(b.id) x);
    select coalesce(jsonb_object_agg(k.key, k.value), '{}'::jsonb) into v_fix from jsonb_each(v_fees0) k where v_fees1 -> k.key is distinct from k.value;
    if v_fix <> '{}'::jsonb then
      perform app.booking_fees_change(p_by, jsonb_build_object('booking', b.id, 'lines', v_fix, 'reason', 'Car changed at the same price: ' || v_reason));
    end if;
    if (select total_due_at_booking_cents from bookings where id = b.id) is distinct from v_old_total then
      raise exception 'The price could not stay the same on the %: the total would be % instead of %. Nothing changed: choose Adjust the price, or ask an Admin',
        v_to_name, app.fmt_money((select total_due_at_booking_cents from bookings where id = b.id)), app.fmt_money(v_old_total) using errcode = '23514';
    end if;
  end if;$n$);

select pg_temp.patch_fn('app.car_change(uuid, jsonb)'::regprocedure,
  $o$                else 'The price stays the same.' end),$o$,
  $n$                else 'The price stays the same.' end
           || case when v_keep then ' Kept the same price.' when v_typed is not null then format(' Price adjusted: rental %s typed.', app.fmt_money(v_typed))
                   else ' Price adjusted to the new car''s rate sheet.' end),$n$);
select pg_temp.patch_fn('app.car_change(uuid, jsonb)'::regprocedure,
  $o$'refund_id', v_refund,
                                      'change_request_id', v_req, 'offer_version', v_version));$o$,
  $n$'refund_id', v_refund,
                                      'change_request_id', v_req, 'offer_version', v_version, 'price', case when v_keep then 'keep' else 'adjust' end, 'typed_rental_cents', v_typed));$n$);
select pg_temp.patch_fn('app.car_change(uuid, jsonb)'::regprocedure,
  $o$v_after || jsonb_build_object('reason', v_reason, 'refund_id', v_refund)$o$,
  $n$v_after || jsonb_build_object('reason', v_reason, 'refund_id', v_refund, 'price', case when v_keep then 'keep' else 'adjust' end, 'typed_rental_cents', v_typed)$n$);
select pg_temp.patch_fn('app.car_change(uuid, jsonb)'::regprocedure,
  $o$    'change_request_id', v_req, 'offer_version', v_version);
end$o$,
  $n$    'change_request_id', v_req, 'offer_version', v_version, 'price', case when v_keep then 'keep' else 'adjust' end);
end$n$);

-- ================================================================ 2. the preview: the change done and rolled back
create function app.car_change_preview(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb;
  v_msg text;
  v_det text;
begin
  begin
    v := app.car_change(p_by, coalesce(p, '{}'::jsonb) || jsonb_build_object('reason', 'Preview of the change'));
    v := jsonb_build_object('old_total_cents', (v ->> 'old_total_cents')::bigint, 'total_cents', (v ->> 'total_cents')::bigint,
      'difference_cents', (v ->> 'difference_cents')::bigint,
      'refund_cents', case when v ->> 'refund_id' is not null then -(v ->> 'difference_cents')::bigint else 0 end,
      'open_cents', coalesce((v ->> 'open_cents')::bigint, 0), 'price', v ->> 'price');
    raise exception using errcode = 'P0001', message = 'car_change_preview', detail = v::text;
  exception when sqlstate 'P0001' then
    get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail;
    if v_msg = 'car_change_preview' then return v_det::jsonb; end if;
    raise;
  end;
end $$;
revoke all on function app.car_change_preview(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.car_change_preview(uuid, jsonb) to service_role;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5473;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare p_ jsonb := coalesce(p, '{}'::jsonb);
begin
  if p_call = 'ops_read' and p_name = 'car_change_preview' then
    if p_ ? '_va' then perform set_config('app.va_active', coalesce(p_ ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return app.car_change_preview(p_user, p_ - '_va');
  end if;
  return app.door_pre5473(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5473(uuid, text, text, text, jsonb)'::regprocedure);
revoke all on function app.door_pre5473(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function app.door_pre5473(uuid, text, text, text, jsonb) to service_role;
