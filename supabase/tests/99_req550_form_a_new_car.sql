-- 99: REQ-550 (migration 5613). A Form A signed before a later car was added is "needed" again (reason new_car); signing the
-- form made then covers every car (its facts list them all); a car under another method does not need Form A. The later car
-- copying the owner's other cars' terms is asserted in 11_owners_forms_listings.sql (D). Fixtures start with "rq550".
select test.suite('99 REQ-550 Form A needed again for a later car');

select test.mk_user('rq550_admin', 'admin');
select test.mk_owner('rq550_karan');
select test.mk_vehicle('RQ550A', 'rq550_karan');
update vehicles set created_at = now() - interval '40 days' where id = test.id('vehicle:RQ550A');
select test.eq('Form A is needed for the first car', (select string_agg(x ->> 'code' || ':' || (x ->> 'status'), ',') from jsonb_array_elements(app.owner_screen_forms(test.id('owner:rq550_karan'))) x), 'A:needed');
insert into owner_agreement_forms (owner_id, form_code, status, signed_at, reviewed_at, reviewed_by, signed_method) values (test.id('owner:rq550_karan'), 'A', 'approved', now() - interval '20 days', now() - interval '20 days', test.id('rq550_admin'), 'screen');
select test.eq('signed, the form is done', (select string_agg(x ->> 'code' || ':' || (x ->> 'status'), ',') from jsonb_array_elements(app.owner_screen_forms(test.id('owner:rq550_karan'))) x), 'A:signed');

-- the Ram 1500 is added later
select test.mk_vehicle('RQ550B', 'rq550_karan');
select test.eq('a later car makes Form A needed again, and says why', (select (x ->> 'status') || ':' || (x ->> 'reason') from jsonb_array_elements(app.owner_screen_forms(test.id('owner:rq550_karan'))) x where x ->> 'code' = 'A'), 'needed:new_car');
select test.eq('the form made now lists both cars', jsonb_array_length(app.owner_form_ab_facts(test.id('owner:rq550_karan'), 'A') -> 'vehicles'), 2);
-- signing it covers both (the signing flow of 0044 replaces the old form)
update owner_agreement_forms set status = 'replaced' where owner_id = test.id('owner:rq550_karan') and form_code = 'A';
insert into owner_agreement_forms (owner_id, form_code, status, signed_at, reviewed_at, reviewed_by, signed_method) values (test.id('owner:rq550_karan'), 'A', 'approved', now() + interval '1 minute', now() + interval '1 minute', test.id('rq550_admin'), 'screen');
select test.eq('the new Form A is signed: nothing is needed', (select string_agg(x ->> 'code' || ':' || (x ->> 'status'), ',') from jsonb_array_elements(app.owner_screen_forms(test.id('owner:rq550_karan'))) x), 'A:signed');
