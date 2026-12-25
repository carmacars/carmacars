-- 99: the owner's earnings pass refreshes after a statement change (7182, REQ-780). A phone registers the owner pass,
-- a new statement marks it changed, the wallet job sees it waiting, and a pass nobody registered gets no row.
-- Service role only. Fixtures start with "w780"; no real names.
select test.suite('99 Owner earnings pass updates (7182)');

select test.mk_owner('w780_owner');
select test.mk_owner('w780_other');
create temp table w780 as select (select user_id from owners where id = test.id('owner:w780_owner')) u;

select test.throws('an unknown serial is refused', $$select public.server_wallet_register('w780dev', 'pass.x', 'w780-bad', 'abcdef0123456789')$$, 'Unknown pass');
select public.server_wallet_register('w780dev', 'pass.x', 'owner-' || (select u from w780), 'abcdef0123456789');
select test.ok('the owner pass is registered', exists (select 1 from wallet_registrations where device_id = 'w780dev' and serial = 'owner-' || (select u from w780)));
select test.eq('its state row belongs to the owner''s user', (select user_id from wallet_pass_state where serial = 'owner-' || (select u from w780)), (select u from w780));
update wallet_pass_state set updated_at = now() - interval '1 day', pushed_at = now() where serial = 'owner-' || (select u from w780);
select test.ok('nothing waits before a statement change', not exists (select 1 from jsonb_array_elements(public.server_wallet_pending()) x where x ->> 'serial' = 'owner-' || (select u from w780)));

insert into owner_statements (id, owner_id, statement_month, payout_date) values (test.id('w780_st'), test.id('owner:w780_owner'), date '2047-03-01', date '2047-04-10');
select test.ok('a new statement marks the pass changed', (select updated_at > now() - interval '1 minute' from wallet_pass_state where serial = 'owner-' || (select u from w780)));
select test.ok('the wallet job finds the phone to push', exists (select 1 from jsonb_array_elements(public.server_wallet_pending()) x where x ->> 'serial' = 'owner-' || (select u from w780) and x ->> 'push' = 'abcdef0123456789'));

update wallet_pass_state set updated_at = now() - interval '1 day', pushed_at = now() where serial = 'owner-' || (select u from w780);
update owner_statements set payout_cents = 12345 where id = test.id('w780_st');
select test.ok('a changed statement marks it changed again', (select updated_at > now() - interval '1 minute' from wallet_pass_state where serial = 'owner-' || (select u from w780)));

insert into owner_statements (id, owner_id, statement_month, payout_date) values (test.id('w780_st2'), test.id('owner:w780_other'), date '2047-03-01', date '2047-04-10');
select test.ok('an owner with no registered pass gets no pass row', not exists (select 1 from wallet_pass_state s join owners o on s.serial = 'owner-' || o.user_id where o.id = test.id('owner:w780_other')));
select public.server_wallet_register('w780dev', 'pass.x', 'loyalty-' || (select u from w780), 'abcdef0123456789');
select test.ok('a stamp card serial still registers', exists (select 1 from wallet_registrations where device_id = 'w780dev' and serial = 'loyalty-' || (select u from w780)));

-- REQ-1155 (7210): a typed make one letter from a known make is that make
select test.eq('Mecedes Benz is Mercedes-Benz', app.car_make('Mecedes Benz'), 'Mercedes-Benz');
select test.eq('Mercedes Benz is Mercedes-Benz', app.car_make('Mercedes Benz'), 'Mercedes-Benz');
select test.eq('Toyata is Toyota', app.car_make('Toyata'), 'Toyota');
select test.eq('a short name is left alone', app.car_make('Kia'), 'Kia');
select test.eq('an unknown make is left as typed', app.car_make('Acme Motors'), 'Acme Motors');
select test.mk_owner('mtf_owner');
select test.mk_vehicle('mtf_car', 'mtf_owner');
update vehicles set make = 'Mecedes Benz' where id = test.id('vehicle:mtf_car');
select test.eq('a saved typo is stored as the make', (select make from vehicles where id = test.id('vehicle:mtf_car')), 'Mercedes-Benz');

-- REQ-1377 (7729): a model typed as the make gets its real make (the same cases as web/src/features/vin/car-identity.test.ts)
select test.eq('a model typed as the make', (select string_agg(x.o_make || '|' || x.o_model, ', ' order by c.i)
    from (values (1, 'Elantra', 'N'), (2, 'Elantra', 'Elantra N'), (3, 'Santa', 'Fe'), (4, 'Velar', 'R-Dynamic'), (5, 'Hyundai', 'Elantra N'), (6, 'Acme', 'Thing'), (7, 'GT', 'Black'), (8, 'Lucid', 'Air')) c(i, mk, mo)
    cross join lateral app.car_make_model(c.mk, c.mo) x),
  'Hyundai|Elantra N, Hyundai|Elantra N, Hyundai|Santa Fe, Land Rover|Velar R-Dynamic, Hyundai|Elantra N, Acme|Thing, GT|Black, Lucid|Air');
update vehicles set make = 'Elantra', model = 'N', trim = null where id = test.id('vehicle:mtf_car');
select test.eq('saved, it has its real make and family', (select concat_ws('|', make, model, model_family) from vehicles where id = test.id('vehicle:mtf_car')), 'Hyundai|Elantra N|Elantra');
create temp table dh_make as select (c ->> 'count')::integer n from jsonb_array_elements(app.data_health() -> 'checks') c where c ->> 'key' = 'model_family';
update vehicles set make = 'Aaagarage', model = 'Thing' where id = test.id('vehicle:mtf_car');
select test.ok('data health lists a make nobody knows, and did not list the corrected car', (select (c ->> 'count')::integer = (select n + 1 from dh_make) and (c -> 'items')::text like '%Aaagarage%is not a make we know%'
  from jsonb_array_elements(app.data_health() -> 'checks') c where c ->> 'key' = 'model_family'));

-- REQ-1377 (7741): a model cut in two is put together (the same cases as web/src/features/vin/car-identity.test.ts)
select test.eq('a model cut in two', (select string_agg(x.o_model || '|' || coalesce(x.o_trim, ''), ', ' order by c.i)
    from (values (1, 'Hyundai', 'Santa', 'Fe'), (2, 'Jeep', 'Grand', 'Cherokee L'), (3, 'Tesla', 'Model', '3'), (4, 'Ford', 'Bronco', 'Sport'), (5, 'Ford', 'F', '150 XLT'), (6, 'Lamborghini', 'Huracan', 'Evo'), (7, 'BMW', '3', 'Series'), (8, 'Acme', 'Santa', 'Fe')) c(i, mk, mo, tr)
    cross join lateral app.car_model_whole(c.mk, c.mo, c.tr) x),
  'Santa Fe|, Grand Cherokee|L, Model 3|, Bronco|Sport, F-150|XLT, Huracan|Evo, 3|Series, Santa|Fe');
update vehicles set make = 'Hyundai', model = 'Santa', trim = 'Fe' where id = test.id('vehicle:mtf_car');
select test.eq('saved, it is one model with no trim', (select concat_ws('|', make, model, coalesce(trim, '-'), model_family) from vehicles where id = test.id('vehicle:mtf_car')), 'Hyundai|Santa Fe|-|Santa Fe');
