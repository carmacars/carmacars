-- 6551 (REQ-1070). The public FAQ answers every service the site sells, not only rentals (owner, Dec 12: "Our FAQ section
-- includes information about all of our services and not just rentals, right?"). Adds one group, "Other services", to
-- /faq (the site, the app and the chat read the same site_content_blocks rows): the tracker, chauffeur, insurance
-- replacement and accident help, body work, detailing, add-ons, gift cards and the partner program. Every answer repeats
-- what that service's own page says (features/services/catalog.ts, accident-help/content.ts, gift-cards, partners); no
-- price is written here, because prices change in settings. Added once; an Admin's own edit of the group is kept.
insert into site_content_blocks (block_key, page, kind, body, data, sort_order)
select 'faq.services', 'faq', 'faq', 'Other services',
       jsonb_build_object('id', 'services', 'items', jsonb_build_array(
         jsonb_build_object('question', 'Do you do more than car rentals?',
           'answer', 'Yes. We also offer a GPS tracker with a kill switch, a chauffeur by the hour, insurance replacement cars, accident help, body work and collision repair, detailing, add-ons, gift cards, and a program for car owners and rental companies. <a class="link" href="/services">See every service</a>.'),
         jsonb_build_object('question', 'What is the GPS tracker and kill switch?',
           'answer', 'A tracker for your own car: see it live, lock it and keep it from being started, from your phone. <a class="link" href="/trackers">See the tracker</a>.'),
         jsonb_build_object('question', 'Can I hire a driver instead of renting a car?',
           'answer', 'Yes. Our chauffeur service gives you a professional driver and a car by the hour, for airport runs, weddings and nights out. <a class="link" href="/chauffeur/request">Request a chauffeur</a>.'),
         jsonb_build_object('question', 'My car is being repaired after a claim. Can you give me a car?',
           'answer', 'Yes. An insurance replacement car is a rental while yours is repaired. We can bill your insurer once the adjuster approves it.'),
         jsonb_build_object('question', 'I was just in an accident. What do I do?',
           'answer', 'Call 911 first if anyone is hurt. Tell your insurer within seven days. Then call us: we help with the claim, tow and repair the car, and arrange a replacement rental. <a class="link" href="/accident-help">What to do after an accident</a>.'),
         jsonb_build_object('question', 'Do you fix dents, scratches and collision damage?',
           'answer', 'Yes. Our body shop does dents, scratches and collision repair, with a rental car while yours is in. <a class="link" href="/body-shop#request">Request body work</a>.'),
         jsonb_build_object('question', 'Do you detail cars?',
           'answer', 'Yes. Interior, exterior and full details, at your place or ours. <a class="link" href="/detailing#request">Request detailing</a>.'),
         jsonb_build_object('question', 'What add-ons can I get with a rental?',
           'answer', 'A phone charger, a bouquet of flowers, and a child or baby seat, ready in the car at pickup. Pick them when you send your request.'),
         jsonb_build_object('question', 'Do you sell gift cards?',
           'answer', 'Yes, for any amount. We email it with your message on the day you choose. It never expires and pays the rental, its fees and the HST. <a class="link" href="/gift-cards">Buy a gift card</a>.'),
         jsonb_build_object('question', 'I run a car rental company. Can I list my cars with you?',
           'answer', 'Yes. Rental companies list their cars on CarmaCars and receive rental requests. There is no listing fee, only a commission on a booked rental. <a class="link" href="/partners">The partner program</a>.'))),
       coalesce((select max(b.sort_order) from site_content_blocks b where b.page = 'faq'), 0) + 1
 where not exists (select 1 from site_content_blocks x where x.block_key = 'faq.services');
