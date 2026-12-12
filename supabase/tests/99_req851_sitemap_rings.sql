-- 99: REQ-851 (migration 6580): the indexed share by page family, the place sitemap ring and the ring job.
select test.suite('99 req851 sitemap rings');

delete from app.gsc_coverage_log;
insert into app.gsc_coverage_log (inspected, by_state, by_kind) values
  (100, '{}', '{"place": {"indexed": 30, "crawled": 10, "discovered": 40, "unknown": 20, "other": 0}, "car": {"indexed": 5, "crawled": 0, "discovered": 0, "unknown": 0, "other": 0}}'),
  (100, '{}', '{"place": {"indexed": 30, "crawled": 10, "discovered": 40, "unknown": 20, "other": 0}}');
select test.eq('the family share adds the runs of the last days',
  (select format('%s/%s/%s', f -> 'place' ->> 'indexed', f -> 'place' ->> 'known', f -> 'place' ->> 'indexed_of_known') from (select app.gsc_family_shares(7) f) x), '60/160/0.3750');
select test.eq('a family with no unknown has its share of all too', (select app.gsc_family_shares(7) -> 'car' ->> 'indexed_of_all'), '1.0000');

-- the ring: the biggest places by population, countries and provinces always
update program_settings set sitemap_place_ring = 500;
select test.ok('a fresh ring is kept in its own table', (select count(*) from app.sitemap_ring_place) <= 500);
insert into places (kind, region_id, slug, name, country, population, is_active, lat, lng)
select 5, (select id from place_regions where code = 'CA-ON'), 'ring-t-' || g, 'Ring T ' || g, 'CA', 1000 + g, true, 43.65, -79.38 from generate_series(1, 600) g;
update program_settings set sitemap_place_ring = 100;
select test.eq('the ring has the setting''s count of places', (select count(*) from app.sitemap_ring_place), 100::bigint);
select test.ok('the biggest place is inside it and the smallest of the fixtures is not',
  exists (select 1 from app.sitemap_ring_place r join places p on p.id = r.place_id where p.slug = 'ring-t-600')
  and not exists (select 1 from app.sitemap_ring_place r join places p on p.id = r.place_id where p.slug = 'ring-t-1'));
select test.ok('the place sitemap lists the ring''s places and leaves the others out',
  exists (select 1 from jsonb_array_elements(public.place_sitemap('rental', 'car-rental', 1)) e where e ->> 'path' like '%/ring-t-600')
  and not exists (select 1 from jsonb_array_elements(public.place_sitemap('rental', 'car-rental', 1)) e where e ->> 'path' like '%/ring-t-1'));
update program_settings set sitemap_place_ring = 200;
select test.eq('the trigger refreshes the ring when the setting changes', (select count(*) from app.sitemap_ring_place), 200::bigint);

-- the ring job
select test.eq('under half indexed: the ring stays', (app.sitemap_ring_tick(now()) ->> 'changed'), 'false');
delete from app.gsc_coverage_log;
insert into app.gsc_coverage_log (inspected, by_state, by_kind) values (150, '{}', '{"place": {"indexed": 90, "crawled": 10, "discovered": 40, "unknown": 10, "other": 0}}');
update program_settings set sitemap_place_ring = 200, sitemap_place_ring_step = 100, sitemap_place_ring_max = 250;
select test.eq('half indexed or more with 100 known: the ring grows by the step', (app.sitemap_ring_tick(now()) ->> 'to'), '250');
select test.eq('the ring is at 250 in the settings', (select sitemap_place_ring from app.settings()), 250);
update program_settings set sitemap_place_ring = 200;
select test.eq('it grows once a week', (app.sitemap_ring_tick(now() + interval '1 hour') ->> 'why'), 'grown in the last 7 days');
select test.eq('a week later it can grow again, never past the maximum', (app.sitemap_ring_tick(now() + interval '8 days') ->> 'to'), '250');
select test.eq('at the maximum it stops', (app.sitemap_ring_tick(now() + interval '20 days') ->> 'why'), 'at the maximum');
select test.eq('every growth is in the audit log', (select count(*) from audit_log where action = 'sitemap_ring_grown'), 2::bigint);
