-- 7684: REQ-1335, a paid extension is never billed a second time by a later change of the booking.
--
-- app.confirm_extension_payment puts the added days on lines of their own (stage 'extension') and also raises the booking's
-- rental charge by them. app.sync_booking_price then priced the whole raised rental, and every per-day fee for all days, on the
-- booking's own lines, so any later fee change billed the added days again and the renter was told they owe them (found
-- Dec 25 2026 in a review; no live booking showed it).
-- Now the booking's own lines are priced without what its extension lines hold: the rental less their rental, and the days less
-- their days. A charge put on after the extension (a driver, the Protection Plan) still covers every day, because the extension
-- was sold without it. An insurer's extension line holds the rental alone, so the daily fees keep all days there.
-- A booking without extension lines is priced exactly as before. No live row is changed here.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '7684: % is not the version this patch was written for', p_sig; end if;
  execute replace(d, p_old, p_new);
end $$;

-- app.price_lines for a booking's own lines (stage 'booking'): p_spec is the whole booking, extensions included
create function app.price_own_lines(p_booking uuid, p_spec jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  v_rental bigint;
  v_promo bigint;
  v_count integer;
  v_whole jsonb := app.price_lines(p_spec);
  v_out jsonb;
  v_cut interval;
  v_all interval;
  v_priced jsonb := '{}'::jsonb;
  v_lines jsonb := '[]'::jsonb;
  l jsonb;
  k text;
begin
  select count(*), coalesce(sum(li.amount_cents) filter (where li.charge_type = 'rental_charge'), 0),
         coalesce(-sum(li.amount_cents) filter (where li.charge_type = 'promo_discount'), 0)
    into v_count, v_rental, v_promo
    from booking_line_items li where li.booking_id = p_booking and li.stage = 'extension' and li.voided_at is null;
  if v_count = 0 or (p_spec ->> 'rental_charge_cents') is null then return v_whole; end if;
  select * into b from bookings where id = p_booking;
  v_rental := greatest((p_spec ->> 'rental_charge_cents')::bigint - v_rental, 0);
  p_spec := p_spec || jsonb_build_object('rental_charge_cents', v_rental,
    -- a price agreed with the tax in it is that price again once the extension is taken out
    'rental_charge_with_tax_cents', case when p_spec ->> 'price_tax' = 'included' and v_rental = app.price_before_tax(b.price_with_tax_cents, b.hst_bps)
                                         then b.price_with_tax_cents end);
  select coalesce(sum(x.added), interval '0') into v_all from app.extensions_billed(p_booking) x;
  for l in select value from jsonb_array_elements(v_whole -> 'lines') loop
    k := l ->> 'charge_type';
    -- the days this charge leaves to the extensions: those sold while it was on the booking (their price holds it)
    if k in ('rental_charge', 'lead_time', 'price_limit', 'occasion_discount', 'non_refundable_discount', 'staff_discount', 'promo_discount', 'delivery', 'pickup') then
      v_cut := v_all;
    else
      select coalesce(sum(x.added), interval '0') into v_cut from app.extensions_billed(p_booking) x
       where app.extension_holds(p_booking, x.extension_id, x.sold_at, x.all_in, k, (l ->> 'driver_id')::uuid,
                                 (select a.addon_id from booking_addons a where a.id = nullif(l ->> 'booking_addon_id', '')::uuid));
    end if;
    if not v_priced ? v_cut::text then
      v_priced := v_priced || jsonb_build_object(v_cut::text, app.price_lines(p_spec || jsonb_build_object('return_at',
        greatest((p_spec ->> 'return_at')::timestamptz - v_cut, (p_spec ->> 'pickup_at')::timestamptz + interval '1 day'))));
    end if;
    if v_cut = v_all then continue; end if;   -- taken from the base price below
    v_lines := v_lines || coalesce((select jsonb_agg(x) from jsonb_array_elements(v_priced -> v_cut::text -> 'lines') x
      where x ->> 'charge_type' = k and x ->> 'driver_id' is not distinct from l ->> 'driver_id'
        and nullif(x ->> 'booking_addon_id', '') is not distinct from nullif(l ->> 'booking_addon_id', '')), '[]'::jsonb);
  end loop;
  v_out := coalesce(v_priced -> v_all::text, app.price_lines(p_spec || jsonb_build_object('return_at',
    greatest((p_spec ->> 'return_at')::timestamptz - v_all, (p_spec ->> 'pickup_at')::timestamptz + interval '1 day'))));
  select coalesce(jsonb_agg(x.value order by x.ord), '[]'::jsonb) || v_lines into v_lines
    from jsonb_array_elements(v_out -> 'lines') with ordinality x(value, ord)
   where not exists (select 1 from jsonb_array_elements(v_lines) y where y ->> 'charge_type' = x.value ->> 'charge_type'
           and y ->> 'driver_id' is not distinct from x.value ->> 'driver_id'
           and nullif(y ->> 'booking_addon_id', '') is not distinct from nullif(x.value ->> 'booking_addon_id', ''));
  return v_out || jsonb_build_object('lines', v_lines, 'promo_discount_cents', coalesce((v_out ->> 'promo_discount_cents')::bigint, 0) + v_promo)
    || (select jsonb_build_object('subtotal_cents', s.amt, 'hst_cents', s.hst, 'total_cents', s.amt + s.hst)
          from (select coalesce(sum((x ->> 'amount_cents')::bigint), 0) as amt, coalesce(sum((x ->> 'hst_cents')::bigint), 0) as hst
                  from jsonb_array_elements(v_lines) x) s);
end $$;
-- the paid extensions of a booking that stand on lines of their own: the time each added and when its price was set (approved:
-- a charge put on between that and the payment is not in the price paid, so it covers those days itself)
-- all_in: sold at the booking's price a day with every charge in it (a renter's); otherwise charge by charge (an insurer's rental)
create function app.extensions_billed(p_booking uuid) returns table (extension_id uuid, added interval, added_days integer, sold_at timestamptz, all_in boolean)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select e.id, e.new_return_at - e.previous_return_at, e.new_days - e.previous_days, coalesce(e.approved_at, min(li.created_at)),
         exists (select 1 from jsonb_array_elements(coalesce(e.lines, '[]'::jsonb)) l where (l -> 'detail' ->> 'all_in')::boolean)
    from booking_extensions e join booking_line_items li on li.extension_id = e.id and li.stage = 'extension' and li.voided_at is null
   where e.booking_id = p_booking and e.status = 'confirmed' group by e.id $$;
revoke all on function app.extensions_billed(uuid) from public, anon, authenticated;
grant execute on function app.extensions_billed(uuid) to service_role;
-- does what was paid for this extension hold its days of this charge? All-in: the charge was on the booking when it was sold.
-- Charge by charge: the extension has a line of it.
create function app.extension_holds(p_booking uuid, p_extension uuid, p_sold_at timestamptz, p_all_in boolean, p_code text, p_driver uuid, p_addon uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from booking_line_items li left join booking_addons ba on ba.id = li.booking_addon_id
    where li.booking_id = p_booking and li.charge_type = p_code and li.driver_id is not distinct from p_driver
      and case when p_all_in then li.stage = 'booking' and ba.addon_id is not distinct from p_addon
                                  and li.created_at <= p_sold_at and (li.voided_at is null or li.voided_at > p_sold_at)
               else li.extension_id = p_extension and li.stage = 'extension' and li.voided_at is null end) $$;
revoke all on function app.extension_holds(uuid, uuid, timestamptz, boolean, text, uuid, uuid) from public, anon, authenticated;
grant execute on function app.extension_holds(uuid, uuid, timestamptz, boolean, text, uuid, uuid) to service_role;
revoke all on function app.price_own_lines(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.price_own_lines(uuid, jsonb) to service_role;

select pg_temp.patch_fn('app.sync_booking_price(uuid)'::regprocedure,
  'v_out := app.price_lines(app.booking_price_spec(p_booking));', 'v_out := app.price_own_lines(p_booking, app.booking_price_spec(p_booking));');
-- the price shown next to each car in a change of car is the one the change then makes
select pg_temp.patch_fn('app.car_change_total(bookings, uuid)'::regprocedure,
  'v_new := app.price_lines(app.booking_price_spec(b.id,', 'v_new := app.price_own_lines(b.id, app.booking_price_spec(b.id,');
-- the plan's price a switch to it quotes is the one it then charges
select pg_temp.patch_fn('app.coverage_plan_line(uuid, bigint)'::regprocedure, 'v_out := app.price_lines(v_spec);', 'v_out := app.price_own_lines(p_booking, v_spec);');

-- the price a day of the next extension: a daily charge put on after an earlier one covers more days than were first booked, so
-- only its share for the days first booked counts (it was averaged over those days alone, and the next extension cost too much)
select pg_temp.patch_fn('app.booking_all_in_pre2370(uuid)'::regprocedure,
  E'    select coalesce(sum(x.amount_cents + x.hst_cents), 0)::bigint as total, coalesce(sum(x.hst_cents), 0)::bigint as hst\n      from booking_line_items x\n',
  $new$    select coalesce(sum(round((x.amount_cents + x.hst_cents) * s.part)), 0)::bigint as total, coalesce(sum(round(x.hst_cents * s.part)), 0)::bigint as hst
      from booking_line_items x
      cross join lateral (select n.days / (n.days + case when x.charge_type in ('young_driver_18_20', 'young_driver_21_25', 'additional_driver', 'winter_tire', 'baby_seat', 'coverage_sold')
                                                         or exists (select 1 from booking_addons a where a.id = x.booking_addon_id and a.pricing_unit = 'per_day')
                                                       then coalesce(sum(e.added_days) filter (where not app.extension_holds(p_booking, e.extension_id, e.sold_at, e.all_in,
                                                              x.charge_type, x.driver_id, (select a.addon_id from booking_addons a where a.id = x.booking_addon_id))), 0) else 0 end) as part
                            from (select greatest(coalesce(o.billable_days, 0) - coalesce(sum(y.added_days), 0), 1)::numeric as days
                                    from bookings o left join app.extensions_billed(o.id) y on true where o.id = p_booking group by o.id) n
                            left join app.extensions_billed(p_booking) e on true group by n.days) s
$new$);

-- a non-refundable booking: its discount is checked against the whole rental, but an extension sold at the booking's daily price
-- (the discount already in it) adds rental without a discount line, so it was refused after the money was taken. The discount is
-- now that of the rental outside those extensions, whoever writes it: the booking's revenue is then what the renter pays.
create function app.non_refundable_discount_due(b bookings, p_bps integer) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select public.calc_bps(greatest(b.rental_charge_cents - coalesce((
           select sum(li.amount_cents) from booking_line_items li
            where li.booking_id = b.id and li.stage = 'extension' and li.charge_type = 'rental_charge' and li.voided_at is null
              and not exists (select 1 from booking_line_items d where d.extension_id = li.extension_id
                                and d.charge_type = 'non_refundable_discount' and d.voided_at is null)), 0), 0)::bigint, p_bps) $$;
revoke all on function app.non_refundable_discount_due(bookings, integer) from public, anon, authenticated;
grant execute on function app.non_refundable_discount_due(bookings, integer) to service_role;
select pg_temp.patch_fn('app.booking_before_write()'::regprocedure,
  E'  if new.booking_type = \'non_refundable\'\n     and new.discount_cents <> public.calc_bps(new.rental_charge_cents, v_set.non_refundable_discount_bps) then\n',
  $new$  if new.booking_type = 'non_refundable' and tg_op = 'UPDATE'
     and new.discount_cents = public.calc_bps(new.rental_charge_cents, v_set.non_refundable_discount_bps) then
    new.discount_cents := app.non_refundable_discount_due(new, v_set.non_refundable_discount_bps);
  end if;
  if new.booking_type = 'non_refundable'
     and new.discount_cents <> app.non_refundable_discount_due(new, v_set.non_refundable_discount_bps) then
$new$);

-- 7529's hold of the Protection Plan's price:
-- * only on a booking whose fees are priced by us (request_details): on one entered by hand the plan's line stays as typed, HST included or not
-- * not on one billed to an insurer: its dates move without a new price of the plan, so the hold would keep the old days
select pg_temp.patch_fn('app.plan_hold_begin(uuid, jsonb)'::regprocedure,
  'and coverage_option = 3) then return; end if;',
  $new$and coverage_option = 3
                       and request_details is not null and coalesce(bill_to, 'renter') = 'renter') then return; end if;$new$);
-- * also while the short-notice charge is waived or put back, and while an insurer's charges are set (they can be taken off a renter's booking)
select pg_temp.patch_fn('app.short_notice_waive(uuid, jsonb)'::regprocedure,
  E'  r := app.short_notice_waive_pre7525(p_by, p);\n',
  E'  if b.id is not null then perform app.plan_hold_begin(b.id); end if;\n  r := app.short_notice_waive_pre7525(p_by, p);\n  perform app.plan_hold_end();\n');
select pg_temp.patch_fn('app.booking_insurer_fees_set(uuid, uuid, jsonb, text)'::regprocedure,
  E'  perform app.sync_booking_price(b.id);\n',
  E'  perform app.plan_hold_begin(b.id);\n  perform app.sync_booking_price(b.id);\n  perform app.plan_hold_end();\n');

-- the booked price a day of the next extension: the booking's own lines cover its own days only, never those a paid extension billed
create function app.booking_own_days(p_booking uuid) returns integer
language sql stable security definer set search_path = public, app, pg_temp as $$
  select greatest(b.billable_days - coalesce((select sum(e.added_days) from app.extensions_billed(b.id) e), 0), 1)::integer from bookings b where b.id = p_booking $$;
revoke all on function app.booking_own_days(uuid) from public, anon, authenticated;
grant execute on function app.booking_own_days(uuid) to service_role;
select pg_temp.patch_fn('app.booking_rental_per_day(uuid)'::regprocedure, 'greatest(max(b.billable_days), 1)', 'app.booking_own_days(p_booking)');
select pg_temp.patch_fn('app.preview_extension_pre1201(uuid, timestamptz, timestamptz)'::regprocedure,
  E'round(x.amount_cents::numeric * v_added / b.billable_days)::bigint,\n                 round(x.amount_cents::numeric * v_added / b.billable_days)::bigint',
  E'round(x.amount_cents::numeric * v_added / app.booking_own_days(p_booking))::bigint,\n                 round(x.amount_cents::numeric * v_added / app.booking_own_days(p_booking))::bigint');
