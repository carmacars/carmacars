-- 5801 (REQ-206). The extend options are 1 hour, 3 hours, 6 hours, 1 day, 3 days, 1 week and 1 month (the owner, Nov 29 13:54:
-- "Yeah, 6-hour extension option should still be in"). The offers function app.extension_offers_pre1201 (0480, wrapped by
-- 1201) is replaced with the 6 hour option added; a few hours that cost more than a day still become the day. The
-- option code '6h' is allowed on booking_extensions. No applied migration is edited.
alter table booking_extensions drop constraint if exists booking_extensions_option_code_check;
alter table booking_extensions add constraint booking_extensions_option_code_check check (option_code in ('1h', '3h', '6h', '1d', '3d', '1w', '1m'));

create or replace function app.extension_offers_pre1201(p_booking uuid, p_now timestamptz default now()) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  s program_settings := app.settings();
  f record;
  o record;
  p jsonb;
  v_new timestamptz;
  v_reason text;
  v_why text;
  v_opts jsonb := '[]'::jsonb;
  v_fallback text;
  v_card jsonb;
  v_open jsonb;
  v_late jsonb;
begin
  select * into b from bookings where id = p_booking;
  if b.id is null then return null; end if;
  v_why := case
    when b.status not in ('confirmed', 'on_rent') then 'This booking cannot be extended.'
    when p_now >= b.return_at and not app.booking_still_out(b, p_now) then 'The return time has passed.'
    when b.booking_type = 'owner' then 'An owner booking is extended by our team.'
    when b.bill_to <> 'renter' or coalesce(b.dates_provisional, false) then 'Your insurer arranges extensions of this rental: ask us below and we will sort it out.'
    when not app.extension_offer_priced(b) then 'Extensions of this car are arranged by our team: ask us below.'
  end;
  select * into f from app.vehicle_free_until(b.vehicle_id, b.return_at, b.id);
  select jsonb_build_object('brand', pm.card_brand, 'last4', pm.card_last4) into v_card from payment_methods pm where pm.id = b.card_on_file_id;
  select jsonb_build_object('id', e.id, 'status', e.status, 'new_return_at', e.new_return_at, 'total_cents', e.total_cents,
                            'regular_total_cents', e.regular_total_cents, 'option_code', e.option_code, 'auto_approved', e.auto_approved)
    into v_open from booking_extensions e where e.booking_id = b.id and e.status in ('requested', 'approved') order by e.seq desc limit 1;
  if v_why is null then
    for o in select * from (values ('1h', '1 hour', interval '1 hour', 1), ('3h', '3 hours', interval '3 hours', 2),
                                   ('6h', '6 hours', interval '6 hours', 3),
                                   ('1d', '1 day', interval '1 day', 4), ('3d', '3 days', interval '3 days', 5),
                                   ('1w', '1 week', interval '7 days', 6), ('1m', '1 month', interval '30 days', 7)) t(code, label, span, ord) order by ord loop
      v_new := b.return_at + o.span;
      p := app.preview_extension(b.id, v_new, p_now);
      v_fallback := null;
      -- a few hours that would cost more than a day: the day is offered instead
      if o.code in ('1h', '3h', '6h') and p ->> 'pricing' = 'days' then
        v_fallback := '1d';
      end if;
      v_reason := null;
      if not coalesce((p ->> 'ok')::boolean, false) then
        if exists (select 1 from jsonb_array_elements(p -> 'problems') x where x ->> 'code' = 'not_available') then
          v_reason := case
            when f.kind = 'booking' then 'Booked from ' || app.ext_when(f.starts_at, p_now)
            when f.reason in ('service', 'repair') then 'Blocked for maintenance'
            when f.reason = 'cleaning' then 'Blocked for cleaning'
            when f.reason = 'external_booking' then 'Booked from ' || app.ext_when(f.starts_at, p_now)
            when f.reason in ('owner_unavailable', 'turo_owner_use') then 'The owner has the car from ' || app.ext_when(f.starts_at, p_now)
            when f.reason = 'exit' then 'The car leaves the fleet ' || app.ext_when(f.starts_at, p_now)
            else 'Not available from ' || app.ext_when(coalesce(f.starts_at, b.return_at), p_now) end;
        elsif exists (select 1 from jsonb_array_elements(p -> 'problems') x where x ->> 'code' = 'over_maximum_length') then
          v_reason := 'Longer than the longest rental';
        elsif exists (select 1 from jsonb_array_elements(p -> 'problems') x where x ->> 'code' = 'new_return_passed') then
          v_reason := 'That time has already passed';
        else
          v_reason := coalesce(p -> 'problems' -> 0 ->> 'message', 'Not available');
        end if;
      end if;
      v_opts := v_opts || jsonb_build_object('code', o.code, 'label', o.label, 'new_return_at', v_new, 'available', v_reason is null,
        'reason', v_reason, 'pricing', p ->> 'pricing', 'fallback_to', v_fallback,
        'total_cents', (p ->> 'total_cents')::bigint, 'regular_total_cents', (p ->> 'regular_total_cents')::bigint,
        'save_cents', (p ->> 'save_cents')::bigint,
        'save_pct', case when coalesce((p ->> 'regular_total_cents')::bigint, 0) > 0
                         then round(100.0 * (p ->> 'save_cents')::bigint / (p ->> 'regular_total_cents')::bigint)::integer else 0 end,
        'late_cost_cents', (p ->> 'late_cost_cents')::bigint, 'hours', (p ->> 'added_hours')::integer, 'days', (p ->> 'added_days')::integer);
    end loop;
  end if;
  if p_now > b.return_at and b.booking_type <> 'owner' then
    p := app.preview_extension(b.id, greatest(b.return_at, p_now) + interval '1 hour', p_now);
    v_late := jsonb_build_object('minutes', floor(extract(epoch from (p_now - b.return_at)) / 60)::integer, 'owed_cents', (p ->> 'late_so_far_cents')::bigint);
  end if;
  return jsonb_build_object('booking_id', b.id, 'booking_number', b.booking_number, 'return_at', b.return_at, 'now', p_now,
    'offers', v_why is null, 'message', v_why, 'options', v_opts,
    'discount_bps', s.extension_discount_bps, 'short_discount_bps', s.extension_short_discount_bps,
    'hourly_late_fee_cents', app.late_fee_hourly_cents(b.id),
    'available_until', case when f.free_until is not null and f.free_until < b.return_at + interval '30 days' then f.free_until end,
    'available_until_text', case when f.free_until is not null and f.free_until < b.return_at + interval '30 days'
                                 then 'Available until ' || app.ext_when(f.free_until, p_now) end,
    'late', v_late, 'card', v_card, 'open', v_open);
end $$;
