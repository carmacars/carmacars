-- 99: a typed make one letter from a known make is that make (migration 7210, REQ-1155). Fixtures start with "mtf".
select test.suite('99 make typos');
select test.eq('Mecedes Benz is Mercedes-Benz', app.car_make('Mecedes Benz'), 'Mercedes-Benz');
select test.eq('Mercedes Benz is Mercedes-Benz', app.car_make('Mercedes Benz'), 'Mercedes-Benz');
select test.eq('Toyata is Toyota', app.car_make('Toyata'), 'Toyota');
select test.eq('a short name is left alone', app.car_make('Kia'), 'Kia');
select test.eq('an unknown make is left as typed', app.car_make('Acme Motors'), 'Acme Motors');
select test.mk_owner('mtf_owner');
select test.mk_vehicle('mtf_car', 'mtf_owner');
update vehicles set make = 'Mecedes Benz' where id = test.id('vehicle:mtf_car');
select test.eq('a saved typo is stored as the make', (select make from vehicles where id = test.id('vehicle:mtf_car')), 'Mercedes-Benz');
