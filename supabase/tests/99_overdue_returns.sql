-- 99: overdue returns, "I've returned the car" (migration 0532, docs/changes/2026-11-06-overdue-returns.md), the website
-- crash digest line (0532) and the email provider budgets (0531). Fixtures start with "or".
select test.suite('99 overdue returns');

select test.mk_user('or_admin', 'admin');
select test.mk_user('or_fleet', 'va', 'fleet');
select test.mk_user('or_fin', 'va', 'finance');
select test.mk_owner('or_o');
select test.mk_vehicle('ORV', 'or_o');
select test.mk_vehicle('ORW', 'or_o');
select test.mk_renter('or_r');
create function test.or_t(p interval) returns text language sql stable as $$
  select to_char((now() + p) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI') $$;
select test.mk_booking('OR-1', 'ORV', 'or_r', test.or_t(- interval '3 days'), test.or_t(- interval '3 hours'), 'on_rent');
select test.mk_booking('OR-2', 'ORW', 'or_r', test.or_t(- interval '2 days'), test.or_t(- interval '2 hours'), 'on_rent');
update bookings set odometer_out_km = 20000 where id in (test.id('booking:OR-1'), test.id('booking:OR-2'));
create function test.or_tok(p text) returns uuid language sql stable as $$ select return_link_token from bookings where booking_number = p $$;
create function test.or_do(p_user text, p jsonb) returns jsonb language sql as $$
  select public.door(test.id(p_user), null, 'ops_do', 'return_claim_decide', p) $$;
create function test.or_photo(p_booking text) returns jsonb language sql stable as $$
  select jsonb_build_object('bucket', 'condition-photos', 'path', 'bookings/' || test.id('booking:' || p_booking) || '/return-claim/' || gen_random_uuid() || '.jpg') $$;

-- ---------------------------------------------------------------- 1. the overdue notices carry the link
select app.ntf_emit('renter_late_return_first', 'booking', test.id('booking:OR-1'), 'or-t13', jsonb_build_object('booking_id', test.id('booking:OR-1')));
select app.process_events();
select test.eq('overdue: the late notice is emitted while nothing is reported',
  (select count(*) from app_events where entity_id = test.id('booking:OR-1') and code = 'renter_late_return_first')::integer, 1);
select test.ok('overdue: its email or text waits in the outbox',
  exists (select 1 from notification_outbox o join app_events e on e.id = o.event_id
           where e.entity_id = test.id('booking:OR-1') and o.code = 'renter_late_return_first' and o.status in ('queued', 'delayed')));
select test.eq('overdue: every overdue notice has the one-tap link of the booking',
  (select app.notification_payload('renter_late_return_first', e, '{}'::jsonb) ->> 'returned_url' from app_events e
    where e.entity_id = test.id('booking:OR-1') and e.code = 'renter_late_return_first'),
  rtrim((app.settings()).notify_base_url, '/') || '/returned/' || test.or_tok('OR-1'));
select test.ok('overdue: the texts carry the link too',
  (select bool_and(strpos(body, '{{returned_url}}') > 0) from sms_templates where code in ('renter_return_due', 'renter_late_return_first', 'renter_late_return_final')));

create function test.or_copy() returns void language plpgsql as $f$
declare cols text;
begin
  select string_agg(quote_ident(attname), ', ' order by attnum) into cols from pg_attribute
   where attrelid = 'public.bookings'::regclass and attnum > 0 and not attisdropped and attgenerated = '';
  execute format('insert into bookings (%1$s) select %1$s from jsonb_populate_record(null::bookings, (select to_jsonb(b) || jsonb_build_object(''id'', gen_random_uuid(), ''booking_number'', ''OR-COPY'', ''agreement_number'', null, ''request_key'', null, ''calendar_token'', gen_random_uuid(), ''status'', ''closed'', ''pickup_at'', now() - interval ''400 days'', ''handed_over_at'', now() - interval ''400 days'', ''return_at'', now() - interval ''398 days'', ''original_return_at'', now() - interval ''398 days'', ''checked_in_at'', now() - interval ''398 days'') from bookings b where b.booking_number = ''OR-2''))', cols);
end $f$;
select test.lives('a booking copied with the same link gets its own (the e2e suites copy bookings this way)', $$select test.or_copy()$$);
select test.ok('the copy has its own link', test.or_tok('OR-COPY') is distinct from test.or_tok('OR-2'));
delete from bookings where booking_number = 'OR-COPY';

-- ---------------------------------------------------------------- 2. the link's page
select test.eq('read: the booking out with the renter can be reported',
  (select (r ->> 'number') || ':' || (r ->> 'can_report') || ':' || coalesce(r ->> 'return_state', '-') from public.server_return_claim_read(test.or_tok('OR-1')) r), 'OR-1:true:-');
select test.ok('read: an unknown link reads nothing', public.server_return_claim_read(gen_random_uuid()) is null);
select test.eq('read: the signed-in renter''s own booking gives its link; another user none',
  coalesce(public.server_return_link(test.id('booking:OR-1'), (select user_id from renters where id = test.id('renter:or_r')))::text, '-') || '/'
  || coalesce(public.server_return_link(test.id('booking:OR-1'), test.id('or_fleet'))::text, '-'), test.or_tok('OR-1')::text || '/-');
select test.ok('privileges: only the server calls the link functions',
  not has_function_privilege('anon', 'public.server_return_claim_submit(uuid, jsonb, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.server_return_claim_submit(uuid, jsonb, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.server_return_claim_read(uuid)', 'execute'));

-- ---------------------------------------------------------------- 3. the renter's report
select test.throws('report: not in the future',
  format($$select public.server_return_claim_submit(%L, jsonb_build_object('returned_at', now() + interval '1 day'))$$, test.or_tok('OR-1')), 'future');
select test.throws('report: the odometer is not below the pickup''s',
  format($$select public.server_return_claim_submit(%L, jsonb_build_object('odometer_km', 19000))$$, test.or_tok('OR-1')), 'lower than at pickup');
select test.throws('report: only photos this link uploaded',
  format($$select public.server_return_claim_submit(%L, jsonb_build_object('photos', jsonb_build_array(jsonb_build_object('bucket', 'condition-photos', 'path', 'bookings/x/return-claim/a.jpg'))))$$, test.or_tok('OR-1')), 'not uploaded through this link');
select test.throws('report: an unknown link', format($$select public.server_return_claim_submit(%L, '{}'::jsonb)$$, gen_random_uuid()), 'not valid');
create temp table or_c1 as select public.server_return_claim_submit(test.or_tok('OR-1'),
  -- no fuel level: with the odometer, the fuel and photos the renter's own checkout completes the trip at once (0545)
  jsonb_build_object('returned_at', now() - interval '1 hour', 'odometer_km', 20450, 'note', 'Keys in the drop box',
                     'photos', jsonb_build_array(test.or_photo('OR-1'), test.or_photo('OR-1'), test.or_photo('OR-1')))) r;
select test.eq('report: pending, the booking returned waiting for confirmation, kept as renter-provided',
  (select r ->> 'status' from or_c1) || '/' || (select return_state from bookings where id = test.id('booking:OR-1'))
  || '/' || (select status || ':' || renter_provided || ':' || odometer_km || ':' || coalesce(fuel_pct::text, '-') || ':' || jsonb_array_length(photos) from return_claims where booking_id = test.id('booking:OR-1')),
  'pending/returned_pending_confirmation/pending:true:20450:-:3');
select test.eq('report: every overdue notice still waiting is skipped at once',
  (select count(*) from notification_outbox o join app_events e on e.id = o.event_id
    where e.entity_id = test.id('booking:OR-1') and o.code = any (app.overdue_codes()) and o.status in ('queued', 'delayed'))::integer, 0);
select test.eq('report: Fleet has one urgent To do linked to the report',
  (select count(*) || ':' || min(queue) || ':' || min(priority) from tasks where booking_id = test.id('booking:OR-1') and task_type = 'return_claim_review' and status = 'open'), '1:fleet:urgent');
select test.eq('report: the booking history says so', (select count(*) from booking_events where booking_id = test.id('booking:OR-1') and kind = 'return_claimed')::integer, 1);
select test.eq('report: sending it again changes nothing',
  (public.server_return_claim_submit(test.or_tok('OR-1'), '{}'::jsonb) ->> 'already') || '/' || (select count(*) from return_claims where booking_id = test.id('booking:OR-1')), 'true/1');
select test.ok('report: no overdue notice is emitted while it waits (the reminders job, the late panel)',
  app.ntf_emit('renter_late_return_final', 'booking', test.id('booking:OR-1'), 'or-t14', jsonb_build_object('booking_id', test.id('booking:OR-1'))) is null
  and app.ntf_emit('staff_late_return_alert', 'booking', test.id('booking:OR-1'), 'or-st', jsonb_build_object('booking_id', test.id('booking:OR-1'))) is null
  and not exists (select 1 from app_events where entity_id = test.id('booking:OR-1') and code in ('renter_late_return_final', 'staff_late_return_alert')));
select test.eq('report: the staff card reads it',
  (select (public.door(test.id('or_fleet'), null, 'ops_read', 'return_claim', jsonb_build_object('booking', 'OR-1')) ->> 'odometer_km')), '20450');

-- ---------------------------------------------------------------- 4. Deny: the notices resume, the renter is told
select test.throws('deny: Finance does not decide',
  $$select test.or_do('or_fin', jsonb_build_object('booking', 'OR-1', 'decision', 'deny', 'reason', 'Car not at the lot'))$$, 'confirm a return');
select test.throws('deny: the reason is asked', $$select test.or_do('or_fleet', jsonb_build_object('booking', 'OR-1', 'decision', 'deny'))$$, 'Say why');
select test.lives('deny: Fleet denies with the reason',
  $$select test.or_do('or_fleet', jsonb_build_object('booking', 'OR-1', 'decision', 'deny', 'reason', 'The tracker shows the car on the road'))$$);
select test.eq('deny: the report denied, the booking overdue again, the task closed',
  (select status || ':' || decision_note from return_claims where booking_id = test.id('booking:OR-1')) || '/' || coalesce((select return_state from bookings where id = test.id('booking:OR-1')), '-')
  || '/' || (select status from tasks where booking_id = test.id('booking:OR-1') and task_type = 'return_claim_review'),
  'denied:The tracker shows the car on the road/-/done');
select test.eq('deny: the renter is told why, with the link',
  (select (e.payload ->> 'deny_reason') || ':' || (strpos(app.notification_payload('renter_return_claim_denied', e, '{}'::jsonb) ->> 'returned_url', test.or_tok('OR-1')::text) > 0)
     from app_events e where e.entity_id = test.id('booking:OR-1') and e.code = 'renter_return_claim_denied'), 'The tracker shows the car on the road:true');
select test.ok('deny: the overdue notices resume',
  app.ntf_emit('renter_late_return_final', 'booking', test.id('booking:OR-1'), 'or-t14', jsonb_build_object('booking_id', test.id('booking:OR-1'))) is not null);

-- ---------------------------------------------------------------- 5. Confirm: the trip is completed
create temp table or_c2 as select public.server_return_claim_submit(test.or_tok('OR-1'),
  jsonb_build_object('odometer_km', 20500, 'photos', jsonb_build_array(test.or_photo('OR-1'), test.or_photo('OR-1')))) r;
select test.eq('again: a new report waits', (select count(*) from return_claims where booking_id = test.id('booking:OR-1') and status = 'pending')::integer, 1);
select test.lives('confirm: Fleet confirms with a corrected odometer and time',
  $$select test.or_do('or_fleet', jsonb_build_object('booking', 'OR-1', 'decision', 'confirm', 'odometer_km', 20510, 'fuel_pct', 50, 'returned_at', now() - interval '90 minutes'))$$);
select test.eq('confirm: the booking returned at the confirmed time with the readings, the report confirmed, the photos on the check-in report',
  (select status::text || ':' || odometer_in_km || ':' || fuel_in_pct || ':' || (checked_in_at between now() - interval '91 minutes' and now() - interval '89 minutes') || ':' || coalesce(return_state, '-')
     from bookings where id = test.id('booking:OR-1'))
  || '/' || (select status || ':' || confirmed_odometer_km || ':' || (condition_report_id is not null) from return_claims where booking_id = test.id('booking:OR-1') and status <> 'denied')
  || '/' || (select count(*) from condition_report_photos p join condition_reports c on c.id = p.condition_report_id
              where c.booking_id = test.id('booking:OR-1') and c.kind = 'return' and p.storage_path like '%/return-claim/%')
  || '/' || (select count(*) from tasks where booking_id = test.id('booking:OR-1') and task_type = 'return_claim_review' and status = 'open'),
  'returned:20510:50:true:-/confirmed:20510:true/2/0');
select test.eq('confirm: the link page says it is recorded',
  (public.server_return_claim_read(test.or_tok('OR-1')) ->> 'done') || ':' || (public.server_return_claim_read(test.or_tok('OR-1')) ->> 'can_report'), 'true:false');
select test.eq('confirm: a report after the trip is done changes nothing',
  public.server_return_claim_submit(test.or_tok('OR-1'), '{}'::jsonb) ->> 'status', 'done');

-- ---------------------------------------------------------------- 6. the trip completed another way
select public.server_return_claim_submit(test.or_tok('OR-2'), jsonb_build_object('fuel_pct', 100));
select test.lives('check-in: staff record the return the usual way',
  format($$select public.door(%L, null, 'ops_do', 'handover_record_now', jsonb_build_object('booking', 'OR-2', 'kind', 'return', 'reason', 'Car found at the lot'))$$, test.id('or_fleet')));
select test.eq('check-in: the report is settled, the notices stay stopped, the task closed',
  (select status from return_claims where booking_id = test.id('booking:OR-2')) || '/' || coalesce((select return_state from bookings where id = test.id('booking:OR-2')), '-')
  || '/' || (select count(*) from tasks where booking_id = test.id('booking:OR-2') and task_type = 'return_claim_review' and status = 'open'),
  'confirmed/-/0');

-- ---------------------------------------------------------------- 7. website crashes: one digest line per kind a day
select public.server_client_error(jsonb_build_object('message', 'or: TypeError x is undefined', 'path', '/cars/or-test'));
select public.server_client_error(jsonb_build_object('message', 'or: TypeError x is undefined', 'path', '/cars/or-test'));
select test.eq('crashes: one morning digest line for the Admins, however many reports',
  (select count(*) || ':' || min(digest_slot) from staff_digest_items where role = 'admin' and line like 'Website crash: or: TypeError x is undefined%'), '1:morning');

-- ---------------------------------------------------------------- 8. the email budgets (0531)
select test.eq('budgets: Cloudflare first (what it sent today plus what is left of its day), Resend after, its Program setting (1750)',
  (select ((b ->> 'cf_budget')::int = (b ->> 'cf_used')::int + (b ->> 'cf_left')::int)::text || ':' || (b ->> 'resend_budget') from (select public.server_email_budgets() b) x),
  (select 'true:' || s.notify_resend_daily_budget from app.settings() s));
select test.ok('budgets: the next midnight is ahead', (public.server_email_budgets() ->> 'midnight')::timestamptz > now());

-- ---------------------------------------------------------------- 10. a car still out takes no new offer or booking (7366, REQ-1268)
select test.mk_vehicle('OQX', 'or_o');
select test.mk_vehicle('OQY', 'or_o');
select test.mk_booking('OR-3', 'OQX', 'or_r', test.or_t(- interval '3 days'), test.or_t(- interval '3 hours'), 'on_rent');
update bookings set odometer_out_km = 30000 where id = test.id('booking:OR-3');
select test.ok('still out: a rental past its return time blocks later dates', not app.vehicle_is_available(test.id('vehicle:OQX'), now() + interval '10 days', now() + interval '12 days'));
select test.ok('still out: and the refusal names it', app.vehicle_blocker(test.id('vehicle:OQX'), now() + interval '10 days', now() + interval '12 days') like 'OR-3 is still out%');
select test.ok('still out: the booking itself can be extended', app.vehicle_is_available(test.id('vehicle:OQX'), now() + interval '1 day', now() + interval '2 days', test.id('booking:OR-3')));
select test.eq('self report: odometer, fuel and a photo do not complete the trip by themselves',
  public.server_return_claim_submit(test.or_tok('OR-3'), jsonb_build_object('odometer_km', 30500, 'fuel_pct', 50, 'photos', jsonb_build_array(test.or_photo('OR-3'))), null) ->> 'status', 'pending');
select test.eq('self report: the booking is still on rent', (select status::text from bookings where booking_number = 'OR-3'), 'on_rent');
select test.ok('self report: the car stays refused', not app.vehicle_is_available(test.id('vehicle:OQX'), now() + interval '10 days', now() + interval '12 days'));
select test.mk_booking('OR-4', 'OQY', 'or_r', test.or_t(- interval '5 days'), test.or_t(- interval '1 day'), 'returned');
select app.return_check_open(test.id('booking:OR-4'), 'message_evidence', 'or: closed on a message');
select test.ok('unconfirmed return: the car takes nothing', not app.vehicle_is_available(test.id('vehicle:OQY'), now() + interval '10 days', now() + interval '12 days'));
select test.eq('unconfirmed return: a Fleet To do asks a person', (select count(*) from tasks where booking_id = test.id('booking:OR-4') and task_type = 'return_unconfirmed' and status = 'open')::integer, 1);
update tasks set status = 'done', completed_at = now(), completed_by = test.id('or_admin') where booking_id = test.id('booking:OR-4') and task_type = 'return_unconfirmed';
select test.ok('unconfirmed return: a person marks it done and the car is free again', app.vehicle_is_available(test.id('vehicle:OQY'), now() + interval '10 days', now() + interval '12 days'));
select test.ok('still out: the booking write that extends the overdue rental itself passes its own check',
  app.vehicle_free_locked(test.id('vehicle:OQX'), now() - interval '3 hours', now() + interval '2 days', test.id('booking:OR-3')));
select app.job_unsigned_out();
select test.eq('out unsigned: one Fleet To do', (select count(*)::int from tasks where booking_id = test.id('booking:OR-3') and task_type = 'rental_out_unsigned' and status = 'open'), 1);
update tasks set status = 'done', completed_at = now(), completed_by = test.id('or_admin') where booking_id = test.id('booking:OR-3') and task_type = 'rental_out_unsigned';
select app.job_unsigned_out();
select test.eq('out unsigned: marked done, it does not come back', (select count(*)::int from tasks where booking_id = test.id('booking:OR-3') and task_type = 'rental_out_unsigned' and status = 'open'), 0);
select app.raise_task(p_type => 'rental_out_unsigned', p_title => 'or: out unsigned, now back', p_booking => test.id('booking:OR-4'), p_dedupe => 'rental_out_unsigned:' || test.id('booking:OR-4'));
select app.job_unsigned_out();
select test.eq('out unsigned: the car is back, the To do closes itself', (select status::text from tasks where booking_id = test.id('booking:OR-4') and task_type = 'rental_out_unsigned'), 'done');
select app.emit_event('renter_agreement_ready', 'rental_agreement', test.id('booking:OR-3'),
  jsonb_build_object('booking_id', test.id('booking:OR-3'), 'signer_role', 'renter', 'offer_expires_at', ''), 'or-sign-by');
select test.ok('sign by: the ready email never reads "Please sign by ."',
  coalesce(nullif((select app.notification_payload('renter_agreement_ready', e, '{}'::jsonb) ->> 'sign_by' from app_events e where e.dedupe_key = 'or-sign-by'), ''), '') <> '');
-- ---------------------------------------------------------------- 9. a call that says the car is back (7372, REQ-1269)
select test.mk_vehicle('ORX', 'or_o');
select test.mk_booking('OR-9', 'ORX', 'or_r', test.or_t(- interval '5 days'), test.or_t(- interval '1 hour'), 'on_rent');
select test.ok('words: dropped off, left the car, the key in the gas tank count; a plan to return or "not returned" does not',
  app.call_says_returned('Drew had left the vehicle at the old address.') and app.call_says_returned('They would leave the key in the gas tank.')
  and not app.call_says_returned('He will return the car Friday and asked to extend.') and not app.call_says_returned('She has not returned the car yet.'));
insert into phone_threads (id, number, renter_id, booking_id) values (test.id('or9:thread'), '+14165550909', test.id('renter:or_r'), test.id('booking:OR-9'));
insert into phone_activity (id, thread_id, kind, direction, started_at, duration_seconds, booking_id, renter_id)
values (test.id('or9:call'), test.id('or9:thread'), 'call', 'in', now() - interval '20 minutes', 50, test.id('booking:OR-9'), test.id('renter:or_r'));
select test.eq('a call with no summary yet files nothing', (select count(*)::int from return_claims where booking_id = test.id('booking:OR-9')), 0);
update phone_activity set quo_summary = '["Drew had left the vehicle at the old address.", "The key is in the gas tank."]' where id = test.id('or9:call');
select test.eq('Quo''s summary arrives: the return report is filed from the call, the overdue notices stop, Fleet gets the To do',
  (select c.status || '/' || (c.note like 'From the renter''s call%left the vehicle%')::text from return_claims c where c.booking_id = test.id('booking:OR-9'))
  || '/' || (select coalesce(return_state, '-') from bookings where id = test.id('booking:OR-9'))
  || '/' || (select count(*)::text from tasks where task_type = 'return_claim_review' and booking_id = test.id('booking:OR-9') and status = 'open'),
  'pending/true/returned_pending_confirmation/1');
update phone_activity set quo_summary = '["Drew had left the vehicle at the old address.", "Asked about the deposit."]' where id = test.id('or9:call');
select test.eq('a later summary edit files no second report', (select count(*)::int from return_claims where booking_id = test.id('booking:OR-9')), 1);
select test.ok('Messages and the agents read the call with Quo''s summary',
  exists (select 1 from app.msg_items('r:' || test.id('renter:or_r'), 60) i where i.channel = 'call' and i.body like 'Call, 0 min. Drew had left the vehicle%'));
select test.eq('a notice prints our address for a leg at our location, never "To be confirmed"',
  (select (p ->> 'return_place') || '|' || (p ->> 'pickup_place') from (select app.ntf_booking(test.id('booking:OR-9')) p) x),
  (select coalesce(nullif(btrim(s.company_address), ''), 'Our location') || '|' || coalesce(nullif(btrim(s.company_address), ''), 'Our location') from app.settings() s));

-- ---------------------------------------------------------------- 10. a renter waiting at pickup (7391, REQ-1274)
select test.mk_vehicle('ORY', 'or_o');
select test.mk_renter('or_w');
select test.mk_booking('OR-10', 'ORY', 'or_w', test.or_t(- interval '30 minutes'), test.or_t(interval '6 hours'), 'confirmed');
insert into field_jobs (id, kind, booking_id, vehicle_id, assigned_to, scheduled_at, place, status)
values (test.id('or10:job'), 'handover', test.id('booking:OR-10'), test.id('vehicle:ORY'), test.id('or_fleet'), now() - interval '30 minutes', 'Our lot', 'scheduled');
insert into phone_threads (id, number, renter_id) values (test.id('or10:thread'), '+14165551010', test.id('renter:or_w'));
insert into phone_activity (thread_id, kind, direction, missed, started_at) values (test.id('or10:thread'), 'call', 'in', true, now() - interval '10 minutes');
select test.eq('one missed call is no alarm', (select count(*)::int from tasks where task_type = 'renter_waiting_pickup' and booking_id = test.id('booking:OR-10')), 0);
insert into phone_activity (thread_id, kind, direction, missed, started_at) values (test.id('or10:thread'), 'call', 'in', true, now() - interval '2 minutes');
select test.eq('a second missed call within the hour: an urgent Fleet To do and an urgent alert to the person on the job and the Admins',
  (select priority || '/' || queue from tasks where task_type = 'renter_waiting_pickup' and booking_id = test.id('booking:OR-10') and status = 'open')
  || '/' || (select count(*)::text || '/' || max(payload ->> 'assigned_to') from app_events where code = 'staff_alert_urgent' and payload ->> 'rule' = 'renter_waiting_at_pickup'
               and payload ->> 'booking_id' = test.id('booking:OR-10')::text),
  'urgent/fleet/1/' || test.id('or_fleet'));
select test.ok('words: "no one here", "I''ve arrived" count; a question about the time does not',
  app.renter_says_here('There no one here I''ve been waiting for 20 minutes') and app.renter_says_here('hello, I''ve arrived')
  and not app.renter_says_here('Can I pick up at 9 instead?'));
select app.pickup_wait_sweep(now() + interval '11 minutes');
select test.eq('nobody took it: the alert repeats 10 minutes later, still one To do',
  (select count(*)::int from app_events where code = 'staff_alert_urgent' and payload ->> 'rule' = 'renter_waiting_at_pickup' and payload ->> 'booking_id' = test.id('booking:OR-10')::text)
  || '/' || (select count(*) from tasks where task_type = 'renter_waiting_pickup' and booking_id = test.id('booking:OR-10')), '2/1');
update tasks set assigned_to = test.id('or_fleet') where task_type = 'renter_waiting_pickup' and booking_id = test.id('booking:OR-10');
select app.pickup_wait_sweep(now() + interval '22 minutes');
select test.eq('a person took the To do: no more alerts',
  (select count(*)::int from app_events where code = 'staff_alert_urgent' and payload ->> 'rule' = 'renter_waiting_at_pickup' and payload ->> 'booking_id' = test.id('booking:OR-10')::text), 2);
select test.ok('"you''re all set" no longer goes before the handover is recorded', not (app.settings()).notify_trip_started);
-- a renter's job near its time that nobody acknowledged alerts the person on it and the Admins, every 30 minutes until acknowledged
select app.job_cover_sweep(now());
select app.job_cover_sweep(now());
select test.eq('job not acknowledged: one urgent alert to the person on it per 30 minutes',
  (select count(*)::text || '/' || max(payload ->> 'assigned_to') from app_events where code = 'staff_alert_urgent' and payload ->> 'rule' = 'field_job_not_covered'
     and payload ->> 'field_job_id' = test.id('or10:job')::text), '1/' || test.id('or_fleet'));
select app.job_cover_sweep(now() + interval '31 minutes');
update field_jobs set status = 'acknowledged', acknowledged_at = now() where id = test.id('or10:job');
select app.job_cover_sweep(now() + interval '62 minutes');
select test.eq('it repeats until the job is acknowledged, then stops',
  (select count(*)::int from app_events where code = 'staff_alert_urgent' and payload ->> 'rule' = 'field_job_not_covered' and payload ->> 'field_job_id' = test.id('or10:job')::text), 2);
-- 7392 (REQ-1275): the pickup is near and the renter has not signed: the same urgent alert until a person takes it or the renter signs
select test.mk_booking('OR-13', 'ORW', 'or_w', '2027-03-05 10:00', '2027-03-06 10:00', 'confirmed');
select app.unsigned_pickup_sweep(timestamptz '2027-03-05 07:30 America/Toronto');
select test.eq('unsigned 2.5 hours before the pickup: no alert yet', (select count(*)::int from tasks where task_type = 'renter_unsigned_pickup' and booking_id = test.id('booking:OR-13')), 0);
select app.unsigned_pickup_sweep(timestamptz '2027-03-05 08:31 America/Toronto');
select app.unsigned_pickup_sweep(timestamptz '2027-03-05 08:35 America/Toronto');
select app.unsigned_pickup_sweep(timestamptz '2027-03-05 08:42 America/Toronto');
select test.eq('unsigned within 2 hours: an urgent Fleet To do, and the urgent alert every 10 minutes',
  (select priority || '/' || queue || '/' || count(*) over () from tasks where task_type = 'renter_unsigned_pickup' and booking_id = test.id('booking:OR-13'))
  || '/' || (select count(*) from app_events where code = 'staff_alert_urgent' and payload ->> 'rule' = 'renter_waiting_at_pickup' and payload ->> 'booking_id' = test.id('booking:OR-13')::text),
  'urgent/fleet/1/2');
insert into documents (id, kind, title, storage_bucket, storage_path, sha256) values (test.id('doc:or13'), 'rental_agreement', 'RA', 'agreements', 'bookings/or13/ra.pdf', repeat('2', 64));
insert into signature_requests (id, document_id, provider, status) values (test.id('sr:or13'), test.id('doc:or13'), 'builtin', 'completed');
insert into rental_agreements (booking_id, agreement_number, template_version, document_id, document_sha256, signature_request_id, status, countersigner_name, renter_signed_at, completed_at)
values (test.id('booking:OR-13'), 'RA-OR-13', 'rental-test', test.id('doc:or13'), repeat('2', 64), test.id('sr:or13'), 'completed', 'Or Cs', timestamptz '2027-03-05 08:50 America/Toronto', timestamptz '2027-03-05 08:50 America/Toronto');
select app.unsigned_pickup_sweep(timestamptz '2027-03-05 08:55 America/Toronto');
select test.eq('the renter signed: the To do closes and the alerts stop',
  (select status from tasks where task_type = 'renter_unsigned_pickup' and booking_id = test.id('booking:OR-13'))
  || '/' || (select count(*) from app_events where code = 'staff_alert_urgent' and payload ->> 'rule' = 'renter_waiting_at_pickup' and payload ->> 'booking_id' = test.id('booking:OR-13')::text),
  'done/2');
-- the return reminder says "tomorrow": only when the return is on the next Toronto day (fixed dates)
select test.mk_booking('OR-11', 'ORY', 'or_w', '2027-03-02 07:00', '2027-03-02 23:30', 'confirmed');
select test.mk_booking('OR-12', 'ORV', 'or_w', '2027-03-02 07:00', '2027-03-03 09:00', 'confirmed');
select app.notify_reminders(timestamptz '2027-03-02 10:00 America/Toronto');
select test.eq('a same-day return gets no "ends tomorrow"; a return the next day does',
  (select string_agg(b.booking_number, ',' order by b.booking_number) from app_events e join bookings b on e.entity_id = b.id
    where e.code = 'renter_return_reminder' and b.booking_number in ('OR-11', 'OR-12')), 'OR-12');
-- ---------------------------------------------------------------- 10. a new version of the agreement after an edit the renter is not told of (7705)
create function test.or_open(p_sha text) returns uuid language sql as $$
  select app.open_rental_agreement(test.id('booking:OR-Q'), test.id('or_admin'), 'rental-v2-2026-10', repeat(p_sha, 64), 'bookings/or-q/agreement-' || p_sha || '.pdf') $$;
create function test.or_edit(p_told boolean) returns void language sql as $$
  insert into booking_staff_edits (booking_id, edited_by, edited_at, booking_status, told_renter, before, after)
  values (test.id('booking:OR-Q'), test.id('or_admin'), clock_timestamp(), 'on_rent', p_told, '{}', '{}') $$;
create function test.or_mails() returns bigint language sql stable as $$
  select count(*) from app_events where code = 'renter_agreement_ready' and payload ->> 'booking_id' = test.id('booking:OR-Q')::text $$;
select test.mk_vehicle('ORQ', 'or_o');
select test.mk_booking('OR-Q', 'ORQ', 'or_r', test.or_t(- interval '5 days'), test.or_t(interval '2 days'), 'on_rent');
update bookings set added_by_staff = true, added_mode = 'in_progress' where id = test.id('booking:OR-Q');
select test.or_open('a');
select test.or_edit(false);
select test.or_open('b');
select test.eq('quiet edit: the new version of the agreement is not emailed', test.or_mails(), 0::bigint);
select test.eq('quiet edit: the history says it waits and was not emailed',
  (select count(*) from booking_events where booking_id = test.id('booking:OR-Q') and details ->> 'kept_quiet' = 'true'), 1::bigint);
select server_agreement_auto_done(test.id('booking:OR-Q'), true, null, 'job');
select test.eq('quiet edit: the site making it by itself does not email it either, and says it once',
  test.or_mails() || '|' || (select count(*) from booking_events where booking_id = test.id('booking:OR-Q') and details ->> 'kept_quiet' = 'true'), '0|1');
select test.or_edit(false);
select test.or_edit(true);
select test.or_open('c');
select test.eq('an edit the renter is told of: the new version is emailed', test.or_mails(), 1::bigint);
select app.emit_event('renter_agreement_ready', 'rental_agreement', test.id('booking:OR-Q'),
  jsonb_build_object('booking_id', test.id('booking:OR-Q'), 'signer_role', 'renter', 'offer_expires_at', 'Fri, Nov 13'), 'or-sign-by-past');
select test.eq('sign by: the day an old offer ran out is never the day to sign by',
  (select app.notification_payload('renter_agreement_ready', e, jsonb_build_object('offer_expires_at', 'Fri, Nov 13')) ->> 'sign_by' from app_events e where e.dedupe_key = 'or-sign-by-past'), 'today');
-- ---------------------------------------------------------------- 11. a rental paid weekly: this week first, then the next (7705)
create function test.or_week() returns text language sql stable as $$
  select (select count(*) from booking_extensions where booking_id = test.id('booking:OR-W') and status = 'approved' and previous_return_at = (select return_at from bookings where id = test.id('booking:OR-W')))
    || '|' || (select link_due from rolling_rentals where booking_id = test.id('booking:OR-W'))
    || '|' || (select count(*) from tasks where booking_id = test.id('booking:OR-W') and task_type = 'rolling_week_due' and status = 'open' and title like 'Collect%')
    || '|' || (select count(*) from tasks where booking_id = test.id('booking:OR-W') and task_type = 'rolling_week_due' and status = 'open' and title like 'Next week%') $$;
select test.mk_vehicle('ORWK', 'or_o');
select test.mk_booking('OR-W', 'ORWK', 'or_r', test.or_t(- interval '6 days'), test.or_t(interval '1 day'), 'on_rent');
insert into rolling_rentals (booking_id) values (test.id('booking:OR-W'));
update payments set status = 'failed' where booking_id = test.id('booking:OR-W');
select app.rolling_sweep();
select app.rolling_sweep();
select test.eq('weekly: this week is unpaid, so no next week, no link, one To do to collect', test.or_week(), '0|false|1|0');
update tasks set status = 'done', completed_at = now(), completed_by = test.id('or_admin') where booking_id = test.id('booking:OR-W') and task_type = 'rolling_week_due';
select app.rolling_sweep();
select test.eq('weekly: closed by a person, the To do does not come back for this week', test.or_week(), '0|false|0|0');
update payments set status = 'succeeded' where booking_id = test.id('booking:OR-W');
select app.rolling_sweep();
select test.eq('weekly: paid, so the next week is offered and the first To do closes', test.or_week(), '1|true|0|1');
insert into payment_requests (id, booking_id, extension_id, kind, covers, amount_cents, token_sha256, channel, expires_at, created_by)
select test.id('or:q1'), e.booking_id, e.id, 'charge', 'extension', e.total_cents, 'or-q1', 'text', now() + interval '1 day', test.id('or_admin')
  from booking_extensions e where e.booking_id = test.id('booking:OR-W') and e.status = 'approved';
select app.rolling_sweep();
select test.eq('weekly: the link of the week that follows the return stays open', (select status from payment_requests where id = test.id('or:q1')), 'open');
update booking_extensions set previous_return_at = previous_return_at - interval '1 hour' where booking_id = test.id('booking:OR-W') and status = 'approved';
select app.rolling_sweep();
select test.eq('weekly: the return moved without it, so that link is closed', (select status from payment_requests where id = test.id('or:q1')), 'cancelled');
select test.eq('weekly: and a page still open on that link charges nothing', server_payreq_still_owed(test.id('or:q1')) ->> 'ok', 'false');
-- a quiet edit does not silence a version made for another reason (a paid week)
select test.or_edit(false);
update booking_extensions set status = 'lapsed' where booking_id = test.id('booking:OR-Q');
delete from app_events where code = 'renter_agreement_ready' and payload ->> 'booking_id' = test.id('booking:OR-Q')::text;
insert into booking_extensions (booking_id, seq, status, previous_return_at, new_return_at, previous_days, new_days, previous_rental_charge_cents, new_rental_charge_cents, rental_difference_cents, paid_at, confirmed_in_writing_at)
select id, 9, 'confirmed', return_at, return_at + interval '1 day', 7, 8, 0, 0, 0, clock_timestamp(), clock_timestamp() from bookings where id = test.id('booking:OR-Q');
select test.or_open('d');
select test.eq('a quiet edit and a paid extension: the new version is emailed', test.or_mails(), 1::bigint);
-- a long rental's period agreement sent before does not make a later quiet edit loud
delete from booking_extensions where booking_id = test.id('booking:OR-Q');
delete from app_events where code = 'renter_agreement_ready' and payload ->> 'booking_id' = test.id('booking:OR-Q')::text;
insert into booking_periods (booking_id, seq, starts_at, ends_at, days, status, issued_at, agreement_id)
select id, 2, return_at, return_at + interval '7 days', 7, 'issued', clock_timestamp(), (select a.id from rental_agreements a where a.booking_id = bookings.id and a.status = 'open') from bookings where id = test.id('booking:OR-Q');
select test.or_edit(false);
select test.or_open('e');
select test.eq('a quiet edit after a period''s agreement: not emailed', test.or_mails(), 0::bigint);
-- a mail in the last day: the next quiet version is still noted as quiet
select app.emit_event('renter_agreement_ready', 'rental_agreement', test.id('booking:OR-Q'), jsonb_build_object('booking_id', test.id('booking:OR-Q'), 'signer_role', 'renter'), 'or-q-mailed');
select test.or_edit(false);
select test.or_open('f');
select test.ok('a mail in the last day: the quiet version is noted, so drivers get no second link',
  exists (select 1 from booking_events e join rental_agreements a on a.id::text = e.details ->> 'agreement_id' where a.booking_id = test.id('booking:OR-Q') and a.status = 'open' and e.details ->> 'kept_quiet' = 'true'));
-- a signed agreement opened again asks for no signature
delete from app_events where code = 'renter_agreement_ready' and payload ->> 'booking_id' = test.id('booking:OR-Q')::text;
update rental_agreements set status = 'signed', renter_signed_at = now() where booking_id = test.id('booking:OR-Q') and status = 'open';
select test.or_open('9');
select test.eq('a signed agreement opened again: not emailed', test.or_mails(), 0::bigint);
