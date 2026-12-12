-- 6722_req1118_sauga_comparison_terms.sql
-- REQ-1118: Sauga City Rentals as a comparison set, exactly the way 1102 added 01 Motors: "Sauga City Rentals Alternative
-- in <place>" (a place page per place), the vehicle twins of the term (/t/sauga-city-rentals-alternative/...) and the
-- versus pages "CarmaCars vs Sauga City Rentals in <place>" (place pages only; 1102 already keeps a '-vs-' term out of
-- app.vpage_terms). No code change: web/src/features/places/hub-data.ts and vehicles/twin.tsx read the slug and name.
-- Sauga City Rentals is a partner whose cars are listed on this site (5701), so the pages say they are written by
-- CarmaCars, not by Sauga City Rentals, and never say CarmaCars is unaffiliated with it. Nothing is said about its
-- prices, rules or service; no logo.

insert into place_terms (slug, vertical, phrase, title, match, served, landing_slug, intent_note, faq, sort_order) values
  ('sauga-city-rentals-alternative', 'rental', 'Sauga City Rentals alternative', 'Sauga City Rentals Alternative', '{}', 'yes', null,
   'Rent from CarmaCars on this site: every car shows its photos, calendar, daily, weekly and monthly rates, deposit and kilometres included. Send a request with no payment, and pay only once we confirm the car and the full price. Sauga City Rentals is named only to describe what you compared; this page is written by CarmaCars, not by Sauga City Rentals.',
   '[{"question": "Is this page from Sauga City Rentals?", "answer": "No. This page is written by CarmaCars. You book with CarmaCars on this site, and CarmaCars handles the rental agreement, the deposit and support."}, {"question": "Do I pay when I send a request?", "answer": "No. You pay only after we confirm the car and the price and you approve the offer."}]', 950),
  ('carmacars-vs-sauga-city-rentals', 'rental', 'CarmaCars vs Sauga City Rentals', 'CarmaCars vs Sauga City Rentals', '{}', 'yes', null,
   'What renting from CarmaCars involves, in figures from this site: the rates, the deposit, the kilometres included, the delivery fee, the age and licence rules and the coverage options. We do not publish another company''s prices or terms: check them with Sauga City Rentals before you compare.',
   '[{"question": "Is this page from Sauga City Rentals?", "answer": "No. This page is written by CarmaCars and gives CarmaCars'' own figures only."}, {"question": "Where do I find Sauga City Rentals'' prices and terms?", "answer": "With Sauga City Rentals. We do not publish another company''s prices or terms."}]', 960)
on conflict (slug) do update set phrase = excluded.phrase, title = excluded.title, intent_note = excluded.intent_note, faq = excluded.faq,
  served = excluded.served, sort_order = excluded.sort_order, is_active = true;
