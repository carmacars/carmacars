# REQ-1343, REQ-1318: the site never reloads itself for a new version (Dec 25 2026)

Cause: a page of the build before a release reloaded itself at every return to the tab and every 3 minutes. While the site was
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

## For renters
- The site opens in older Android browsers again.
- On an older iPhone, the dates you pick stay with you to the next page.
- The site no longer refreshes itself while you are looking at it.
- The cars on the home, fleet and delivery pages change without a flash and never cover the words.

## For staff
- After an update, your page stays put and a bar offers Refresh when you are ready.
