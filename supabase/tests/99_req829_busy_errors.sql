-- 99_req829_busy_errors: the promo job and the "busy" errors of Dec 6 (6210).
select test.suite('99 REQ-829 busy errors and the promo post');

-- ================================================================ 1. a promo's post sits beside the daily seasonal post
delete from social_drafts where slot_date = app.local_date(now());
insert into social_drafts (slot_date, kind, caption, status, source) values (app.local_date(now()), 'seasonal', 'The daily post', 'draft', 'auto');
insert into promo_calendar (slug, name, kind, starts_on, ends_on, discount_bps, reward_cents)
values ('test-829-sale', 'Test 829 sale', 'sale', app.local_date(now()), app.local_date(now()) + 3, 1000, 0);
select test.eq('1 a promo goes live although the daily seasonal post already holds the day',
  (select app.promo_go(p, now()) is not null from promo_calendar p where p.slug = 'test-829-sale'), true);
select test.eq('1 its post is a custom draft by staff, beside the daily post',
  (select count(*)::int from social_drafts where slot_date = app.local_date(now()) and kind = 'custom' and source = 'staff' and caption like 'Test 829 sale at CarmaCars%'), 1);
select test.eq('1 the daily post is untouched', (select count(*)::int from social_drafts where slot_date = app.local_date(now()) and kind = 'seasonal' and source = 'auto'), 1);

-- a promo whose email day passed weeks ago is not sent late
insert into promo_calendar (slug, name, kind, starts_on, ends_on, discount_bps, reward_cents)
values ('test-829-late', 'Test 829 late', 'sale', app.local_date(now()) - 30, app.local_date(now()) + 30, 1000, 0);
select test.eq('1 a live promo whose email day was 30 days ago does not go',
  (select app.promo_go(p, now()) is null from promo_calendar p where p.slug = 'test-829-late'), true);

-- ================================================================ 2. the known fixes
select test.eq('2 the database-busy fix matches the friendly busy text of a page',
  (select 'The system was busy and nothing was changed. Try again in a moment. If it happens again, tell the office: reference E-PROEYL.' ~* match_pattern
     from heal_playbooks where key = 'site-error.db-busy'), true);
select test.eq('2 it matches a pool timeout and a gave-up call too',
  (select 'Timed out acquiring connection from connection pool.' ~* match_pattern and 'Database call fleet gave up: the database is busy' ~* match_pattern
     from heal_playbooks where key = 'site-error.db-busy'), true);
select test.eq('2 it does not match an ordinary error',
  (select 'Cannot read properties of undefined (reading ''kind'')' ~* match_pattern from heal_playbooks where key = 'site-error.db-busy'), false);
select test.eq('2 both fixes use a whitelisted action',
  (select count(*)::int from heal_playbooks p join heal_actions a on a.key = p.action
    where p.key in ('site-error.db-busy', 'server.db-pool') and a.key = 'reset_db_connections' and p.builtin and p.enabled), 2);
select test.eq('2 the pool alerts of the heal agent match the server fix',
  (select 'db_pool_busy' ~ match_key and 'db_pool_timeouts' ~ match_key and 'db_connections' !~ match_key from heal_playbooks where key = 'server.db-pool'), true);

-- ================================================================ 3. the nearest-cities box of the rent-vs-own page (6211)
-- every point within the delivery reach of the origin, in 360 directions and at 4 distances, lies inside the box the page reads
select test.eq('3 the box around the origin holds every point within the delivery reach',
  (select count(*)::int from app.place_box() b, app.place_origin() o,
          lateral (select ((o ->> 'lat')::numeric + d * cos(radians(a)) / 111.2)::numeric as lat,
                          ((o ->> 'lng')::numeric + d * sin(radians(a)) / (111.2 * cos(radians((o ->> 'lat')::numeric))))::numeric as lng
                     from generate_series(0, 359) a, unnest(array[1, 0.5, 0.25, 0.05]) f, lateral (select f * (app.settings()).place_delivery_reach_km as d) q) pt
    where app.distance_km((o ->> 'lat')::numeric, (o ->> 'lng')::numeric, pt.lat, pt.lng) <= (app.settings()).place_delivery_reach_km
      and not (pt.lat between b.lat0 and b.lat1 and pt.lng between b.lng0 and b.lng1)),
  0);
select test.eq('3 the page reads cities through the index box',
  position('place_box' in pg_get_functiondef('public.rent_vs_own_page_pre2402'::regproc)) > 0, true);
