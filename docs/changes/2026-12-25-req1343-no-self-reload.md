# REQ-1343, REQ-1318: the site works in older browsers and never reloads itself for a new version (Dec 25 2026)

- Chrome 110 to 112 and Samsung Internet 21 and 22: the home page, /cars and /book showed for a moment, then "Something went wrong on
  this page." These versions write an en-CA day as 12/25/2026, and the calendar needs 2026-12-25. Every day is now written with
  sv-SE (95 places, website and app), and the calendar counts a day it cannot read as not given.
- Chrome 99 to 103 and Samsung Internet 18 to 20: every page with the chat button broke the same way (`style.translate` is missing there).
- `Extra` (web/src/components/Extra.tsx) holds each extra of the page frame (chat button, motion, pull to refresh): one that
  fails goes away and is reported, and the page stays.
- iPhones before iOS 17 and Chrome before 113: the dates picked on the home page, the filters and the Book button of a car were dropped on
  the way to the next page (`URLSearchParams.size` is missing there). web/src/lib/old-browsers.ts gives it to every page.
- Chrome 87 to 98 and Safari 15 to 16.3: the pages showed but no button worked, because these browsers refuse a script file with
  newer syntax. The site is now built for them (`browserslist` in web/package.json) and two patterns lose their lookbehind.
- "List your car" on the home page: an empty red box stood where the line of cars should be in Chrome before 115. A picture is never
  hidden while it waits for a script (`fx-wipe`).
- The Cookies chip moves up off a button it would cover. On a very small phone or with large letters the car no longer stands behind the
  words and the date boxes stand one above the other; a tablet shows every column on /requirements; a 4K screen gets a larger page.

Cause of the reloads: a page of the build before a release reloaded itself at every return to the tab and every 3 minutes. While the site was
slow the server could send its last good copy, made by the build before, so the page came back old and reloaded again.

- `NewVersion` never reloads. The page stays as it is and the next link opens the new version. In the portals a bar offers Refresh.
- Something on an old page that the new release no longer has (a server action, a part of the page) shows "The site was just
  updated." with a Refresh button and keeps what was typed (`noticeIfStale`, was `reloadIfStale`).
- The home page cars: every 6 seconds both cars were half see-through and the lit garage door behind them flashed through as a
  bright square, in every browser. The arriving car covers the leaving one, which stays solid until then. The frame no longer zooms and dims
  while the page scrolls. The unused drive-off mode of `SlotCars` is removed.
- A car no longer stands behind the words on the fleet, delivery, home and list your car bands (REQ-1318), on a phone, a tablet
  or a computer.
- No new CI tests for flashing or reloads, as the owner asked: the code that could loop is gone. One unit test in an existing file
  refuses a day written with en-CA, because it stopped people from booking.

## Guides
No guide change: no button or path named in a guide changed.

The delivery drawing has a dark door and dim windows. No picture or tile starts invisible while you scroll (`fx-wipe` is gone, `sk-rise` and `vz-rise` only move). The deposit and delivery fee lists on /requirements and /delivery show one line for each amount and open the models on a tap (`components/CarsByAmount.tsx`). On /how-it-works, who does the step stands above its title. The line under a car's calendar follows dates chosen with the nearest free dates button (`Calendar.tsx`).

## For renters
- The Cookies button no longer sits on a title or a field name.
- Deposits and delivery fees are one short list: tap an amount to see its cars.
- The site opens in older Android browsers again.
- On an older iPhone, the dates you pick stay with you to the next page.
- When you take the nearest free dates, the calendar names those dates.
- The site no longer refreshes itself while you are looking at it.
- The cars on the home, fleet and delivery pages change without a flash and never cover the words.

## For staff
- After an update, your page stays put and a bar offers Refresh when you are ready.
