-- 99_req653: the in-app alerts the whole suite raised each carry a link (REQ-653). No fixtures: it reads what the base files left.
-- Migration 5760 fills a missing link by type (app.alert_default_path); a NEW alert type raised with no link and no default fails here.
select test.suite('99 req653 every alert links');

select test.ok('the base files raised in-app alerts to check', (select count(*) > 50 from notifications));
select test.eq('alert types raised with no link, ' || coalesce((select string_agg(code, ', ' order by code)
    from (select distinct code from notifications where (url is null or btrim(url) = '')) x), 'none'),
  (select count(distinct code) from notifications where (url is null or btrim(url) = '')), 0::bigint);
select test.eq('every alert about a booking opens that booking (not a portal home): ' || coalesce((select string_agg(distinct n.code || ' ' || n.user_id::text, ', ') from notifications n where n.entity = 'booking' and n.entity_id is not null and n.code <> 'renter_google_review_request' and exists (select 1 from bookings bk where bk.id = n.entity_id) and app.alert_path_for(n.user_id, n.url, n.code, n.entity, n.entity_id, n.event_id) ~ '^/(admin|staff)?/?$'), ''),
  (select count(*) from notifications n where n.entity = 'booking' and n.entity_id is not null and n.code <> 'renter_google_review_request' and exists (select 1 from bookings bk where bk.id = n.entity_id)  -- that one opens Google's review page
     and app.alert_path_for(n.user_id, n.url, n.code, n.entity, n.entity_id, n.event_id) ~ '^/(admin|staff)?/?$'), 0::bigint);

-- a notice written now with no link gets its type's page; one with a link keeps it
select test.mk_user('al653_s', 'va', 'cs');
insert into notifications (user_id, code, title, dedupe_key) values (test.id('al653_s'), 'staff_chat_waiting', 'A chat waits', 'al653-1');
insert into notifications (user_id, code, title, url, dedupe_key) values (test.id('al653_s'), 'staff_chat_waiting', 'A chat waits', '/staff/chat?x=1', 'al653-2');
select test.eq('a notice with no link gets its type''s page', (select url from notifications where dedupe_key = 'al653-1'), '/staff/chat');
select test.eq('a link the caller wrote is kept', (select url from notifications where dedupe_key = 'al653-2'), '/staff/chat?x=1');
select test.eq('every default page is one the portal has (the feed keeps it)',
  (select count(*) from unnest(array['/admin/admin-call','/investor/updates','/investor/statements','/owner/sign','/owner/vehicles','/account/bookings','/staff/no-access','/staff/calendar-sync','/staff/chat','/staff/my-sales','/staff/field/pay','/staff/today']) p
     where p like '/staff/%' and not app.alert_route_ok(p)), 0::bigint);
