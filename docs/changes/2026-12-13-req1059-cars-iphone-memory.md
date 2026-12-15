# Car list no longer crashes iPhones, pull to refresh on every phone page (REQ-1059)

The owner (Dec 13): "it keeps refreshing and showing a white error page that says problem repeatedly occurred. And the refresh animation isn't showing up for them" (on All cars, after a refresh, a filter or a sort).

- Cause: Safari reloads a tab that runs out of memory ("A problem repeatedly occurred"). Partner photos had no smaller
  copies (4284 x 5712, about 98 MB each once drawn), and every card scrolled past also made 3 drive-off copies of its
  cover. Measured live as an iPhone: 2.5 GB of drawn photos after one scroll of /cars.
- A photo with no smaller copy is now drawn from a server copy at card width (/api/photo-fit, 480/800/1200 px, kept a year).
- Drive-off layers are made only when a card is touched.
- deploy-vps checks the live /cars as an iPhone after every deploy and fails when a card photo is above 2.5 MP, drive-off
  layers exist before a touch, or photos add up past 900 MB (web/scripts/phone-memory.mjs).
- Pull to refresh works on every phone page with the car animation, not only pages with a car list; it loads only the
  car cutouts it shows.

## Guides
No guide change: no guide names pull to refresh or card photo sizes, and no button or path changed.

## For renters
- The car list opens and scrolls on an iPhone without reloading or showing an error page.
- Pull down on any page on a phone to refresh it, with the car animation.
