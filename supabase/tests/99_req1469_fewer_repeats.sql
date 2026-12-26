-- 99 (REQ-1469, 7869/7870): fewer repeats. The confirmation of something typed waits 15 minutes and is dropped when another message
-- reaches the person first; one signature check a booking; "job not acknowledged" ends when the handover is recorded. Fixtures start "rp".
select test.suite('99 fewer repeats');
update program_settings set contact_confirm_enabled = true;

select app.contact_confirm('Rp', 'rp_a@example.test', '+16475550161', 'test', 'your request');
select test.eq('typed on the site: email and text wait 15 minutes',
  (select count(*)::text from (select send_after from notification_outbox where code = 'contact_confirm' and to_address = 'rp_a@example.test'
    union all select send_after from phone_outbox where sms_kind = 'contact_confirm' and to_number = '+16475550161') x where send_after > now() + interval '14 minutes'), '2');
select app.contact_confirm('Rp', 'rp_b@example.test', null, 'inbound:email', 'your message');
select test.ok('a message they sent us is answered at once',
  (select send_after <= now() from notification_outbox where code = 'contact_confirm' and to_address = 'rp_b@example.test'));

insert into notification_outbox (code, category, priority, audience, dedupe_key, to_address, status, send_after)
select (select code from notification_catalogue where code <> 'contact_confirm' order by code limit 1), category, priority, audience, 'rp-later', to_address, 'queued', now() + interval '3 days'
  from notification_outbox where code = 'contact_confirm' and to_address = 'rp_a@example.test';
select test.eq('a message due days later drops nothing',
  (select status from notification_outbox where code = 'contact_confirm' and to_address = 'rp_a@example.test'), 'queued');
insert into notification_outbox (code, category, priority, audience, dedupe_key, to_address, status, send_after)
select (select code from notification_catalogue where code <> 'contact_confirm' order by code limit 1), category, priority, audience, 'rp-now', to_address, 'queued', now()
  from notification_outbox where code = 'contact_confirm' and to_address = 'rp_a@example.test';
select test.eq('another email reaches them first: the waiting email is dropped, the text still waits',
  (select status from notification_outbox where code = 'contact_confirm' and to_address = 'rp_a@example.test') || '/' ||
  (select status from phone_outbox where sms_kind = 'contact_confirm' and to_number = '+16475550161'), 'skipped/queued');
insert into phone_outbox (thread_id, to_number, body, kind)
select thread_id, to_number, 'Your car is ready.', 'staff' from phone_outbox where sms_kind = 'contact_confirm' and to_number = '+16475550161';
select test.eq('another text reaches them first: the waiting text is dropped',
  (select status from phone_outbox where sms_kind = 'contact_confirm' and to_number = '+16475550161'), 'skipped');
update program_settings set contact_confirm_enabled = false;

select test.mk_owner('rp_owner');
select test.mk_vehicle('RP1', 'rp_owner');
select test.mk_renter('rp_renter', false);
select test.mk_booking('RP1', 'RP1', 'rp_renter', '2027-02-01 10:00', '2027-02-04 10:00', 'confirmed');

select app.raise_task(p_type => 'signature_name_review', p_title => 'Check a typed signature', p_detail => 'rp name differs',
  p_booking => test.id('booking:RP1'), p_queue => 'cs', p_dedupe => 'rp-name');
select app.raise_task(p_type => 'signature_id_review', p_title => 'Check a signature against the ID', p_detail => 'rp drawing differs',
  p_booking => test.id('booking:RP1'), p_queue => 'cs', p_priority => 'high', p_dedupe => 'rp-id');
select test.eq('name and drawing: one To do that says both',
  (select count(*) || '/' || max(task_type) || '/' || max(priority) || '/' || bool_and(detail like '%rp name%' and detail like '%rp drawing%')
     from tasks where booking_id = test.id('booking:RP1') and task_type like 'signature%'), '1/signature_id_review/high/true');

insert into field_jobs (id, kind, vehicle_id, booking_id, scheduled_at)
values (test.id('rp:job'), 'handover', test.id('vehicle:RP1'), test.id('booking:RP1'), now() + interval '1 hour');
select app.raise_task(p_type => 'job_unacknowledged', p_title => 'Job not acknowledged', p_booking => test.id('booking:RP1'),
  p_queue => 'fleet', p_related_id => test.id('rp:job'), p_dedupe => 'rp-ack');
insert into condition_reports (id, vehicle_id, booking_id, kind, odometer_km, fuel_pct)
values (test.id('rp:cr'), test.id('vehicle:RP1'), test.id('booking:RP1'), 'pickup', 1000, 100);
select test.eq('a report still being filled closes nothing',
  (select status from tasks where booking_id = test.id('booking:RP1') and task_type = 'job_unacknowledged'), 'open');
update condition_reports set completed_at = now() where id = test.id('rp:cr');
select test.eq('the handover is recorded: the To do about it is done',
  (select status from tasks where booking_id = test.id('booking:RP1') and task_type = 'job_unacknowledged'), 'done');
select test.ok('and the watch does not raise it again', app.job_recorded('handover', test.id('booking:RP1')));

select test.eq('the three echoes of an alert are digest lines, not phone alerts',
  (select count(*)::text from staff_alert_rules where rule in ('sent:renter_return_due', 'sent:owner_debit_returned', 'sent:renter_recovery_pay') and tier = 'digest'), '3');
select test.ok('the return and the failed debit still alert by themselves',
  (select count(*) = 3 from staff_alert_rules where rule in ('booking_return_due', 'booking_return_soon', 'owner_debit_failed') and enabled and tier <> 'digest'));
select test.ok('a visitor nobody was told about yet', not app.visitor_alerted(test.id('rp:v')));
select app.staff_alert('visitor_signal', 'visitor', test.id('rp:v'), 'a', 'Came back for the same car: Rp', 'why', '{}');
select test.ok('once told, no second alert about them that day', app.visitor_alerted(test.id('rp:v')));
select test.ok('the message check sees the emails too', public.server_message_facts('{}') ? 'emails');
