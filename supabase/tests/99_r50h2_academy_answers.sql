-- 99: r50 hotfix 2 (5261 REQ-155, 5262 REQ-049): Admin's view of one staff member's academy: per section lessons
-- watched of all and skipped, the tries, and each wrong question with the answer given and the right one, kept as shown
-- that day. No academy review queue. Fixtures "aa55"; addresses are example.test.
select test.suite('99 r50h2 academy answers and skipped lessons (5261, 5262)');
select test.mk_user('aa55_admin', 'admin');
select test.mk_user('aa55_cs', 'va', 'cs');
create temp table aa55_s as
  select s.id, s.slug, (select count(*)::int from academy_lessons l where l.section_id = s.id) lessons
    from academy_path_sections ps join academy_sections s on s.id = ps.section_id
   where ps.path_code = 'cs' and exists (select 1 from academy_questions q where q.section_id = s.id) and exists (select 1 from academy_lessons l where l.section_id = s.id)
   order by ps.sort limit 1;
-- one lesson watched, then a quiz with every answer wrong except the first
insert into academy_lesson_views (user_id, lesson_id) select test.id('aa55_cs'), (select l.id from academy_lessons l where l.section_id = (select id from aa55_s) order by l.sort limit 1);
create temp table aa55_q as select q.id, q.sort, q.prompt, q.options, q.answer, row_number() over (order by q.sort) n from academy_questions q where q.section_id = (select id from aa55_s);
insert into academy_attempts (user_id, section_id, correct, total, score_bps, passed, answers)
select test.id('aa55_cs'), (select id from aa55_s), 1, (select count(*)::int from aa55_q), 1000, false,
       (select jsonb_object_agg(id::text, case when n = 1 then answer else (answer + 1) % jsonb_array_length(options) end) from aa55_q);
-- the question is edited afterwards: the attempt keeps the words of that day
create temp table aa55_q2 as select * from aa55_q where n = 2;
update academy_questions set prompt = 'Changed later' where id = (select id from aa55_q2);

create temp table aa55_d as select app.door(test.id('aa55_admin'), 'aal2', 'admin_read', 'academy_detail', jsonb_build_object('user_id', test.id('aa55_cs'))) d;
create temp table aa55_x as select x from aa55_d, jsonb_array_elements(d -> 'paths') p, jsonb_array_elements(p -> 'sections') x where x ->> 'id' = (select id::text from aa55_s) limit 1;
select test.eq('lessons x of y, z skipped (the quiz was taken)', (select (x ->> 'viewed') || ' of ' || (x ->> 'lessons') || ', ' || (x ->> 'skipped') || ' skipped' from aa55_x),
  (select '1 of ' || lessons || ', ' || (lessons - 1) || ' skipped' from aa55_s));
select test.eq('the try is counted, not passed', (select (x ->> 'tries') || ' ' || (x ->> 'passed') from aa55_x), '1 false');
select test.eq('each wrong question is listed (all but the first)', (select jsonb_array_length(x #> '{attempts,0,wrong}') from aa55_x), (select count(*)::int - 1 from aa55_q));
select test.eq('with the answer given and the right one, as shown that day', (select w ->> 'prompt' || ' | ' || (w ->> 'given') || ' | ' || (w ->> 'right') from aa55_x, jsonb_array_elements(x #> '{attempts,0,wrong}') w where w ->> 'q' = (select id::text from aa55_q2)),
  (select prompt || ' | ' || (options ->> ((answer + 1) % jsonb_array_length(options))) || ' | ' || (options ->> answer) from aa55_q2));
select test.ok('a section not reached yet has nothing skipped', (select bool_and((x ->> 'skipped')::int = 0) from aa55_d, jsonb_array_elements(d -> 'paths') p, jsonb_array_elements(p -> 'sections') x where (x ->> 'tries')::int = 0 and not (x ->> 'passed')::boolean));
select test.throws('staff cannot read it', $$select app.door(test.id('aa55_cs'), 'aal2', 'admin_read', 'academy_detail', jsonb_build_object('user_id', test.id('aa55_cs')))$$);
-- REQ-049: no review queue
select test.eq('no academy section waits for review', (select count(*)::int from academy_sections where review_due_at is not null), 0);
