-- 99: a renter who may book at once chooses Send request or Book now (migration 2430, release 40). Fixtures start with "r40b".
-- needs: 82_handover_signing_licence.sql
select test.suite('99 r40 book now choice');
select test.mk_owner('r40b_o');
select test.mk_renter('r40b_gold');
select test.mk_renter('r40b_new');
-- r50 hotfix2 (5113): Book now needs a complete profile, whatever the tier (r40b_new has no home address)
update renters set address_line1 = '1 Example Street', city = 'Toronto', postal_code = 'M5V 1A1' where id = test.id('renter:r40b_gold');
select test.mk_vehicle('R40B', 'r40b_o');
select test.mk_booking('R40B-1', 'R40B', 'r40b_gold', '2026-01-05 10:00', '2026-01-08 10:00');
insert into reward_ledger (renter_id, points, kind, action, source_key, reason) values (test.id('renter:r40b_gold'), 1000, 'earn', 'adjust', 'r40b_gold', 'Test: Gold');

select test.eq('Book now is offered to a verified Gold renter, not to a new one, not to nobody',
  public.server_instant_book_available(test.id('r40b_gold'))::text || '/' || public.server_instant_book_available(test.id('r40b_new'))::text || '/' || coalesce(public.server_instant_book_available(null)::text, 'null'),
  'true/false/false');
select test.eq('only the website (service role) asks', (select count(*) from information_schema.routine_privileges where routine_name = 'server_instant_book_available' and grantee in ('anon', 'authenticated', 'PUBLIC'))::int, 0);

-- a request from the Gold renter stays a request until Book now: server_instant_book is not called by Send request
select test.rq_new('r40bq', 'r40b_gold', 'R40B', test.ho_local(interval '40 days'), test.ho_local(interval '42 days'));
select test.eq('Send request: the Gold renter''s request stays a request, no payment up front', test.st('r40bq'), 'requested');
-- (two statements: test.st is stable and would read the status from before the call in the same statement)
select test.eq('Book now: the same request books at once',
  public.server_instant_book((select booking_number from bookings where id = test.b('r40bq')), test.id('r40b_gold')) ->> 'instant', 'true');
select test.eq('Book now: waiting for payment', test.st('r40bq'), 'pending_payment');
update program_settings set instant_book_repeat_enabled = false;
select test.eq('switched off in the Program settings: no Book now', public.server_instant_book_available(test.id('r40b_gold')), false);
update program_settings set instant_book_repeat_enabled = true;

-- REQ-629: a renter crosses each tier on the exact point, and each tier keeps the perks below it
select test.mk_renter('r40b_climb');
create function test.r40b_climb(p_points int) returns text language plpgsql as $$
declare r uuid := test.id('renter:r40b_climb');
begin
  insert into reward_ledger (renter_id, points, kind, action, source_key, reason)
  values (r, p_points - app.rewards_points_12m(r), 'earn', 'adjust', 'r40b_climb_' || p_points, 'Test: climb');
  perform app.rewards_sync_tier(r);
  return (select tier_code from reward_accounts where renter_id = r) || ':' || concat_ws(',',
    case when app.rewards_has_perk(r, 'instant_book') then 'instant' end, case when app.rewards_has_perk(r, 'any_car') then 'any_car' end,
    case when app.rewards_has_perk(r, 'free_day') then 'free_day' end);
end $$;
select test.eq('999 points: no tier perks', test.r40b_climb(999), 'member:');
select test.eq('1,000 points: Gold, Instant Book', test.r40b_climb(1000), 'gold:instant');
select test.eq('14,999 points: still Gold', test.r40b_climb(14999), 'gold:instant');
select test.eq('15,000 points: Platinum, any car', test.r40b_climb(15000), 'platinum:instant,any_car');
select test.eq('59,999 points: still Platinum', test.r40b_climb(59999), 'platinum:instant,any_car');
select test.eq('60,000 points: Black, a free day', test.r40b_climb(60000), 'black:instant,any_car,free_day');
select test.eq('Black: one free day code a year', (select count(*)::int from promo_codes where renter_id = test.id('renter:r40b_climb') and source = 'rewards_free_day'), 1);
drop function test.r40b_climb(int);
