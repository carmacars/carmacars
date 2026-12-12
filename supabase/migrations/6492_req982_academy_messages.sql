-- 6492 (REQ-982, 983, 984; Dec 11): academy section Messages: one inbox, staff notes, hand over, team chats, search and Create. Staff who had finished their paths are grandfathered (6230). Re-run safe.

insert into academy_sections (slug, title, blurb, guide_refs) values ('r982-messages', 'Messages', 'Every conversation in one place: answer, staff notes, hand over, team chats, search and Create.', array['admin/messages', 'va/messages', 'field/messages']::text[])
on conflict (slug) do update set title = excluded.title, blurb = excluded.blurb, guide_refs = excluded.guide_refs, updated_at = now();

insert into academy_path_sections (path_code, section_id, sort) select 'cs', id, coalesce((select max(x.sort) from academy_path_sections x where x.path_code = 'cs'), 0) + 1 from academy_sections where slug = 'r982-messages' and exists (select 1 from academy_paths where code = 'cs') on conflict (path_code, section_id) do nothing;

insert into academy_path_sections (path_code, section_id, sort) select 'sales_in_person', id, coalesce((select max(x.sort) from academy_path_sections x where x.path_code = 'sales_in_person'), 0) + 1 from academy_sections where slug = 'r982-messages' and exists (select 1 from academy_paths where code = 'sales_in_person') on conflict (path_code, section_id) do nothing;

insert into academy_path_sections (path_code, section_id, sort) select 'sales_remote', id, coalesce((select max(x.sort) from academy_path_sections x where x.path_code = 'sales_remote'), 0) + 1 from academy_sections where slug = 'r982-messages' and exists (select 1 from academy_paths where code = 'sales_remote') on conflict (path_code, section_id) do nothing;

insert into academy_path_sections (path_code, section_id, sort) select 'fleet', id, coalesce((select max(x.sort) from academy_path_sections x where x.path_code = 'fleet'), 0) + 1 from academy_sections where slug = 'r982-messages' and exists (select 1 from academy_paths where code = 'fleet') on conflict (path_code, section_id) do nothing;

insert into academy_path_sections (path_code, section_id, sort) select 'finance', id, coalesce((select max(x.sort) from academy_path_sections x where x.path_code = 'finance'), 0) + 1 from academy_sections where slug = 'r982-messages' and exists (select 1 from academy_paths where code = 'finance') on conflict (path_code, section_id) do nothing;

insert into academy_path_sections (path_code, section_id, sort) select 'field', id, coalesce((select max(x.sort) from academy_path_sections x where x.path_code = 'field'), 0) + 1 from academy_sections where slug = 'r982-messages' and exists (select 1 from academy_paths where code = 'field') on conflict (path_code, section_id) do nothing;

insert into academy_path_sections (path_code, section_id, sort) select 'admin', id, coalesce((select max(x.sort) from academy_path_sections x where x.path_code = 'admin'), 0) + 1 from academy_sections where slug = 'r982-messages' and exists (select 1 from academy_paths where code = 'admin') on conflict (path_code, section_id) do nothing;

insert into academy_path_sections (path_code, section_id, sort) select 'manager', id, coalesce((select max(x.sort) from academy_path_sections x where x.path_code = 'manager'), 0) + 1 from academy_sections where slug = 'r982-messages' and exists (select 1 from academy_paths where code = 'manager') on conflict (path_code, section_id) do nothing;

insert into academy_path_sections (path_code, section_id, sort) select 'growth', id, coalesce((select max(x.sort) from academy_path_sections x where x.path_code = 'growth'), 0) + 1 from academy_sections where slug = 'r982-messages' and exists (select 1 from academy_paths where code = 'growth') on conflict (path_code, section_id) do nothing;

insert into academy_lessons (section_id, sort, title, scenes) values
 ((select id from academy_sections where slug = 'r982-messages'), 1, 'Messages', '[{"caption": "One inbox", "say": "Open Messages at the top of any page. The number on it counts the conversations you have not read. The list is on the left, newest first; the chat is on the right. On a phone the list opens a chat full screen, with Back. Search by name, booking number, car or word.", "visual": {"kind": "steps", "heading": "Find a conversation", "items": ["Open Messages", "Search: name, booking number, car or word", "Pin to keep it at the top, Mute to stop its alerts"]}}, {"caption": "Answer the way they wrote", "say": "The reply goes back the way the person wrote: a text when they texted, the portal and email when they wrote there, the chat for a live chat. File sends a photo or PDF, Voice records a voice note. Your name and position show on every message, and ticks show Sent, Delivered and Read.", "visual": {"kind": "rule", "heading": "Reply the same way", "text": "Texted us? The reply is a text. Wrote in the portal? The reply is in the portal and by email."}}, {"caption": "Staff notes and handing over", "say": "Tick Staff note (not sent) for a note only staff see: dashed yellow, never sent to the customer. Hand over gives the conversation to a colleague with a note. A customer who waits 15 minutes for a reply reminds whoever has it.", "visual": {"kind": "steps", "heading": "Inside the team", "items": ["Staff note: only staff see it", "Hand over, with a note", "Reminder after 15 minutes waiting"]}}, {"caption": "Team chats, search and Create", "say": "Your team chats are already in the list; New starts a direct chat with a colleague. The search box at the top of the menu finds a booking by number, name or plate. Create on the top bar starts an offer, a rental, a payment or a new message.", "visual": {"kind": "steps", "heading": "Always at the top", "items": ["Team and direct chats", "Search: booking number, name or plate", "Create: offer, rental, payment, message"]}}]'::jsonb)
on conflict (section_id, sort) do update set title = excluded.title, scenes = excluded.scenes, updated_at = now();

insert into academy_questions (section_id, sort, prompt, options, answer, explain) values
 ((select id from academy_sections where slug = 'r982-messages'), 1, 'A renter texted us. How does your reply go?', '["As a text, the way they wrote", "Only by email", "Only in the portal", "You must call them"]'::jsonb, 0, 'The reply goes back the way the person wrote.'),
 ((select id from academy_sections where slug = 'r982-messages'), 2, 'Who sees a Staff note?', '["Only staff", "The renter too", "Nobody", "The owner"]'::jsonb, 0, 'A staff note is never sent to the customer: it shows dashed and yellow.'),
 ((select id from academy_sections where slug = 'r982-messages'), 3, 'You cannot finish a conversation before your shift ends. What do you do?', '["Press Hand over, choose a colleague and add a note", "Leave it", "Delete it", "Give the renter your number"]'::jsonb, 0, 'Hand over passes it on with your note; the colleague gets an alert.')
on conflict (section_id, sort) do update set prompt = excluded.prompt, options = excluded.options, answer = excluded.answer, explain = excluded.explain, updated_at = now();


-- grandfather: everyone who passed every other section of their paths
insert into academy_grandfathered (user_id, section_id)
select u.user_id, ns.id
  from (select sp.user_id from staff_profiles sp) u
  join academy_sections ns on ns.slug = 'r982-messages'
 where exists (select 1 from academy_path_sections p where p.section_id = ns.id and p.path_code = any (app.academy_paths_of(u.user_id)))
   and not exists (
     select 1 from academy_path_sections ps join academy_sections s on s.id = ps.section_id
      where ps.path_code = any (app.academy_paths_of(u.user_id))
        and s.slug <> 'r982-messages'
        and not (ps.path_code in ('sales_in_person', 'sales_remote')
                 and exists (select 1 from staff_profiles sp where sp.user_id = u.user_id and sp.sales_opt_in_at is not null))
        and not app.academy_passed(u.user_id, ps.section_id))
on conflict do nothing;
insert into academy_lessons (section_id, sort, title, scenes) select s.id, coalesce((select max(l.sort) from academy_lessons l where l.section_id = s.id), 0) + 1, 'See it', '[{"caption":"See it: answer a message","say":"Open Messages, pick the conversation, and reply the way they wrote.","visual":{"kind":"flow","heading":"Answer a message","alt":"Answer a message: Open Messages, then Pick the conversation, then Send the reply.","steps":[{"icon":"chat","label":"Open Messages"},{"icon":"check","label":"Pick the conversation"},{"icon":"doc","label":"Send the reply"}]}}]'::jsonb
  from academy_sections s where s.slug = 'r982-messages' and not exists (select 1 from academy_lessons l where l.section_id = s.id and l.title = 'See it');
