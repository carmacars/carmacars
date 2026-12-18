-- 5721: holiday pricing is off in the test database, so no test depends on how far today is from a holiday; 99_pricing_fee_rules sets it itself.
update reward_holidays set uplift_bps = 0;
-- 00: the owner's settings of migration 0052 (October 16, 2026), checked before any later suite changes the site
-- settings. The rest of the legal review is in 33_legal_review.sql.
select test.suite('00 owner settings');
select test.eq('settings: the mailing address and the street address, each with its postal code (0079 added the street''s)',
  (select mailing_address || ' | ' || street_address from site_settings where singleton), '2967 Dundas St W, Unit 208B, Toronto, ON M6P 1Z2 | 1571 The Queensway, Unit D, Toronto, ON M8Z 1T8');
select test.eq('settings: the signing officer and the date of the standing authorization',
  (select coalesce(signing_officer_name, '-') || '/' || coalesce(signing_officer_title, '-') || '/' || (signing_officer_authorized_on is not null) from app.settings()),
  (select coalesce(signing_officer_name, '-') || '/' || coalesce(signing_officer_title, '-') || '/true' from app.settings()));
select test.eq('settings: the email footer address is the mailing address', app.ntf_contact() ->> 'company_address', '2967 Dundas St W, Unit 208B, Toronto, ON M6P 1Z2');
select test.eq('settings: Program settings hold the mailing address for CarmaCars'' documents (0079)', (app.settings()).company_address,
  '2967 Dundas St W, Unit 208B, Toronto, ON M6P 1Z2');
