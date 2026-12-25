-- 7594 (REQ-1365, REQ-311). The guides list the investor deck's eleven slides, with what runs today and what is being built. Guide text only.
-- SCHEMA_MARKER 7594.

-- GUIDES 7594 START
select app.guide_release_section('admin', 'the-investor-deck', 'chapter', 'add-ons', 'The investor deck is the 2026 investor presentation in the investor portal at `/investor/deck`: eight slides, written as web pages (not pictures), that fit a phone and a computer. Signed-in investors see it while it is shown; Admins always see it. Release 35 turned it on.

## The slides

1. **Cover**: Investor presentation 2026. "Car rental, rebuilt for Ontario. What goes around, drives around."
2. **The model**: the owner program, leased fleets and partner fleets; every rental earns more than the daily rate.
3. **Competitors**: big chains, peer-to-peer and CarmaCars.
4. **The difference**: capital-light supply, one fleet policy, our own platform with no per-booking fee, search and AI visibility.
5. **Demand**: the requests a day from organic traffic, the share filled, nothing spent on marketing, what was collected since opening, the sales team.
6. **Per car**: the average earned per rented day, the 25-day example and the multiplier, with the footnotes (an illustration, not a forecast; internal and unaudited).
7. **The ask**: the raise, the use of funds, Option 1 (interest, paid monthly after the first 6 months) and Option 2 (profit share, not open yet), for eligible investors under a prospectus exemption, final terms in the signed agreement.
8. **About**: the two co-founders and directors.

The same terms are on the investor Home, on Live sheets (How it works, and the Excel and PDF downloads). They are written once in the code (`web/src/features/deck/pitch.ts`), so a change there changes every investor page.

## Preview and settings

1. Go to **Investors** and press **Investor deck**. The button says whether investors see it now.
2. The page shows the settings, then the whole deck as investors see it.
3. **Show the deck to investors**: on, investors see it under Investor deck and on their Home; off, only Admins see it.
4. **Multiplier on the money we invest (x)**: the company''s own figure on the Per car slide, with its footnote (internal and unaudited).
5. **Yearly percentage of the current offer (%)**: where the Live sheets calculator starts for an investor without an agreement (10% since release 35). Each investor''s own percentage is the one in their agreement.
6. Press **Save deck settings**. Every change is in the audit log.

To hide or show it in one click, use **Hide the deck from investors** or **Show the deck to investors** on Investors.

> Good to know: Investor pages never show the fleet''s size, the insurance premium or internal costs (the days rented each month are shown, since release 50), and name only 18122211 Canada Inc. as the legal entity. Move through the deck with **Previous** and **Next**, the arrow keys or a swipe; **Download PDF** prints one slide a page.

## The Updates page

Investors have **Updates** in their menu: every release of the platform, newest first, with the day it went live, a one-line summary and what it added for renters, owners, staff, partners, the website and reliability. Go to **Investors** and press **Updates (as investors see it)** to preview it. The text comes from the release notes written for investors with each release (`docs/releases`), never from the database: no fleet size, costs, names or incident details.

## Traction

Under the slides, **Traction** shows the last full month of each measure, the change on the month before, what the month in progress has so far and a 12-month trend: monthly active users of the website, monthly active users of the app and days rented. Investors also see it on their Home, under **How the business is growing**.

- The figures fill in by themselves every hour from the site''s own visit records and the bookings. Visitors are counted by the site''s own beacon (browsers that accepted analytics cookies, and customers on their booking pages), so the figure is a floor. App users are the devices that opened the iPhone or Android app.
- Days rented count real bookings that were handed over, returned or closed, each split over the months it falls in. Test bookings are left out.
- The model is the same for every business: another business shows its own measures (for example items customized, or phones purchased).', 'The investor deck', 'Preview the deck, show or hide it, and set its multiplier and percentage.',
  'The investor deck is the 2026 investor presentation in the investor portal at `/investor/deck`: eleven slides, written as web pages (not pictures), that fit a phone and a computer. Signed-in investors see it while it is shown; Admins always see it. Release 35 turned it on.

## The slides

1. **Cover**: Investor presentation 2026. "Car rental, rebuilt for Ontario. What goes around, drives around."
2. **The model**: the owner program, leased fleets and partner fleets; every rental earns more than the daily rate.
3. **Business lines**: the five ways we earn.
4. **Competitors**: big chains, peer-to-peer and CarmaCars.
5. **The difference**: capital-light supply, one fleet policy, our own platform with no per-booking fee, search and AI visibility.
6. **Search and AI**: how people find us, and what the platform answers by itself.
7. **What runs today, and what is being built**: two lists. A line moves to Live today only once it is switched on for real people.
8. **Demand**, as of November 2026: the requests a day from organic traffic, the share filled, nothing spent on marketing, what was collected since opening, the sales team.
9. **Per car**: the average earned per rented day, the 25-day example and the multiplier, with the footnotes (an illustration, not a forecast; internal and unaudited).
10. **The ask**: the raise, the use of funds, Option 1 (interest, paid monthly after the first 6 months) and Option 2 (profit share, not open yet), for eligible investors under a prospectus exemption, final terms in the signed agreement.
11. **About**: the two co-founders and directors.

The same terms are on the investor Home, on Live sheets (How it works, and the Excel and PDF downloads). They are written once in the code (`web/src/features/deck/pitch.ts`), so a change there changes every investor page.

## Preview and settings

1. Go to **Investors** and press **Investor deck**. The button says whether investors see it now.
2. The page shows the settings, then the whole deck as investors see it.
3. **Show the deck to investors**: on, investors see it under Investor deck and on their Home; off, only Admins see it.
4. **Multiplier on the money we invest (x)**: the company''s own figure on the Per car slide, with its footnote (internal and unaudited).
5. **Yearly percentage of the current offer (%)**: where the Live sheets calculator starts for an investor without an agreement (10% since release 35). Each investor''s own percentage is the one in their agreement.
6. Press **Save deck settings**. Every change is in the audit log.

To hide or show it in one click, use **Hide the deck from investors** or **Show the deck to investors** on Investors.

> Good to know: Investor pages never show the fleet''s size, the insurance premium or internal costs (the days rented each month are shown, since release 50), and name only 18122211 Canada Inc. as the legal entity. Move through the deck with **Previous** and **Next**, the arrow keys or a swipe; **Download PDF** prints one slide a page.

## The Updates page

Investors have **Updates** in their menu: every release of the platform, newest first, with the day it went live, a one-line summary and what it added for renters, owners, staff, partners, the website and reliability. Go to **Investors** and press **Updates (as investors see it)** to preview it. The text comes from the release notes written for investors with each release (`docs/releases`), never from the database: no fleet size, costs, names or incident details.

## Traction

Under the slides, **Traction** shows the last full month of each measure, the change on the month before, what the month in progress has so far and a 12-month trend: monthly active users of the website, monthly active users of the app and days rented. Investors also see it on their Home, under **How the business is growing**.

- The figures fill in by themselves every hour from the site''s own visit records and the bookings. Visitors are counted by the site''s own beacon (browsers that accepted analytics cookies, and customers on their booking pages), so the figure is a floor. App users are the devices that opened the iPhone or Android app.
- Days rented count real bookings that were handed over, returned or closed, each split over the months it falls in. Test bookings are left out.
- The model is the same for every business: another business shows its own measures (for example items customized, or phones purchased).',
  '<p class="gd-p">The investor deck is the 2026 investor presentation in the investor portal at <span class="gd-url">/investor/deck</span>: eleven slides, written as web pages (not pictures), that fit a phone and a computer. Signed-in investors see it while it is shown; Admins always see it. Release 35 turned it on.</p><section class="gd-task" id="the-investor-deck-the-slides" data-gd-task><h2 class="gd-h2">The slides</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Cover</b>: Investor presentation 2026. &quot;Car rental, rebuilt for Ontario. What goes around, drives around.&quot;</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">The model</b>: the owner program, leased fleets and partner fleets; every rental earns more than the daily rate.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Business lines</b>: the five ways we earn.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Competitors</b>: big chains, peer-to-peer and CarmaCars.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">The difference</b>: capital-light supply, one fleet policy, our own platform with no per-booking fee, search and AI visibility.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Search and AI</b>: how people find us, and what the platform answers by itself.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t"><b class="gd-ui">What runs today, and what is being built</b>: two lists. A line moves to Live today only once it is switched on for real people.</div></li><li><span class="gd-n" aria-hidden="true">8</span><div class="gd-t"><b class="gd-ui">Demand</b>, as of November 2026: the requests a day from organic traffic, the share filled, nothing spent on marketing, what was collected since opening, the sales team.</div></li><li><span class="gd-n" aria-hidden="true">9</span><div class="gd-t"><b class="gd-ui">Per car</b>: the average earned per rented day, the 25-day example and the multiplier, with the footnotes (an illustration, not a forecast; internal and unaudited).</div></li><li><span class="gd-n" aria-hidden="true">10</span><div class="gd-t"><b class="gd-ui">The ask</b>: the raise, the use of funds, Option 1 (interest, paid monthly after the first 6 months) and Option 2 (profit share, not open yet), for eligible investors under a prospectus exemption, final terms in the signed agreement.</div></li><li><span class="gd-n" aria-hidden="true">11</span><div class="gd-t"><b class="gd-ui">About</b>: the two co-founders and directors.</div></li></ol></div><p class="gd-p">The same terms are on the investor Home, on Live sheets (How it works, and the Excel and PDF downloads). They are written once in the code (<span class="gd-url">web/src/features/deck/pitch.ts</span>), so a change there changes every investor page.</p></section><section class="gd-task" id="the-investor-deck-preview-and-settings" data-gd-task><h2 class="gd-h2">Preview and settings</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Go to <b class="gd-ui">Investors</b> and press <b class="gd-ui">Investor deck</b>. The button says whether investors see it now.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The page shows the settings, then the whole deck as investors see it.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Show the deck to investors</b>: on, investors see it under Investor deck and on their Home; off, only Admins see it.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Multiplier on the money we invest (x)</b>: the company&#39;s own figure on the Per car slide, with its footnote (internal and unaudited).</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Yearly percentage of the current offer (%)</b>: where the Live sheets calculator starts for an investor without an agreement (10% since release 35). Each investor&#39;s own percentage is the one in their agreement.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">Press <b class="gd-ui">Save deck settings</b>. Every change is in the audit log.</div></li></ol></div><p class="gd-p">To hide or show it in one click, use <b class="gd-ui">Hide the deck from investors</b> or <b class="gd-ui">Show the deck to investors</b> on Investors.</p><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Investor pages never show the fleet&#39;s size, the insurance premium or internal costs (the days rented each month are shown, since release 50), and name only 18122211 Canada Inc. as the legal entity. Move through the deck with <b class="gd-ui">Previous</b> and <b class="gd-ui">Next</b>, the arrow keys or a swipe; <b class="gd-ui">Download PDF</b> prints one slide a page.</div></aside></section><section class="gd-task" id="the-investor-deck-the-updates-page" data-gd-task><h2 class="gd-h2">The Updates page</h2><p class="gd-p">Investors have <b class="gd-ui">Updates</b> in their menu: every release of the platform, newest first, with the day it went live, a one-line summary and what it added for renters, owners, staff, partners, the website and reliability. Go to <b class="gd-ui">Investors</b> and press <b class="gd-ui">Updates (as investors see it)</b> to preview it. The text comes from the release notes written for investors with each release (<span class="gd-url">docs/releases</span>), never from the database: no fleet size, costs, names or incident details.</p></section><section class="gd-task" id="the-investor-deck-traction" data-gd-task><h2 class="gd-h2">Traction</h2><p class="gd-p">Under the slides, <b class="gd-ui">Traction</b> shows the last full month of each measure, the change on the month before, what the month in progress has so far and a 12-month trend: monthly active users of the website, monthly active users of the app and days rented. Investors also see it on their Home, under <b class="gd-ui">How the business is growing</b>.</p><ul class="gd-ul"><li>The figures fill in by themselves every hour from the site&#39;s own visit records and the bookings. Visitors are counted by the site&#39;s own beacon (browsers that accepted analytics cookies, and customers on their booking pages), so the figure is a floor. App users are the devices that opened the iPhone or Android app.</li><li>Days rented count real bookings that were handed over, returned or closed, each split over the months it falls in. Test bookings are left out.</li><li>The model is the same for every business: another business shows its own measures (for example items customized, or phones purchased).</li></ul></section>');
select app.guide_release_section('investor', 'the-investor-deck', 'chapter', 'how-your-returns-work', 'The investor deck is the CarmaCars investor presentation for 2026, in eight slides: the cover, the model, the competitors, what makes us different, the demand, what one car earns, the ask and who we are.

## Open the deck

1. On **Home**, press **Open the deck**, or press **Investor deck** in the menu.
2. Move with **Previous** and **Next**, the arrow keys, or a swipe left or right on a phone. The list at the top jumps to any slide.
3. Press **Download PDF** to save or print it: each slide prints on its own landscape page.

## The ask

- Option 1: a fixed 10 to 15% a year, simple interest, from $20,000. Nothing is earned in the first 6 months, then it is paid monthly.
- Option 2: a 20 to 25% profit share from the cars the money puts on the road. It is not open yet: it needs its own agreement first.

> Good to know: The investment is offered only to eligible investors under a prospectus exemption, and the final terms are set in the signed agreement with 18122211 Canada Inc. The per-car example is an illustration, not a forecast, and the figures are internal and unaudited.

## What the deck now shows (release 36)

- Five business lines: our own cars, owners'' cars run fully by us, coverage for owners who manage their own cars, Turo management, and brokering partner fleets for a commission.
- Search traction: Google clicks and impressions of the last 28 days with their growth, the pages indexed and the weekly trend, from Search Console.
- The search footprint: pages in 18 languages across place, car, model, event, airport, comparison and renting vs owning families.
- The AI built into the work: automatic answers on every channel, calls recorded and transcribed, and an intent score on every lead.', 'The investor deck', 'What CarmaCars built, how it makes money, and a calculator for your Return.',
  'The investor deck is the CarmaCars investor presentation for 2026, in eleven slides: the cover, the model, the business lines, the competitors, what makes us different, search and AI, what runs today and what is being built, the demand, what one car earns, the ask and who we are.

## Open the deck

1. On **Home**, press **Open the deck**, or press **Investor deck** in the menu.
2. Move with **Previous** and **Next**, the arrow keys, or a swipe left or right on a phone. The list at the top jumps to any slide.
3. Press **Download PDF** to save or print it: each slide prints on its own landscape page.

## The ask

- Option 1: a fixed 10 to 15% a year, simple interest, from $20,000. Nothing is earned in the first 6 months, then it is paid monthly.
- Option 2: a 20 to 25% profit share from the cars the money puts on the road. It is not open yet: it needs its own agreement first.

> Good to know: The investment is offered only to eligible investors under a prospectus exemption, and the final terms are set in the signed agreement with 18122211 Canada Inc. The per-car example is an illustration, not a forecast, and the figures are internal and unaudited.

## What the deck now shows (release 36)

- Five business lines: our own cars, owners'' cars run fully by us, coverage for owners who manage their own cars, Turo management, and brokering partner fleets for a commission.
- Search traction: Google clicks and impressions of the last 28 days with their growth, the pages indexed and the weekly trend, from Search Console.
- The search footprint: pages in 18 languages across place, car, model, event, airport, comparison and renting vs owning families.
- The AI built into the work: automatic answers by text, email and chat, calls recorded and transcribed, and an intent score on every lead.',
  '<p class="gd-p">The investor deck is the CarmaCars investor presentation for 2026, in eleven slides: the cover, the model, the business lines, the competitors, what makes us different, search and AI, what runs today and what is being built, the demand, what one car earns, the ask and who we are.</p><section class="gd-task" id="the-investor-deck-open-the-deck" data-gd-task><h2 class="gd-h2">Open the deck</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On <b class="gd-ui">Home</b>, press <b class="gd-ui">Open the deck</b>, or press <b class="gd-ui">Investor deck</b> in the menu.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Move with <b class="gd-ui">Previous</b> and <b class="gd-ui">Next</b>, the arrow keys, or a swipe left or right on a phone. The list at the top jumps to any slide.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Download PDF</b> to save or print it: each slide prints on its own landscape page.</div></li></ol></div></section><section class="gd-task" id="the-investor-deck-the-ask" data-gd-task><h2 class="gd-h2">The ask</h2><ul class="gd-ul"><li>Option 1: a fixed 10 to 15% a year, simple interest, from $20,000. Nothing is earned in the first 6 months, then it is paid monthly.</li><li>Option 2: a 20 to 25% profit share from the cars the money puts on the road. It is not open yet: it needs its own agreement first.</li></ul><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>The investment is offered only to eligible investors under a prospectus exemption, and the final terms are set in the signed agreement with 18122211 Canada Inc. The per-car example is an illustration, not a forecast, and the figures are internal and unaudited.</div></aside></section><section class="gd-task" id="the-investor-deck-what-the-deck-now-shows-release-36" data-gd-task><h2 class="gd-h2">What the deck now shows (release 36)</h2><ul class="gd-ul"><li>Five business lines: our own cars, owners&#39; cars run fully by us, coverage for owners who manage their own cars, Turo management, and brokering partner fleets for a commission.</li><li>Search traction: Google clicks and impressions of the last 28 days with their growth, the pages indexed and the weekly trend, from Search Console.</li><li>The search footprint: pages in 18 languages across place, car, model, event, airport, comparison and renting vs owning families.</li><li>The AI built into the work: automatic answers by text, email and chat, calls recorded and transcribed, and an intent score on every lead.</li></ul></section>');
-- GUIDES 7594 END
