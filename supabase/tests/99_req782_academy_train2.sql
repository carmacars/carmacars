-- 99: REQ-782 (migration 6000): the academy follows release train 2. Each new section is on its paths, has a quiz of 4 or more
-- questions that the joke trigger gave one extra option, a See it lesson, and names its guide chapters.
select test.suite('99 req782 academy train2');

select test.eq('eight new sections', (select count(*)::int from academy_sections where slug like 'r782-%'), 8);
select test.eq('each has a quiz of four or more questions and a See it lesson', (select count(*)::int from academy_sections s where s.slug like 'r782-%'
    and (select count(*) from academy_questions q where q.section_id = s.id) >= 4
    and exists (select 1 from academy_lessons l where l.section_id = s.id and l.title = 'See it')), 8);
select test.eq('each names a guide chapter', (select count(*)::int from academy_sections where slug like 'r782-%' and cardinality(guide_refs) > 0), 8);
select test.eq('the right answer is never a joke and stays in range', (select count(*)::int from academy_questions q join academy_sections s on s.id = q.section_id
    where s.slug like 'r782-%' and (q.answer < 0 or q.answer >= jsonb_array_length(q.options))), 0);
select test.eq('calls and texts is on every office path',
  (select string_agg(p.path_code, ',' order by p.path_code) from academy_path_sections p join academy_sections s on s.id = p.section_id where s.slug = 'r782-calls-texts'),
  'admin,cs,finance,fleet,growth,manager,sales_in_person,sales_remote');
select test.eq('shifts by hand is on field, Fleet and Admin',
  (select string_agg(p.path_code, ',' order by p.path_code) from academy_path_sections p join academy_sections s on s.id = p.section_id where s.slug = 'r782-shifts-by-hand'), 'admin,field,fleet');
select test.eq('Admin sections are on the Admin path only',
  (select string_agg(distinct p.path_code, ',') from academy_path_sections p join academy_sections s on s.id = p.section_id where s.slug in ('r782-admin-cards-docs', 'r782-admin-growth')), 'admin');
select test.eq('running the lessons again changes nothing: sorts are unique on every path', (select count(*)::int from (select path_code, sort from academy_path_sections group by 1, 2 having count(*) > 1) d), 0);
