# REQ-1152: Google indexes the strong pages only (migrations 7200, 7201; ships REQ-1045 6580/6581)

Why: Search Console (Dec 14) shows 85.1K pages indexed and 6.07M not indexed. On Nov 14 to 16, during Google's November core update, 2.7M indexed pages moved to "Crawled - currently not indexed" in one day. On Dec 8, Google's December spam update took indexed pages from 99K to 85K and impressions from about 700 to about 100 a day. Clicks held at 25 to 35 a day. There is no manual action and Googlebot has met 0 server errors since Dec 12: Google judged the long tail of template pages as scaled, low-value content.

- **Vehicle tiers out of search (7200).** The search term tree (/t/), the for-sale tree (/buy/), the detailing and body shop car trees and the colour pages are noindex, name their base page as canonical and leave the sitemaps. The pages stay live and linked, with all their data. Admin > Settings > Vehicle pages switches a tier back.
- **Place ring (6580, REQ-1045).** The place sitemaps list the biggest places first (500 a term); a daily job grows the ring once half the place family is indexed. Towns and neighbourhoods outside the ring are noindex until the ring reaches them (6581).
- **Guide (7201).** The Admin search chapter says which tiers are out and why.

After the deploy: Search Console > Pages > "Crawled - currently not indexed" > Validate fix; gsc workflow with submit=true.

## Guides
- `admin/search-car-pages-landing-pages-and-guides` (published by 7201)

## For Admin
- Search: the term, for-sale, detailing, body shop and colour car pages are out of Google so the strong pages get indexed; switch a tier back in Settings > Vehicle pages
- Search: place pages of smaller towns join Google by themselves as the place ring grows
