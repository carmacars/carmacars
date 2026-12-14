-- 7200_req1152_index_strong_pages.sql
-- REQ-1152 (Abbas Dec 14 2026 05:21 UTC, "This is fucked fix it", on Search Console: 85.1K indexed, 6.07M not indexed).
-- Cause (Search Console, Dec 14): Google's November core update moved 2.7M pages from indexed to "Crawled - currently not
-- indexed" in one day (3.09M indexed on Nov 14, 426K on Nov 16), and the December spam update (Dec 8) took indexed pages from
-- 99K to 85K and impressions from about 700 to about 100 a day. No manual action, no crawl errors: Google judged the long tail
-- of template pages (term x car x year, colour x place) as scaled, low-value content and stopped keeping it.
-- Fix: Google sees the strong pages only. With REQ-1045 (6580 place ring, 6581 towns outside the ring noindex), the vehicle
-- tiers that repeat one car page with a word swapped leave search: the search term tree (/t/), the for-sale tree (/buy/), the
-- detailing and body shop car trees and the colour pages. Every page stays live, linked and open to crawlers, and keeps all
-- its data; it is noindex, names its base page as canonical and leaves the sitemaps (the switches' existing behaviour,
-- features/vehicles/twin.tsx indexable(), app.vehicle_sitemap). An Admin switches a tier back in Settings > Vehicle pages.
-- Re-run safe. No applied migration is edited.

update program_settings
   set vpage_term_index = false, vpage_buy_index = false, vpage_detailing_index = false, vpage_bodyshop_index = false,
       vpage_colour_index = false
 where vpage_term_index or vpage_buy_index or vpage_detailing_index or vpage_bodyshop_index or vpage_colour_index;
-- a new dated settings row starts with the tiers out of search too
alter table program_settings alter column vpage_term_index set default false, alter column vpage_buy_index set default false,
  alter column vpage_detailing_index set default false, alter column vpage_bodyshop_index set default false,
  alter column vpage_colour_index set default false;
select set_config('app.settings_gen', gen_random_uuid()::text, true);

insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
select null, 'vpage_tiers_noindex', 'program_settings', 'vpage_tiers',
       jsonb_build_object('req', 'REQ-1152', 'term', false, 'buy', false, 'detailing', false, 'bodyshop', false, 'colour', false)
 where not exists (select 1 from audit_log where action = 'vpage_tiers_noindex');
