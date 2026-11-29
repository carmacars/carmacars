-- REQ-175 (the owner, Nov 28 20:19: "Like yes, we've given long term renters the car before after a long time of
-- renting it."): rent to own is an offering, case by case. It replaces the "not offered" wording of migrations 0115 and
-- 2000 on the rent to own landing page (place_terms rent-to-own-cars) and adds its question to the page's questions.
-- The wording promises no price, no term and no outcome (web/src/features/seo/offerings.ts holds the same text).
update place_terms set
  intent_note = 'Rent to own is offered case by case: a long-term renter may be offered the car after a long rental. There is no set price or term, and nothing is promised up front. Start with a monthly rental, renewed with a new agreement up to {{maxDays}} days at a time.',
  faq = '[{"question":"Do you offer rent to own?","answer":"Yes, case by case. A long-term renter may be offered the car after a long rental. There is no set price or term and nothing is promised up front: send a request and a person replies."}]'::jsonb
 where slug = 'rent-to-own-cars';
