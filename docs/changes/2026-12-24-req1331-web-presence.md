# REQ-1331, REQ-1332, REQ-1333, REQ-1334: listings, posts, image search and the backlink report

**Listings (7545).** Marketing > Web presence holds every site that should carry our details: the 20 platforms of the owner's sheet, ChatGPT's business profile and the earlier list. The words to paste come from Site settings, so each site gets the same ones. The six-row table in Settings > Search is gone; it links here. Each live listing is checked once a week: the gsc workflow reads the pages a server can read, the Growth agent opens the rest. Only a person or the agent can clear a "details differ". A wrong or missing one becomes an Admin To do and closes when a later check finds it right.

**Posts (7546).** 20 searches renters type, each with a LinkedIn article under 330 words, a Gamma deck and one Reddit answer that says it is from CarmaCars. Nothing is posted by the site.

**Monthly report (7545).** On the 1st: links made and lost, listings live, the websites that sent visitors (from visitor_sessions, without search engines, AI engines, sign-in and payment pages) and Google Images.

**Image search (7544).** The small WebP copies of the photos were under /api/, which robots.txt closes, so Google Images could read only the full JPEG (up to 560 KB) and a partner's photo had a hash for a name. Every stored photo now has one public address, `/photos/<width>/<photo>/<what it shows>.webp`, under 200 KB, the same in the page, the structured data and the car sitemap. The older /api/photo-fit addresses still answer. A nightly check on the live site (audits.yml, web/tests/lint/image-seo.mjs) fails on a picture without alt text, over 200 KB, not WebP, or without a real name. Google's image results are stored by day. Dec 25: a photo with stored copies but no width on file also uses that address.

## Guides
`admin/search-car-pages-landing-pages-and-guides`: "Search engines and business listings" now points to Marketing > Web presence, with a new part on the page.

## For admins
- Marketing > Web presence now has every business listing, the text to paste, 20 ready posts and a monthly backlink report.
- A business listing that is wrong or gone becomes a To do by itself.

## For staff
- Sales: Web presence has tabs now. The partners to ask for a link are under Links.
