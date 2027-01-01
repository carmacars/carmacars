-- REQ-1540: the owner took back the strong pages of REQ-1522 (7938). Every page is offered to every search engine again (REQ-1422): the
-- switch of 7936 sets the page trees and the places with it, and the To do of February asks nothing while the scope is Full.
set search_path = public, app, extensions, pg_catalog;

-- this row and any row dated later
update program_settings set search_scope = 'full' where effective_from >= (app.settings()).effective_from;
select set_config('app.settings_gen', gen_random_uuid()::text, true);
insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
values (null, 'search_every_page', 'program_settings', 'req1540', jsonb_build_object('search_scope', 'full', 'places', (select count(*) from app.sitemap_ring_place)));
select app.vehicle_sitemap_shape_refresh();
select app.sitemap_priority_refresh();
