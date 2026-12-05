-- BR-463 (owner Dec 4: "send offer back by overriding any requirements to send back a offer"). An Admin sends the offer past
-- the checks that refuse it, with a reason that is kept; nobody else can; the stale-screen check is never passed, so a second
-- press does not send a second offer. Fixtures start with "ov".
select test.suite('99 br463 an Admin sends the offer past a failed check');
grant usage on schema test to service_role;
grant execute on all functions in schema test to authenticated, anon, service_role;

select test.mk_user('ov_admin', 'admin');
select test.mk_user('ov_admin2', 'admin');
select test.mk_user('ov_cs', 'va', 'cs');
select test.mk_owner('ov_o');
select test.mk_vehicle('OVV', 'ov_o');
select test.mk_renter('ov_r');
select test.mk_booking('OV-1', 'OVV', 'ov_r', to_char(app.today() + 10, 'YYYY-MM-DD') || ' 10:00', to_char(app.today() + 13, 'YYYY-MM-DD') || ' 10:00', 'requested', 30000);
update bookings set requested_at = now() - interval '1 hour' where booking_number = 'OV-1';
-- the car leaves the fleet before the trip ends: a check that refuses the offer
update vehicles set exit_date = app.today() + 5 where id = test.id('vehicle:OVV');
create function test.ov_send(p_by text, p jsonb) returns jsonb language sql as $$
  select app.door(test.id(p_by), 'aal2', 'admin_do', 'send_offer', jsonb_build_object('booking', test.id('booking:OV-1')) || p) $$;

select test.throws('without an override the offer is refused', $$select test.ov_send('ov_admin', '{}'::jsonb)$$, '%Exit Date%');
select test.throws('an override needs a reason of 3 characters', $$select test.ov_send('ov_admin', '{"override_reason": "x"}'::jsonb)$$, '%reason%');
select test.throws('customer service cannot override', $$select test.ov_send('ov_cs', '{"override_reason": "Owner agreed"}'::jsonb)$$, '%Only an Admin%');
select test.eq('nothing was sent by the refusals', (select coalesce(current_offer_version, 0)::text || status::text from bookings where booking_number = 'OV-1'), '0requested');

select test.eq('an Admin sends it past the check: version 1', (test.ov_send('ov_admin', '{"override_reason": "Owner agreed to keep the car"}'::jsonb) ->> 'version'), '1');
select test.eq('the booking is offered', (select status::text from bookings where booking_number = 'OV-1'), 'offered');
select test.ok('the audit log keeps the reason', exists (select 1 from audit_log where action = 'offer_override' and entity_id = test.id('booking:OV-1')::text and after ->> 'reason' = 'Owner agreed to keep the car'));
select test.ok('the booking history says it was passed', exists (select 1 from booking_events e where e.booking_id = test.id('booking:OV-1') and e.note like 'Offer sent past the failed checks (Admin override): Owner agreed%'));

-- a second press from the same screen does not send a second offer (the stale-screen check stays)
select test.throws('the same screen pressed again is refused, even with the override', $$select test.ov_send('ov_admin', '{"override_reason": "again", "expected_version": 0}'::jsonb)$$);
select test.eq('still one offer', (select count(*)::text from booking_offers where booking_id = test.id('booking:OV-1')), '1');

-- a request another person is answering: the Admin sends it anyway with the override
update bookings set status = 'requested' where booking_number = 'OV-1';
update booking_offers set status = 'withdrawn' where booking_id = test.id('booking:OV-1');
insert into request_claims (booking_id, claimed_by, claimed_at, expires_at) values (test.id('booking:OV-1'), test.id('ov_admin2'), now(), now() + interval '20 minutes') on conflict (booking_id) do update set claimed_by = excluded.claimed_by, expires_at = excluded.expires_at;
select test.throws('another person is answering it: refused without the override', $$select test.ov_send('ov_admin', '{}'::jsonb)$$, '%Being answered%');
select test.ok('with the override the Admin sends it', (test.ov_send('ov_admin', '{"override_reason": "Customer waiting at the desk"}'::jsonb) ->> 'version') is not null);

-- the review screen's edit of an offer that is out (offer_revise, the ops door) passes the same way
update bookings set status = 'requested', current_offer_version = null where booking_number = 'OV-1';
update booking_offers set status = 'withdrawn' where booking_id = test.id('booking:OV-1');
delete from request_claims where booking_id = test.id('booking:OV-1');
select test.ok('send first, then edit it past the check with the ops door', (test.ov_send('ov_admin', '{"override_reason": "Owner agreed again"}'::jsonb) ->> 'version') is not null);
select test.throws('an edit of the offer is refused without the override', $$select app.door(test.id('ov_admin'), 'aal2', 'ops_do', 'offer_revise', jsonb_build_object('booking', test.id('booking:OV-1'), 'changes', jsonb_build_object('deposit_cents', 41000), 'notify', false))$$, '%Exit Date%');
select test.ok('and goes through with it', (app.door(test.id('ov_admin'), 'aal2', 'ops_do', 'offer_revise', jsonb_build_object('booking', test.id('booking:OV-1'), 'changes', jsonb_build_object('deposit_cents', 41000), 'notify', false, 'override_reason', 'Owner agreed again')) ->> 'version') is not null);
