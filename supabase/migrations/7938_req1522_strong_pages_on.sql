-- REQ-1522: turns on the strong pages of 7936. Its own file: 7936 locks program_settings, and working out the lists takes longer than a
-- page may wait.
set search_path = public, app, extensions, pg_catalog;

-- this row and any row dated later
update program_settings set search_scope = 'strong' where effective_from >= (app.settings()).effective_from;
select set_config('app.settings_gen', gen_random_uuid()::text, true);
insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
values (null, 'search_strong_pages', 'program_settings', 'req1522', jsonb_build_object('search_scope', 'strong', 'places', (select count(*) from app.sitemap_ring_place)));
select app.vehicle_sitemap_shape_refresh();
select app.sitemap_priority_refresh();
