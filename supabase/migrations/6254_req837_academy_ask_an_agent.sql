-- 6254 (REQ-837; Dec 7): the academy follows the role agents (6150): how staff send a job to an agent, and what an agent never does.
-- Staff who had already passed every other section of their paths are grandfathered (6230). Re-run safe.
insert into academy_sections (slug, title, blurb, guide_refs) values ('r837-ask-an-agent', 'Ask an agent',
  'Send a job to a role agent and read its answer.', array['va/ask-an-agent', 'admin/role-agents']::text[])
on conflict (slug) do update set title = excluded.title, blurb = excluded.blurb, guide_refs = excluded.guide_refs, updated_at = now();
insert into academy_path_sections (path_code, section_id, sort) select 'cs', id, coalesce((select max(x.sort) from academy_path_sections x where x.path_code = 'cs'), 0) + 1 from academy_sections where slug = 'r837-ask-an-agent' and exists (select 1 from academy_paths where code = 'cs') on conflict (path_code, section_id) do nothing;
insert into academy_path_sections (path_code, section_id, sort) select 'sales_remote', id, coalesce((select max(x.sort) from academy_path_sections x where x.path_code = 'sales_remote'), 0) + 1 from academy_sections where slug = 'r837-ask-an-agent' and exists (select 1 from academy_paths where code = 'sales_remote') on conflict (path_code, section_id) do nothing;
insert into academy_path_sections (path_code, section_id, sort) select 'fleet', id, coalesce((select max(x.sort) from academy_path_sections x where x.path_code = 'fleet'), 0) + 1 from academy_sections where slug = 'r837-ask-an-agent' and exists (select 1 from academy_paths where code = 'fleet') on conflict (path_code, section_id) do nothing;
insert into academy_path_sections (path_code, section_id, sort) select 'finance', id, coalesce((select max(x.sort) from academy_path_sections x where x.path_code = 'finance'), 0) + 1 from academy_sections where slug = 'r837-ask-an-agent' and exists (select 1 from academy_paths where code = 'finance') on conflict (path_code, section_id) do nothing;
insert into academy_path_sections (path_code, section_id, sort) select 'growth', id, coalesce((select max(x.sort) from academy_path_sections x where x.path_code = 'growth'), 0) + 1 from academy_sections where slug = 'r837-ask-an-agent' and exists (select 1 from academy_paths where code = 'growth') on conflict (path_code, section_id) do nothing;
insert into academy_path_sections (path_code, section_id, sort) select 'admin', id, coalesce((select max(x.sort) from academy_path_sections x where x.path_code = 'admin'), 0) + 1 from academy_sections where slug = 'r837-ask-an-agent' and exists (select 1 from academy_paths where code = 'admin') on conflict (path_code, section_id) do nothing;
insert into academy_lessons (section_id, sort, title, scenes) values
 ((select id from academy_sections where slug = 'r837-ask-an-agent'), 1, 'Asking an agent',
  '[{"caption": "Send a job", "say": "Open Ask an agent in the To do group of the menu, choose the agent, say what it should do with the booking number or name and what you tried, and press Send to the agent. Watch Your requests.", "visual": {"kind": "steps", "heading": "Ask an agent", "items": ["To do, Ask an agent", "Choose the agent", "Write the job with details", "Send to the agent"]}}, {"caption": "What an agent never does", "say": "An agent never moves money, changes settings or staff, or accepts an offer. It hands those back to a person. When it answers you get the notice An agent answered.", "visual": {"kind": "rule", "heading": "Limits", "text": "No money, settings, staff or accepting an offer."}}]'::jsonb)
on conflict (section_id, sort) do update set title = excluded.title, scenes = excluded.scenes, updated_at = now();
insert into academy_questions (section_id, sort, prompt, options, answer, explain) values
 ((select id from academy_sections where slug = 'r837-ask-an-agent'), 1, 'Where do you send a job to an agent?', '["To do, Ask an agent", "Hiring", "Tolls", "Insurers"]'::jsonb, 0, 'Open Ask an agent in the To do group of the menu.'),
 ((select id from academy_sections where slug = 'r837-ask-an-agent'), 2, 'May an agent refund a renter?', '["Yes", "No: money stays with people", "Only small amounts", "Only at night"]'::jsonb, 1, 'Money, settings, staff and accepting an offer are in no agent''s role.'),
 ((select id from academy_sections where slug = 'r837-ask-an-agent'), 3, 'What do you put in the job?', '["Nothing", "The booking number or name and what you already tried", "Your password", "A joke"]'::jsonb, 1, 'Details help the agent work without asking.'),
 ((select id from academy_sections where slug = 'r837-ask-an-agent'), 4, 'An agent''s request says Needs a person. What now?', '["Ignore it", "A person must take it over", "Delete it", "Wait a year"]'::jsonb, 1, 'The agent hands back what it may not do.')
on conflict (section_id, sort) do update set prompt = excluded.prompt, options = excluded.options, answer = excluded.answer, explain = excluded.explain, updated_at = now();

-- grandfather: everyone who passed every other section of their paths
insert into academy_grandfathered (user_id, section_id)
select u.user_id, ns.id
  from (select sp.user_id from staff_profiles sp) u
  join academy_sections ns on ns.slug = 'r837-ask-an-agent'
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
  from academy_sections s where s.slug = 'r837-ask-an-agent' and not exists (select 1 from academy_lessons l where l.section_id = s.id and l.title = 'See it');
insert into academy_lessons (section_id, sort, title, scenes) select s.id, coalesce((select max(l.sort) from academy_lessons l where l.section_id = s.id), 0) + 1, 'See it', '[{"caption":"See it: ask an agent","say":"Open Ask an agent, choose the agent, write the job with details, send it, and read the answer.","visual":{"kind":"flow","heading":"Ask an agent","alt":"Ask an agent: Open Ask an agent, then Choose the agent, then Send the job, then Read the answer.","steps":[{"icon":"doc","label":"Open Ask an agent"},{"icon":"userPlus","label":"Choose the agent"},{"icon":"phone","label":"Send the job"},{"icon":"check","label":"Read the answer"}]}}]'::jsonb
  from academy_sections s where s.slug = 'r837-ask-an-agent' and not exists (select 1 from academy_lessons l where l.section_id = s.id and l.title = 'See it');
