-- 99: migration 2880 (release 46, part B): a test account (the live checks' "Verify Invitation") never needs the Canadian
-- terms: not in the badge of the Admin list, not counted by the To do's closing rule. Fixtures "cta"; example.test and the
-- invitation check's +verify- address form only.
select test.suite('99 r46b Canada To do leaves out test accounts (2880)');

select test.mk_user('cta_admin', 'admin');
select test.mk_user('cta_real', 'va', 'cs');   -- in Canada, signed with the old terms
select test.mk_user('cta_test', 'va', 'sales'); -- the same, but a test account
update users set email = 'delivered+verify-cta-invite@resend.dev', full_name = 'Verify Invitation' where id = test.id('cta_test');
update staff_profiles set location_country = 'CA', location_city = 'Toronto' where user_id in (test.id('cta_real'), test.id('cta_test'));

create function pg_temp.send(p_user text, p_country text, p_currency text, p_platform text, p_reissue boolean default false) returns jsonb language sql as $$
  select app.sign_request_create(test.id('cta_admin'), jsonb_build_object('doc_type', 'staff_agreement', 'staff_user_id', test.id(p_user), 'title', 'Staff agreement',
    'document', jsonb_build_object('path', 'staff/' || test.id(p_user) || '/to-sign/' || md5(p_user || p_country || clock_timestamp()::text) || '.pdf', 'sha256', md5(p_user || clock_timestamp()::text) || md5(p_country)),
    'extra', jsonb_build_object('generated', true, 'reissue', p_reissue, 'values', jsonb_build_object('country', p_country, 'currency', p_currency, 'platform', p_platform)))) $$;
create function pg_temp.sign(p_id uuid) returns void language sql as $$
  update sign_requests set status = 'signed', signed_at = now(), method = 'typed' where id = p_id $$;
select pg_temp.sign((pg_temp.send('cta_real', 'Philippines', 'USD', 'OnlineJobs.ph') ->> 'id')::uuid);
select pg_temp.sign((pg_temp.send('cta_test', 'Philippines', 'USD', 'OnlineJobs.ph') ->> 'id')::uuid);

select test.ok('the test account is a test account', app.staff_is_test(test.id('cta_test')));
select test.ok('the real one needs the Canadian terms', app.staff_agreement_needs_canada(test.id('cta_real')));
select test.ok('the test account does not', not app.staff_agreement_needs_canada(test.id('cta_test')));
select test.ok('the Admin list badges the real one only', (select bool_and((x ->> 'needs_canada_terms')::boolean = (x ->> 'user_id' = test.id('cta_real')::text))
  from jsonb_array_elements(app.door(test.id('cta_admin'), 'aal2', 'ops_read', 'staff_agreements', '{}'::jsonb)) x where x ->> 'user_id' in (test.id('cta_real')::text, test.id('cta_test')::text)));

-- the To do closes once the real one has a new agreement, though the test account still has the old terms
update tasks set status = 'done' where task_type = 'staff_agreement_canada' and status in ('open', 'in_progress', 'waiting');
select app.raise_task(p_type => 'staff_agreement_canada', p_queue => 'admin', p_title => 'Send 2 staff in Canada a new agreement', p_dedupe => 'staff_agreement_canada:cta');
select pg_temp.send('cta_real', 'Canada', 'CAD', 'Interac e-Transfer or direct deposit', true);
select test.ok('the To do closes when only a test account is left', not exists (select 1 from tasks where task_type = 'staff_agreement_canada' and status = 'open'));

-- REQ-1074 (6653): a test account (the Preview as demo staff) is never suspended; a real one still is
update staff_profiles set inactive_locked_at = now(), lock_reason = 'inactivity' where user_id in (test.id('cta_real'), test.id('cta_test'));
select test.ok('the test account is never locked for inactivity', (select inactive_locked_at is null and lock_reason is null from staff_profiles where user_id = test.id('cta_test')));
select test.ok('a real staff member is still locked', (select inactive_locked_at is not null from staff_profiles where user_id = test.id('cta_real')));
update staff_profiles set inactive_locked_at = now(), lock_reason = 'townhall' where user_id = test.id('cta_test');
select test.ok('nor for missed townhalls', (select inactive_locked_at is null from staff_profiles where user_id = test.id('cta_test')));

-- REQ-1074 (6654): the Preview as demo accounts carry sample data that no real list shows
select set_config('app.settings_gen', 'r46b-1074', false);
update program_settings set staff_agreement_gate = true;
-- another file may have made the demo addresses already: this file's fixtures take them over
update users set email = 'cta-moved-' || id || '@example.test' where lower(email) in ('verify-va-cs@carmacars.ca', 'verify-signin@carmacars.ca');
update users set email = 'verify-va-cs@carmacars.ca' where id = test.id('cta_test');
select test.ok('a demo staff account is not held by the agreement gate', not app.agreement_locked(test.id('cta_test')));
select test.ok('a real one without an agreement still is', app.agreement_locked(test.id('cta_real')) or app.staff_agreement_signed(test.id('cta_real')));
select test.mk_owner('cta_so');
select test.mk_vehicle('CTA-S', 'cta_so');
update owners set email = 'sample.owner@example.test' where id = test.id('owner:cta_so');
update vehicles set is_sample = true where id = test.id('vehicle:CTA-S');
select test.mk_renter('cta_demo');
update users set email = 'verify-signin@carmacars.ca' where id = (select user_id from renters where id = test.id('renter:cta_demo'));
select test.eq('the refresh adds the demo request and the sample meeting', app.preview_demo_refresh('2027-03-01 10:00-05'),
  '{"booking": "added", "meeting": "added"}'::jsonb);
select test.eq('running it again adds nothing', app.preview_demo_refresh('2027-03-01 11:00-05'), '{}'::jsonb);
select test.ok('the demo renter has one request on the sample car, a week ahead',
  (select count(*) = 1 and min(pickup_at) = '2027-03-08 10:00-05' from bookings where renter_id = test.id('renter:cta_demo') and status = 'requested'));
select test.ok('the request list of a real Admin leaves it out',
  not exists (select 1 from jsonb_array_elements(app.admin_requests(test.id('cta_admin'), '{}')) x
               where (x ->> 'id') = (select id::text from bookings where renter_id = test.id('renter:cta_demo'))));
select test.ok('the master calendar leaves it out',
  not exists (select 1 from app.master_calendar('2027-03-01', '2027-03-20') m where m.booking_id in (select id from bookings where renter_id = test.id('renter:cta_demo'))));
select test.ok('the Admin calendar leaves it out',
  not (app.admin_calendar('2027-03-01', '2027-03-20')::text like '%' || (select id::text from bookings where renter_id = test.id('renter:cta_demo')) || '%'));
select test.ok('the demo staff see the sample meeting', jsonb_array_length(app.meetings_read(test.id('cta_test'), '{}') -> 'upcoming') = 1);
select test.ok('a real Admin''s all-meetings list leaves it out',
  not (app.meetings_read(test.id('cta_admin'), '{"scope": "all"}') -> 'upcoming')::text like '%Sample meeting%');
select test.eq('a request date close to now is moved a week ahead', app.preview_demo_refresh('2027-03-06 10:00-05') ->> 'booking', 'moved');
