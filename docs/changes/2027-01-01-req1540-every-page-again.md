# REQ-1540: every page is offered to search engines again

- 7965 sets `program_settings.search_scope` back to `full`. The trigger of 7936 switches every page tree and every place on with it, and the sitemap lists are made again in the same step.
- It takes back 7938 (REQ-1522), which was live for some hours on Jan 1. The February To do is only made while the scope is `strong`, so it is never made.
- Copies kept near visitors can show the old noindex for about a day.
- 7966 counts the addresses checked in Google by kind of page (`app.page_type`, `app.gsc_page_types`): indexed, read but not kept, not read yet, not known. Each Monday's count is kept in `seo_weeks.pages`.
- /sitemap.xml names the strong files only (the site's own, the place pages, the makes, models and years). The renting and owning files and the cars by place are in /sitemap-index-2.xml and on, which robots.txt and the search workflow name.
- BraveSearchBot, the new name of Brave's crawler, is treated as a search engine.
- No page lists its synonyms any more ("Also searched as").

## Guides
- `admin/search-car-pages-landing-pages-and-guides`

## For Admin
- Every page is offered to search engines again. The limit to the strong pages of this morning is off.
- Settings > Search shows what Google has and has not by kind of page, with its reason, and how it was last Monday.
