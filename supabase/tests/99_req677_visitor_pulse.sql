-- 99: the visitor pulse (5680, REQ-677, REQ-062): Admin, staff and field staff read it, a renter does not; bots, staff and
-- automation-sized live visits are left out; each browser counts once a day; no name, id or page is in the answer.
-- Fixtures start with "vp". Its own visits only.
select test.suite('99 req677 visitor pulse');
select test.mk_user('v677_admin', 'admin');
select test.mk_user('v677_cs', 'va', 'cs');
select test.mk_user('vp_field', 'field');
select test.mk_user('vp_renter', 'renter');
create temp table vp_before as select (app.visitor_pulse(test.id('v677_admin')) ->> 'today')::integer today, (app.visitor_pulse(test.id('v677_admin')) ->> 'live_now')::integer live;

-- two browsers (one twice), a bot, a live crawler (90 pages), all with a position near Toronto
insert into visitor_sessions (id, visitor_id, started_at, last_seen_at, city, geo_lat, geo_lng, page_views, current_path, known_name) values
  (md5('vp:s1')::uuid, md5('vp:b1')::uuid, now(), now(), 'Vpville', 43.65, -79.38, 3, '/vp-secret-page', 'Vp Secret Name'),
  (md5('vp:s2')::uuid, md5('vp:b1')::uuid, now(), now(), 'Vpville', 43.65, -79.38, 2, '/vp-secret-page', 'Vp Secret Name'),
  (md5('vp:s3')::uuid, md5('vp:b2')::uuid, now(), now(), 'Vpville', 43.66, -79.39, 1, '/vp-secret-page', null),
  (md5('vp:s5')::uuid, md5('vp:b4')::uuid, now(), now(), 'Vpville', 43.65, -79.38, 90, '/vp-secret-page', null);
insert into visitor_sessions (id, visitor_id, started_at, last_seen_at, city, geo_lat, geo_lng, page_views, exclude_reason) values
  (md5('vp:s4')::uuid, md5('vp:b3')::uuid, now(), now(), 'Vpville', 43.65, -79.38, 5, 'bot');

create temp table vp_r as select app.visitor_pulse(test.id('v677_admin')) r;
select test.eq('today counts two browsers: the bot and the 90-page crawler are left out', (select (r ->> 'today')::integer - (select today from vp_before) from vp_r), 2);
select test.eq('live now counts the same two', (select (r ->> 'live_now')::integer - (select live from vp_before) from vp_r), 2);
select test.ok('14 days and 8 weeks, oldest first', (select jsonb_array_length(r -> 'days') = 14 and jsonb_array_length(r -> 'weeks') = 8 and (r #>> '{weeks,7,week_of}')::date = date_trunc('week', app.today())::date from vp_r));
select test.eq('requests and bookings today are the Live map''s figures', (select (r ->> 'requests_today') || '/' || (r ->> 'bookings_today') from vp_r),
  (select (m #>> '{kpi,requests_today}') || '/' || (select count(*) from bookings b where b.confirmed_at >= app.local_midnight(app.today()) and b.booking_type <> 'owner')
     from (select app.live_map(test.id('v677_admin'), '{"part": "kpi"}') m) x));
select test.ok('a week before the oldest kept visit is unknown, not zero', (select (r #>> '{weeks,0,n}') is null from vp_r) = (select (select app.local_date(min(started_at)) from visitor_sessions) > date_trunc('week', app.today())::date - 49));
select test.ok('the place is a city with a count', (select exists (select 1 from jsonb_array_elements(r -> 'places') p where p ->> 'city' = 'Vpville' and (p ->> 'n')::integer >= 2) from vp_r));
select test.ok('no name, id or page in the answer', (select r::text !~* 'Vp Secret|vp-secret|visitor_id|session' from vp_r));
-- (dated far ahead so it is among the 30 newest events however many future-dated bookings other files left)
insert into leads (id, kind, name, email, status, created_at) values (md5('vp:lead')::uuid, 'contact', 'Vp Secret Lead', 'vp.secret@example.test', 'new', now() + interval '30 years');
insert into contact_captures (visitor_id, form, ref, name, email, lead_id, last_at) values (md5('vp:b1')::uuid, 'contact', 'vp1', 'Vp Secret Lead', 'vp.secret@example.test', md5('vp:lead')::uuid, now());
create temp table vp_r2 as select app.visitor_pulse(test.id('v677_admin')) r;
select test.ok('a new lead shows as an event with its city and no name', (select exists (select 1 from jsonb_array_elements(r -> 'events') e where e ->> 'kind' = 'lead' and e ->> 'city' = 'Vpville') and r::text !~* 'Vp Secret|vp.secret' from vp_r2));
select test.ok('orders, base and today counts are in the answer', (select r ? 'orders' and r ? 'hq' and (r ->> 'requests_today')::integer >= 0 and (r ->> 'bookings_today')::integer >= 0 from vp_r));
select test.ok('staff read it', (select app.visitor_pulse(test.id('v677_cs')) ? 'today'));
select test.ok('field staff read it', (select app.visitor_pulse(test.id('vp_field')) ? 'today'));
select test.throws('a renter cannot', format('select app.visitor_pulse(%L)', test.id('vp_renter')), 'Only Admin, staff, owners and investors');
select test.ok('the door answers pulse_read', (select app.door(test.id('v677_admin'), 'aal2', 'pulse_read', 'visitor_pulse', '{}') ? 'live_now'));
