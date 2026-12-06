-- 99: REQ-794 (migration 6070): the academy follows release train 3. Each new section is on its paths, has a quiz of 4 or more
-- questions, a See it lesson and names its guide chapter.
select test.suite('99 req794 academy train3');

select test.eq('two new sections', (select count(*)::int from academy_sections where slug like 'r794-%'), 2);
select test.eq('each has a quiz of four or more questions and a See it lesson', (select count(*)::int from academy_sections s where s.slug like 'r794-%'
    and (select count(*) from academy_questions q where q.section_id = s.id) >= 4
    and exists (select 1 from academy_lessons l where l.section_id = s.id and l.title = 'See it')), 2);
select test.eq('each names a guide chapter', (select count(*)::int from academy_sections where slug like 'r794-%' and cardinality(guide_refs) > 0), 2);
select test.eq('the right answer stays in range', (select count(*)::int from academy_questions q join academy_sections s on s.id = q.section_id
    where s.slug like 'r794-%' and (q.answer < 0 or q.answer >= jsonb_array_length(q.options))), 0);
select test.eq('meetings is on every staff path, practice on the practice paths',
  (select string_agg(s.slug || ':' || n, ' ' order by s.slug) from (select s.slug, count(*) n from academy_path_sections p join academy_sections s on s.id = p.section_id where s.slug like 'r794-%' group by 1) s), 'r794-meetings:9 r794-practice:7');
select test.eq('sorts are unique on every path', (select count(*)::int from (select path_code, sort from academy_path_sections group by 1, 2 having count(*) > 1) d), 0);
