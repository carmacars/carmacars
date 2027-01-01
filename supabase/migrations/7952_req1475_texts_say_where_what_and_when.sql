-- REQ-1475 (the owner, Dec 27 2026: "apply the changes that they're asking"). Renters said the messages are confusing: where to pick up
-- and how to know the car (CC-11053), is it a person or not (CC-11009), a price read as a weekly total (CC-10879), a return time that did not
-- match (CC-11018), the licence upload asking again and again (CC-10991), and no way to extend by 2 days (CC-11050's caller).

create function pg_temp.patch_fn(p_fn text, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn::regprocedure);
begin
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '7952: % does not hold once: %', p_fn, left(p_old, 90); end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1. every booking text can say the place, the plate and what to bring (the card only when one is used)
select pg_temp.patch_fn('app.sms_booking_vars(uuid)', $o$'return_time', app.fmt_time(b.return_at),$o$, $n$'return_time', app.fmt_time(b.return_at),
           'pickup_place', app.booking_leg_place(b.id, 'pickup'), 'return_place', app.booking_leg_place(b.id, 'return'),
           'car_plate', coalesce((select ', plate ' || nullif(btrim(v.plate), '') from vehicles v where v.id = b.vehicle_id), ''),
           'bring', 'your driver''s licence' || coalesce((select ' and the card ending ' || pm.card_last4 from payment_methods pm where pm.id = b.card_on_file_id and b.rental_pay_method = 'card'),
                      case when b.deposit_pay_method = 'card' and b.bill_to = 'renter' then ' and the card for your deposit' end, ''),$n$);

-- 2. an automatic text says so. A text with a person's words (renter_staff_message) is written by a person
select pg_temp.patch_fn('app.sms_text_for(text,jsonb,text,uuid)', $o$  return jsonb_build_object('body', app.sms_render(v_tpl,$o$, $n$  if p_audience = 'renter' and p_code not like '%staff_message' and p_code not like '%signing_code' then   -- 7952
    v_tpl := case when v_tpl ~ '^CarmaCars: ' then regexp_replace(v_tpl, '^CarmaCars: ', 'CarmaCars automatic message: ')
                  when v_tpl ~ ' CarmaCars$' then regexp_replace(v_tpl, ' CarmaCars$', ' CarmaCars automatic message.') else v_tpl end;
  end if;
  return jsonb_build_object('body', app.sms_render(v_tpl,$n$);

-- 3. the words: the place, the car, one return time, and what is owed now apart from the total of the whole rental
update sms_templates t set body = x.body from (values
  ('renter_booking_confirmed', 'CarmaCars: booking {{booking_number}} is confirmed. {{vehicle_name}}{{car_plate}}. Pickup {{pickup_date}} at {{pickup_time}}, {{pickup_place}}. Return {{return_date}} at {{return_time}}. Details: {{link}}'),
  ('renter_booking_reminder', 'CarmaCars: pickup tomorrow at {{pickup_time}}, {{pickup_place}}. Our team meets you there with the {{vehicle_name}}{{car_plate}}. Bring {{bring}}. Booking {{booking_number}}: {{link}}'),
  ('renter_pickup_details', 'CarmaCars: pickup today at {{pickup_time}}, {{pickup_place}}. Our team meets you there with the {{vehicle_name}}{{car_plate}}. Details: {{link}}'),
  ('renter_pickup_soon', 'CarmaCars: see you today at {{pickup_time}}, {{pickup_place}}. Our team meets you there with the {{vehicle_name}}{{car_plate}}. Bring {{bring}}. Details: {{link}}'),
  ('renter_extension_approved', 'CarmaCars: you can keep the {{vehicle_name}} until {{new_return_date}} at {{new_return_time}}. To pay now, for the extra time only: {{extension_amount}}, by {{return_date}} at {{return_time}}: {{link}}'),
  ('renter_extension_confirmed', 'CarmaCars: extension paid and confirmed. Your return is now {{new_return_date}} at {{new_return_time}}. Details: {{link}}'),
  ('renter_change_applied', 'CarmaCars: booking {{booking_number}} is updated: {{vehicle_name}}, {{pickup_date}} at {{pickup_time}} to {{return_date}} at {{return_time}}. {{money_text}} Details: {{link}}')
) x(code, body) where t.code = x.code and t.updated_by is null;   -- a text an Admin wrote stays theirs
insert into sms_templates (code, label, body, enabled, urgent, sort_order)
values ('renter_price_changed', 'Price of a booking changed', 'CarmaCars: the total for your whole rental, booking {{booking_number}}, is now {{new_total}} with HST (it was {{old_total}}). {{money_text}} Details: {{link}}', true, false, 95)
on conflict (code) do nothing;

-- 4. extend by 2 days
alter table booking_extensions drop constraint booking_extensions_option_code_check;
alter table booking_extensions add constraint booking_extensions_option_code_check check (option_code in ('1h', '3h', '6h', '1d', '2d', '3d', '1w', '1m'));
select pg_temp.patch_fn('app.extension_offers_pre1201(uuid,timestamptz)', $o$('3d', '3 days', interval '3 days', 5),
                                   ('1w', '1 week', interval '7 days', 6), ('1m', '1 month', interval '30 days', 7))$o$,
  $n$('2d', '2 days', interval '2 days', 5), ('3d', '3 days', interval '3 days', 6),
                                   ('1w', '1 week', interval '7 days', 7), ('1m', '1 month', interval '30 days', 8))$n$);

-- 5. the licence: how many photos of this side could not be read today for this driver, so a photo is asked for again once at most (licence-read.ts)
select pg_temp.patch_fn('app.licence_read_record(jsonb)', $o$return jsonb_build_object('id', r.id, 'quality', r.quality,$o$,
  $n$return jsonb_build_object('tries', (select count(*) from licence_reads x where x.booking_id = v_b and x.driver_id = v_d and x.side = r.side
                                            and x.quality <> 'ok' and x.created_at > now() - interval '1 day'), 'id', r.id, 'quality', r.quality,$n$);

-- 6. the renter's booking page says which car to look for, once the car is theirs
create function app.my_booking_plate(p_booking uuid) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select nullif(btrim(v.plate), '') from bookings b join vehicles v on v.id = b.vehicle_id
   where b.id = p_booking and b.status in ('confirmed', 'on_rent') and app.is_booking_renter(p_booking, app.uid())
$$;
revoke all on function app.my_booking_plate(uuid) from public, anon;
grant execute on function app.my_booking_plate(uuid) to authenticated, service_role;
select pg_temp.patch_fn('public.my_booking(text)', $o$'insurance_replacement', app.booking_is_insurer_request((x ->> 'id')::uuid)$o$,
  $n$'insurance_replacement', app.booking_is_insurer_request((x ->> 'id')::uuid),
    'vehicle_plate', app.my_booking_plate((x ->> 'id')::uuid)$n$);
