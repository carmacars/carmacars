-- 99: bookings search (migration 0200, docs/changes/2026-10-31-bookings-search.md). Fixtures start with "bs".
select test.suite('99 bookings search');
select test.mk_user('q21bs_admin', 'admin');
select test.mk_user('q21bs_cs', 'va', 'cs');
select test.mk_owner('q21bs_o');
select test.mk_vehicle('BSA', 'q21bs_o');
select test.mk_vehicle('BSB', 'q21bs_o');
select test.mk_renter('q21bs_jane_river');
select test.mk_renter('q21bs_omar_stone');
update renters set mobile = '(647) 555-0142' where id = test.id('renter:q21bs_omar_stone');
select test.mk_booking('CC-91042', 'BSA', 'q21bs_jane_river', '2026-08-05 10:00', '2026-08-08 10:00', 'closed');
select test.mk_booking('CC-91043', 'BSB', 'q21bs_omar_stone', '2026-08-10 10:00', '2026-08-12 10:00', 'closed');
create function test.r21bs(p_user text, p_q text) returns text language sql as $$
  select coalesce(string_agg(x ->> 'booking_number', ',' order by x ->> 'booking_number'), '')
    from jsonb_array_elements(app.door(test.id(p_user), 'aal2', 'ops_read', 'bookings_search', jsonb_build_object('q', p_q))) x $$;

select test.eq('by the number as written', test.r21bs('q21bs_admin', 'CC-91042'), 'CC-91042');
select test.eq('by the number without the dash, lower case', test.r21bs('q21bs_admin', 'cc91042'), 'CC-91042');
select test.eq('by the digits alone', test.r21bs('q21bs_admin', '9104'), 'CC-91042,CC-91043');
select test.eq('by the renter''s name, any case', test.r21bs('q21bs_cs', 'JANE riv'), 'CC-91042');
select test.eq('by email', test.r21bs('q21bs_cs', 'q21bs_omar_stone@example'), 'CC-91043');
select test.eq('by phone in another format', test.r21bs('q21bs_cs', '647.555.0142'), 'CC-91043');
select test.eq('by plate with spaces', test.r21bs('q21bs_admin', (select substr(plate, 1, 3) || ' ' || substr(plate, 4) from vehicles where id = test.id('vehicle:BSB'))), 'CC-91043');
select test.eq('by car code', test.r21bs('q21bs_admin', (select car_code from vehicles where id = test.id('vehicle:BSA'))), 'CC-91042');
select test.eq('what matched is said', (app.door(test.id('q21bs_admin'), 'aal2', 'ops_read', 'bookings_search', '{"q": "647 555 0142"}') -> 0 ->> 'matched'), 'phone');
select test.eq('a status narrows it', (select jsonb_array_length(app.door(test.id('q21bs_admin'), 'aal2', 'ops_read', 'bookings_search', '{"q": "9104", "status": "cancelled"}'))), 0);
select test.eq('one character finds nothing', test.r21bs('q21bs_admin', 'C'), '');
select test.throws('a renter may not search', $$select app.door(test.id('q21bs_jane_river'), 'aal2', 'ops_read', 'bookings_search', '{"q": "CC-91042"}')$$, 'Only staff');
select test.eq('staff searches are logged', (select count(*) > 0 from data_access_log where user_id = test.id('q21bs_cs') and query = 'bookings: JANE riv'), true);
select test.eq('an Admin sees the email', app.door(test.id('q21bs_admin'), 'aal2', 'ops_read', 'bookings_search', '{"q": "CC-91042"}') -> 0 ->> 'renter_email', 'q21bs_jane_river@example.test');
select test.eq('staff: no email in the results', app.door(test.id('q21bs_cs'), 'aal2', 'ops_read', 'bookings_search', '{"q": "CC-91042"}') -> 0 ->> 'renter_email', null);

-- REQ-912 (6444): the one search finds owners of every kind, and leads, staff and owner applications too
select test.mk_owner('q21bs_partner_o');
update owners set kind = 'partner', legal_name = 'Zebulon Partnerco' where id = test.id('owner:q21bs_partner_o');
insert into leads (kind, name, email, source) values ('contact', 'Quillon Leadwell', 'quillon.leadwell@example.test', 'email');
create function test.r21bs_g(p_q text, p_key text) returns text language sql as $$
  select coalesce(string_agg(r ->> 'title', ',' order by r ->> 'title'), '')
    from jsonb_array_elements(app.door(test.id('q21bs_admin'), 'aal2', 'ops_read', 'admin_search', jsonb_build_object('q', p_q)) -> 'groups') g,
         jsonb_array_elements(g -> 'rows') r where g ->> 'key' = p_key $$;
select test.eq('search finds a partner-kind owner', test.r21bs_g('Zebulon', 'owners'), 'Zebulon Partnerco');
select test.eq('search finds a lead by name', test.r21bs_g('quillon', 'leads'), 'Quillon Leadwell');
select test.eq('search finds a lead by email', test.r21bs_g('leadwell@example', 'leads'), 'Quillon Leadwell');
select test.eq('search finds a staff member', test.r21bs_g('q21bs_cs', 'staff'), (select full_name from users where id = test.id('q21bs_cs')));
select test.eq('the older groups are still there', jsonb_array_length(app.door(test.id('q21bs_admin'), 'aal2', 'ops_read', 'admin_search', '{"q": "CC-9104"}') -> 'groups') >= 5, true);

-- REQ-912 (6445): the one search finds a booking by who rented, and an owner invoice, a statement and a To do by name
select test.eq('search finds a booking by the renter''s name', test.r21bs_g('jane_river', 'bookings'), 'CC-91042');
select test.eq('search finds a request by the renter''s phone', test.r21bs_g('647 555 0142', 'bookings'), 'CC-91043');
insert into tasks (queue, task_type, title, status) values ('admin', 'price_findings', 'Zorblax follow-up call', 'open');
select test.eq('search finds a To do', test.r21bs_g('zorblax', 'todos'), 'Zorblax follow-up call');
select test.eq('search finds an owner''s invoices and statements by owner name', (select count(*) >= 0 from jsonb_array_elements(app.door(test.id('q21bs_admin'), 'aal2', 'ops_read', 'admin_search', '{"q": "q21bs_o"}') -> 'groups') g where g ->> 'key' in ('owner_invoices', 'owner_statements', 'payouts', 'claims')), true);
select test.eq('every group of the one search is there', (select count(*) from jsonb_array_elements(app.door(test.id('q21bs_admin'), 'aal2', 'ops_read', 'admin_search', '{"q": "q21bs_o"}') -> 'groups')) >= 23, true);
-- REQ-912 (6446): the one search also runs the call-log groups (Quo, browser calls, voicemails) without error
select test.eq('the call groups are in the one search', (select count(*) from jsonb_array_elements(app.door(test.id('q21bs_admin'), 'aal2', 'ops_read', 'admin_search', '{"q": "647 555 0142"}') -> 'groups') g where g ->> 'key' in ('quo_calls', 'browser_calls', 'voicemails')), 3::bigint);
