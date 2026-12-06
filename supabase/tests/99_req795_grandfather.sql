-- 99: REQ-795 hotfix (6230): a section added to a path never holds a person who had finished the rest of it.
select test.suite('99 req795 grandfather');
select test.eq('a pair with no row is not passed', (select app.academy_passed(gen_random_uuid(), (select id from academy_sections where slug = 'r795-meetings'))), false);
do $$ declare u uuid := (select id from users limit 1); s uuid := (select id from academy_sections where slug = 'r795-meetings'); begin
  delete from academy_grandfathered where user_id = u and section_id = s;
  perform set_config('test.u', u::text, true);
  insert into academy_grandfathered (user_id, section_id) values (u, s);
end $$;
select test.eq('a grandfathered pair is passed', app.academy_passed(current_setting('test.u')::uuid, (select id from academy_sections where slug = 'r795-meetings')), true);
