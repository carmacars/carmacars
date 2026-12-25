-- 5721: holiday pricing is off in the test database, so no test depends on how far today is from a holiday; 99_pricing_fee_rules sets it itself.
update reward_holidays set uplift_bps = 0;
-- 00: the owner's settings of migration 0052 (October 16, 2026), checked before any later suite changes the site
-- settings. The rest of the legal review is in 33_legal_review.sql.
select test.suite('00 owner settings');
select test.eq('settings: the mailing address and the street address, each with its postal code (0079 added the street''s)',
  (select mailing_address || ' | ' || street_address from site_settings where singleton), '1571 The Queensway, Unit D, Toronto, ON M8Z 1T8 | 1571 The Queensway, Unit D, Toronto, ON M8Z 1T8');
select test.eq('settings: the signing officer and the date of the standing authorization',
  (select coalesce(signing_officer_name, '-') || '/' || coalesce(signing_officer_title, '-') || '/' || (signing_officer_authorized_on is not null) from app.settings()),
  (select coalesce(signing_officer_name, '-') || '/' || coalesce(signing_officer_title, '-') || '/true' from app.settings()));
select test.eq('settings: the email footer address is the mailing address', app.ntf_contact() ->> 'company_address', '1571 The Queensway, Unit D, Toronto, ON M8Z 1T8');
select test.eq('settings: Program settings hold the mailing address for CarmaCars'' documents (0079)', (app.settings()).company_address,
  '1571 The Queensway, Unit D, Toronto, ON M8Z 1T8');

-- REQ-1153 (7200): the repeated vehicle tiers are out of search as the migrations leave them; the base vehicle and place tiers stay
select test.ok('the term, for-sale, detailing, body shop and colour tiers are out of search',
  (select not (vpage_term_index or vpage_buy_index or vpage_detailing_index or vpage_bodyshop_index or vpage_colour_index) from app.settings()));

-- moved from 13_owner_answers.sql (12): earlier files edit these settings, so they are read here, as the migrations leave them
select test.eq('settings: one number for phone, WhatsApp and roadside; the Instagram and TikTok profiles; airport delivery offered',
  (select concat_ws(' ', phone, whatsapp, roadside_phone, social_links ->> 'instagram', social_links ->> 'tiktok', airport_delivery) from site_settings where singleton),
  '+12893125991 +12893125991 +12893125991 https://instagram.com/carmacars.ca https://tiktok.com/@carmacars.ca t');
