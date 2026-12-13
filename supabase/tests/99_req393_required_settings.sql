-- REQ-393 (5832): the required settings are read, and an empty one is listed on the setup checklist.
select test.suite('99 req393 required settings');

select test.ok('every required key is a real Program setting column (a typo would read as empty for ever)',
  not exists (select 1 from app.required_settings() r
               where not exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'program_settings' and c.column_name = r.setting_key)));
select test.ok('the list is not empty', (select count(*) from app.required_settings()) >= 10);
select test.eq('the e-Transfer address row says filled in exactly when the setting in force has it', (select is_set from app.required_settings() where setting_key = 'e_transfer_email'), nullif(btrim((app.settings()).e_transfer_email), '') is not null);
select test.eq('an empty required setting is listed on the checklist, with a link and its name',
  (select count(*) from jsonb_array_elements(app.site_setup_problems()) p
    where p ->> 'field' = 'privacy_officer_name' and p ->> 'href' = '/admin/settings/program' and p ->> 'message' like 'The privacy officer%'),
  case when (select is_set from app.required_settings() where setting_key = 'privacy_officer_name') then 0 else 1 end::bigint);
update program_settings set privacy_officer_name = 'Test Officer' where id = (app.settings()).id;
select test.eq('a filled setting leaves the checklist', (select count(*) from jsonb_array_elements(app.site_setup_problems()) p where p ->> 'field' = 'privacy_officer_name'), 0::bigint);
update program_settings set privacy_officer_name = '   ' where id = (app.settings()).id;
select test.eq('spaces only count as empty', (select is_set from app.required_settings() where setting_key = 'privacy_officer_name'), false);
select test.eq('the earlier checklist items are kept: the old list is a part of the new one',
  (select count(*) from jsonb_array_elements(app.site_setup_problems_pre5832()) o where not exists (select 1 from jsonb_array_elements(app.site_setup_problems()) n where n = o)), 0::bigint);
select test.ok('fee defaults offer all 11 vehicle classes: every class is active in the table the picker reads',
  (select count(*) from vehicle_classes where is_active and code in (select e::text from unnest(enum_range(null::vehicle_class)) e)) = 11
  and (select count(*) from unnest(enum_range(null::vehicle_class))) = 11);
select test.ok('the list is for the server only',
  not has_function_privilege('anon', 'app.required_settings()', 'execute') and not has_function_privilege('authenticated', 'app.required_settings()', 'execute')
  and has_function_privilege('service_role', 'app.required_settings()', 'execute'));

-- REQ-102 (7160): the discount game's re-show after a close is the owner's 2nd page view or 60 seconds, in the table's
-- defaults and in the settings the browser reads.
select test.eq('REQ-102: the game re-shows on the 2nd page or after 60 s',
  (select string_agg(column_name || '=' || column_default, ' ' order by column_name) from information_schema.columns
    where table_schema = 'public' and table_name = 'program_settings' and column_name in ('game_reshow_car_pages', 'game_reshow_seconds'))
  || ' ' || (app.game_cfg() ->> 'reshow_pages') || '/' || (app.game_cfg() ->> 'reshow_seconds'),
  'game_reshow_car_pages=2 game_reshow_seconds=60 2/60');
