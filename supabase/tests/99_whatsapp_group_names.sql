-- 99: WhatsApp group names (migration 5240, REQ-142): the WhatsApp groups are named "Team group" and "Sales group", never by their
-- old names. Fixtures start with "wanames"; example.test.
select test.suite('99 whatsapp group names');

select test.mk_user('wanames_sales', 'va', 'sales');
select test.mk_user('wanames_cs', 'va', 'cs');
update program_settings set whatsapp_sales_group_url = 'https://chat.whatsapp.com/WaNamesSales01', whatsapp_team_group_url = 'https://chat.whatsapp.com/WaNamesTeam01'
 where id = (app.settings()).id;

select test.eq('the onboarding groups of a Sales person are named Sales group and Team group',
  (select jsonb_agg(x ->> 'name' order by x ->> 'key') from jsonb_array_elements(app.staff_group_list(test.id('wanames_sales'))) x), '["Sales group", "Team group"]'::jsonb);
select test.eq('a customer service person has the Team group only',
  (select jsonb_agg(x ->> 'name') from jsonb_array_elements(app.staff_group_list(test.id('wanames_cs'))) x), '["Team group"]'::jsonb);
select test.eq('the home page card groups carry the new names',
  (select jsonb_agg(x ->> 'name' order by x ->> 'key') from jsonb_array_elements(app.staff_groups(test.id('wanames_sales'))) x), '["Sales group", "Team group"]'::jsonb);
select test.ok('no function builds the old names', not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('app', 'public') and p.prokind = 'f' and (p.prosrc like '%CARMA Closers%' or p.prosrc like '%CarmaCars Team%')));
select test.ok('no academy lesson or question names a group by its old name',
  not exists (select 1 from academy_lessons where scenes::text ~ '(CARMA Closers|CarmaCars Team)')
  and not exists (select 1 from academy_questions where prompt || explain || options::text ~ '(CARMA Closers|CarmaCars Team)'));
select test.ok('no guide names a group by its old name',
  not exists (select 1 from guide_sections where coalesce(body_md, '') || coalesce(published_md, '') || coalesce(published_html, '') ~ '(CARMA Closers|CarmaCars Team)'));
select test.ok('the team group email subject has no doubled word group',
  not exists (select 1 from notification_catalogue where code = 'staff_team_group' and subject like '%WhatsApp group%'));
