-- 6252 (REQ-833; Dec 6): the academy follows partner sign-ups from the website (REQ-825, 6190). One section, for the people who
-- handle them: Admin and Sales (in person and remote). Staff who had already passed every other section of their paths
-- are grandfathered (6230), so the new section never holds a portal closed for them. Re-run safe.
insert into academy_sections (slug, title, blurb, guide_refs) values ('r833-partner-signups', 'Partner sign-ups from the website',
  'A rental company applies on the website: read the application, reply, then approve or decline it.', array['va/partner-sign-ups-from-the-website', 'admin/partner-sign-ups-from-the-website']::text[])
on conflict (slug) do update set title = excluded.title, blurb = excluded.blurb, guide_refs = excluded.guide_refs, updated_at = now();
insert into academy_path_sections (path_code, section_id, sort) select 'sales_in_person', id, coalesce((select max(x.sort) from academy_path_sections x where x.path_code = 'sales_in_person'), 0) + 1 from academy_sections where slug = 'r833-partner-signups' and exists (select 1 from academy_paths where code = 'sales_in_person') on conflict (path_code, section_id) do nothing;
insert into academy_path_sections (path_code, section_id, sort) select 'sales_remote', id, coalesce((select max(x.sort) from academy_path_sections x where x.path_code = 'sales_remote'), 0) + 1 from academy_sections where slug = 'r833-partner-signups' and exists (select 1 from academy_paths where code = 'sales_remote') on conflict (path_code, section_id) do nothing;
insert into academy_path_sections (path_code, section_id, sort) select 'admin', id, coalesce((select max(x.sort) from academy_path_sections x where x.path_code = 'admin'), 0) + 1 from academy_sections where slug = 'r833-partner-signups' and exists (select 1 from academy_paths where code = 'admin') on conflict (path_code, section_id) do nothing;
insert into academy_lessons (section_id, sort, title, scenes) values
 ((select id from academy_sections where slug = 'r833-partner-signups'), 1, 'From the website to a partner',
  '[{"caption": "The task for Sales", "say": "A rental company that applies on the partner pages of the website puts the task New partner sign-up in the Sales queue. Take it, read the application and reply to the company.", "visual": {"kind": "steps", "heading": "Sales", "items": ["Take the task New partner sign-up", "Read the application", "Reply to the company", "Tell an Admin in a note on the task"]}}, {"caption": "The decision is an Admin''s", "say": "An Admin opens Partners and investors, Rental partners. The list Sign-ups from the website is at the top. Mark contacted, then Approve, Decline or Spam.", "visual": {"kind": "list", "heading": "Admin buttons", "items": ["Mark contacted", "Approve: partner made, welcome email sent", "Decline: polite no", "Spam: junk"]}}]'::jsonb)
on conflict (section_id, sort) do update set title = excluded.title, scenes = excluded.scenes, updated_at = now();
insert into academy_questions (section_id, sort, prompt, options, answer, explain) values
 ((select id from academy_sections where slug = 'r833-partner-signups'), 1, 'A rental company applies on the website. Which task does Sales get?',
  '["New partner sign-up", "New owner lead", "New booking request", "No task"]'::jsonb, 0, 'The task is New partner sign-up.'),
 ((select id from academy_sections where slug = 'r833-partner-signups'), 2, 'Who approves or declines the application?',
  '["The company itself", "An Admin, under Partners and investors, Rental partners", "Any Sales person", "Nobody: it is automatic"]'::jsonb, 1, 'Only an Admin decides.'),
 ((select id from academy_sections where slug = 'r833-partner-signups'), 3, 'What happens when an Admin presses Approve?',
  '["The company becomes a partner and gets the welcome email", "Nothing", "The company gets a bill", "The task stays open"]'::jsonb, 0, 'The partner appears under Rental partners and the Sales task closes.'),
 ((select id from academy_sections where slug = 'r833-partner-signups'), 4, 'May you send the company a staff phone number or email address?',
  '["Yes", "No: nobody sends one to a customer", "Only on Fridays", "Only if they ask twice"]'::jsonb, 1, 'Reply to them without giving staff contact details.')
on conflict (section_id, sort) do update set prompt = excluded.prompt, options = excluded.options, answer = excluded.answer, explain = excluded.explain, updated_at = now();

-- grandfather: everyone who passed every other section of their paths
insert into academy_grandfathered (user_id, section_id)
select u.user_id, ns.id
  from (select sp.user_id from staff_profiles sp) u
  join academy_sections ns on ns.slug = 'r833-partner-signups'
 where exists (select 1 from academy_path_sections p where p.section_id = ns.id and p.path_code = any (app.academy_paths_of(u.user_id)))
   and not exists (
     select 1 from academy_path_sections ps join academy_sections s on s.id = ps.section_id
      where ps.path_code = any (app.academy_paths_of(u.user_id))
        and s.id <> ns.id
        and not (ps.path_code in ('sales_in_person', 'sales_remote')
                 and exists (select 1 from staff_profiles sp where sp.user_id = u.user_id and sp.sales_opt_in_at is not null))
        and not app.academy_passed(u.user_id, ps.section_id))
on conflict do nothing;
insert into academy_lessons (section_id, sort, title, scenes) select s.id, coalesce((select max(l.sort) from academy_lessons l where l.section_id = s.id), 0) + 1, 'See it', '[{"caption":"See it: a partner sign-up","say":"A rental company applies on the website, Sales replies, and an Admin approves or declines it under Rental partners.","visual":{"kind":"flow","heading":"A partner sign-up","alt":"A partner sign-up: Application arrives, then Sales replies, then Admin approves or declines.","steps":[{"icon":"doc","label":"Application arrives"},{"icon":"phone","label":"Sales replies"},{"icon":"check","label":"Admin approves or declines"}]}}]'::jsonb
  from academy_sections s where s.slug = 'r833-partner-signups' and not exists (select 1 from academy_lessons l where l.section_id = s.id and l.title = 'See it');
