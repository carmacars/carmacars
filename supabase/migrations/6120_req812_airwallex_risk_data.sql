-- 6120: the booking's facts sent with each Airwallex payment for Airwallex's fraud checks and dispute defence (REQ-812, owner
-- Dec 6 2026: "make sure everything is done completely properly and up to their documented instructions and rules, and make
-- sure you're taking advantage of all of the tech"). SCHEMA_MARKER is set centrally. No applied migration is edited.
-- Airwallex's create PaymentIntent takes order, customer and additional_info (customer_activity_data,
-- online_travel_agency_data.car_rentals). server_airwallex_risk(booking) returns those parts for one booking; the site adds
-- them to the intent (web/src/integrations/payments/airwallex.ts). Nothing here charges or changes a booking.
-- Not sent: online_travel_agency_data.car_rentals. Airwallex requires driver_nationality there, and we do not record
-- nationality (renters.country is the country of residence and defaults to CA), so sending it would give Airwallex false data.

create function public.server_airwallex_risk(p_booking uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with b as (
    select bk.*, r.legal_name, r.email, r.mobile, r.country, r.province, r.city, r.postal_code, r.address_line1, r.created_at as renter_since,
           v.year, v.make, v.model
      from bookings bk
      left join renters r on r.id = bk.renter_id
      left join vehicles v on v.id = bk.vehicle_id
     where bk.id = p_booking
  ), past as (
    select count(*) as n, min(x.pickup_at) as first_at
      from bookings x join b on x.renter_id = b.renter_id
     where x.id <> b.id and x.status in ('returned', 'closed')
  ), cc as (
    -- ISO 3166-1 alpha-2 of the renter's country of residence, only when it is plainly one
    select case when upper(btrim(coalesce(b.country, ''))) in ('CA', 'CANADA') then 'CA'
                when upper(btrim(coalesce(b.country, ''))) in ('US', 'USA', 'UNITED STATES') then 'US'
                when btrim(coalesce(b.country, '')) ~ '^[A-Za-z]{2}$' then upper(btrim(b.country)) end as code
      from b
  )
  select jsonb_strip_nulls(jsonb_build_object(
    'customer', case when nullif(btrim(b.email), '') is not null then jsonb_build_object('email', btrim(b.email), 'phone_number', nullif(btrim(b.mobile), ''),
      'first_name', nullif(split_part(btrim(coalesce(b.legal_name, '')), ' ', 1), ''),
      'last_name', nullif(btrim(substr(btrim(coalesce(b.legal_name, '')), length(split_part(btrim(coalesce(b.legal_name, '')), ' ', 1)) + 1)), ''),
      'address', case when cc.code is not null then jsonb_build_object('country_code', cc.code, 'city', nullif(btrim(b.city), ''), 'state', nullif(btrim(b.province), ''),
        'postcode', left(nullif(btrim(b.postal_code), ''), 10), 'street', nullif(btrim(b.address_line1), '')) end) end,
    'order', jsonb_build_object('type', 'car_rental', 'products', jsonb_build_array(jsonb_build_object(
      'code', b.booking_number, 'name', left(btrim(concat_ws(' ', b.year, b.make, b.model, 'rental')), 255), 'type', 'service', 'quantity', 1,
      'desc', left(format('Car rental %s, %s to %s', b.booking_number, to_char(b.pickup_at at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'),
                          to_char(b.return_at at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI')), 500)))),
    'additional_info', jsonb_build_object(
      'customer_activity_data', jsonb_build_object('account_type', 'PRIVATE',
        'registration_date', to_char(b.renter_since at time zone 'America/Toronto', 'YYYY-MM-DD'),
        'first_successful_order_date', to_char(past.first_at at time zone 'America/Toronto', 'YYYY-MM-DD')))))
    from b cross join past cross join cc
$$;
revoke all on function public.server_airwallex_risk(uuid) from public, anon, authenticated;
grant execute on function public.server_airwallex_risk(uuid) to service_role;
comment on function public.server_airwallex_risk(uuid) is 'REQ-812 (6120): the booking facts sent with an Airwallex payment intent (order, customer, additional_info) for its fraud checks and dispute defence.';
