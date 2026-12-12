-- 99: Admin changes a holiday's price increase (5722, REQ-612). Fixtures start with "hua".
select test.suite('99 holiday uplift admin (5722)');
select test.mk_user('hua_admin', 'admin');
select test.mk_user('hua_staff', 'renter');

select test.eq('the list shows each holiday with its increase (the test database starts at 0)',
  (select h ->> 'uplift_bps' from jsonb_array_elements(app.rewards_occasions_admin(test.id('hua_admin')) -> 'holidays') h where h ->> 'code' = 'christmas'), '0');
select test.eq('Admin sets Good Friday to 12.5%',
  (select h ->> 'uplift_bps' from jsonb_array_elements(app.rewards_occasions_admin_do(test.id('hua_admin'), 'rewards_holiday_save', '{"code":"good_friday","uplift_bps":1250}') -> 'holidays') h where h ->> 'code' = 'good_friday'), '1250');
select test.eq('the price reads it', (select uplift_bps from reward_holidays where code = 'good_friday'), 1250);
select test.eq('the list shows the days that only carry a price increase',
  (select count(*)::int from jsonb_array_elements(app.rewards_occasions_admin(test.id('hua_admin')) -> 'holidays') h where (h ->> 'uplift_only')::boolean), 3);
select test.throws('over 50% is refused', format('select app.rewards_occasions_admin_do(%L, %L, %L)', test.id('hua_admin'), 'rewards_holiday_save', '{"code":"good_friday","uplift_bps":5100}'), 'The holiday price increase');
select test.throws('a renter cannot change it', format('select app.rewards_occasions_admin_do(%L, %L, %L)', test.id('hua_staff'), 'rewards_holiday_save', '{"code":"good_friday","uplift_bps":0}'), '');
select test.eq('a new holiday takes its increase',
  (select h ->> 'uplift_bps' from jsonb_array_elements(app.rewards_occasions_admin_do(test.id('hua_admin'), 'rewards_holiday_save',
     '{"name":"Hua Day","kind":"fixed","month":6,"day":9,"uplift_bps":700}') -> 'holidays') h where h ->> 'name' = 'Hua Day'), '700');
select test.eq('saving without uplift_bps leaves it', (select h ->> 'uplift_bps' from jsonb_array_elements(app.rewards_occasions_admin_do(test.id('hua_admin'), 'rewards_holiday_save',
     '{"code":"good_friday","enabled":true}') -> 'holidays') h where h ->> 'code' = 'good_friday'), '1250');
select test.eq('who changed it is kept', (select updated_by = test.id('hua_admin') from reward_holidays where code = 'good_friday'), true);
-- REQ-1053 (6659): the uplift is kept for the transaction, and a change to the holidays in the same transaction shows at once
select test.eq('the uplift for the new holiday', app.holiday_uplift_for('2027-06-09 10:00 America/Toronto') ->> 'bps', '700');
select app.rewards_occasions_admin_do(test.id('hua_admin'), 'rewards_holiday_save', format('{"code":"%s","uplift_bps":900}', (select code from reward_holidays where name = 'Hua Day'))::jsonb);
select test.eq('a changed uplift shows in the same transaction', app.holiday_uplift_for('2027-06-09 10:00 America/Toronto') ->> 'bps', '900');
