-- REQ-321: once a licence, selfie or proof of coverage is approved, no email line, no to do and no reminder asks for it again
-- (migration 5805). Fixtures start with "a321" and "A321-". Fake people, example.test only.
select test.suite('99 req321 approved never asked again');
select test.mk_user('a321_admin', 'admin');
select test.mk_owner('a321_o');
select test.mk_vehicle('A321A', 'a321_o'); select test.mk_vehicle('A321B', 'a321_o'); select test.mk_vehicle('A321C', 'a321_o'); select test.mk_vehicle('A321D', 'a321_o');
select test.mk_renter('a321_ann'); select test.mk_renter('a321_bob'); select test.mk_renter('a321_cat');

create function test.a321_docs(p_booking text, p_driver text, p_status text) returns void language plpgsql as $$
declare k text;
begin
  foreach k in array array['licence_front', 'licence_back', 'selfie'] loop
    insert into documents (id, kind, title, storage_bucket, storage_path, mime_type, retention, booking_id)
    values (test.id('doc:a321:' || p_booking || k), (case k when 'licence_front' then 'id_front' when 'licence_back' then 'id_back' else 'face_photo' end)::document_kind, k, 'identity', 'a321/' || p_booking || '/' || k || '.jpg', 'image/jpeg', 'id_face_90d', test.id('booking:' || p_booking));
    insert into verification_uploads (booking_id, driver_id, kind, document_id, status, reviewed_at, reviewed_by)
    values (test.id('booking:' || p_booking), test.id('driver:' || p_driver), k, test.id('doc:a321:' || p_booking || k), p_status, case when p_status = 'approved' then now() end, case when p_status = 'approved' then test.id('a321_admin') end);
  end loop;
end $$;
create function test.a321_driver(p_booking text, p_driver text, p_verified boolean) returns void language sql as $$
  insert into booking_drivers (booking_id, driver_id, role, full_name, date_of_birth, age_at_pickup, age_band, identity_verified_on)
  values (test.id('booking:' || p_booking), test.id('driver:' || p_driver), 'renter', 'A321 ' || p_driver, date '1990-05-05', 40, '26_plus', case when p_verified then current_date end) $$;
create function test.a321_now() returns text language sql stable as $$ select to_char(now() + interval '3 days', 'YYYY-MM-DD HH24:MI') $$;

-- Ann: licence photos approved, proof of coverage confirmed
select test.mk_booking('A321-1', 'A321A', 'a321_ann', test.a321_now(), to_char(now() + interval '6 days', 'YYYY-MM-DD HH24:MI'), 'confirmed');
select test.a321_driver('A321-1', 'a321_ann', true);
select test.a321_docs('A321-1', 'a321_ann', 'approved');
insert into coverage_proofs (booking_id, coverage_option, status, card_issuer, card_last4, confirmed_at) values (test.id('booking:A321-1'), 2, 'confirmed', 'Bank', '4242', now());
update bookings set coverage_option = 2, coverage_confirmed_at = now() where id = test.id('booking:A321-1');
select test.eq('approved licence and confirmed coverage: nothing is asked in the emails', app.ntf_missing_items(test.id('booking:A321-1')), '');
select test.eq('approved licence and confirmed coverage: the renter''s to do is empty', app.renter_todo(test.id('booking:A321-1'))::text, '{"licence": [], "coverage": false}');
select test.eq('approved: no reminder is due', app.renter_todo_any(test.id('booking:A321-1')), false);

-- Bob: photos and proof sent, waiting for our review: not the renter's to do
select test.mk_booking('A321-2', 'A321B', 'a321_bob', test.a321_now(), to_char(now() + interval '6 days', 'YYYY-MM-DD HH24:MI'), 'confirmed');
select test.a321_driver('A321-2', 'a321_bob', false);
select test.a321_docs('A321-2', 'a321_bob', 'submitted');
insert into coverage_proofs (booking_id, coverage_option, status, card_issuer, card_last4) values (test.id('booking:A321-2'), 2, 'submitted', 'Bank', '4242');
select test.eq('sent and waiting for review: nothing is asked in the emails', app.ntf_missing_items(test.id('booking:A321-2')), '');

-- Cat: nothing sent: the email still says what is missing
select test.mk_booking('A321-3', 'A321C', 'a321_cat', test.a321_now(), to_char(now() + interval '6 days', 'YYYY-MM-DD HH24:MI'), 'confirmed');
select test.a321_driver('A321-3', 'a321_cat', false);
select test.eq('nothing sent: the licence and the coverage are asked for', app.ntf_missing_items(test.id('booking:A321-3')), 'identity check for A321 a321_cat, proof of coverage');

-- an approved licence on an earlier booking is not asked again on the next one
select test.mk_booking('A321-4', 'A321D', 'a321_ann', to_char(now() + interval '20 days', 'YYYY-MM-DD HH24:MI'), to_char(now() + interval '23 days', 'YYYY-MM-DD HH24:MI'), 'confirmed');
select test.a321_driver('A321-4', 'a321_ann', false);
select test.eq('an earlier booking''s approved licence is used again: the emails do not ask for it', app.ntf_missing_items(test.id('booking:A321-4')) not like '%identity check%', true);
