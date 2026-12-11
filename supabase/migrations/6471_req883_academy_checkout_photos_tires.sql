-- 6471 (REQ-883, 888, 889, 892, 944; Dec 11): academy sections for the check-out findings box, Upload many photos and the Tires card. Staff who had finished their paths are grandfathered (6230). Re-run safe.

insert into academy_sections (slug, title, blurb, guide_refs) values ('r883-upload-many-photos', 'Upload many photos', 'Pick the day''s check-in and check-out photos at once and let each find its booking.', array['field/upload-many-photos', 'va/upload-many-photos', 'admin/upload-many-photos']::text[])
on conflict (slug) do update set title = excluded.title, blurb = excluded.blurb, guide_refs = excluded.guide_refs, updated_at = now();

insert into academy_path_sections (path_code, section_id, sort) select 'field', id, coalesce((select max(x.sort) from academy_path_sections x where x.path_code = 'field'), 0) + 1 from academy_sections where slug = 'r883-upload-many-photos' and exists (select 1 from academy_paths where code = 'field') on conflict (path_code, section_id) do nothing;

insert into academy_path_sections (path_code, section_id, sort) select 'fleet', id, coalesce((select max(x.sort) from academy_path_sections x where x.path_code = 'fleet'), 0) + 1 from academy_sections where slug = 'r883-upload-many-photos' and exists (select 1 from academy_paths where code = 'fleet') on conflict (path_code, section_id) do nothing;

insert into academy_path_sections (path_code, section_id, sort) select 'admin', id, coalesce((select max(x.sort) from academy_path_sections x where x.path_code = 'admin'), 0) + 1 from academy_sections where slug = 'r883-upload-many-photos' and exists (select 1 from academy_paths where code = 'admin') on conflict (path_code, section_id) do nothing;

insert into academy_lessons (section_id, sort, title, scenes) values
 ((select id from academy_sections where slug = 'r883-upload-many-photos'), 1, 'Bulk upload', '[{"caption": "Where it is", "say": "Field: on your Today page, the link Upload many photos from the camera roll. Fleet and Admin: the Check-ins and check-outs tab, the button Upload many photos.", "visual": {"kind": "steps", "heading": "Open the page", "items": ["Field: Today, Upload many photos from the camera roll", "Fleet or Admin: Check-ins and check-outs, Upload many photos"]}}, {"caption": "How photos find a booking", "say": "Pick up to 300 photos. Each photo''s time is read and matched to the nearest check-in or check-out. Check the booking chosen, then press Upload these and continue. A photo with no booking within 8 hours is listed apart: add it from the booking, or remove it.", "visual": {"kind": "rule", "heading": "Matched by time", "text": "Do not edit the photos first: an edited copy may lose its time."}}]'::jsonb)
on conflict (section_id, sort) do update set title = excluded.title, scenes = excluded.scenes, updated_at = now();

insert into academy_questions (section_id, sort, prompt, options, answer, explain) values
 ((select id from academy_sections where slug = 'r883-upload-many-photos'), 1, 'How many photos can you pick at once?', '["Up to 300", "Only 5", "Only 1", "None"]'::jsonb, 0, 'Up to 300 at a time.'),
 ((select id from academy_sections where slug = 'r883-upload-many-photos'), 2, 'How is a photo matched to a booking?', '["By the camera time", "By the file name", "By guessing", "By the renter''s phone number"]'::jsonb, 0, 'The time each photo was taken is read.'),
 ((select id from academy_sections where slug = 'r883-upload-many-photos'), 3, 'A photo has no booking within 8 hours. What now?', '["Add it from the booking itself, or remove it", "Upload it anyway", "Ignore it", "Email it"]'::jsonb, 0, 'It is listed apart until you add or remove it.')
on conflict (section_id, sort) do update set prompt = excluded.prompt, options = excluded.options, answer = excluded.answer, explain = excluded.explain, updated_at = now();

insert into academy_sections (slug, title, blurb, guide_refs) values ('r883-checkout-findings-tires', 'What you found in the car, and tires', 'The check-out findings box, the Tires card and the tire questions for a new owner car.', array['va/what-you-found-in-the-car-and-tires', 'admin/what-you-found-in-the-car-and-tires']::text[])
on conflict (slug) do update set title = excluded.title, blurb = excluded.blurb, guide_refs = excluded.guide_refs, updated_at = now();

insert into academy_path_sections (path_code, section_id, sort) select 'fleet', id, coalesce((select max(x.sort) from academy_path_sections x where x.path_code = 'fleet'), 0) + 1 from academy_sections where slug = 'r883-checkout-findings-tires' and exists (select 1 from academy_paths where code = 'fleet') on conflict (path_code, section_id) do nothing;

insert into academy_path_sections (path_code, section_id, sort) select 'admin', id, coalesce((select max(x.sort) from academy_path_sections x where x.path_code = 'admin'), 0) + 1 from academy_sections where slug = 'r883-checkout-findings-tires' and exists (select 1 from academy_paths where code = 'admin') on conflict (path_code, section_id) do nothing;

insert into academy_lessons (section_id, sort, title, scenes) values
 ((select id from academy_sections where slug = 'r883-checkout-findings-tires'), 1, 'Findings and tires', '[{"caption": "The findings box", "say": "On the one-screen check-out, answer What did you find inside the car? Tick Dirt or mess, A smell, Smoke or Pet hair, and describe it. Speak instead of typing lets you say it. Take the photos first: the cleaning fee is drafted from it, reviewed by Fleet and Finance, and not charged without photos.", "visual": {"kind": "steps", "heading": "At a check-out", "items": ["Tick what you found", "Describe it, or Speak instead of typing", "Take the photos of it", "Fleet and Finance review the cleaning fee"]}}, {"caption": "Tires", "say": "The car''s page has a Tires card: Tire size as printed on the tire side, and On the car now (Summer, Winter, All-season or All-weather). Press Save the tires. Add a car for an owner asks the same two things.", "visual": {"kind": "rule", "heading": "Tires on every car", "text": "Tire size and season are kept on each car."}}]'::jsonb)
on conflict (section_id, sort) do update set title = excluded.title, scenes = excluded.scenes, updated_at = now();

insert into academy_questions (section_id, sort, prompt, options, answer, explain) values
 ((select id from academy_sections where slug = 'r883-checkout-findings-tires'), 1, 'The car is clean at check-out. What do you tick?', '["Nothing: leave all unticked", "Dirt or mess", "Smoke", "A smell"]'::jsonb, 0, 'Leave all unticked when the car is clean.'),
 ((select id from academy_sections where slug = 'r883-checkout-findings-tires'), 2, 'Is the cleaning fee charged without photos?', '["Yes", "No: take the photos first", "Only on Fridays", "Only for smoke"]'::jsonb, 1, 'The fee is not charged without photos; Fleet and Finance review it.'),
 ((select id from academy_sections where slug = 'r883-checkout-findings-tires'), 3, 'Where do you record a car''s tire size and season?', '["The Tires card on the car''s page", "The renter''s profile", "Program settings", "The check-in note"]'::jsonb, 0, 'Open the car''s page and use the Tires card.')
on conflict (section_id, sort) do update set prompt = excluded.prompt, options = excluded.options, answer = excluded.answer, explain = excluded.explain, updated_at = now();


-- grandfather: everyone who passed every other section of their paths
insert into academy_grandfathered (user_id, section_id)
select u.user_id, ns.id
  from (select sp.user_id from staff_profiles sp) u
  join academy_sections ns on ns.slug in ('r883-upload-many-photos', 'r883-checkout-findings-tires')
 where exists (select 1 from academy_path_sections p where p.section_id = ns.id and p.path_code = any (app.academy_paths_of(u.user_id)))
   and not exists (
     select 1 from academy_path_sections ps join academy_sections s on s.id = ps.section_id
      where ps.path_code = any (app.academy_paths_of(u.user_id))
        and s.slug not in ('r883-upload-many-photos', 'r883-checkout-findings-tires')
        and not (ps.path_code in ('sales_in_person', 'sales_remote')
                 and exists (select 1 from staff_profiles sp where sp.user_id = u.user_id and sp.sales_opt_in_at is not null))
        and not app.academy_passed(u.user_id, ps.section_id))
on conflict do nothing;
insert into academy_lessons (section_id, sort, title, scenes) select s.id, coalesce((select max(l.sort) from academy_lessons l where l.section_id = s.id), 0) + 1, 'See it', '[{"caption":"See it: upload many photos","say":"Pick the photos once, check the booking chosen for each, and upload.","visual":{"kind":"flow","heading":"Upload many photos","alt":"Upload many photos: Pick the photos, then Check each booking, then Upload and continue.","steps":[{"icon":"camera","label":"Pick the photos"},{"icon":"check","label":"Check each booking"},{"icon":"doc","label":"Upload and continue"}]}}]'::jsonb
  from academy_sections s where s.slug = 'r883-upload-many-photos' and not exists (select 1 from academy_lessons l where l.section_id = s.id and l.title = 'See it');
insert into academy_lessons (section_id, sort, title, scenes) select s.id, coalesce((select max(l.sort) from academy_lessons l where l.section_id = s.id), 0) + 1, 'See it', '[{"caption":"See it: findings and tires","say":"Tick what you found at the check-out, take the photos, and keep the tire size and season on the car.","visual":{"kind":"flow","heading":"Findings and tires","alt":"Findings and tires: Tick what you found, then Take the photos, then Tire size and season.","steps":[{"icon":"check","label":"Tick what you found"},{"icon":"camera","label":"Take the photos"},{"icon":"doc","label":"Tire size and season"}]}}]'::jsonb
  from academy_sections s where s.slug = 'r883-checkout-findings-tires' and not exists (select 1 from academy_lessons l where l.section_id = s.id and l.title = 'See it');
