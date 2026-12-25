-- 7446 (REQ-1304, seen live Dec 24): "Your rental has started" said the signed condition report and the pickup photos are
-- saved, also when an Admin recorded the pickup with no photos and no readings. "Returned" had the same fault.
--   1. app.handover_recorded(booking, kind): what a check-in or check-out really holds: a signed report, photos, any of them.
--   2. app.notification_payload gives both emails the words and the switches from it, and the link to the report page only when
--      there is a report (the booking page when there is none): the email, the phone alert and the text follow.
--   3. The texts say "Details:" (they named a condition report every time). An Admin's own wording of a text is kept.
-- No message is sent by this migration and no new one is added.
create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- p_kind: 'pickup' or 'return'. A photo added long after (added_later_at) is not shown to the renter, so it does not count.
create function app.handover_recorded(p_booking uuid, p_kind text) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('signed', x.signed, 'photos', x.photos, 'report', x.signed or x.photos, 'checked', x.checked, 'words', case
      when x.signed and x.photos then format('Your signed %s and the %s photos are saved to your booking.', x.name, p_kind)
      when x.signed then format('Your signed %s is saved to your booking.', x.name)
      when x.photos then format('The %s photos are saved to your booking.', p_kind) else '' end)
    from (select coalesce(bool_or(r.renter_signed_at is not null), false) as signed,
                 coalesce(bool_or(exists (select 1 from condition_report_photos p where p.condition_report_id = r.id and p.added_later_at is null)), false) as photos,
                 count(*) > 0 as checked, case p_kind when 'pickup' then 'condition report' else 'return report' end as name
            from condition_reports r where r.booking_id = p_booking and r.kind = p_kind and r.completed_at is not null) x
$$;
revoke all on function app.handover_recorded(uuid, text) from public, anon, authenticated;
grant execute on function app.handover_recorded(uuid, text) to service_role;
comment on function app.handover_recorded(uuid, text) is 'REQ-1304 (7446): what a check-in (pickup) or check-out (return) of a booking holds, so a message names only what exists.';

alter function app.notification_payload(text, app_events, jsonb) rename to ntf_payload_pre7446;
create function app.notification_payload(p_code text, p_event app_events, p_to jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  x jsonb := app.ntf_payload_pre7446(p_code, p_event, p_to);
  b bookings;
  r jsonb;
  v_km boolean;
  v_fuel boolean;
  v_noted boolean;
begin
  if p_code not in ('renter_rental_started', 'renter_return_complete') then return x; end if;
  select * into b from bookings where id = coalesce(app.event_booking(p_event), case when p_event.entity = 'booking' then p_event.entity_id end);
  r := app.handover_recorded(b.id, case p_code when 'renter_rental_started' then 'pickup' else 'return' end);
  x := x || jsonb_build_object('_url', app.ntf_link(case when (r ->> 'report')::boolean then 'booking_condition_report' else 'booking' end, x));
  if p_code = 'renter_rental_started' then
    return x || jsonb_build_object('pickup_saved', r ->> 'words', 'has_pickup_report', r -> 'report',
      'has_odometer_out', b.odometer_out_km is not null, 'has_fuel_out', b.fuel_out_pct is not null);
  end if;
  v_km := b.odometer_out_km is not null and b.odometer_in_km is not null;
  v_fuel := b.fuel_out_pct is not null and b.fuel_in_pct is not null;
  -- "Nothing to report" only when somebody checked the car; a late return is said either way
  v_noted := (r ->> 'checked')::boolean or coalesce(x ->> 'return_findings', 'Nothing to report') <> 'Nothing to report';
  return x || jsonb_build_object('return_saved', r ->> 'words', 'has_return_report', r -> 'report', 'has_return_check', v_noted,
    'has_trip_km', v_km, 'has_trip_fuel', v_fuel, 'has_return_facts', v_km or v_fuel or v_noted);
end $$;
select pg_temp.copy_grants('app.notification_payload(text, app_events, jsonb)'::regprocedure, 'app.ntf_payload_pre7446(text, app_events, jsonb)'::regprocedure);

update sms_templates set body = replace(body, 'Condition report: {{link}}', 'Details: {{link}}'), updated_at = now()
 where code in ('renter_rental_started', 'renter_return_complete') and body like '%Condition report: {{link}}%';

-- CATALOGUE 7446 START (generated by supabase/seed/7446_gen_catalogue.mjs; do not edit by hand)
insert into notification_catalogue (code, audience, also_sent_to, category, is_digest, digest_slot, from_address, reply_to,
    subject, preheader, timing, trigger_text, replaces_template, link_path, variables, template_html, template_text) values
  ('renter_rental_started', 'renter', '{}'::text[], 'transactional', false, null, 'CarmaCars <bookings@carmacars.ca>', 'bookings@carmacars.ca', 'Your rental has started', 'Return by {{return_time}} on {{return_date}}. Keep the 24-hour number handy.', 'Immediate', 'Booking status changes to on_rent (the car is checked in: by field staff, by the renter, or recorded by an Admin). It names the signed condition report, the photos and the readings only when they exist (7446).', null, '/account/bookings/{{booking_number}}', '[{"name":"booking_number","type":"string"},{"name":"company_address","type":"string","global":true},{"name":"contact_email","type":"string","global":true},{"name":"deposit_line","type":"string"},{"name":"first_name","type":"string"},{"name":"fuel_out","type":"string"},{"name":"has_fuel_out","type":"boolean"},{"name":"has_odometer_out","type":"boolean"},{"name":"has_pickup_report","type":"boolean"},{"name":"instagram_url","type":"url","global":true},{"name":"km_allowance","type":"string"},{"name":"odometer_out","type":"string"},{"name":"opening_hours","type":"string","global":true},{"name":"overage_rate","type":"string"},{"name":"pickup_saved","type":"string"},{"name":"reply_time","type":"string","global":true},{"name":"return_date","type":"string"},{"name":"return_place","type":"string"},{"name":"return_time","type":"string"},{"name":"roadside_phone","type":"string"},{"name":"support_phone","type":"string","global":true},{"name":"tiktok_url","type":"url","global":true},{"name":"vehicle_name","type":"string"}]'::jsonb, 'templates/renter_rental_started.html', 'templates/renter_rental_started.txt'),
  ('renter_return_complete', 'renter', '{}'::text[], 'transactional', false, null, 'CarmaCars <bookings@carmacars.ca>', 'bookings@carmacars.ca', 'Returned. Thanks for renting the {{vehicle_name}}', 'Checked out at {{checkin_time}}. Your statement follows within 7 business days.', 'Immediate', 'Booking status changes to returned (the car is checked out: by field staff, by the renter, or recorded by an Admin). It names the signed return report, the photos and the readings only when they exist (7446).', null, '/account/bookings/{{booking_number}}', '[{"name":"booking_number","type":"string"},{"name":"checkin_date","type":"string"},{"name":"checkin_time","type":"string"},{"name":"company_address","type":"string","global":true},{"name":"contact_email","type":"string","global":true},{"name":"deposit_amount","type":"string"},{"name":"deposit_release_days","type":"string"},{"name":"first_name","type":"string"},{"name":"fuel_in","type":"string"},{"name":"fuel_out","type":"string"},{"name":"has_return_check","type":"boolean"},{"name":"has_return_facts","type":"boolean"},{"name":"has_return_report","type":"boolean"},{"name":"has_trip_fuel","type":"boolean"},{"name":"has_trip_km","type":"boolean"},{"name":"instagram_url","type":"url","global":true},{"name":"km_allowance","type":"string"},{"name":"km_driven","type":"string"},{"name":"odometer_in","type":"string"},{"name":"odometer_out","type":"string"},{"name":"opening_hours","type":"string","global":true},{"name":"reply_time","type":"string","global":true},{"name":"return_findings","type":"string"},{"name":"return_saved","type":"string"},{"name":"support_phone","type":"string","global":true},{"name":"tiktok_url","type":"url","global":true},{"name":"vehicle_name","type":"string"}]'::jsonb, 'templates/renter_return_complete.html', 'templates/renter_return_complete.txt')
on conflict (code) do update set
  audience = excluded.audience, also_sent_to = excluded.also_sent_to, category = excluded.category,
  is_digest = excluded.is_digest, digest_slot = excluded.digest_slot, from_address = excluded.from_address,
  reply_to = excluded.reply_to, subject = excluded.subject, preheader = excluded.preheader, timing = excluded.timing,
  trigger_text = excluded.trigger_text, replaces_template = excluded.replaces_template, link_path = excluded.link_path,
  variables = excluded.variables, template_html = excluded.template_html, template_text = excluded.template_text,
  in_catalogue = true, updated_at = now();
select app.notification_catalogue_refresh();
-- CATALOGUE 7446 END
