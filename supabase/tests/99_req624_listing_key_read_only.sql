-- 99: REQ-624: a listing partner's key reads prices and availability only; every write call with it is refused.
-- Fixtures "r624"; addresses are example.test.
select test.suite('99 req624 listing partner key is read only');
select test.mk_user('r624_admin', 'admin');
select test.mk_owner('r624_olive');
select test.mk_vehicle('r624_car', 'r624_olive');
insert into vehicle_listings (vehicle_id) values (test.id('vehicle:r624_car')) on conflict (vehicle_id) do nothing;
update vehicle_listings set status = 'published', slug = 'r624-car-' || left(vehicle_id::text, 6), seats = 5 where vehicle_id = test.id('vehicle:r624_car');
update vehicles set vin = '3R624CHANNEL00001' where id = test.id('vehicle:r624_car');
create function pg_temp.adm(p_name text, p jsonb) returns jsonb language sql as $$ select public.door(test.id('r624_admin'), 'aal2', 'admin_do', p_name, p) $$;
select pg_temp.adm('channel_partner_save', jsonb_build_object('id', test.id('partner:L'), 'name', 'Listing site'));
create temp table r624k as select pg_temp.adm('channel_key_create', jsonb_build_object('partner', test.id('partner:L'))) ->> 'new_key' k;

select test.eq('the key made with no choice has the two read scopes only', (select scopes from channel_keys where partner_id = test.id('partner:L')), array['availability:read', 'rates:read']);
select test.ok('it reads the cars', (select (public.channel_api(k, 'vehicles', '{}') ->> 'ok')::boolean from r624k));
select test.ok('it reads prices and availability', (select (public.channel_api(k, 'availability', jsonb_build_object('pickup_at', now() + interval '10 days', 'return_at', now() + interval '12 days', 'ref', 'r624-car-' || left(test.id('vehicle:r624_car')::text, 6))) ->> 'ok')::boolean from r624k));
select test.eq('it cannot send a booking request', (select public.channel_api(k, 'booking_create', '{}') ->> 'code' from r624k), 'scope');
select test.eq('it cannot cancel a booking', (select public.channel_api(k, 'booking_cancel', '{"booking_number": "CC-1"}') ->> 'code' from r624k), 'scope');
select test.eq('a refused write is HTTP 403', (select (public.channel_api(k, 'booking_create', '{}') ->> 'status')::int from r624k), 403);
