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
select test.eq('self report (7896): the car stays refused today, and is free from the next day',
  app.vehicle_is_available(test.id('vehicle:OQX'), now() + interval '1 second', now() + interval '1 day') || ':' || app.vehicle_is_available(test.id('vehicle:OQX'), now() + interval '2 days', now() + interval '3 days'), 'false:true');
insert into messages (renter_id, channel, direction, body, occurred_at) values (test.id('renter:or_r'), 'portal', 'inbound', 'It was jerking and says low oil', now());
create table or_checks as select app.complaint_checks() as first;
select test.eq('self report (7896): a fault that the renter wrote about does not take the car off, and staff get one job to check a car',
  app.vehicle_is_available(test.id('vehicle:OQX'), now() + interval '2 days', now() + interval '3 days') || ':' || (select first from or_checks) || ':' || app.complaint_checks()
    || ':' || (select count(*) from field_jobs j join bookings b on b.id = j.booking_id where b.renter_id = test.id('renter:or_r') and j.kind = 'other' and j.auto_created), 'true:1:0:1');
drop table or_checks;
-- something unsafe reaches a person at once, and the check is due before the next pickup
insert into messages (renter_id, channel, direction, body, occurred_at) values (test.id('renter:or_r'), 'portal', 'inbound', 'The steering is loose and it pulls to one side', now());
select app.offers_on_cars_out();
select app.offers_on_cars_out();
select test.eq('unsafe report (7896): one urgent To do that a person closes, one email to the Admins, the check due within 2 hours, and the car stays on offer',
  (select count(*) || ':' || min(t.priority::text) || ':' || min(k.auto_close::text) || ':' || bool_and(exists (select 1 from notification_outbox o where o.dedupe_key like 'admin_now|task:' || t.id || '|%')) || ':' || bool_and(t.due_at <= now() + interval '2 hours') from tasks t join task_rules k on k.task_type = t.task_type where t.dedupe_key like 'incident:unsafe:%' and t.renter_id = test.id('renter:or_r') and t.status = 'open')
    || ':' || (select count(*) || ':' || bool_and(j.scheduled_at <= now() + interval '2 hours') from field_jobs j join bookings b on b.id = j.booking_id where b.renter_id = test.id('renter:or_r') and j.kind = 'other' and j.auto_created)
    || ':' || app.vehicle_is_available(test.id('vehicle:OQX'), now() + interval '2 days', now() + interval '3 days'), '1:urgent:person:true:true:1:true:true');
delete from tasks where dedupe_key like 'incident:unsafe:%' and renter_id = test.id('renter:or_r');
delete from field_jobs j using bookings b where b.id = j.booking_id and b.renter_id = test.id('renter:or_r') and j.kind = 'other';
set session_replication_role = replica;
delete from messages where renter_id = test.id('renter:or_r') and (body like 'It was jerking%' or body like 'The steering is loose%');
set session_replication_role = default;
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
delete from field_jobs where booking_id = test.id('booking:OR-10');   -- a job the booking made by itself (an earlier file may have turned that on) has nobody on it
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
-- a renter's job near its time that nobody acknowledged alerts the person on it and the Admins once (7972, REQ-1529: it rang every 30 minutes)
select app.job_cover_sweep(now());
select app.job_cover_sweep(now());
select test.eq('job not acknowledged: one urgent alert to the person on it',
  (select count(*)::text || '/' || max(payload ->> 'assigned_to') from app_events where code = 'staff_alert_urgent' and payload ->> 'rule' = 'field_job_not_covered'
     and payload ->> 'field_job_id' = test.id('or10:job')::text), '1/' || test.id('or_fleet'));
select app.job_cover_sweep(now() + interval '31 minutes');
update field_jobs set status = 'acknowledged', acknowledged_at = now() where id = test.id('or10:job');
select app.job_cover_sweep(now() + interval '62 minutes');
select test.eq('REQ-1529: the same job does not ring again',
  (select count(*)::int from app_events where code = 'staff_alert_urgent' and payload ->> 'rule' = 'field_job_not_covered' and payload ->> 'field_job_id' = test.id('or10:job')::text), 1);
-- 7392 (REQ-1275): the pickup is near and the renter has not signed: the same urgent alert until a person takes it or the renter signs
select test.mk_booking('OR-13', 'ORW', 'or_w', '2027-03-05 10:00', '2027-03-06 10:00', 'confirmed');
select app.unsigned_pickup_sweep(timestamptz '2027-03-05 07:30 America/Toronto');
select test.eq('unsigned 2.5 hours before the pickup: no alert yet', (select count(*)::int from tasks where task_type = 'renter_unsigned_pickup' and booking_id = test.id('booking:OR-13')), 0);
select app.unsigned_pickup_sweep(timestamptz '2027-03-05 08:31 America/Toronto');
select app.unsigned_pickup_sweep(timestamptz '2027-03-05 08:35 America/Toronto');
select app.unsigned_pickup_sweep(timestamptz '2027-03-05 08:42 America/Toronto');
select test.eq('unsigned within 2 hours: an urgent Fleet To do, and one urgent alert before the pickup (REQ-1529)',
  (select priority || '/' || queue || '/' || count(*) over () from tasks where task_type = 'renter_unsigned_pickup' and booking_id = test.id('booking:OR-13'))
  || '/' || (select count(*) from app_events where code = 'staff_alert_urgent' and payload ->> 'rule' = 'renter_waiting_at_pickup' and payload ->> 'booking_id' = test.id('booking:OR-13')::text),
  'urgent/fleet/1/1');
insert into documents (id, kind, title, storage_bucket, storage_path, sha256) values (test.id('doc:or13'), 'rental_agreement', 'RA', 'agreements', 'bookings/or13/ra.pdf', repeat('2', 64));
insert into signature_requests (id, document_id, provider, status) values (test.id('sr:or13'), test.id('doc:or13'), 'builtin', 'completed');
insert into rental_agreements (booking_id, agreement_number, template_version, document_id, document_sha256, signature_request_id, status, countersigner_name, renter_signed_at, completed_at)
values (test.id('booking:OR-13'), 'RA-OR-13', 'rental-test', test.id('doc:or13'), repeat('2', 64), test.id('sr:or13'), 'completed', 'Or Cs', timestamptz '2027-03-05 08:50 America/Toronto', timestamptz '2027-03-05 08:50 America/Toronto');
select app.unsigned_pickup_sweep(timestamptz '2027-03-05 08:55 America/Toronto');
select test.eq('the renter signed: the To do closes and the alerts stop',
  (select status from tasks where task_type = 'renter_unsigned_pickup' and booking_id = test.id('booking:OR-13'))
  || '/' || (select count(*) from app_events where code = 'staff_alert_urgent' and payload ->> 'rule' = 'renter_waiting_at_pickup' and payload ->> 'booking_id' = test.id('booking:OR-13')::text),
  'done/1');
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

-- ---------------------------------------------------------------- 7452, 7453 (REQ-1300): the handover day and the cars with something missing
select test.mk_user('or_field', 'field');
select test.mk_vehicle('ORH', 'or_o');
select test.mk_vehicle('ORI', 'or_o');
select test.mk_booking('OR-14', 'ORH', 'or_r', test.or_t(- interval '2 days'), test.or_t(interval '2 days'), 'on_rent');
select test.mk_booking('OR-15', 'ORI', 'or_r', test.or_t(- interval '26 hours'), test.or_t(interval '2 days'), 'confirmed');
select test.mk_booking('OR-16', 'ORH', 'or_r', test.or_t(interval '2 days 3 hours'), test.or_t(interval '4 days'), 'confirmed');
update bookings set odometer_out_km = 41000 where id = test.id('booking:OR-14');
select test.eq('odometer: 410,000 for 41,000 is doubted, a long drive and a lower number are not', concat_ws('/',
  app.odometer_doubt(test.id('booking:OR-14'), 410000) is not null, app.odometer_doubt(test.id('booking:OR-14'), 43000) is null, app.odometer_doubt(test.id('booking:OR-14'), 40000) is null,
  app.odometer_doubt(test.id('booking:OR-14'), null) is null), 't/t/t/t');
select test.throws('odometer: the check-out checklist refuses it before anything is written',
  format($$select app.complete_return(%L, %L, '{"odometer_km": 410000, "cleanliness": "clean"}')$$, test.id('booking:OR-14'), test.id('or_fleet')), '369,000 km more than at check-in');
select test.throws('odometer: so does the return recorded now',
  format($$select app.handover_record_now(%L, '{"booking": "OR-14", "kind": "return", "odometer_km": 410000, "reason": "no photos now"}')$$, test.id('or_fleet')), 'or leave the odometer empty');
select test.eq('odometer: the car stays on rent, no reading kept', (select status || ':' || coalesce(odometer_in_km::text, '-') from bookings where booking_number = 'OR-14'), 'on_rent:-');

-- REQ-1546: a return a day or more from the booked end is asked about first (Jan 1: one entered from old photos four weeks early)
create function test.or_back(p_name text, p jsonb) returns jsonb language sql as $$
  select public.door(test.id('or_fleet'), null, 'ops_do', p_name, '{"kind": "return", "reason": "no photos now"}'::jsonb || p) $$;
select test.throws('return: two days before the booked end is refused without photos',
  $$select test.or_back('handover_record_now', '{"booking": "OR-14"}')$$, 'Is the car really back? Confirm that the car is here and the time is right');
select test.throws('return: so it is on one screen', $$select test.or_back('handover_one_screen', '{"booking": "OR-14"}')$$, 'Is the car really back?');
insert into field_jobs (id, booking_id, vehicle_id, kind, scheduled_at, work_day, assigned_to, status)
values (test.id('or14:job'), test.id('booking:OR-14'), test.id('vehicle:ORH'), 'return_check_in', now(), app.today(), test.id('or_field'), 'in_progress');
select test.throws('return: and on the field checklist', format($$select public.door(%L, null, 'field_do', 'complete_return', jsonb_build_object('job', %L::uuid, 'report', '{}'::jsonb))$$,
  test.id('or_field'), test.id('or14:job')), 'Is the car really back?');
select test.eq('return: the car stays on rent', (select status::text from bookings where booking_number = 'OR-14'), 'on_rent');
select test.eq('return: on time or hours off is never asked; 14 days late is, with the days', concat_ws('/',
  app.return_time_doubt('OR-14', now() + interval '2 days') is null, app.return_time_doubt('OR-14', now() + interval '30 hours') is null,
  app.return_time_doubt('OR-14', now() + interval '16 days 1 hour') like '%back 14 days late%', app.return_time_doubt('OR-15', now() + interval '60 days') is null), 't/t/t/t');
select test.throws('return: the Override asks it too', $$select test.or_back('handover_override', '{"booking": "OR-14"}')$$, 'Is the car really back?');
select test.mk_vehicle('ORRB', 'or_o');
select test.mk_booking('OR-RB', 'ORRB', 'or_r', test.or_t(- interval '2 days'), test.or_t(interval '5 days'), 'on_rent');
select test.or_back('handover_record_now', '{"booking": "OR-RB", "return_confirmed": true}');
select test.eq('return: confirmed, the early return is recorded', (select status::text from bookings where booking_number = 'OR-RB'), 'returned');

insert into field_jobs (id, booking_id, vehicle_id, kind, scheduled_at, work_day, assigned_to, status)
values (test.id('or15:job'), test.id('booking:OR-15'), test.id('vehicle:ORI'), 'handover', now() - interval '26 hours', app.today() - 1, test.id('or_field'), 'scheduled');
create function test.or_on_today() returns integer language sql stable as $$
  select count(*)::integer from jsonb_array_elements(app.fx_today_pre1051(test.id('or_field'), null) -> 'cards') c where c ->> 'id' = test.id('or15:job')::text $$;
select test.eq('Today: yesterday''s check-in nobody recorded is still there', test.or_on_today(), 1);

create function test.or_due(p text) returns jsonb language sql stable as $$
  select x from jsonb_array_elements(app.handovers_due(test.id('or_fleet'), '{}')) x where x ->> 'booking_number' = p $$;
select test.ok('due: the late check-in says what it needs', (test.or_due('OR-15') -> 'needs') @> '["signature", "id"]' and not (test.or_due('OR-15') -> 'needs') ? 'nobody' and (test.or_due('OR-15') ->> 'late')::boolean);
select test.ok('due: a car still out with another renter is said on its next check-in', (test.or_due('OR-16') -> 'needs') @> '["car_out", "nobody"]');
select test.ok('due: and its return says the next renter is close', (test.or_due('OR-14') -> 'needs') ? 'next_soon');
update field_jobs set status = 'done', acknowledged_at = now(), started_at = now(), completed_at = now() where id = test.id('or15:job');
select test.eq('Today: recorded, it goes', test.or_on_today(), 0);
select test.mk_booking('OR-17', 'ORI', 'or_r', test.or_t(- interval '20 days'), test.or_t(- interval '12 days'), 'confirmed');
select test.eq('due: 20 days late is still listed, as ended', test.or_due('OR-17') ->> 'ended', 'true');

create function test.or_gap(p text) returns jsonb language sql stable as $$
  select x -> 'gaps' from jsonb_array_elements(public.door(test.id('or_fleet'), null, 'ops_read', 'car_gaps', '{}')) x where x ->> 'vehicle_id' = test.id('vehicle:' || p)::text $$;
select test.ok('car gaps: a car with no value is on the list', test.or_gap('ORH') ? 'value');
select public.door(test.id('or_fleet'), null, 'ops_do', 'car_gaps_fill', jsonb_build_object('vehicle_id', test.id('vehicle:ORH'), 'black_book_value_cents', 2500000));
select test.eq('car gaps: the value typed on the line is the car''s value', app.vehicle_cover_value(test.id('vehicle:ORH')) ->> 'value_cents', '2500000');
select test.ok('car gaps: and the car leaves that line', coalesce(not test.or_gap('ORH') ? 'value', true));
select test.throws('car gaps: Finance does not fill it', format($$select public.door(%L, null, 'ops_do', 'car_gaps_fill', '{"vehicle_id": "%s", "seats": 5}')$$, test.id('or_fin'), test.id('vehicle:ORH')), 'Only an Admin or Fleet');
select test.throws('car gaps: a value in the wrong unit is refused', format($$select app.car_gaps_fill(%L, '{"vehicle_id": "%s", "black_book_value_cents": 2500}')$$, test.id('or_fleet'), test.id('vehicle:ORH')), '1,000 or more');
-- the renter's own report with a reading far above the check-in's: refused, then kept once staff ticked that they checked the dash
insert into return_claims (booking_id, returned_at, odometer_km, fuel_pct) values (test.id('booking:OR-14'), now(), 60000, 100);
select test.throws('odometer: confirming the renter''s report refuses a far reading', $$select test.or_do('or_fleet', '{"booking": "OR-14", "decision": "confirm"}')$$, 'more than at check-in');
select test.or_do('or_fleet', '{"booking": "OR-14", "decision": "confirm", "odometer_confirmed": true}');
select test.eq('odometer: ticked as checked, it is kept', (select status || ':' || odometer_in_km from bookings where booking_number = 'OR-14'), 'returned:60000');
-- the check-out of a car swapped in mid-rental is not compared with the first car's odometer
select test.mk_vehicle('ORJ', 'or_o');
select test.mk_booking('OR-18', 'ORJ', 'or_r', test.or_t(- interval '2 days'), test.or_t(interval '1 day'), 'on_rent');
insert into condition_reports (vehicle_id, booking_id, kind, odometer_km, fuel_pct) values (test.id('vehicle:ORJ'), test.id('booking:OR-18'), 'pickup', 80000, 100);
insert into field_jobs (id, booking_id, vehicle_id, kind, scheduled_at, work_day, assigned_to, status)
values (test.id('or18:job'), test.id('booking:OR-18'), test.id('vehicle:ORJ'), 'return_check_in', now() + interval '1 day', app.today() + 1, test.id('or_field'), 'scheduled');
create function test.or_last() returns text language sql as $$
  select coalesce(app.field_read_0031(test.id('or_field'), 'job', jsonb_build_object('id', test.id('or18:job'))) #>> '{pickup,odometer_km}', 'none') $$;
select test.eq('check-out: compared with the check-in''s reading of the same car', test.or_last(), '80000');
update field_jobs set vehicle_id = test.id('vehicle:ORW') where id = test.id('or18:job');  -- what app.swap_vehicle does
select test.eq('check-out after a swap: no reading of the other car', test.or_last(), 'none');
-- ---------------------------------------------------------------- 7559 (REQ-1361, REQ-1362): cars going out today, and payments past their date
select test.mk_user('or_sales', 'va', 'sales');
select test.mk_vehicle('ORK', 'or_o');
select test.mk_vehicle('ORL', 'or_o');
select test.mk_vehicle('ORM', 'or_o');
select test.mk_vehicle('ORN', 'or_o');
create function test.or_tonight() returns text language sql stable as $$ select to_char(app.today(), 'YYYY-MM-DD') || ' 23:59' $$;
select test.mk_booking('OR-20', 'ORK', 'or_r', test.or_t(- interval '26 hours'), test.or_t(interval '3 days'), 'confirmed');
select test.mk_booking('OR-21', 'ORL', 'or_r', test.or_tonight(), test.or_t(interval '4 days'), 'confirmed');
select test.mk_booking('OR-22', 'ORM', 'or_r', test.or_tonight(), test.or_t(interval '4 days'), 'offered');
select test.mk_booking('OR-23', 'ORN', 'or_r', test.or_t(- interval '1 minute'), test.or_t(interval '4 days'), 'on_rent');
update bookings set handed_over_at = now() where booking_number = 'OR-23';
select test.mk_booking('OR-24', 'ORN', 'or_r', test.or_t(interval '5 days'), test.or_t(interval '6 days'), 'confirmed');
select test.mk_booking('OR-25', 'ORM', 'or_r', '2025-05-01 10:00', '2025-05-04 10:00', 'closed');
update payments set status = 'failed' where booking_id in (select id from bookings where booking_number in ('OR-17', 'OR-20', 'OR-21', 'OR-24', 'OR-25'));  -- mk_booking pays them
insert into field_jobs (id, booking_id, vehicle_id, kind, scheduled_at, work_day, assigned_to, status)
values (test.id('or21:job'), test.id('booking:OR-21'), test.id('vehicle:ORL'), 'handover', now() + interval '1 minute', app.today(), test.id('or_field'), 'scheduled');
create function test.or_go(p_user text, p_call text default 'ops_read') returns jsonb language sql as $$
  select jsonb_object_agg(x ->> 'number', x || jsonb_build_object('n', o)) from jsonb_array_elements(public.door(test.id(p_user), 'aal2', p_call, 'going_out_today', '{}') -> 'rows') with ordinality e(x, o) where x ->> 'number' like 'OR-2_' $$;
select test.eq('going out: today''s bookings and offers, a late one of an earlier day and what is gone; not next week''s',
  (select string_agg(k, ',' order by k) from jsonb_object_keys(test.or_go('or_admin')) k), 'OR-20,OR-21,OR-22,OR-23');
select test.ok('going out: the late one is first and the gone one last',
  (select (g #>> '{OR-20,late}')::boolean and (g #>> '{OR-23,gone}')::boolean and (g #>> '{OR-20,n}')::int < least((g #>> '{OR-21,n}')::int, (g #>> '{OR-22,n}')::int)
      and (g #>> '{OR-23,n}')::int > greatest((g #>> '{OR-21,n}')::int, (g #>> '{OR-22,n}')::int) from test.or_go('or_admin') g));
select test.ok('going out: what each still needs, who has the job, and an offer waits for its yes',
  (select (g #> '{OR-20,needs}') @> '["signature", "nobody"]' and not (g #> '{OR-21,needs}') ? 'nobody' and g #>> '{OR-21,assigned}' is not null
      and g #> '{OR-22,needs}' = '["offer"]' and g #> '{OR-23,needs}' = '[]' from test.or_go('or_fleet') g));
select test.ok('going out: the office sees money and the phone; Sales neither; field staff the phone on their own job only',
  (select f #> '{OR-21,pay}' is not null and (f #> '{OR-21,renter}') ? 'phone' and not (s -> 'OR-21') ? 'pay' and not (s #> '{OR-21,renter}') ? 'phone' and not (s #> '{OR-20,needs}') ? 'deposit'
      and (d #> '{OR-21,renter}') ? 'phone' and not (d #> '{OR-20,renter}') ? 'phone' and not (d -> 'OR-21') ? 'pay'
      and (f #> '{OR-21,needs}') ? 'payment' and not (s #> '{OR-21,needs}') ? 'payment' and (s #> '{OR-21,needs}') ? 'office'
     from test.or_go('or_fin') f, test.or_go('or_sales') s, test.or_go('or_field', 'field_read') d));
create function test.or_owes(p_user text) returns jsonb language sql as $$
  select coalesce(jsonb_object_agg(x ->> 'number', x), '{}') from jsonb_array_elements(public.door(test.id(p_user), 'aal2', 'ops_read', 'overdue_payments', '{}') -> 'rows') x $$;
select test.ok('overdue: an unpaid rental past its payment date, however old, and not one still ahead',
  (select o ? 'OR-20' and o ? 'OR-17' and not o ? 'OR-24' and (o #>> '{OR-20,due_cents}')::bigint > 0 from test.or_owes('or_fin') o));
update payments set status = 'succeeded' where booking_id = test.id('booking:OR-20');
select test.ok('overdue: a closed rental that still owes stays on the list', test.or_owes('or_fin') ? 'OR-25');
select test.ok('overdue: paid, it leaves the list', not test.or_owes('or_fin') ? 'OR-20');
select test.throws('overdue: Sales does not read it', $$select test.or_owes('or_sales')$$, 'Admin, Finance');
-- 7694 (REQ-1386): a paid charge added after the return, or a tip, never stands as rent paid
create function test.or_later(p_number text, p_cents bigint, p_pay uuid) returns uuid language sql as $$
  insert into booking_line_items (booking_id, charge_type, quantity, unit_amount_cents, amount_cents, hst_applies, hst_cents, revenue_class, stage, payment_id, statement_id)
  select test.id('booking:' || p_number), 'late_return_fee', 1, p_cents, p_cents, false, 0, f.revenue_class, 'check_in', p_pay, test.id('st:' || p_number) from fee_types f where f.code = 'late_return_fee'
  returning id $$;
create function test.or_pay(p_number text, p_key text, p_purpose text, p_cents bigint) returns uuid language sql as $$
  insert into payments (id, booking_id, renter_id, purpose, kind, method, amount_cents, status, processed_at)
  select test.id('orp:' || p_key), b.id, b.renter_id, p_purpose, 'charge', 'e_transfer', p_cents, 'succeeded', now() from bookings b where b.id = test.id('booking:' || p_number) returning id $$;
create function test.or_owed(p_number text) returns bigint language sql as $$ select coalesce((test.or_owes('or_fin') #>> array[p_number, 'due_cents'])::bigint, 0) $$;
select test.mk_booking('OR-26', 'ORM', 'or_r', '2025-06-01 10:00', '2025-06-04 10:00', 'closed');
update payments set status = 'failed' where booking_id = test.id('booking:OR-26');
insert into booking_statements (id, booking_id, statement_number, kind) values (test.id('st:OR-26'), test.id('booking:OR-26'), 'RS-OR26', 'check_in');
create temp table or_rent as select total_due_at_booking_cents as c from bookings where id = test.id('booking:OR-26');
select test.or_later('OR-26', (select c from or_rent), test.or_pay('OR-26', 'later', 'post_rental', (select c from or_rent)));
select test.eq('overdue: a paid charge after the return does not hide the unpaid rent', test.or_owed('OR-26'), (select c from or_rent));
select test.or_pay('OR-26', 'tip', 'tip', (select c from or_rent));
select test.eq('overdue: nor does a tip', test.or_owed('OR-26'), (select c from or_rent));
select test.or_later('OR-26', 5000, null);
select test.or_pay('OR-26', 'untied', 'post_rental', 2000);
select test.eq('overdue: a later payment not tied to a line pays the open later charge, once', test.or_owed('OR-26'), (select c + 3000 from or_rent));
select test.or_pay('OR-26', 'over', 'post_rental', 4000);
select test.eq('overdue: what is paid past the later charges counts for the rent', test.or_owed('OR-26'), (select c - 1000 from or_rent));
select test.or_pay('OR-26', 'rent', 'booking_total', (select c - 1000 from or_rent));
select test.eq('overdue: the rent paid too, it leaves the list', test.or_owed('OR-26'), 0::bigint);
insert into refunds (booking_id, payment_id, reason, amount_cents, status, approved_by, paid_at) values (test.id('booking:OR-26'), test.id('orp:later'), 'goodwill', 1500, 'paid', test.id('or_admin'), now());
select test.eq('overdue: a refund of the later charge does not make the rent owed again', test.or_owed('OR-26'), 0::bigint);
-- a paid extension: outside the total it is not rent paid; once a reprice folds it into the total it counts and is not asked for again
select test.mk_booking('OR-27', 'ORM', 'or_r', '2025-07-01 10:00', '2025-07-04 10:00', 'closed');
update payments set status = 'failed' where booking_id = test.id('booking:OR-27');
insert into booking_statements (id, booking_id, statement_number, kind) values (test.id('st:OR-27'), test.id('booking:OR-27'), 'RS-OR27', 'check_in');
insert into booking_line_items (booking_id, charge_type, quantity, unit_amount_cents, amount_cents, hst_applies, hst_cents, revenue_class, stage, payment_id)
select test.id('booking:OR-27'), 'rental_charge', 1, 10000, 10000, false, 0, f.revenue_class, 'extension', test.or_pay('OR-27', 'ext', 'extension', 10000) from fee_types f where f.code = 'rental_charge';
-- the extension's plan and daily fees (2000 of its 10000) never enter rental_charge_cents (7703)
update bookings set rental_charge_cents = rental_charge_cents + 8000 where id = test.id('booking:OR-27');
select test.or_later('OR-27', 7000, test.or_pay('OR-27', 'toll', 'post_rental', 7000)), test.or_pay('OR-27', 'tip2', 'tip', 1500);
select test.eq('overdue: a paid extension, a paid later charge and a tip leave the whole rent owed', test.or_owed('OR-27'),
  (select total_due_at_booking_cents from bookings where id = test.id('booking:OR-27')));
select test.eq('overdue: the same figure as the Money tab', test.or_owed('OR-27'), app.booking_part_open(test.id('booking:OR-27'), 'balance'));
update payments set status = 'succeeded' where booking_id = test.id('booking:OR-27');
select test.eq('overdue: the rent paid as well, nothing is owed', test.or_owed('OR-27'), 0::bigint);
update booking_line_items set amount_cents = amount_cents + 10000, unit_amount_cents = unit_amount_cents + 10000 where booking_id = test.id('booking:OR-27') and stage = 'booking' and charge_type = 'rental_charge';
update bookings set total_due_at_booking_cents = total_due_at_booking_cents + 10000 where id = test.id('booking:OR-27');
select test.eq('overdue: a paid extension folded into the total is not asked for again', test.or_owed('OR-27'), 0::bigint);
-- a second extension, paid and not folded, beside the folded one: each is judged by itself
insert into booking_line_items (booking_id, charge_type, quantity, unit_amount_cents, amount_cents, hst_applies, hst_cents, revenue_class, stage, payment_id, created_at)
select test.id('booking:OR-27'), 'rental_charge', 1, 12000, 12000, false, 0, f.revenue_class, 'extension', test.or_pay('OR-27', 'ext2', 'extension', 12000), now() + interval '1 day' from fee_types f where f.code = 'rental_charge';
update bookings set rental_charge_cents = rental_charge_cents + 12000 where id = test.id('booking:OR-27');
select test.eq('overdue: one extension folded, the next one not, all paid: nothing is owed', test.or_owed('OR-27'), 0::bigint);
update payments set status = 'failed' where id = test.id('orp:ext');
select test.eq('overdue: the folded extension not paid is owed, the paid one beside it does not hide it', test.or_owed('OR-27'), 10000::bigint);
update payments set status = 'succeeded' where id = test.id('orp:ext');
-- damage, a toll and a deductible paid are never rent, tied to a line or not; the refund cases
select test.mk_booking('OR-28', 'ORM', 'or_r', '2025-08-01 10:00', '2025-08-04 10:00', 'closed');
update payments set status = 'failed' where booking_id = test.id('booking:OR-28');
insert into booking_statements (id, booking_id, statement_number, kind) values (test.id('st:OR-28'), test.id('booking:OR-28'), 'RS-OR28', 'check_in');
create temp table or_rent28 as select total_due_at_booking_cents as c from bookings where id = test.id('booking:OR-28');
select test.or_pay('OR-28', 'dmg', 'damage', 500000), test.or_pay('OR-28', 'tolls', 'toll_ticket', 500000), test.or_pay('OR-28', 'ded', 'deductible', 500000);
select test.eq('overdue: damage, a toll and a deductible paid do not hide the unpaid rent', test.or_owed('OR-28'), (select c from or_rent28));
select test.or_pay('OR-28', 'rent28', 'booking_total', (select c from or_rent28)), test.or_pay('OR-28', 'tip28', 'tip', 1000), test.or_later('OR-28', 5000, test.or_pay('OR-28', 'fee28', 'post_rental', 5000));
select test.eq('overdue: with the rent paid nothing is owed', test.or_owed('OR-28'), 0::bigint);
create function test.or_refund(p_pay text, p_reason text, p_cents bigint) returns void language sql as $$
  insert into refunds (booking_id, payment_id, reason, amount_cents, status, approved_by, paid_at) values (test.id('booking:OR-28'), test.id('orp:' || p_pay), p_reason, p_cents, 'paid', test.id('or_admin'), now()) $$;
select test.or_refund('tip28', 'other', 5000);
select test.eq('overdue: a later charge given back under the wrong payment does not make the rent owed', test.or_owed('OR-28'), 0::bigint);
select test.or_refund('rent28', 'goodwill', 5000);
select test.eq('overdue: rent given back as goodwill is not asked for again', test.or_owed('OR-28'), 0::bigint);
update payments set method = 'card' where id = test.id('orp:rent28');
select test.eq('overdue: and the Money tab does not ask for it either', app.booking_part_open(test.id('booking:OR-28'), 'balance'), 0::bigint);
select test.or_refund('rent28', 'duplicate', 7000);
select test.eq('overdue: rent given back for another reason is owed', test.or_owed('OR-28'), 7000::bigint);

-- folded here (test budget): REQ-1399: ask the renter first; only a confirmed return looks for the next rental. Fixtures "nr".
select test.mk_owner('nr_o');
select test.mk_vehicle('NRA', 'nr_o');
select test.mk_vehicle('NRB', 'nr_o');
select test.mk_vehicle('NRC', 'nr_o');
select test.mk_vehicle('NRX', 'nr_o');
insert into vehicle_listings (vehicle_id, slug, headline, status, home_area, seats) select test.id('vehicle:' || v), 'nr-' || lower(v), 'nr ' || v, 'published', 'Leslieville', 5 from unnest(array['NRA', 'NRB', 'NRC', 'NRX']) v;
update rate_cards set daily_rate_cents = 40000 where vehicle_id = test.id('vehicle:NRX');   -- not comparable
select test.mk_renter('nr_r');
create function test.nr_now() returns timestamptz language sql immutable as $$ select timestamptz '2027-03-10 10:00 America/Toronto' $$;
create function test.nr_t(p interval) returns text language sql stable as $$
  select to_char((test.nr_now() + p) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI') $$;
select test.mk_booking('NR-1', 'NRA', 'nr_r', test.nr_t(- interval '3 days'), test.nr_t(interval '2 days'), 'on_rent');
select test.mk_booking('NR-2', 'NRB', 'nr_r', test.nr_t(- interval '2 days'), test.nr_t(interval '1 day'), 'on_rent');
create function test.nr_types(p text) returns text language sql stable as $$
  select coalesce(string_agg(t.task_type || '/' || t.status, ',' order by t.task_type, t.dedupe_key, t.status::text), '') from tasks t
   where t.booking_id = test.id('booking:' || p) and t.task_type in ('extend_ask', 'next_rental') $$;
create function test.nr_car(p text) returns text language sql stable as $$
  select coalesce(string_agg(t.task_type || ':' || t.status, ',' order by t.created_at, t.id), '') from tasks t where t.vehicle_id = test.id('vehicle:' || p) and t.task_type = 'next_rental' $$;
create function test.nr_close(p text, p_note text, p_at timestamptz) returns void language sql as $$
  update tasks set status = 'done', completed_at = p_at, completion_note = p_note
   where booking_id = test.id('booking:' || p) and task_type = 'extend_ask' and status = 'open' $$;

select app.job_next_rental(test.nr_now());
select app.job_next_rental(test.nr_now());
-- 7988: not before they have had it a while
select test.mk_vehicle('NRP', 'nr_o');
select test.mk_booking('NR-P', 'NRP', 'nr_r', test.nr_t(- interval '20 minutes'), test.nr_t(interval '2 days'), 'confirmed');
select app.job_next_rental(test.nr_now());
select test.eq('REQ-1399: at the pickup time nobody is asked to keep the car', test.nr_types('NR-P'), ''::text);
select test.eq('REQ-1399: twelve hours later the rental is due back', (select count(*) from app.cars_due_back(test.nr_now() + interval '12 hours') where booking_number = 'NR-P'), 1::bigint);
select test.mk_booking('NR-Q', 'NRP', 'nr_r', test.nr_t(interval '4 days'), test.nr_t(interval '4 days 5 hours'), 'confirmed');
select test.eq('REQ-1399: a five-hour rental is due back from halfway', (select string_agg((select count(*) from app.cars_due_back(t.at) where booking_number = 'NR-Q')::text, ',' order by t.at)
  from unnest(array[test.nr_now() + interval '4 days 2 hours', test.nr_now() + interval '4 days 3 hours']) t(at)), '0,1'::text);
select test.eq('the renter is asked first, once, and nothing is looked for yet', test.nr_types('NR-1'), 'extend_ask/open'::text);
select test.eq('REQ-1483: a car that nobody has gets its To do, one that is out waits for the renter''s answer', test.nr_car('NRC') || '/' || test.nr_car('NRA'), 'next_rental:open/'::text);
select test.nr_close('NR-1', 'ASKED by portal', test.nr_now());
select test.nr_close('NR-2', 'RETURNING: said so by text', test.nr_now());
select app.job_next_rental(test.nr_now() + interval '1 hour');
select test.eq('no answer and no time passed: no second round', test.nr_types('NR-1'), 'extend_ask/done'::text);
select test.eq('a confirmed return looks for the next rental', test.nr_types('NR-2'), 'extend_ask/done,next_rental/open'::text);
select app.job_next_rental(test.nr_now() + interval '7 hours');
select test.eq('no answer for 6 hours: the chase', test.nr_types('NR-1'), 'extend_ask/done,extend_ask/open'::text);
select test.mk_booking('NR-3', 'NRB', 'nr_r', test.nr_t(interval '2 days'), test.nr_t(interval '3 days'), 'offered');
select app.job_next_rental(test.nr_now() + interval '8 hours');
select test.eq('REQ-1483: an unpaid offer does not fill the car', test.nr_types('NR-2'), 'extend_ask/done,next_rental/open'::text);
set session_replication_role = replica;
update bookings set status = 'confirmed' where id = test.id('booking:NR-3');
set session_replication_role = default;
select app.job_next_rental(test.nr_now() + interval '8 hours');
select test.eq('REQ-1483: a paid rental within a day of the return closes it', test.nr_types('NR-2'), 'extend_ask/done,next_rental/done'::text);
select test.nr_close('NR-1', 'EXTENDING: will pay tonight', test.nr_now() + interval '9 hours');
select app.job_next_rental(test.nr_now() + interval '20 hours');
select test.eq('an extending renter is not asked again and the car is not offered', test.nr_types('NR-1'), 'extend_ask/done,extend_ask/done'::text);
select app.job_next_rental(test.nr_now() + interval '22 hours');
select test.eq('an extension still unpaid after 12 hours is asked about again', test.nr_types('NR-1'), 'extend_ask/done,extend_ask/done,extend_ask/open'::text);
insert into agent_escalations (role, source, source_ref, title, detail, status, finished_at)
select 'cs', 'todo', id::text, 'x', 'x', 'failed', test.nr_now() + interval '22 hours' from tasks
 where booking_id = test.id('booking:NR-1') and task_type = 'extend_ask' and status = 'open';
select app.job_next_rental(test.nr_now() + interval '29 hours');
select test.eq('a run that ended without closing its To do does not stall the asking', test.nr_types('NR-1'), 'extend_ask/done,extend_ask/done,extend_ask/done,extend_ask/open'::text);
set session_replication_role = replica;
update bookings set status = 'expired' where id = test.id('booking:NR-3');
set session_replication_role = default;
select app.job_next_rental(test.nr_now() + interval '9 hours');
select test.eq('an offer that expired brings the next rental To do back', test.nr_types('NR-2'), 'extend_ask/done,next_rental/done,next_rental/open'::text);
-- REQ-1483: who asked and never got a car, written to about a similar car only; back again the next day; the summary and the follow-ups name it
select test.mk_renter('nr_ask'), test.mk_renter('nr_dear'), test.mk_renter('nr_stop');
select test.mk_booking('NR-A1', 'NRB', 'nr_ask', test.nr_t(- interval '9 days'), test.nr_t(- interval '8 days'), 'expired');
select test.mk_booking('NR-A2', 'NRX', 'nr_dear', test.nr_t(- interval '9 days'), test.nr_t(- interval '8 days'), 'expired');
select test.mk_booking('NR-A3', 'NRB', 'nr_stop', test.nr_t(- interval '9 days'), test.nr_t(- interval '8 days'), 'expired');
update bookings set created_at = test.nr_now() - interval '12 days' where booking_number in ('NR-A1', 'NR-A2', 'NR-A3');
update renters set sms_opt_out_at = now() where id = test.id('renter:nr_stop');
update renters set mobile = '+1416555' || (180 + n) || '1' from unnest(array['nr_ask', 'nr_dear']) with ordinality x(l, n) where id = test.id('renter:' || l);
insert into tasks (queue, task_type, title, vehicle_id) values ('fleet', 'offer_hold', 'nr: held', test.id('vehicle:NRX'));
insert into agent_escalations (role, source, source_ref, title, detail, status, finished_at)
select 'sales', 'todo', id::text, 'x', 'x', 'handed_back', test.nr_now() + interval '1 hour' from tasks where vehicle_id = test.id('vehicle:NRC') and task_type = 'next_rental';
update tasks set created_at = test.nr_now() where vehicle_id = test.id('vehicle:NRC') and task_type = 'next_rental';
select app.job_next_rental(test.nr_now() + interval '10 hours');
select test.eq('REQ-1483: nothing new at night', (select count(*) from tasks where vehicle_id = test.id('vehicle:NRC') and task_type = 'next_rental' and status = 'open')::integer, 0);
select app.job_next_rental(test.nr_now() + interval '24 hours'); select app.job_next_rental(test.nr_now() + interval '24 hours');
select test.eq('REQ-1483: the next day the car that still sits is back once, and a hand-back does not stop it; a car on hold gets no new one',
  (select count(*) from tasks where vehicle_id = test.id('vehicle:NRC') and task_type = 'next_rental' and status = 'open') || ':' || (select count(*) from tasks where vehicle_id = test.id('vehicle:NRX') and task_type = 'next_rental' and status = 'open'), '1:0'::text);
select test.eq('REQ-1483: it names who asked for a similar car, once; never who wanted a much dearer one or sent STOP',
  (select count(*) filter (where detail like '%' || test.id('renter:nr_ask') || '%') || ':' || count(*) filter (where detail like '%' || test.id('renter:nr_dear') || '%') || ':' || count(*) filter (where detail like '%' || test.id('renter:nr_stop') || '%')
     from tasks where task_type = 'next_rental' and status = 'open'), '1:0:0'::text);
select test.ok('REQ-1483: the 8 pm summary and the follow-ups name the car that sits', app.cars_to_fill_line(test.nr_now() + interval '24 hours') like '%NRC%' and app.cars_to_fill_words(test.nr_now() + interval '24 hours') like '%carmacars.ca/cars/nr-nrc%');
select test.eq('the Sales agent gets the next rental To do', app.agent_todo_role('next_rental', 'sales'), 'sales'::text);
-- REQ-1497: the list that every run starts with, and a car's To do that comes back when its days change or an offer on it ends
update tasks set status = 'done', completed_at = test.nr_now() + interval '24 hours', completion_note = 'Nobody yet' where vehicle_id = test.id('vehicle:NRC') and task_type = 'next_rental' and status = 'open';
update tasks set created_at = test.nr_now() + interval '24 hours' where vehicle_id = test.id('vehicle:NRC') and task_type = 'next_rental' and completion_note = 'Nobody yet';
create function test.nr_open() returns integer language sql stable as $$ select count(*)::integer from tasks where vehicle_id = test.id('vehicle:NRC') and task_type = 'next_rental' and status = 'open' $$;
create temp table nr_seen (n serial, open integer);
select app.job_next_rental(test.nr_now() + interval '28 hours'); insert into nr_seen (open) select test.nr_open();
select test.mk_booking('NR-P1', 'NRC', 'nr_dear', test.nr_t(interval '6 days'), test.nr_t(interval '8 days'), 'confirmed');
select app.job_next_rental(test.nr_now() + interval '26 hours'); insert into nr_seen (open) select test.nr_open();   -- 3 hours apart
select app.job_next_rental(test.nr_now() + interval '28 hours'); insert into nr_seen (open) select test.nr_open();
update tasks set status = 'done', completed_at = test.nr_now() + interval '28 hours', completion_note = 'Nobody yet', created_at = test.nr_now() + interval '28 hours' where vehicle_id = test.id('vehicle:NRC') and task_type = 'next_rental' and status = 'open';
select app.job_next_rental(test.nr_now() + interval '32 hours'); insert into nr_seen (open) select test.nr_open();
select test.mk_booking('NR-P2', 'NRC', 'nr_ask', test.nr_t(interval '3 days'), test.nr_t(interval '4 days'), 'expired');
update bookings set offer_expires_at = test.nr_now() + interval '31 hours' where booking_number = 'NR-P2';
select app.job_next_rental(test.nr_now() + interval '32 hours'); insert into nr_seen (open) select test.nr_open();
select test.eq('REQ-1497: a car is asked for again when its days change or an offer on it ended, 3 hours apart, and not when nothing changed',
  (select string_agg(open::text, ',' order by n) from nr_seen), '0,0,1,0,1'::text);
select test.mk_vehicle(v, 'nr_o') from unnest(array['NRL', 'NRU', 'NRK', 'NRZ']) v;
insert into vehicle_listings (vehicle_id, slug, headline, status, home_area, seats) select test.id('vehicle:' || v), 'nr-' || lower(v), 'nr ' || v, 'published', 'Leslieville', 5 from unnest(array['NRL', 'NRU', 'NRK', 'NRZ']) v;
select test.mk_booking('NR-L', 'NRL', 'nr_r', test.nr_t(- interval '3 days'), test.nr_t(interval '20 hours'), 'on_rent');
select test.mk_booking('NR-L2', 'NRL', 'nr_dear', test.nr_t(interval '40 hours'), test.nr_t(interval '5 days'), 'confirmed');   -- late, and somebody waits
select test.mk_booking('NR-U', 'NRU', 'nr_stop', test.nr_t(- interval '6 days'), test.nr_t(- interval '3 days'), 'confirmed');
insert into vehicle_calendar_blocks (vehicle_id, starts_at, ends_at, reason, source) values (test.id('vehicle:NRK'), test.nr_now(), test.nr_now() + interval '6 days', 'repair', 'staff');
update vehicles set exit_date = app.local_date(test.nr_now()) + 10 where id = test.id('vehicle:NRZ');
create temp table nr_list as select app.cars_now_words(test.nr_now() + interval '24 hours') as w, app.cars_now_words(test.nr_now() + interval '24 hours', true) as fleet;
create function test.nr_part(p_from text, p_to text) returns text language sql as $$ select split_part(split_part(w, p_from, 2), p_to, 1) from nr_list $$;
select test.eq('REQ-1497: free until the next paid rental, the days after it and after a repair, a late car with a next renter, one never recorded only from tomorrow, a car that leaves only until then',
  concat_ws(':', test.nr_part('AVAILABLE NOW:', 'COMING BACK') ilike '%NRC (available now until%', test.nr_part('GAPS AND LATER', 'NOT SURE') ilike '%NRC (available from%', test.nr_part('GAPS AND LATER', 'NOT SURE') ilike '%NRK (available from%',
    test.nr_part('NOT SURE (', 'NOT AVAILABLE in') ilike '%NRL (past its return)%', test.nr_part('AVAILABLE NOW:', 'NOT SURE (') ilike '%NRU (available from%never recorded%', test.nr_part('AVAILABLE NOW:', 'COMING BACK') ilike '%NRZ (available now until%'), 't:t:t:t:t:t'::text);
select test.eq('REQ-1497: the list has no renter and no booking number; Fleet gets the number of a car to settle',
  (select (w ~ 'NR-')::text || ':' || (fleet ilike '%NRL (past its return, NR-L)%')::text || ':' || (select count(*) from renters r where r.id in (test.id('renter:nr_r'), test.id('renter:nr_dear'), test.id('renter:nr_stop')) and position(r.legal_name in w || fleet) > 0) from nr_list), 'false:true:0'::text);
select app.job_next_rental(test.nr_now() + interval '32 hours');
select test.eq('REQ-1497: a late car with a next renter gets no next rental To do', test.nr_car('NRL'), ''::text);
-- a To do that an agent run left open is tried again after 3 hours, the same day, although nothing changed
update tasks set status = 'done', completed_at = test.nr_now() + interval '48 hours', completion_note = 'No longer needed: test', created_at = test.nr_now() where vehicle_id = test.id('vehicle:NRC') and task_type = 'next_rental';
select app.job_next_rental(test.nr_now() + interval '48 hours');
update tasks set created_at = test.nr_now() + interval '48 hours' where vehicle_id = test.id('vehicle:NRC') and task_type = 'next_rental' and status = 'open';
insert into agent_escalations (role, source, source_ref, title, detail, status, finished_at)
select 'sales', 'todo', id::text, 'x', 'x', 'handed_back', test.nr_now() + interval '48 hours 5 minutes' from tasks where vehicle_id = test.id('vehicle:NRC') and task_type = 'next_rental' and status = 'open';
create temp table nr_left as select test.nr_open() as before, id from tasks where vehicle_id = test.id('vehicle:NRC') and task_type = 'next_rental' and status = 'open';
select app.job_next_rental(test.nr_now() + interval '50 hours');
create temp table nr_left2 as select count(*) as same from tasks t join nr_left l on l.id = t.id where t.status = 'open';
select app.job_next_rental(test.nr_now() + interval '52 hours');
select test.eq('REQ-1497: a car task that a run left open waits 3 hours, then a new one comes the same day',
  (select before from nr_left) || ':' || (select same from nr_left2) || ':' || (select t.status from tasks t join nr_left l on l.id = t.id) || ':' || test.nr_open(), '1:1:done:1'::text);
-- a run that failed has told a person: that car waits for the next day
update tasks set created_at = test.nr_now() + interval '52 hours' where vehicle_id = test.id('vehicle:NRC') and task_type = 'next_rental' and status = 'open';
insert into agent_escalations (role, source, source_ref, title, detail, status, finished_at)
select 'sales', 'todo', id::text, 'x', 'x', 'failed', test.nr_now() + interval '52 hours 5 minutes' from tasks where vehicle_id = test.id('vehicle:NRC') and task_type = 'next_rental' and status = 'open';
select app.job_next_rental(test.nr_now() + interval '56 hours');
select test.eq('REQ-1497: after a failed run the car is not tried again the same day', test.nr_open(), 0);

-- ---------------------------------------------------------------- REQ-1466: a renter keeping the car is not late
select test.mk_vehicle('ORKP', 'or_o');
select test.mk_booking('OR-KEEP', 'ORKP', 'or_r', test.or_t(- interval '3 days'), test.or_t(- interval '3 hours'), 'on_rent');
select test.ok('keeping: an unmarked car past its time is late',
  (select (x ->> 'late')::boolean from jsonb_array_elements(app.handovers_today(test.id('or_fleet'))) x where x ->> 'booking_number' = 'OR-KEEP'));
select public.door(test.id('or_fleet'), null, 'ops_do', 'keeping_set', jsonb_build_object('booking', test.id('booking:OR-KEEP'), 'pay_by', now() + interval '2 days'));
select test.ok('keeping: listed as waiting for payment, not late',
  (select bool_and(not (x ->> 'late')::boolean and x ->> 'keeping_until' is not null)
     from jsonb_array_elements(app.handovers_today(test.id('or_fleet'))) x where x ->> 'booking_number' = 'OR-KEEP'));
select test.ok('keeping: the Admin overview moves it out of Late',
  (select not (d -> 'late') @> '[{"booking_number":"OR-KEEP"}]' and (d -> 'keeping') @> '[{"booking_number":"OR-KEEP"}]'
     from app.admin_dashboard_0030(test.id('or_admin')) d));
select public.door(test.id('or_fleet'), null, 'ops_do', 'keeping_set', jsonb_build_object('booking', test.id('booking:OR-KEEP')));
select test.ok('keeping: cleared, the car is late again', app.keeping_until(test.id('booking:OR-KEEP')) is null);
delete from booking_keeping where booking_id = test.id('booking:OR-KEEP');
insert into tasks (task_type, queue, title, status, booking_id, dedupe_key, completion_note, completed_at)
select 'extend_ask', 'cs', 'keeping?', 'done', b.id, 'extend_ask:' || b.id || ':' || floor(extract(epoch from b.return_at))::bigint || ':1', 'EXTENDING: will pay tonight', now()
  from bookings b where b.id = test.id('booking:OR-KEEP');
select test.ok('keeping: an EXTENDING answer counts to the end of the day, then the car is late',
  app.keeping_until(test.id('booking:OR-KEEP')) is not null and app.keeping_until(test.id('booking:OR-KEEP'), now() + interval '2 days') is null);
-- the connector marks it too: a preview changes nothing, the confirm does (REQ-1466)
delete from tasks where booking_id = test.id('booking:OR-KEEP') and task_type = 'extend_ask';
create temp table keep_ps as select api_access_enabled e from program_settings;
update program_settings set api_access_enabled = true where id is not null;
select app.api_key_create(test.id('or_admin'), test.id('or_admin'), 'Keep', array['admin:read', 'admin:write'], encode(sha256(convert_to('cc_live_or_keep', 'UTF8')), 'hex'), 'cc_live_or_k');
create temp table keep_args as select jsonb_build_object('booking', (select booking_number from bookings where id = test.id('booking:OR-KEEP')), 'pay_by', now() + interval '1 day') a;
create temp table keep_prev as select app.api_call(encode(sha256(convert_to('cc_live_or_keep', 'UTF8')), 'hex'), 'mark_keeping_car', a, 'test') r from keep_args;
select test.ok('keeping: the connector preview changes nothing: ' || (select coalesce(r ->> 'error', 'ok') from keep_prev),
  (select (r ->> 'ok')::boolean from keep_prev) and app.keeping_until(test.id('booking:OR-KEEP')) is null);
select app.api_call(encode(sha256(convert_to('cc_live_or_keep', 'UTF8')), 'hex'), 'mark_keeping_car',
  a || jsonb_build_object('confirm', true, 'preview_id', (select r #>> '{result,preview_id}' from keep_prev)), 'test') from keep_args;
select test.ok('keeping: the confirmed connector call marks it', app.keeping_until(test.id('booking:OR-KEEP')) is not null);
update program_settings set api_access_enabled = (select e from keep_ps) where id is not null;
-- a weekly rental paid to date is waiting for its next week, not late, and the owner is not told it is not back (7885)
delete from booking_keeping where booking_id = test.id('booking:OR-KEEP');
delete from tasks where booking_id = test.id('booking:OR-KEEP') and task_type = 'extend_ask';
select test.ok('weekly: without the weekly plan the car is late', app.keeping_until(test.id('booking:OR-KEEP')) is null);
insert into rolling_rentals (booking_id) values (test.id('booking:OR-KEEP'));
select test.ok('weekly: paid to date, it is waiting for payment to the end of the day, then late',
  app.keeping_until(test.id('booking:OR-KEEP')) is not null and app.keeping_until(test.id('booking:OR-KEEP'), now() + interval '2 days') is null);
select app.job_r49_notices(now());
select test.ok('weekly: the owner is not told the car is not back',
  not exists (select 1 from app_events where code = 'owner_late_return' and entity_id = test.id('booking:OR-KEEP')));
insert into booking_line_items (booking_id, charge_type, quantity, unit_amount_cents, amount_cents, hst_applies, hst_cents, revenue_class, stage)
values (test.id('booking:OR-KEEP'), 'rental_charge', 1, 500000, 500000, false, 0, (select revenue_class from fee_types where code = 'rental_charge'), 'booking');
select test.ok('weekly: owing a day or more, the car is late', app.keeping_until(test.id('booking:OR-KEEP')) is null);
delete from booking_line_items where booking_id = test.id('booking:OR-KEEP') and amount_cents = 500000;
update rolling_rentals set end_at = (select return_at from bookings where id = booking_id) where booking_id = test.id('booking:OR-KEEP');
select test.ok('weekly: after notice the car is late', app.keeping_until(test.id('booking:OR-KEEP')) is null);
select app.job_r49_notices(now());
select test.ok('weekly: and then the owner is told',
  exists (select 1 from app_events where code = 'owner_late_return' and entity_id = test.id('booking:OR-KEEP')));

-- ---------------------------------------------------------------- REQ-1478 (7892): an agreed later return, and the next renter whose car is not back
select test.mk_vehicle('ORNB', 'or_o');
select test.mk_renter('or_next');
update renters set mobile = '+14165550187' where id = test.id('renter:or_next');
create function test.or_noon() returns timestamptz language sql stable as $$ select ((date_trunc('day', now() at time zone 'America/Toronto')
  + case when extract(hour from now() at time zone 'America/Toronto') < 12 then interval '12 hours' else interval '36 hours' end) at time zone 'America/Toronto') $$;
-- the next booking is made while the car is still in time, then its return passes
select test.mk_booking('OR-OUT', 'ORNB', 'or_r', test.or_t(- interval '47 hours'), test.or_t(interval '5 minutes'), 'on_rent');
select test.mk_booking('OR-NEXT', 'ORNB', 'or_next', to_char((test.or_noon() + interval '2 hours') at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'), test.or_t(interval '4 days'), 'confirmed');
update bookings set return_at = now() - interval '3 hours' where id = test.id('booking:OR-OUT');
select test.eq('not back: the next booking names the rental that has the car',
  app.car_still_out(test.id('booking:OR-NEXT'), test.or_noon()) ->> 'booking_number', 'OR-OUT');
select test.eq('not back: the renter with the car is known as the one the next waits for',
  app.next_renter_of(test.id('booking:OR-OUT'), test.or_noon()) ->> 'booking_number', 'OR-NEXT');
select test.ok('REQ-1524: both renters count as waiting for this car, for a shorter pause after a staff call',
  app.car_waits_now('+14165550187', test.or_noon()) and app.car_waits_now(app.phone_e164((select mobile from renters where id = test.id('renter:or_r'))), test.or_noon()) and not app.car_waits_now('+14165550999', test.or_noon()));
select test.ok('not back: the booking an agent reads shows it on both sides',
  app.api_booking_row(test.id('booking:OR-NEXT')) -> 'car_still_out' is not distinct from coalesce(app.car_still_out(test.id('booking:OR-NEXT')), 'null')
  and app.api_booking_row(test.id('booking:OR-OUT')) ? 'next_renter_waits');
select test.ok('not back: the message check knows both renters',
  (select (n -> 'cars_out' = '["OR-NEXT"]') = (app.car_still_out(test.id('booking:OR-NEXT')) is not null) and not (n ->> 'holds_next')::boolean and (o ->> 'holds_next')::boolean = (app.next_renter_of(test.id('booking:OR-OUT')) is not null)
     from public.server_message_facts(jsonb_build_object('convo', 'r:' || test.id('renter:or_next'))) n, public.server_message_facts(jsonb_build_object('convo', 'r:' || test.id('renter:or_r'))) o));
-- 8036: the texts the site writes by itself ask the same: a missed call four minutes before the pickup was told its time (Jan 1 2027)
create table or_cfg as select id, auto_reply_sms r, auto_reply_quiet_from_hour f, auto_reply_quiet_until_hour u, phone_enabled e from program_settings;
update program_settings set auto_reply_sms = true, auto_reply_quiet_from_hour = 0, auto_reply_quiet_until_hour = 0, phone_enabled = true where id is not null;
insert into phone_threads (number, match_kind, renter_id) values ('+14165550187', 'renter', test.id('renter:or_next')) on conflict (number) do update set renter_id = excluded.renter_id, match_kind = 'renter';
create function test.or_missed(p_id text) returns jsonb language plpgsql as $$ declare v jsonb; begin
  delete from missed_call_replies where thread_id = (select id from phone_threads where number = '+14165550187');
  perform app.server_phone_event(jsonb_build_object('event_id', p_id, 'type', 'call.missed', 'call_id', p_id, 'quo_id', p_id, 'direction', 'in', 'their_number', '+14165550187', 'status', 'missed', 'at', now() - interval '1 minute', 'missed', true));
  update missed_call_replies set due_at = now() where activity_id = (select id from phone_activity where quo_id = p_id);
  select e -> 'booking' into v from jsonb_array_elements(public.server_missed_call_due(50)) e where e ->> 'id' = (select id::text from phone_activity where quo_id = p_id);
  return v;
end $$;
-- the same answers, with the car out and then back: the missed-call reply, the answer about their booking, a text that waited for the morning, a text copy
create function test.or_texts(p_id text) returns text language sql as $$
  select concat_ws('/', test.or_missed(p_id) ->> 'car_out', app.own_booking_facts('sms', '+14165550187') ->> 'car_out',
    coalesce(app.text_drop_reason(jsonb_populate_record(null::phone_outbox, jsonb_build_object('id', gen_random_uuid(), 'kind', 'auto_reply', 'to_number', '+14165550187', 'body', 'Your pickup is ' || app.phone_when(b.pickup_at) || '.'))), 'goes'),
    app.phone_sms_vars(b.id) ->> 'pickup' = app.phone_when(b.pickup_at), nullif(app.pickup_time_said(b.id), '') is not null)
    from bookings b where b.id = test.id('booking:OR-NEXT') $$;
select test.eq('not back (8036): no automatic text states the pickup time, and one that waited with it is not sent', test.or_texts('ACor8036a'),
  'true/true/not sent: it states a pickup time and the car is not back/f/f');
select test.eq('not back (8036): a text that leaves the time out goes', app.text_drop_reason(jsonb_populate_record(null::phone_outbox, jsonb_build_object('id', gen_random_uuid(), 'kind', 'auto_reply', 'to_number', '+14165550187', 'body', 'Your pickup is on.'))), null);
select app.notify_reminders_pre0970(test.or_noon());
select test.ok('not back: no email says that the car is ready',
  not exists (select 1 from app_events where entity_id = test.id('booking:OR-NEXT') and code in ('renter_pickup_soon', 'renter_booking_reminder')));
select app.notify_reminders_pre0970(test.or_noon() + interval '4 hours');
select test.ok('not back: and none that says "you are all set" after the pickup time',
  not exists (select 1 from app_events where entity_id = test.id('booking:OR-NEXT') and code = 'renter_trip_started'));
select app.notify_booking_staff_pre0540(test.or_noon() + interval '4 hours');
select app.job_presumed_out(test.or_noon() + interval '4 hours');
select test.ok('not back (7893): nobody is asked to record this pickup or mark a no-show',
  not exists (select 1 from tasks where booking_id = test.id('booking:OR-NEXT') and task_type like 'pickup_unrecorded%'));
select test.ok('not back: a pickup days away is not touched', app.car_still_out(test.id('booking:OR-NEXT'), test.or_noon() - interval '9 hours') is null);
create temp table or_before as select return_at, handed_over_at from bookings where id = test.id('booking:OR-OUT');
-- REQ-1483: late with a pickup nobody recorded is out all the same; the unpaid offer after it goes to Sales, once
set session_replication_role = replica;
update bookings set status = 'confirmed', return_at = now() - interval '2 hours', handed_over_at = null where id = test.id('booking:OR-OUT');
set session_replication_role = default;
select test.mk_renter('or_unpaid');
select test.mk_booking('OR-UNPAID', 'ORNB', 'or_unpaid', test.or_t(interval '3 hours'), test.or_t(interval '20 hours'), 'offered');
select app.offers_on_cars_out(); select app.offers_on_cars_out();
select test.eq('REQ-1483: the unpaid offer on it gets one To do for another car',
  (select count(*) || ':' || min(status) || ':' || bool_and(detail like '%Never tell them not to come%') from tasks where booking_id = test.id('booking:OR-UNPAID') and task_type = 'reoffer_booking'), '1:open:true'::text);
select test.eq('REQ-1483: and the car takes no new offer', app.car_out_blocker(test.id('vehicle:ORNB')) like 'OR-OUT is still out%', true);
insert into messages (renter_id, channel, direction, body, occurred_at) values (test.id('renter:or_r'), 'portal', 'inbound', 'I returned the car', now());
select test.eq('REQ-1483: the renter says it is back: free from the next day, not today',
  app.back_by_word(test.id('vehicle:ORNB'), now() + interval '2 days') || ':' || app.back_by_word(test.id('vehicle:ORNB'), now()), 'true:false'::text);
set session_replication_role = replica;
delete from messages where renter_id = test.id('renter:or_r') and body = 'I returned the car';
set session_replication_role = default;
update bookings set status = 'expired' where id = test.id('booking:OR-UNPAID');
select app.offers_on_cars_out();
select test.ok('REQ-1483: over, and the To do closes', not exists (select 1 from tasks where booking_id = test.id('booking:OR-UNPAID') and task_type = 'reoffer_booking' and status = 'open'));
set session_replication_role = replica;
update bookings b set status = 'on_rent', return_at = w.return_at, handed_over_at = w.handed_over_at from or_before w where b.id = test.id('booking:OR-OUT');
set session_replication_role = default;
-- REQ-1556 (8007): late hours before the next pickup: its own renter is asked already, and that To do gives way to the usual one
create temp table or_due as select pickup_at, return_at from bookings where id = test.id('booking:OR-OUT');
set session_replication_role = replica;
update bookings set pickup_at = pickup_at + (test.or_noon() - interval '4 hours' - return_at), return_at = test.or_noon() - interval '4 hours' where id = test.id('booking:OR-OUT');
set session_replication_role = default;
select app.next_renter_waits_sweep(test.or_noon() - interval '3 hours');
select test.eq('REQ-1556: late five hours before the next pickup: one early To do',
  (select string_agg(right(dedupe_key, 6), ',') from tasks where booking_id = test.id('booking:OR-NEXT') and task_type = 'next_renter_waits' and status = 'open'), ':early');
select test.ok('REQ-1556: and it asks the late renter only', (select detail from tasks where booking_id = test.id('booking:OR-NEXT') and dedupe_key like '%:early' and status = 'open') ~ 'Write nothing to the renter of OR-NEXT');
select test.ok('REQ-1556: every agent reads it at the top of its run', app.handovers_words(test.or_noon() - interval '3 hours') ~ 'OR-NEXT[^\n]*NOT BACK: still out on OR-OUT');
set session_replication_role = replica;
update bookings b set pickup_at = d.pickup_at, return_at = d.return_at from or_due d where b.id = test.id('booking:OR-OUT');
set session_replication_role = default;
-- a To do for customer service, once for a pickup time, in the hours that we write to renters
select app.next_renter_waits_sweep(test.or_noon());
select app.next_renter_waits_sweep(test.or_noon());
select test.eq('not back: one To do to tell the next renter',
  (select count(*) from tasks where booking_id = test.id('booking:OR-NEXT') and task_type = 'next_renter_waits' and status = 'open')::integer, 1);
-- a later return that staff agreed: nothing late goes to the renter, dates and money stay
create temp table or_was as select return_at, (select count(*) from booking_line_items l where l.booking_id = b.id) n from bookings b where id = test.id('booking:OR-OUT');
create temp table or_said as select public.door(test.id('or_fleet'), null, 'ops_do', 'keeping_set',
  jsonb_build_object('booking', test.id('booking:OR-OUT'), 'agreed', true, 'pay_by', test.or_noon() + interval '6 hours')) r;
select test.eq('agreed: the answer names the next renter whose pickup comes first',
  (select r #>> '{next_renter_waits,booking_number}' from or_said), 'OR-NEXT');
select test.ok('agreed: the dates and the money do not change',
  (select b.return_at = w.return_at and (select count(*) from booking_line_items l where l.booking_id = b.id) = w.n from bookings b, or_was w where b.id = test.id('booking:OR-OUT')));
-- before this, an offer for a day after the agreed time was refused (Jan 1 2027)
select test.ok('agreed: the car can be offered from after that time', app.car_out_blocker(test.id('vehicle:ORNB')) is null);
select test.ok('agreed: no late email to this renter, and the mark ends half a day after that time',
  app.renter_chase_paused(test.id('booking:OR-OUT'), now()) and not app.renter_chase_paused(test.id('booking:OR-OUT'), now() + interval '3 days'));
select test.throws('agreed: the final notice is refused',
  $$select app.late_action(test.id('or_fleet'), test.id('booking:OR-OUT'), 't14', '{}')$$, 'later return time');
select test.eq('agreed: the next renter still waits', app.car_still_out(test.id('booking:OR-NEXT'), test.or_noon()) ->> 'booking_number', 'OR-OUT');
-- back in time for the next pickup: nobody waits
select public.door(test.id('or_fleet'), null, 'ops_do', 'keeping_set', jsonb_build_object('booking', test.id('booking:OR-OUT'), 'agreed', true, 'pay_by', test.or_noon() + interval '1 hour'));
select test.ok('agreed before the next pickup: nobody waits', app.car_still_out(test.id('booking:OR-NEXT'), test.or_noon()) is null);
delete from booking_keeping where booking_id = test.id('booking:OR-OUT');
set session_replication_role = replica;
update bookings set status = 'returned', checked_in_at = now() where id = test.id('booking:OR-OUT');
set session_replication_role = default;
select app.next_renter_waits_sweep(test.or_noon());
select test.ok('back: nobody waits and the To do closes',
  app.car_still_out(test.id('booking:OR-NEXT'), test.or_noon()) is null
  and not exists (select 1 from tasks where booking_id = test.id('booking:OR-NEXT') and task_type = 'next_renter_waits' and status = 'open'));
select test.ok('not back (8036): nor does the deposit link by email', position('app.pickup_time_said(b.id)' in pg_get_functiondef('public.server_deposit_link_send(uuid,text)'::regprocedure)) > 0);
select test.eq('back (8036): then the time is stated again', test.or_texts('ACor8036b'), 'false/false/goes/t/t');
update program_settings s set auto_reply_sms = x.r, auto_reply_quiet_from_hour = x.f, auto_reply_quiet_until_hour = x.u, phone_enabled = x.e from or_cfg x where s.id = x.id;
select app.job_presumed_out(test.or_noon() + interval '4 hours');
select test.ok('back (7893): then the pickup is asked for as always',
  exists (select 1 from tasks where booking_id = test.id('booking:OR-NEXT') and task_type = 'pickup_unrecorded'));
-- the pickup emails say what we have
select test.mk_booking('OR-DEP', 'ORNB', 'or_next', test.or_t(interval '9 days'), test.or_t(interval '11 days'), 'confirmed');
update bookings set deposit_cents = 100000, deposit_pay_method = 'e_transfer' where id = test.id('booking:OR-DEP');
create function test.or_step() returns text language sql stable as $$
  select app.ntf_payload_pre0460('renter_pickup_details', e, '{}'::jsonb) ->> 'deposit_step' from app_events e where e.entity_id = test.id('booking:OR-DEP') limit 1 $$;
select app.ntf_emit('renter_pickup_details', 'booking', test.id('booking:OR-DEP'), 'or-dep', jsonb_build_object('booking_id', test.id('booking:OR-DEP')));
select test.ok('deposit: asked for while it is not in: ' || coalesce(test.or_step(), 'none'), test.or_step() like '%before the keys change hands%');
insert into deposits (booking_id, amount_cents, method, paid_method, status) values (test.id('booking:OR-DEP'), 100000, 'offline', 'e_transfer', 'held');
select test.ok('deposit: never asked for again: ' || coalesce(test.or_step(), 'none'), test.or_step() like '%paid by e-Transfer. We have it%');

-- REQ-1489: the renter who has the car keeps it, and the next one moves to a similar car (7900)
select test.mk_user('or_cs', 'va', 'cs');
update agent_roles set user_id = test.id('or_cs') where role = 'cs';
select test.mk_vehicle('ORZA', 'or_o');
select test.mk_vehicle('ORZB', 'or_o');
select test.mk_renter('or_stay');
select test.mk_renter('or_second');
select test.mk_booking('OR-STAY', 'ORZA', 'or_stay', test.or_t(- interval '2 days'), test.or_t(interval '2 days'), 'on_rent');
select test.mk_booking('OR-SECOND', 'ORZA', 'or_second', test.or_t(interval '3 days'), test.or_t(interval '5 days'), 'confirmed');
select test.ok('keeps the car: the plain check still names the car as booked', not (app.preview_extension(test.id('booking:OR-STAY'), test.or_t(interval '4 days')::timestamptz) ->> 'ok')::boolean);
select test.ok('keeps the car: the one-tap offer is open too', (select (x ->> 'available')::boolean from jsonb_array_elements(app.extension_offers(test.id('booking:OR-STAY')) -> 'options') x where x ->> 'code' = '3d'));
create table or_ext as select app.request_extension(test.id('booking:OR-STAY'), test.id('or_fleet'), test.or_t(interval '4 days')::timestamptz) as id;
select test.eq('keeps the car: the request is taken, not approved yet, with one urgent To do to move the next renter',
  (select e.status || '/' || t.priority || '/' || (t.title like 'Move OR-SECOND to a similar car, so that OR-STAY keeps%') || '/' || (select count(*) from tasks x where x.booking_id = e.booking_id and x.task_type = 'review_extension')
     from or_ext o join booking_extensions e on e.id = o.id join tasks t on t.dedupe_key = 'review_extension:' || e.id), 'requested/urgent/true/1');
select test.eq('keeps the car: nothing is approved while the next renter is still on it', app.extensions_after_move() || '/' || (select e.status from booking_extensions e join or_ext o on o.id = e.id), '0/requested');
create table or_total as select total_due_at_booking_cents as c from bookings where booking_number = 'OR-SECOND';
select app.booking_staff_edit(test.id('or_cs'), jsonb_build_object('booking', 'OR-SECOND', 'changes', jsonb_build_object('vehicle_id', test.id('vehicle:ORZB')), 'reason', 'They agreed to a similar car'));
select test.eq('keeps the car: the next renter moves at the price they had', (select (b.vehicle_id = test.id('vehicle:ORZB')) || '/' || (b.total_due_at_booking_cents = o.c) from bookings b, or_total o where b.booking_number = 'OR-SECOND'), 'true/true');
select app.extensions_after_move();
select test.ok('keeps the car: then the extension is approved, or the To do says what is still to check: ' || (select e.status || ' ' || t.status || ' ' || t.detail from or_ext o join booking_extensions e on e.id = o.id join tasks t on t.dedupe_key = 'review_extension:' || e.id),
  exists (select 1 from or_ext o join booking_extensions e on e.id = o.id join tasks t on t.dedupe_key = 'review_extension:' || e.id
           where e.status = 'approved' and t.status = 'done' or t.status = 'open' and t.detail like 'The next renter moved. Still to check:%'));
-- a closed calendar is never moved
select test.eq('keeps the car: two bookings after, or a closed calendar, is refused as before', app.next_renter_in_way(test.id('booking:OR-STAY'), test.or_t(interval '4 days')::timestamptz), null::uuid);

-- ---------------------------------------------------------------- REQ-1515: book by type (7920). Fixtures "ct".
select test.mk_owner('ct_o');
select test.mk_vehicle(v, 'ct_o') from unnest(array['CTA', 'CTB', 'CTC', 'CTM', 'CTS', 'CTD']) v;
create function test.ct_id(p text) returns uuid language sql stable as $$ select test.id('vehicle:' || p) $$;
insert into vehicle_listings (vehicle_id, slug, headline, status, home_area, seats)
select test.ct_id(v), 'ct-' || lower(v), 'ct ' || v, 'published', 'Leslieville', 5 from unnest(array['CTA', 'CTB', 'CTC', 'CTM', 'CTS', 'CTD']) v;
update vehicles set class = 'economy' where id in (select test.ct_id(v) from unnest(array['CTA', 'CTB', 'CTC', 'CTM', 'CTS']) v);
insert into vehicle_class_links (vehicle_id, class_code) select test.ct_id(v), 'sedan' from unnest(array['CTA', 'CTB', 'CTC', 'CTM', 'CTS', 'CTD']) v on conflict do nothing;
insert into partners (business_name, owner_id) select '01 Motors', test.id('owner:ct_o') where not exists (select 1 from partners where lower(business_name) = '01 motors');
update vehicles set supply_type = 'partner', partner_id = (select id from partners where lower(business_name) = '01 motors' limit 1) where id = test.ct_id('CTM');
update vehicles set is_sample = true where id = test.ct_id('CTS');
-- a day: our cars 60, 70 and 80; the 01 Motors car 40; the sample 20; the other type 30
update rate_cards r set daily_rate_cents = x.c, weekend_rate_cents = x.c, weekly_rate_cents = x.c * 7, monthly_rate_cents = x.c * 30
  from (values ('CTA', 6000), ('CTB', 7000), ('CTC', 8000), ('CTM', 4000), ('CTS', 2000), ('CTD', 3000)) x(v, c) where r.vehicle_id = test.ct_id(x.v);
update vehicles set class = 'premium' where id = test.ct_id('CTD');
update vehicles set allows_18_to_20 = upper(right(model, 3)) <> 'CTA' where id in (select test.ct_id(v) from unnest(array['CTA', 'CTB', 'CTC', 'CTM', 'CTS', 'CTD']) v);
create function test.ct_at(p integer) returns timestamptz language sql stable as $$ select (app.local_date(now()) + p + time '10:00') at time zone 'America/Toronto' $$;
create function test.ct_pick(p_options jsonb default '{}') returns text language sql as $$
  select coalesce((select upper(v.model) from vehicles v where v.id = (app.car_type_pick('economy_sedan', test.ct_at(20), test.ct_at(23), p_options) ->> 'vehicle_id')::uuid), 'none') $$;
create function test.ct_state(p_type text, p_pickup timestamptz default test.ct_at(20)) returns jsonb language sql as $$
  select app.car_type_prices(p_pickup, case when p_pickup is not null then test.ct_at(23) end, '{}', p_type) -> 0 $$;
-- the other files of this suite leave economy cars too: only ours here
update vehicle_listings set status = 'draft' where slug not like 'ct-%' and app.car_in_type(vehicle_id, 'economy_sedan');
create table ct_got (n serial, got text);
insert into ct_got (got) values (test.ct_pick()), (test.ct_pick('{"drivers": [{"role": "renter", "age_band": "18_to_20"}]}'));
select test.eq('by type: the cheapest of our own cars, though a 01 Motors car and a sample car cost less; for a driver of 18 to 20 the cheapest that takes one',
  (select string_agg(right(got, 3), ',' order by n) from ct_got), 'CTA,CTB');
select test.eq('by type: the price shown is the quote of the picked car, and names it, never how many we have',
  (select (s -> 'total_cents') = (app.price_quote(test.ct_id('CTA'), test.ct_at(20), test.ct_at(23), '{}') -> 'total_cents') and s ->> 'state' = 'free' and s ->> 'slug' = 'ct-cta' and not s ? 'count' from test.ct_state('economy_sedan') s), true);
select test.mk_renter(r) from unnest(array['ct_1', 'ct_2', 'ct_3', 'ct_4', 'ct_5']) r;
select test.mk_booking('CT-B' || v, 'CT' || v, 'ct_5', to_char(test.ct_at(20) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'), to_char(test.ct_at(23) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'), 'confirmed')
  from unnest(array['A', 'B', 'C']) v;
truncate ct_got;
insert into ct_got (got) values (right(test.ct_pick(), 3));
select test.mk_booking('CT-BM', 'CTM', 'ct_5', to_char(test.ct_at(20) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'), to_char(test.ct_at(23) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'), 'confirmed');
insert into ct_got (got) select (s ->> 'state') || (s ? 'total_cents') || (s ->> 'from_cents') from test.ct_state('economy_sedan') s;
insert into ct_got (got) select (s ->> 'state') || (s ? 'slug') from test.ct_state('van', null) s;
select test.eq('by type: a 01 Motors car only when ours are all booked; then it says none for these dates, with no price for them; a type with no real car says none',
  (select string_agg(got, ' / ' order by n) from ct_got), 'CTM / takenfalse6000 / nonefalse');
update bookings set pickup_at = pickup_at + interval '60 days', return_at = return_at + interval '60 days' where booking_number in ('CT-BA', 'CT-BB', 'CT-BC', 'CT-BM');

-- a request by type keeps it, and only when the car sent is of the type
create function test.ct_req(p_key text, p_car text, p_type text) returns jsonb language sql as $$
  select app.submit_booking_request(jsonb_build_object('request_key', 'ct-key-' || p_key, 'vehicle_id', test.ct_id(p_car), 'pickup_at', test.ct_at(20), 'return_at', test.ct_at(23), 'booking_type', 'standard',
    'coverage_option', 1, 'coverage_choice', jsonb_build_object('opcf27_ack', true), 'details', jsonb_build_object('source', 'web', 'category', p_type),
    'renter', jsonb_build_object('full_name', 'Type ' || initcap(p_key), 'date_of_birth', '1991-06-06', 'email', 'ct.' || p_key || '@example.test', 'mobile', '416-555-01' || (60 + length(p_key)), 'licence_class', 'G', 'licence_issuer', 'ON'),
    'additional_drivers', '[]'::jsonb, 'consents', jsonb_build_object('terms', jsonb_build_object('accepted', true, 'version', 't', 'text', 'I agree.'), 'privacy', jsonb_build_object('accepted', true, 'version', 'p', 'text', 'I agree.')))) $$;
create table ct_bk as select k, (test.ct_req(k, c, t) ->> 'booking_id')::uuid as id from (values ('a', 'CTA', 'economy_sedan'), ('bb', 'CTD', 'economy_sedan'), ('ccc', 'CTA', 'economy_sedan')) x(k, c, t);
create function test.ct_b(p text) returns bookings language sql stable as $$ select b from bookings b join ct_bk x on x.id = b.id where x.k = p $$;
select test.eq('by type: the type stays with the request, and not when the car sent is of another type',
  (select string_agg(coalesce(b.request_details ->> 'category', 'none'), ',' order by x.k) from ct_bk x join bookings b on b.id = x.id), 'economy_sedan,none,economy_sedan');
select test.eq('by type: the request email names the type', (select app.notification_payload('renter_request_received', jsonb_populate_record(null::app_events, jsonb_build_object('id', 1, 'code', 'renter_request_received', 'entity', 'booking', 'entity_id', (test.ct_b('a')).id, 'payload', '{}'::jsonb)), '{"audience": "renter", "name": "T"}') ->> 'car_type'), 'Economy sedan');

-- the car is lost before it is paid: another of the type, the same price, one new offer. The dearer car keeps the first price.
create table ct_was as select x.k, b.total_due_at_booking_cents as total, b.deposit_cents as deposit from ct_bk x join bookings b on b.id = x.id;
select app.issue_offer((test.ct_b('a')).id, null, 'first', null);
select test.eq('by type: nothing moves while the car is free', app.car_type_keep() || '/' || (select vehicle_id = test.ct_id('CTA') from test.ct_b('a')), '0/true');
select test.mk_booking('CT-PAID', 'CTA', 'ct_5', to_char(test.ct_at(21) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'), to_char(test.ct_at(22) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'), 'confirmed');
-- money that is in is never offered another car by the site: a person settles it
insert into payments (booking_id, renter_id, purpose, kind, method, status, amount_cents) select id, renter_id, 'booking_total', 'charge', 'e_transfer', 'succeeded', 100 from test.ct_b('a');
select test.eq('by type: a booking with money in stays on its car', app.car_type_keep() || '/' || (select vehicle_id = test.ct_id('CTA') from test.ct_b('a')), '0/true');
update payments set status = 'failed' where booking_id = (test.ct_b('a')).id;
select app.car_type_keep();
select test.eq('by type: a lost car is replaced by the next of the type at the same total and deposit, with a new offer that says so, once',
  (select upper(right(v.model, 3)) || '/' || (b.total_due_at_booking_cents = w.total and b.deposit_cents = w.deposit) || '/' || b.status || '/' || o.version || '/' || (o.vehicle_id = b.vehicle_id and o.total_cents = w.total)
          || '/' || (o.message ilike 'You booked by type: economy sedan. The % CTA is not available any more, so we picked the % CTB for you at the same price.%') || '/' || app.car_type_keep()
     from test.ct_b('a') b join vehicles v on v.id = b.vehicle_id join ct_was w on w.k = 'a' join booking_offers o on o.booking_id = b.id and o.status = 'sent'), 'CTB/true/offered/2/true/true/0');
-- a request with no offer yet: it moves, and the changed rates are not a changed price
update bookings set created_at = now() - interval '5 minutes' where id = (test.ct_b('ccc')).id;
select app.request_auto_offer((test.ct_b('ccc')).id);
select test.eq('by type: a request whose car was lost moves at the same price and its offer goes out: that is not a changed price',
  (select upper(right(v.model, 3)) || '/' || (b.total_due_at_booking_cents = w.total) || '/' || b.status from test.ct_b('ccc') b join vehicles v on v.id = b.vehicle_id join ct_was w on w.k = 'ccc'), 'CTB/true/offered');
-- none left of the type: nothing is sent, never another type, never a dearer price
select test.mk_booking('CT-PAID' || v, 'CT' || v, 'ct_5', to_char(test.ct_at(21) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'), to_char(test.ct_at(22) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'), 'confirmed') from unnest(array['B', 'C']) v;
select test.eq('by type: with our cars gone, a 01 Motors car needs a yes first: no offer goes out by itself, and no other type is offered',
  app.car_type_keep() || '/' || (select count(*) from booking_offers where booking_id = (test.ct_b('ccc')).id) || '/' || (select upper(right(model, 3)) from vehicles where id = (test.ct_b('ccc')).vehicle_id), '0/1/CTB');
-- an agent keeps the type, a person may change it
update booking_offers set status = 'withdrawn' where booking_id = (test.ct_b('a')).id and status = 'sent';
update bookings set status = 'requested' where id = (test.ct_b('a')).id;
select test.eq('by type: one step up keeps the type, a dearer car of another kind does not (SUV, sedan)',
  (select string_agg(app.car_type_keeps(jsonb_populate_record(null::bookings, jsonb_build_object('vehicle_id', gen_random_uuid(), 'request_details', jsonb_build_object('category', c))), test.ct_id('CTD'))::text, ',' order by c) from unnest(array['economy_sedan', 'suv']) c), 'true,false');
update vehicle_class_links set class_code = 'suv' where vehicle_id = test.ct_id('CTD') and class_code = 'sedan';
select test.throws('by type: an agent cannot move it to another kind', format('select app.adjust_booking(%L, %L, %L)', (test.ct_b('a')).id, test.id('or_cs'), jsonb_build_object('vehicle_id', test.ct_id('CTD'))), '%booked by type: Economy sedan%');
-- 8056: a car change by an agent or a person keeps the first price too, unless the person types one
create function test.ct_to(p_by text, p_car text, p jsonb default '{}') returns text language plpgsql as $f$
declare w bookings := test.ct_b('a'); b bookings; v text;
begin
  perform app.adjust_booking(w.id, test.id(p_by), jsonb_build_object('vehicle_id', test.ct_id(p_car)) || p, 'test');
  b := test.ct_b('a');
  v := (b.vehicle_id = test.ct_id(p_car)) || '/' || sign(b.total_due_at_booking_cents - w.total_due_at_booking_cents) || '/' || (b.deposit_cents <= w.deposit_cents) || '/' || ((b.request_details ->> 'category_moved')::uuid = b.vehicle_id);
  raise exception 'got %', v;
exception when raise_exception then return sqlerrm;
end $f$;
select test.eq('REQ-1515: an agent''s change to a dearer car of the type keeps the price and the deposit', test.ct_to('or_cs', 'CTC'), 'got true/0/true/true');
select test.eq('REQ-1515: a person''s change does too', test.ct_to('or_admin', 'CTC'), 'got true/0/true/true');
select test.eq('REQ-1515: a person may type another price', split_part(test.ct_to('or_admin', 'CTC', '{"rental_charge_cents": 90000, "price_reason": "agreed"}'), '/', 2), '1');
create function test.ct_typed(p_by text) returns text language plpgsql as $f$
declare v text;
begin
  perform app.adjust_booking((test.ct_b('a')).id, test.id('or_admin'), '{"rental_charge_cents": 15000, "price_reason": "agreed"}', 'test');
  v := test.ct_to(p_by, 'CTC');
  raise exception '%', v;
exception when raise_exception then return sqlerrm;
end $f$;
select test.eq('REQ-1515: a price typed before stays as well', (select string_agg(test.ct_typed(k), ',' order by k) from unnest(array['or_admin', 'or_cs']) k), 'got true/0/true/true,got true/0/true/true');
-- 8056 (REQ-1420): the ready offer replaces a request email that still waits; a request email after the offer is not sent
create function test.ct_mail(p_to text, p_code text) returns void language sql as $f$
  insert into notification_outbox (code, category, priority, audience, to_address, booking_id, entity, entity_id, payload, dedupe_key, status)
  values (p_code, 'transactional', 2, 'renter', p_to, (test.ct_b('a')).id, 'booking', (test.ct_b('a')).id, '{}', 'ct-mail:' || p_to || p_code, 'queued') $f$;
update program_settings set notify_merge_window_minutes = 2 where id = (app.settings()).id;
select set_config('app.settings_gen', gen_random_uuid()::text, true);
create table ct_text as select (app.phone_outbox_put('+14165550991', 'Your request', 'notify', (test.ct_b('a')).id, null, 'renter_request_received', null, 'ct-text', now())).id as id;
select test.ct_mail('ct.m1@example.com', c) from unnest(array['renter_request_received', 'renter_offer_ready']) c;
select test.ct_mail('ct.m2@example.com', c) from unnest(array['renter_offer_ready', 'renter_request_received']) c;
select test.eq('REQ-1420: one email, the offer, whichever came first',
  (select string_agg(split_part(to_address, '@', 1) || ' ' || code || ' ' || status, ', ' order by to_address, code) from notification_outbox where dedupe_key like 'ct-mail:%'),
  'ct.m1 renter_offer_ready queued, ct.m1 renter_request_received skipped, ct.m2 renter_offer_ready queued, ct.m2 renter_request_received skipped');
select test.eq('REQ-1420: its waiting text is not sent either', (select o.status from phone_outbox o join ct_text using (id)), 'skipped');
update program_settings set notify_merge_window_minutes = 0 where id = (app.settings()).id;
select set_config('app.settings_gen', gen_random_uuid()::text, true);
-- a type with none left to book at all: one To do, closed when a car is back
update vehicles set status = 'out_of_service' where id in (select test.ct_id(v) from unnest(array['CTA', 'CTB', 'CTC', 'CTM']) v);
truncate ct_got;
select app.car_type_check();
select app.car_type_check();
insert into ct_got (got) select count(*) || ' ' || max(t.status) from tasks t where t.dedupe_key like 'car_type_empty:economy_sedan:%';
update vehicles set status = 'available' where id = test.ct_id('CTA');
select app.car_type_check();
insert into ct_got (got) select count(*) || ' ' || max(t.status) from tasks t where t.dedupe_key like 'car_type_empty:economy_sedan:%';
select test.eq('by type: a type that runs empty raises one To do, and it closes when a car can be booked again', (select string_agg(got, ' / ' order by n) from ct_got), '1 open / 1 done');

-- ================================================================ REQ-1518 (7925): an extension approves itself and is paid at once
select test.mk_user('xo_cs', 'va', 'cs');
update agent_roles set user_id = test.id('xo_cs') where role = 'cs';
select test.mk_vehicle('XAA', 'or_o');
select test.mk_vehicle('XAB', 'or_o');
select test.mk_renter('xa_has'); select test.mk_renter('xa_wants');
select test.mk_booking('XA-HAS', 'XAA', 'xa_has', test.or_t(- interval '2 days'), test.or_t(interval '5 hours'), 'on_rent');
select test.mk_booking('XA-OFFER', 'XAA', 'xa_wants', test.or_t(interval '2 days'), test.or_t(interval '4 days'), 'offered');
update drivers set licence_expiry = null where renter_id = test.id('renter:xa_has');
delete from booking_drivers where booking_id = test.id('booking:XA-HAS');
create function test.xa_free(p_ignore text default null) returns boolean language sql as $$
  select app.vehicle_is_available(test.id('vehicle:XAA'), test.or_t(interval '1 day')::timestamptz, test.or_t(interval '2 days')::timestamptz, case when p_ignore is not null then test.id('booking:' || p_ignore) end) $$;
select test.ok('REQ-1518: before they ask, the days after the return are on offer', test.xa_free());
create table xa_ext as select app.request_extension(test.id('booking:XA-HAS'), test.id('or_fleet'), test.or_t(interval '3 days')::timestamptz) as id;
select test.eq('REQ-1518: no licence date on file: approved at once with a price, the licence is asked for, nobody reviews it',
  (select e.status || '/' || (e.total_cents > 0) || '/' || (select count(*) from tasks t where t.dedupe_key = 'live_rental_identity:' || e.booking_id and t.status = 'open')
          || '/' || (select count(*) from tasks t where t.dedupe_key = 'review_extension:' || e.id and t.status = 'open') from booking_extensions e join xa_ext x on x.id = e.id), 'approved/true/1/0');
select test.eq('REQ-1518: the agent reads the price of the page, and that it is paid now',
  (select (f #>> '{open,total_cents}' = e.total_cents::text) || '/' || (f #>> '{open,state}') || '/' || (f ->> 'page') from booking_extensions e join xa_ext x on x.id = e.id, app.booking_extension_facts(test.id('booking:XA-HAS')) f),
  'true/approved: the renter pays this amount on the page now/carmacars.ca/account/bookings/XA-HAS/extend');
select test.eq('REQ-1518: the car is kept for them: not free for somebody else, free for their own booking', test.xa_free() || '/' || test.xa_free('XA-HAS'), 'false/true');
select test.ok('REQ-1518: and the reason says why', app.vehicle_blocker(test.id('vehicle:XAA'), test.or_t(interval '1 day')::timestamptz, test.or_t(interval '2 days')::timestamptz) is not null);
update bookings set overlap_override_at = now(), overlap_override_by = test.id('or_cs'), overlap_override_reason = 'The Admin allowed it' where booking_number = 'XA-OFFER';
select test.ok('REQ-1518: an overlap an Admin allowed goes on', test.xa_free('XA-OFFER'));
update bookings set overlap_override_at = null, overlap_override_by = null, overlap_override_reason = null where booking_number = 'XA-OFFER';
select test.mk_booking('XA-OTHER', 'XAB', 'xa_wants', test.or_t(interval '10 days'), test.or_t(interval '11 days'), 'confirmed');
select test.ok('REQ-1518: a paid booking of another car is not moved onto it', not test.xa_free('XA-OTHER'));
create table xa_hold as select app.extension_asked_until(e.booking_id, e.previous_return_at - interval '30 hours') = e.new_return_at as fresh, null::boolean as old from booking_extensions e join xa_ext x on x.id = e.id;
update booking_extensions set requested_at = now() - interval '4 days' where id = (select id from xa_ext);
update xa_hold set old = (select app.extension_asked_until(e.booking_id, e.previous_return_at - interval '30 hours') = e.new_return_at from booking_extensions e join xa_ext x on x.id = e.id);
select test.eq('REQ-1518: a new request holds the later days; one that stays unpaid for a day does not while the return is more than a day away', (select fresh || '/' || old from xa_hold), 'true/false');
update booking_extensions set requested_at = now() where id = (select id from xa_ext);
select test.ok('REQ-1518: after the new return it is on offer again', app.vehicle_is_available(test.id('vehicle:XAA'), test.or_t(interval '4 days')::timestamptz, test.or_t(interval '6 days')::timestamptz));
select app.offers_on_cars_out();
select test.ok('REQ-1518: the unpaid offer on those days is made again on another car', exists (select 1 from tasks t where t.booking_id = test.id('booking:XA-OFFER') and t.status = 'open' and t.title like 'Offer another car for XA-OFFER: the renter of % keeps it'));
-- a payment that fails
insert into client_errors (path, message, kind, created_at) values ('/account/bookings/XA-HAS/extend', 'extension pay failed: The card was declined.', 'server', now() - interval '5 minutes');
update booking_extensions set requested_at = now() - interval '30 minutes' where id = (select id from xa_ext);
select test.eq('REQ-1518: a failed payment is left alone for 10 minutes', app.extension_watch(), 0);
create table xa_n as select app.extension_watch(now() + interval '6 minutes') || '/' || app.extension_watch(now() + interval '6 minutes') as n;
select test.eq('REQ-1518: then one urgent To do, once', (select n from xa_n) || '/' || (select count(*) from tasks where dedupe_key = 'extension_pay:' || (select id from xa_ext) and priority = 'urgent' and status = 'open'), '1/0/1');
update booking_extensions set status = 'lapsed' where id = (select id from xa_ext);
select app.extension_watch();
select test.eq('REQ-1518: it closes by itself, and the car is on offer again', (select status::text from tasks where dedupe_key = 'extension_pay:' || (select id from xa_ext)) || '/' || test.xa_free(), 'done/true');
-- a request that waits, and then nothing stands in its way
update program_settings set extension_auto_approve = false where id = (app.settings()).id;
update xa_ext set id = app.request_extension(test.id('booking:XA-HAS'), test.id('or_fleet'), test.or_t(interval '3 days')::timestamptz);
select test.eq('REQ-1518: a waiting request tells the renter and the agent so, with the price',
  (select (f #>> '{open,state}') || '/' || ((f #>> '{open,total_cents}')::bigint > 0) from app.booking_extension_facts(test.id('booking:XA-HAS')) f), 'waits: Our team is looking at it now. You pay here as soon as it is approved./true');
select test.eq('REQ-1518: it is not approved while something stands in its way', app.extensions_recheck() || '/' || app.extension_watch(), '0/0');
update booking_extensions set requested_at = now() - interval '11 minutes' where id = (select id from xa_ext);
update xa_n set n = app.extension_watch() || '/' || app.extension_watch();
select test.eq('REQ-1518: waiting 11 minutes: one error in the log and one urgent To do', (select n from xa_n)
  || '/' || (select count(*) from client_errors where path = '/account/bookings/XA-HAS/extend' and message like 'extension stuck:%')
  || '/' || (select priority::text from tasks where dedupe_key = 'extension_stuck:' || (select id from xa_ext) and status = 'open'), '1/0/1/urgent');
update program_settings set extension_auto_approve = true where id = (app.settings()).id;
update xa_n set n = app.extensions_recheck() || '/' || app.extension_watch();
select test.eq('REQ-1518: nothing stands in its way any more: approved by the site', (select n from xa_n) || '/' || (select e.status || '/' || (e.total_cents > 0) from booking_extensions e join xa_ext x on x.id = e.id)
  || '/' || (select count(*) from tasks where dedupe_key in ('extension_stuck:' || (select id from xa_ext), 'review_extension:' || (select id from xa_ext)) and status = 'open'), '1/0/approved/true/0');
