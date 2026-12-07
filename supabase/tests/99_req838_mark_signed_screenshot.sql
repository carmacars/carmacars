-- 99: REQ-838 (migration 6263): an Admin marks the renter's open rental agreement signed from a screenshot.
-- Fixtures start with "r838". Fictional people only.
select test.suite('99 req838 mark signed from screenshot');

select test.mk_user('r838_admin', 'admin');
select test.mk_user('r838_cs', 'va', 'cs');
do $$
begin
  insert into test.rq_ids select 'r838car', (app.vehicle_add(test.id('r838_admin'), jsonb_build_object('supply_type', 'company', 'vin', '1XFCXMM0000006263',
    'plate', 'SS838', 'year', 2024, 'make', 'Kia', 'model', 'K5', 'rates', jsonb_build_object('daily', 10000, 'weekend', 10000, 'weekly', 70000, 'monthly', 300000, 'deposit', 30000))) ->> 'vehicle_id')::uuid;
end $$;
create function test.r838_do(p_user text, p jsonb) returns jsonb language sql as $$
  select public.door(test.id(p_user), 'aal2', 'ops_do', 'agreement_mark_signed_screenshot', p) $$;

do $$
declare v_id uuid;
begin
  v_id := (public.door(test.id('r838_admin'), 'aal2', 'ops_do', 'offer_create', jsonb_build_object('vehicle_id', test.b('r838car'),
    'pickup_at', date_trunc('hour', now()) + interval '8 days', 'return_at', date_trunc('hour', now()) + interval '11 days',
    'renter', jsonb_build_object('full_name', 'Sam Screenshot', 'email', 'sam.s@example.test', 'mobile', '(289) 555-0838', 'date_of_birth', '1990-05-06'),
    'coverage_option', 1, 'sales_choice', 'sourced', 'channels', jsonb_build_object('email', true, 'text', false), 'notify', true, 'book_now', true)) ->> 'booking_id')::uuid;
  insert into test.rq_ids values ('r838A', v_id);
end $$;

select test.throws('customer service does not mark an agreement signed from a screenshot',
  format($$select test.r838_do('r838_cs', jsonb_build_object('booking', %L, 'note', 'Shows the signed page',
    'evidence', jsonb_build_object('path', 'bookings/%s/signoff/%s.png', 'sha256', repeat('a', 64), 'mime', 'image/png')))$$, test.b('r838A'), test.b('r838A'), gen_random_uuid()),
  'Only an Admin');
select test.throws('a screenshot is required',
  format($$select test.r838_do('r838_admin', jsonb_build_object('booking', %L, 'note', 'Shows the signed page'))$$, test.b('r838A')), 'Attach the renter');
select test.throws('what the screenshot shows is required',
  format($$select test.r838_do('r838_admin', jsonb_build_object('booking', %L, 'evidence',
    jsonb_build_object('path', 'bookings/%s/signoff/%s.png', 'sha256', repeat('a', 64), 'mime', 'image/png')))$$, test.b('r838A'), test.b('r838A'), gen_random_uuid()), 'Write what the screenshot shows');

create temp table s838 as select test.r838_do('r838_admin', jsonb_build_object('booking', test.b('r838A'), 'note', 'Shows the signed agreement page on the renter''s phone',
  'evidence', jsonb_build_object('path', format('bookings/%s/signoff/%s.png', test.b('r838A'), gen_random_uuid()), 'sha256', repeat('b', 64), 'mime', 'image/png'))) r;
select test.eq('the renter''s signature is recorded with method staff_screenshot',
  (select method from signature_records where id = (select (r ->> 'signature_record_id')::uuid from s838)), 'staff_screenshot');
select test.eq('the agreement is signed', (select status from rental_agreements where booking_id = test.b('r838A') order by opened_at desc limit 1), 'signed');
select test.eq('the evidence is kept with who marked it',
  (select count(*) from agreement_signoff_evidence where booking_id = test.b('r838A') and marked_by = test.id('r838_admin')), 1::bigint);
select test.eq('the history says it was marked from a screenshot',
  (select count(*) from booking_events where booking_id = test.b('r838A') and note like '% marked the agreement signed from the renter''s screenshot%'), 1::bigint);
select test.eq('nothing goes to the renter',
  (select count(*) from notification_outbox where booking_id = test.b('r838A') and code in ('renter_agreement_signed', 'renter_agreement_ready') and status in ('queued', 'delayed', 'sent')), 0::bigint);
select test.throws('a second mark is refused',
  format($$select test.r838_do('r838_admin', jsonb_build_object('booking', %L, 'note', 'Again',
    'evidence', jsonb_build_object('path', 'bookings/%s/signoff/%s.png', 'sha256', repeat('c', 64), 'mime', 'image/png')))$$, test.b('r838A'), test.b('r838A'), gen_random_uuid()),
  'no open rental agreement');
