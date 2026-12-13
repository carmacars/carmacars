-- REQ-1071: the lesson "Passing a quiz" still said 30 minutes and 3 tries a day; the quiz rules since 5203 are: fix the wrong
-- answers at once, wait 1 minute after a failed fix, 10 tries a day. Staff and the role agents read this lesson before the quiz.
update academy_lessons set scenes = replace(replace(replace(replace(scenes::text,
  'After a failed try you wait 30 minutes, and you have 3 tries a day.', 'After a failed try you fix the wrong answers at once, and wait 1 minute after a failed fix. You have 10 tries a day.'),
  '30 minutes after a failed try', 'Fix the wrong ones at once, 1 minute after a failed fix'),
  '3 tries a day', '10 tries a day'), '"Too fast is flagged"', '"Too fast is flagged"')::jsonb
where section_id = (select id from academy_sections where slug = 'new-r35-team-rules') and title = 'Passing a quiz';
