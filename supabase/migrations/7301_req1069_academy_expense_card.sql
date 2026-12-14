-- REQ-1129 (REQ-1069 sweep): the field staff expense card lesson. Staff who finished every other section are not held.
insert into academy_sections (slug, title, blurb, guide_refs) values ('r1129-field-expense-card', 'Your expense card', 'Get the card once, clock in to switch it on, and send every receipt.', array['field/field-staff-expense-cards', 'admin/field-staff-expense-cards']::text[])
on conflict (slug) do update set title = excluded.title, blurb = excluded.blurb, guide_refs = excluded.guide_refs, updated_at = now();

insert into academy_path_sections (path_code, section_id, sort) select 'field', id, coalesce((select max(x.sort) from academy_path_sections x where x.path_code = 'field'), 0) + 1 from academy_sections where slug = 'r1129-field-expense-card' and exists (select 1 from academy_paths where code = 'field') on conflict (path_code, section_id) do nothing;
insert into academy_path_sections (path_code, section_id, sort) select 'fleet', id, coalesce((select max(x.sort) from academy_path_sections x where x.path_code = 'fleet'), 0) + 1 from academy_sections where slug = 'r1129-field-expense-card' and exists (select 1 from academy_paths where code = 'fleet') on conflict (path_code, section_id) do nothing;
insert into academy_path_sections (path_code, section_id, sort) select 'admin', id, coalesce((select max(x.sort) from academy_path_sections x where x.path_code = 'admin'), 0) + 1 from academy_sections where slug = 'r1129-field-expense-card' and exists (select 1 from academy_paths where code = 'admin') on conflict (path_code, section_id) do nothing;

insert into academy_lessons (section_id, sort, title, scenes) values
 ((select id from academy_sections where slug = 'r1129-field-expense-card'), 1, 'Your expense card', '[{"caption": "Get the card", "say": "No card yet? Press Get an expense card on Today and type your own date of birth and address. They go to Airwallex once and are not kept. The card works with Apple Pay.", "visual": {"kind": "steps", "heading": "Once", "items": ["Open Today", "Press Get an expense card", "Type your date of birth and address"]}}, {"caption": "It switches itself", "say": "The card stays frozen until you clock in on a job. Then it switches on with a spend limit for that job, and it freezes again when you clock out or the job ends. Today shows whether it is on.", "visual": {"kind": "rule", "heading": "Frozen by default", "text": "Clock in on a job to switch it on. Clock out and it freezes."}}, {"caption": "Receipts", "say": "Every purchase appears in Expenses for Finance to file. Send the receipt for each purchase by text or email so Finance can match it.", "visual": {"kind": "rule", "heading": "One receipt a purchase", "text": "Text or email it the same day."}}]'::jsonb)
on conflict (section_id, sort) do update set title = excluded.title, scenes = excluded.scenes, updated_at = now();

insert into academy_questions (section_id, sort, prompt, options, answer, explain) values
 ((select id from academy_sections where slug = 'r1129-field-expense-card'), 1, 'When is your expense card switched on?', '["After you clock in on a job", "Always", "Only on weekends", "When Finance remembers"]'::jsonb, 0, 'It stays frozen until you clock in on a job.'),
 ((select id from academy_sections where slug = 'r1129-field-expense-card'), 2, 'What happens when you clock out?', '["The card freezes again", "Nothing", "It stays on all week", "It is deleted"]'::jsonb, 0, 'The card freezes when you clock out or the job ends.'),
 ((select id from academy_sections where slug = 'r1129-field-expense-card'), 3, 'You bought fuel for a job. What do you do?', '["Send the receipt by text or email", "Keep it in the glove box", "Throw it away", "Post it online"]'::jsonb, 0, 'Finance files each purchase from its receipt.')
on conflict (section_id, sort) do update set prompt = excluded.prompt, options = excluded.options, answer = excluded.answer, explain = excluded.explain, updated_at = now();

-- grandfather: everyone who passed every other section of their paths
insert into academy_grandfathered (user_id, section_id)
select u.user_id, ns.id
  from (select sp.user_id from staff_profiles sp) u
  join academy_sections ns on ns.slug = 'r1129-field-expense-card'
 where exists (select 1 from academy_path_sections p where p.section_id = ns.id and p.path_code = any (app.academy_paths_of(u.user_id)))
   and not exists (
     select 1 from academy_path_sections ps join academy_sections s on s.id = ps.section_id
      where ps.path_code = any (app.academy_paths_of(u.user_id))
        and s.slug <> 'r1129-field-expense-card'
        and not (ps.path_code in ('sales_in_person', 'sales_remote')
                 and exists (select 1 from staff_profiles sp where sp.user_id = u.user_id and sp.sales_opt_in_at is not null))
        and not app.academy_passed(u.user_id, ps.section_id))
on conflict do nothing;
