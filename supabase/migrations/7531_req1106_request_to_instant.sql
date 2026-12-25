-- 7531 (REQ-1106, owner Dec 12): "Make sure everyone that submits a request gets notified that they can complete their
-- profile to turn it into an instant booking. And make sure that requests can turn into instant booking once profile
-- details all get completed. And make it very clear on the profile page what details are missing to complete the profile."
--   1. app.profile_missing(renter): every detail of app.renter_profile_complete, each with done or not (the profile page,
--      the app and the notices read it). public.server_profile_missing(user): the same for the signed-in user.
--   2. app.request_to_instant(booking): an open standard request becomes an instant booking when the renter is eligible
--      (app.instant_book_check), the licence gate passes, the car is free, the pickup is still ahead, the car's rate
--      card is the one the request was priced on and sending changes no price line (app.send_checks, REQ-1289). The renter gets the offer to approve, sign and pay (renter_offer_ready,
--      with a line that says why); we never approve for the renter. Staff get one alert and the booking shows an event.
--   3. A trigger on renters runs it for the renter's open requests when the profile or the ID changes. It never stops a save.
--   4. The request-received text now says the request turns into an instant booking (the email and pages say it in their files).
-- No applied migration is edited.
set local check_function_bodies = off;

create function app.profile_missing(p_renter uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with r as (select * from renters where id = p_renter), x as (select (select count(*) from r) has_row)
  select jsonb_build_object(
    'complete', app.renter_profile_complete(p_renter),
    'items', jsonb_build_array(
      jsonb_build_object('key', 'legal_name', 'label', 'Legal name, as on your licence', 'done', coalesce((select nullif(btrim(legal_name), '') is not null from r), false)),
      jsonb_build_object('key', 'date_of_birth', 'label', 'Date of birth', 'done', coalesce((select date_of_birth is not null from r), false)),
      jsonb_build_object('key', 'address_line1', 'label', 'Home street address', 'done', coalesce((select nullif(btrim(coalesce(address_line1, '')), '') is not null from r), false)),
      jsonb_build_object('key', 'city', 'label', 'City', 'done', coalesce((select nullif(btrim(coalesce(city, '')), '') is not null from r), false)),
      jsonb_build_object('key', 'postal_code', 'label', 'Postal code', 'done', coalesce((select nullif(btrim(coalesce(postal_code, '')), '') is not null from r), false)),
      jsonb_build_object('key', 'mobile', 'label', 'Mobile number', 'done', coalesce((select nullif(btrim(coalesce(mobile, '')), '') is not null from r), false)),
      jsonb_build_object('key', 'email', 'label', 'Email', 'done', coalesce((select nullif(btrim(coalesce(email, '')), '') is not null from r), false)),
      jsonb_build_object('key', 'identity', 'label', 'Driver''s licence and selfie, verified', 'done', coalesce((select identity_status::text = 'verified' from r), false),
        'state', coalesce((select identity_status::text from r), 'unverified'))
    ))
$$;

create function public.server_profile_missing(p_user uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.profile_missing(coalesce((select id from renters where user_id = p_user), '00000000-0000-0000-0000-000000000000'::uuid))
         || jsonb_build_object('requests', coalesce((
              select jsonb_agg(jsonb_build_object('booking_number', b.booking_number) order by b.created_at)
                from bookings b join renters r on r.id = b.renter_id
               where r.user_id = p_user and b.status = 'requested' and b.booking_type = 'standard' and b.bill_to = 'renter'
                 and not coalesce(b.is_placeholder, false) and b.pickup_at > now()), '[]'::jsonb))
$$;

insert into staff_alert_rules (rule, label, grp, who, tier, topic, wired, fixed, hint, sort, pref_type) values
  ('request_turned_instant', 'A request became an instant booking', 'Bookings', '{admin,on_duty:cs,fn:sales}', 'normal', 'bookings', true, false,
   '7531: the renter completed their profile, so their open request became an instant booking they approve, sign and pay.', 50, 'staff_bookings')
on conflict (rule) do nothing;

create function app.request_to_instant(p_booking uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  c jsonb;
  k jsonb;
  v_version integer;
  rc rate_cards;
begin
  select * into b from bookings where id = p_booking for update;
  if b.id is null or b.status <> 'requested' or b.booking_type <> 'standard' or b.bill_to <> 'renter' or coalesce(b.is_placeholder, false) then
    return jsonb_build_object('instant', false, 'reason', 'Not a standard request');
  end if;
  if b.pickup_at <= now() then return jsonb_build_object('instant', false, 'reason', 'The pickup time has passed'); end if;
  -- an offer already went out and came back (withdrawn, expired, changed): a person decides what happens next
  if exists (select 1 from booking_offers o where o.booking_id = b.id) then return jsonb_build_object('instant', false, 'reason', 'An offer was sent before'); end if;
  if app.booking_is_test(b.id) then return jsonb_build_object('instant', false, 'reason', 'Test booking'); end if;
  if not app.vehicle_instant_ok(b.vehicle_id) then return jsonb_build_object('instant', false, 'reason', 'This car is booked by request'); end if;
  c := app.instant_book_check(b.renter_id);
  if not (c ->> 'eligible')::boolean then return jsonb_build_object('instant', false, 'reason', c ->> 'reason'); end if;
  if cardinality(app.licence_gate(b.id)) > 0 then return jsonb_build_object('instant', false, 'reason', 'Licence needed'); end if;
  if not app.vehicle_is_available(b.vehicle_id, b.pickup_at, b.return_at, b.id) then return jsonb_build_object('instant', false, 'reason', 'The car is not free'); end if;
  -- price unchanged: the rate card the request was priced on is still the one in force
  select * into rc from rate_cards where vehicle_id = b.vehicle_id and effective_from <= now() and (effective_to is null or effective_to > now()) limit 1;
  if rc.id is null or rc.daily_rate_cents <> b.daily_rate_cents or rc.weekly_rate_cents <> b.weekly_rate_cents or rc.monthly_rate_cents <> b.monthly_rate_cents
     or rc.weekend_rate_cents <> b.weekend_rate_cents then
    return jsonb_build_object('instant', false, 'reason', 'The price changed since the request');
  end if;
  -- sending prices the booking again (REQ-1289): when a line would change, or a main driver is missing, a person sends it
  k := app.send_checks(b.id);
  if coalesce((k ->> 'main_driver_needed')::boolean, false) then return jsonb_build_object('instant', false, 'reason', 'A main driver is needed'); end if;
  if k ->> 'price_problem' is not null or jsonb_array_length(coalesce(k -> 'changes', '[]'::jsonb)) > 0
     or (k ->> 'total_after_cents') is distinct from (k ->> 'total_now_cents') then
    return jsonb_build_object('instant', false, 'reason', 'The price changed since the request');
  end if;
  begin
    v_version := app.issue_offer(b.id, null, 'Your profile is complete, so your request is now an instant booking. Approve, sign and pay to book the car. Nothing else is needed from you.', null);
  exception when others then
    return jsonb_build_object('instant', false, 'reason', sqlerrm);
  end;
  update bookings set instant_book = true where id = b.id;
  update tasks set status = 'done', completed_at = now(), completion_note = 'The profile was completed: the request became an instant booking (7531)'
   where booking_id = b.id and task_type = 'booking_request' and status in ('open', 'in_progress', 'waiting');
  perform app.log_booking_event(b.id, 'offer_sent', 'offered', 'offered', v_version,
    'The renter completed their profile: the request became an instant booking, waiting for them to approve, sign and pay', null, 'system', jsonb_build_object('instant_book', true, 'request_to_instant', true));
  begin
    perform app.staff_alert('request_turned_instant', 'booking', b.id, 'instant:' || v_version,
      left(format('Request %s is now an instant booking: %s', b.booking_number, app.vehicle_name(b.vehicle_id)), 140),
      left(coalesce((select legal_name from renters where id = b.renter_id), ''), 240),
      jsonb_build_object('booking_id', b.id, 'path_admin', '/admin/bookings/' || b.booking_number, 'path_staff', '/staff/bookings/' || b.booking_number));
  exception when others then raise warning 'request-to-instant alert not sent for %: %', b.booking_number, sqlerrm;
  end;
  return jsonb_build_object('instant', true, 'booking_id', b.id, 'booking_number', b.booking_number, 'offer_version', v_version);
end $$;

create function app.renters_request_to_instant() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare x record;
begin
  -- only when the last detail comes in, never on a later correction of a profile that was complete already
  if not app.renter_profile_complete(new.id) then return null; end if;
  if nullif(btrim(old.legal_name), '') is not null and old.date_of_birth is not null and nullif(btrim(coalesce(old.address_line1, '')), '') is not null
     and nullif(btrim(coalesce(old.city, '')), '') is not null and nullif(btrim(coalesce(old.postal_code, '')), '') is not null
     and nullif(btrim(coalesce(old.mobile, '')), '') is not null and nullif(btrim(coalesce(old.email, '')), '') is not null
     and old.identity_status::text = 'verified' then return null; end if;
  for x in select id from bookings where renter_id = new.id and status = 'requested' and booking_type = 'standard' and pickup_at > now() order by created_at loop
    begin
      perform app.request_to_instant(x.id);
    exception when others then
      raise warning 'request to instant %: %', x.id, sqlerrm;   -- never stops a profile save
    end;
  end loop;
  return null;
end $$;
create trigger renters_request_to_instant
  after update of identity_status, legal_name, date_of_birth, address_line1, city, postal_code, mobile, email on renters
  for each row execute function app.renters_request_to_instant();

revoke all on function app.profile_missing(uuid), app.request_to_instant(uuid), app.renters_request_to_instant(), public.server_profile_missing(uuid) from public, anon, authenticated;
grant execute on function app.profile_missing(uuid), app.request_to_instant(uuid), app.renters_request_to_instant(), public.server_profile_missing(uuid) to service_role;

-- 4. the request-received text
update sms_templates
   set body = 'CarmaCars: we have your request {{booking_number}} for the {{vehicle_name}}, {{pickup_date}}. It is a request, not a booking. Complete your profile and verify your ID to turn it into an instant booking: {{link}}'
 where code = 'renter_request_received';
update notification_catalogue
   set preheader = 'This is a request, not a booking. Complete your profile to turn it into an instant booking.'
 where code = 'renter_request_received';
