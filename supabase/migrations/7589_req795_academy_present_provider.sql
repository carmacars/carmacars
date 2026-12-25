-- REQ-795 (REQ-1365): the academy no longer teaches the old card company as current, gives the deposit hold its real day and
-- has a lesson on how payouts go out. Only lesson and question text changes: nobody is asked to pass a section again.
update academy_lessons set scenes = replace(replace(replace(replace(replace(scenes::text,
  'One Stripe receipt', 'One receipt'),
  'a Stripe payout, an e-Transfer received', 'a card payout, an e-Transfer received'),
  '"Stripe payouts"', '"Card payouts"'),
  'Free cash is the bank and Stripe,', 'Free cash is the bank balance,'),
  'taken about an hour before pickup, not when they pay for the booking.', 'taken on pickup day, not when they pay for the booking.')::jsonb
where section_id in (select id from academy_sections where slug in ('prices-and-deposits', 'new-money-r28-r32', 'r49-finance-bank'));
update academy_lessons set scenes = replace(scenes::text, 'Held about an hour before pickup', 'Held on pickup day')::jsonb
where section_id = (select id from academy_sections where slug = 'prices-and-deposits');
update academy_questions set options = replace(replace(options::text,
  'The bank and Stripe, less', 'The bank balance, less'),
  'Stripe''s available balance', 'The card provider''s available balance')::jsonb
where section_id = (select id from academy_sections where slug = 'r49-finance-bank');
insert into academy_lessons (section_id, sort, title, scenes)
select s.id, coalesce((select max(l.sort) from academy_lessons l where l.section_id = s.id), 0) + 1, 'How payouts go out',
  '[{"caption":"Airwallex sends them","say":"Payouts go by Airwallex bank transfer to the verified bank account of the person paid.","visual":{"kind":"title","heading":"Payouts","text":"Airwallex bank transfer"}},{"caption":"Checked by the site","say":"Owner statements and staff pay are checked by the site and sent by themselves. One that fails a check waits alone, with a To do that says why.","visual":{"kind":"list","heading":"Sent by themselves","items":["Owner statements","Staff pay"]}},{"caption":"The Sunday Admin call","say":"Referral partner payouts are approved by an Admin in the Sunday Admin call. When a payee says they were not paid, tell an Admin.","visual":{"kind":"rule","heading":"Partner payouts","text":"Approved in the Sunday Admin call.","tone":"ok"}}]'::jsonb
from academy_sections s where s.slug = 'r49-finance-bank' and not exists (select 1 from academy_lessons l where l.section_id = s.id and l.title = 'How payouts go out');
