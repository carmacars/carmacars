-- 6562 (REQ-1040; Dec 12): academy section "Dispute every ticket first": toll, parking and traffic tickets are disputed before anyone pays. Finance, Admin and managers take it; staff who had finished their paths are grandfathered (6230). Re-run safe.

insert into academy_sections (slug, title, blurb, guide_refs) values ('r1040-dispute-first', 'Dispute every ticket first', 'A toll, parking or traffic ticket is disputed with the issuer before anyone pays it: the steps, the links, the deposit and the invoice.', array['admin/tolls-and-tickets', 'va/finance']::text[])
on conflict (slug) do update set title = excluded.title, blurb = excluded.blurb, guide_refs = excluded.guide_refs, updated_at = now();

insert into academy_path_sections (path_code, section_id, sort) select 'finance', id, coalesce((select max(x.sort) from academy_path_sections x where x.path_code = 'finance'), 0) + 1 from academy_sections where slug = 'r1040-dispute-first' and exists (select 1 from academy_paths where code = 'finance') on conflict (path_code, section_id) do nothing;

insert into academy_path_sections (path_code, section_id, sort) select 'admin', id, coalesce((select max(x.sort) from academy_path_sections x where x.path_code = 'admin'), 0) + 1 from academy_sections where slug = 'r1040-dispute-first' and exists (select 1 from academy_paths where code = 'admin') on conflict (path_code, section_id) do nothing;

insert into academy_path_sections (path_code, section_id, sort) select 'manager', id, coalesce((select max(x.sort) from academy_path_sections x where x.path_code = 'manager'), 0) + 1 from academy_sections where slug = 'r1040-dispute-first' and exists (select 1 from academy_paths where code = 'manager') on conflict (path_code, section_id) do nothing;

insert into academy_lessons (section_id, sort, title, scenes) values
 ((select id from academy_sections where slug = 'r1040-dispute-first'), 1, 'Dispute first, then pay', '[{"caption": "Never pay right away", "say": "Every toll, parking and traffic ticket is disputed with the issuer first, whatever the amount. A new notice makes a Finance To do: Dispute a toll or ticket before anyone pays. Paying, charging a renter and billing an owner are all refused until the dispute is lost.", "visual": {"kind": "rule", "heading": "Dispute every one", "text": "No notice is paid, charged to a renter or billed to an owner before its dispute is filed and lost."}}, {"caption": "The five steps and the links", "say": "Open the notice. The card Dispute first, then pay shows the five steps, the next one, and every link: the issuer page to dispute or pay, the notice, the booking, its Money tab with the deposit and the invoice, and its deposit review. File the dispute on the issuer page, then press I filed the dispute with the grounds and the issuer reference.", "visual": {"kind": "steps", "heading": "The steps", "items": ["1 Dispute with the issuer", "2 Tie it to its booking", "3 The issuer decides: Dispute won or Dispute lost", "4 Lost only: an Admin pays it", "5 Charge the renter: deposit first, the rest on the invoice"]}}, {"caption": "Won or lost", "say": "When the issuer decides, press Dispute won (the notice closes and nobody pays) or Dispute lost (the issuer kept it). A lost dispute opens an Admin To do to pay the ticket. Money out is only prepared as an Admin To do, and nobody types a card number into an agent. After the payment is recorded, Charge the renter takes the amount from the deposit first and bills the rest on the invoice.", "visual": {"kind": "steps", "heading": "After the decision", "items": ["Won: closed, nothing is paid", "Lost: Admin To do to pay, then record the payment", "Charge the renter: deposit first, then the invoice"]}}]'::jsonb)
on conflict (section_id, sort) do update set title = excluded.title, scenes = excluded.scenes, updated_at = now();

insert into academy_questions (section_id, sort, prompt, options, answer, explain) values
 ((select id from academy_sections where slug = 'r1040-dispute-first'), 1, 'A new parking ticket matches a booking. What do you do first?', '["Dispute it with the issuer", "Pay it now to avoid a late fee", "Charge the renter at once", "Close it"]'::jsonb, 0, 'Every ticket is disputed first. Nothing is paid or charged before the dispute is lost.'),
 ((select id from academy_sections where slug = 'r1040-dispute-first'), 2, 'The issuer kept the ticket. What happens next?', '["You press Dispute lost, an Admin To do opens to pay it, then the renter is charged from the deposit first", "You pay it yourself with the company card", "The renter pays the issuer directly", "The notice closes"]'::jsonb, 0, 'A lost dispute opens an Admin To do to pay. The renter is then charged: the deposit first, the rest on the invoice.'),
 ((select id from academy_sections where slug = 'r1040-dispute-first'), 3, 'Where do you find the issuer page, the booking and the deposit?', '["On the notice: the card Dispute first, then pay lists every link", "Search the web for the issuer", "Ask the renter", "In the owner statement"]'::jsonb, 0, 'The notice page lists every direct link, so nobody searches for them.')
on conflict (section_id, sort) do update set prompt = excluded.prompt, options = excluded.options, answer = excluded.answer, explain = excluded.explain, updated_at = now();

-- grandfather: everyone who passed every other section of their paths
insert into academy_grandfathered (user_id, section_id)
select u.user_id, ns.id
  from (select sp.user_id from staff_profiles sp) u
  join academy_sections ns on ns.slug = 'r1040-dispute-first'
 where exists (select 1 from academy_path_sections p where p.section_id = ns.id and p.path_code = any (app.academy_paths_of(u.user_id)))
   and not exists (
     select 1 from academy_path_sections ps join academy_sections s on s.id = ps.section_id
      where ps.path_code = any (app.academy_paths_of(u.user_id))
        and s.slug <> 'r1040-dispute-first'
        and not (ps.path_code in ('sales_in_person', 'sales_remote')
                 and exists (select 1 from staff_profiles sp where sp.user_id = u.user_id and sp.sales_opt_in_at is not null))
        and not app.academy_passed(u.user_id, ps.section_id))
on conflict do nothing;
insert into academy_lessons (section_id, sort, title, scenes) select s.id, coalesce((select max(l.sort) from academy_lessons l where l.section_id = s.id), 0) + 1, 'See it', '[{"caption":"See it: dispute a ticket first","say":"Open the notice, file the dispute on the issuer page, press I filed the dispute, and record what the issuer decides. Only a lost dispute is paid.","visual":{"kind":"flow","heading":"Dispute first","alt":"Dispute first: Open the notice and its links, then File the dispute with the issuer, then I filed the dispute, then Won: closed. Lost: an Admin pays.","steps":[{"icon":"doc","label":"Open the notice and its links"},{"icon":"phone","label":"File the dispute with the issuer"},{"icon":"check","label":"I filed the dispute"},{"icon":"star","label":"Won: closed. Lost: an Admin pays"}]}}]'::jsonb
  from academy_sections s where s.slug = 'r1040-dispute-first' and not exists (select 1 from academy_lessons l where l.section_id = s.id and l.title = 'See it');
