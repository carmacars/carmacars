-- REQ-1512: one search has one page. /car-rental/electric and /car-rental/rideshare are written pages for Toronto, and the place pages
-- of the same searches (electric-car-rental and uber-rental-car in Toronto) competed with them, because these terms did not name their
-- written page. They name it now; 7916's rule then moves the address, the links and the sitemaps by itself. A term whose
-- written page does not exist keeps its own page (app.place_term_landing looks). Hybrid cars are another search and keep their page.
set search_path = public, app, extensions, pg_catalog;

update place_terms t set landing_slug = w.landing
  from (values ('electric-car-rental', 'electric'), ('uber-rental-car', 'rideshare')) w(slug, landing)
 where t.vertical = 'rental' and t.slug = w.slug and t.landing_slug is null;
