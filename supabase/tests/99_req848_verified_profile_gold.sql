-- 99: REQ-848 (6310): a complete profile with a verified ID is Rewards Gold, and Gold brings Instant Book. Fixtures "v848".
select test.suite('99 req848: a verified complete profile gets Gold');
create temp table v848_rs as select notices_enabled n from rewards_settings;
update rewards_settings set notices_enabled = true, enabled = true;
select test.mk_renter('v848_a');
select test.mk_renter('v848_b');

select test.eq('no home address: Member, no instant-book perk', (app.rewards_tier_of(test.id('renter:v848_a'))).code || '/' || app.rewards_has_perk(test.id('renter:v848_a'), 'instant_book'), 'member/false');

update renters set address_line1 = '1 Example Street', city = 'Toronto', postal_code = 'M5V 1A1' where id = test.id('renter:v848_a');
select test.eq('the profile completes: the account is Gold at once (the trigger)', (select tier_code from reward_accounts where renter_id = test.id('renter:v848_a')), 'gold');
select test.eq('Gold holds the Instant Book perk', app.rewards_has_perk(test.id('renter:v848_a'), 'instant_book')::text, 'true');
select test.eq('and Instant Book itself is open', app.instant_book_check(test.id('renter:v848_a')) ->> 'eligible', 'true');
select test.eq('the ladder says the profile holds it', (app.rewards_state(test.id('renter:v848_a')) #>> '{ladder,profile_tier}') || '/' || (app.rewards_state(test.id('renter:v848_a')) #>> '{ladder,tier_code}'), 'true/gold');
select test.eq('the tier-up notice gives the profile as the reason', (select count(*) from app_events e where e.code = 'renter_rewards_tier_up' and e.entity_id = test.id('renter:v848_a')
  and e.payload ->> 'tier_reason' like 'Your profile is complete and your ID is verified%'), 1::bigint);

update renters set identity_status = 'pending' where id = test.id('renter:v848_a');
select test.eq('the ID stops being verified: back to Member', (select tier_code from reward_accounts where renter_id = test.id('renter:v848_a')), 'member');
select test.eq('and the ladder no longer says the profile holds it', app.rewards_state(test.id('renter:v848_a')) #>> '{ladder,profile_tier}', 'false');

update renters set address_line1 = '2 Example Street', city = 'Toronto', postal_code = 'M5V 1A1', is_blocked = true where id = test.id('renter:v848_b');
select test.eq('a blocked renter does not get the tier', (app.rewards_tier_of(test.id('renter:v848_b'))).code, 'member');
update rewards_settings set notices_enabled = (select n from v848_rs);
