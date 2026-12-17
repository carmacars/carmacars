-- 99: staff_touch keeps last_seen_at fresh without locking a fresh row (REQ-806). Fixtures start with "stl".
select test.suite('99 staff touch no lock');
select test.mk_user('stl_admin', 'admin');
delete from staff_seen where user_id = test.id('stl_admin');
select app.staff_touch(test.id('stl_admin'));
select test.eq('a person with no row gets one', (select count(*) from staff_seen where user_id = test.id('stl_admin')), 1::bigint);
update staff_seen set last_seen_at = now() - interval '2 hours' where user_id = test.id('stl_admin');
select app.staff_touch(test.id('stl_admin'));
select test.ok('a row older than an hour is moved to now', (select last_seen_at from staff_seen where user_id = test.id('stl_admin')) > now() - interval '1 minute');
update staff_seen set last_seen_at = now() - interval '10 minutes' where user_id = test.id('stl_admin');
create temp table stl_before as select last_seen_at from staff_seen where user_id = test.id('stl_admin');
select app.staff_touch(test.id('stl_admin'));
select test.eq('a fresh row is left as it was', (select last_seen_at from staff_seen where user_id = test.id('stl_admin')), (select last_seen_at from stl_before));
-- (the lock itself needs two connections: measured by hand, see REQ-806 Proof)
select app.staff_touch(gen_random_uuid());
select test.eq('an unknown person gets no row', (select count(*) from staff_seen where user_id not in (select id from users)), 0::bigint);
