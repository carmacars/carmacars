-- 6396 (REQ-999, Dec 11): the academy section for Renters > Unmatched (calls, texts and emails tied to no booking). Staff who had finished
-- their paths are grandfathered (6230). Re-run safe.

insert into academy_sections (slug, title, blurb, guide_refs) values ('r999-unmatched-comms', 'Unmatched calls, texts and emails', 'Tie a call, text or email from someone we do not know to its booking.', array['va/texts-and-calls', 'admin/texts-and-calls-the-quo-phone-line'])
on conflict (slug) do update set title = excluded.title, blurb = excluded.blurb, guide_refs = excluded.guide_refs, updated_at = now();

insert into academy_path_sections (path_code, section_id, sort) select 'cs', id, coalesce((select max(x.sort) from academy_path_sections x where x.path_code = 'cs'), 0) + 1 from academy_sections where slug = 'r999-unmatched-comms' and exists (select 1 from academy_paths where code = 'cs') on conflict (path_code, section_id) do nothing;
insert into academy_path_sections (path_code, section_id, sort) select 'admin', id, coalesce((select max(x.sort) from academy_path_sections x where x.path_code = 'admin'), 0) + 1 from academy_sections where slug = 'r999-unmatched-comms' and exists (select 1 from academy_paths where code = 'admin') on conflict (path_code, section_id) do nothing;

insert into academy_lessons (section_id, sort, title, scenes) values
 ((select id from academy_sections where slug = 'r999-unmatched-comms'), 1, 'The Unmatched list', '[{"caption": "Where it is", "say": "Renters, then Unmatched. It lists calls and texts from numbers nobody knows, and emails to rent@ from addresses on no renter or owner, from the last 30 days."}, {"caption": "Tie it", "say": "Press Tie to a booking and type the booking number. The calls and texts of that number, or the email, then show on the booking and its renter. Tie to a renter takes their email or phone."}, {"caption": "Not a customer", "say": "Spam, a supplier or a wrong number: press Not a customer and say why. It leaves the list."}]'::jsonb)
on conflict (section_id, sort) do update set title = excluded.title, scenes = excluded.scenes, updated_at = now();

insert into academy_questions (section_id, sort, prompt, options, answer, explain) values
 ((select id from academy_sections where slug = 'r999-unmatched-comms'), 1, 'A friend of the renter texts that they sent the e-Transfer. What do you do?', '["Tie the number to the renter''s booking on Unmatched", "Ignore it", "Ask for the renter''s password", "Make a new booking"]'::jsonb, 0, 'Tie to a booking puts that number''s texts and calls on the booking.'),
 ((select id from academy_sections where slug = 'r999-unmatched-comms'), 2, 'An email is spam. What do you do?', '["Not a customer, with the reason", "Tie it to any booking", "Leave it forever", "Reply to it"]'::jsonb, 0, 'Not a customer takes it off the list and keeps the reason.')
on conflict (section_id, sort) do update set prompt = excluded.prompt, options = excluded.options, answer = excluded.answer, explain = excluded.explain, updated_at = now();
