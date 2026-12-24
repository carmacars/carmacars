-- 99: a renter who may book at once chooses Send request or Book now (migration 2430, release 40). Fixtures start with "r40b".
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

-- ================================================================ REQ-629: the three tiers by points (Gold 1,000, Platinum 15,000, Black 60,000)
-- a renter without a complete profile: only points count (REQ-852 gives Gold for a complete profile)
select test.mk_renter('r40b_tiers');
select test.eq('REQ-629: exactly three tiers above a plain member, Gold, Platinum and Black', (select string_agg(code, ',' order by min_points) from reward_tiers where active and code <> 'member'), 'gold,platinum,black');
create function test.r40b_tier(p_points bigint) returns text language plpgsql as $$
begin
  delete from reward_ledger where source_key = 'r40b_tiers';
  insert into reward_ledger (renter_id, points, kind, action, source_key, reason) values (test.id('renter:r40b_tiers'), p_points, 'earn', 'adjust', 'r40b_tiers', 'Test: tiers');
  return coalesce((app.rewards_tier_of(test.id('renter:r40b_tiers'))).code, 'none');
end $$;
select test.eq('REQ-629: 999 points is no tier yet, a plain member', test.r40b_tier(999), 'member');
select test.eq('REQ-629: 1,000 points is Gold', test.r40b_tier(1000), 'gold');
select test.eq('REQ-629: 14,999 points is still Gold', test.r40b_tier(14999), 'gold');
select test.eq('REQ-629: 15,000 points is Platinum', test.r40b_tier(15000), 'platinum');
select test.eq('REQ-629: 59,999 points is still Platinum', test.r40b_tier(59999), 'platinum');
select test.eq('REQ-629: 60,000 points is Black', test.r40b_tier(60000), 'black');
delete from reward_ledger where source_key = 'r40b_tiers';
drop function test.r40b_tier(bigint);
