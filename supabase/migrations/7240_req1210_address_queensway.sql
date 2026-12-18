-- 7240 (REQ-1210): the company's location moves from 1940 Eglinton Ave E to 1571 The Queensway, Unit D, Toronto
-- (the owner, Dec 18 2026). Site address (footer, contact, structured data, map pin), the place delivery is measured
-- from, the mailing address (email footers, agreements) and the guide and academy wording.
-- The postal code and coordinates come from public listings for 1571 The Queensway; confirm the postal code of unit D.
-- SCHEMA_MARKER 7240.

update site_settings set
  mailing_address = '1571 The Queensway, Unit D, Toronto, ON M8Z 1T8',
  street_address = '1571 The Queensway, Unit D, Toronto, ON M8Z 1T8',
  business_street = '1571 The Queensway, Unit D',
  business_postal_code = 'M8Z 1T8',
  business_city = 'Toronto',
  business_latitude = 43.617646,
  business_longitude = -79.540015,
  updated_at = now()
 where singleton;

update program_settings set company_address = '1571 The Queensway, Unit D, Toronto, ON M8Z 1T8',
  delivery_origin_address = '1571 The Queensway, Unit D, Toronto, ON M8Z 1T8',
  company_latitude = 43.617646, company_longitude = -79.540015
 where id = (app.settings()).id;

update guide_sections set
  body_md = replace(replace(body_md, '1940 Eglinton Ave E, Scarborough', '1571 The Queensway, Unit D, Toronto'), '1940 Eglinton Ave E', '1571 The Queensway, Unit D'),
  published_md = replace(replace(published_md, '1940 Eglinton Ave E, Scarborough', '1571 The Queensway, Unit D, Toronto'), '1940 Eglinton Ave E', '1571 The Queensway, Unit D'),
  published_html = replace(replace(published_html, '1940 Eglinton Ave E, Scarborough', '1571 The Queensway, Unit D, Toronto'), '1940 Eglinton Ave E', '1571 The Queensway, Unit D')
 where coalesce(body_md, '') || coalesce(published_md, '') || coalesce(published_html, '') like '%1940 Eglinton Ave E%';

update academy_questions set
  prompt = replace(prompt, '1940 Eglinton Ave E', '1571 The Queensway, Unit D'),
  explain = replace(explain, '1940 Eglinton Ave E', '1571 The Queensway, Unit D'),
  options = replace(options::text, '1940 Eglinton Ave E', '1571 The Queensway, Unit D')::jsonb
 where prompt || explain || options::text like '%1940 Eglinton Ave E%';

update academy_lessons set scenes = replace(scenes::text, '1940 Eglinton Ave E', '1571 The Queensway, Unit D')::jsonb
 where scenes::text like '%1940 Eglinton Ave E%';
