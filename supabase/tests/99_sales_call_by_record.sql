-- 99: Sales call by record (migration 5960). A Sales rep's Call button sends the masked number and the lead id; the lead the
-- person holds gives its number even when the masked text no longer matches. A lead they do not hold gives nothing.
-- Fixtures "sc60". No call is placed.
select test.suite('99 sales call by record: a held lead gives its number, others do not');

select test.mk_user('sc60_sales', 'va', 'sales');
select test.mk_user('sc60_other', 'va', 'sales');
insert into leads (id, name, phone, kind, source)
  select '60606060-0000-4000-8000-000000000001', 'Sc60 Held', '+16475550160', 'owner_program', 'manual'
  where not exists (select 1 from leads where id = '60606060-0000-4000-8000-000000000001');
-- a trigger routes a new lead: assign after the insert
update leads set assigned_to = test.id('sc60_sales') where id = '60606060-0000-4000-8000-000000000001';
insert into leads (id, name, phone, kind, source)
  select '60606060-0000-4000-8000-000000000002', 'Sc60 Free', '+16475550161', 'owner_program', 'manual'
  where not exists (select 1 from leads where id = '60606060-0000-4000-8000-000000000002');

select test.eq('the masked text matches: the lead''s number (as before)',
  app.phone_unmask_for(test.id('sc60_sales'), jsonb_build_object('masked', app.phone_mask_display('+16475550160'), 'lead', '60606060-0000-4000-8000-000000000001')), '+16475550160');
select test.eq('the masked text is stale: a lead they hold still gives its number',
  app.phone_unmask_for(test.id('sc60_sales'), jsonb_build_object('masked', '(647) •••-•99', 'lead', '60606060-0000-4000-8000-000000000001')), '+16475550160');
select test.throws('a lead nobody holds gives nothing on a stale mask',
  $$select app.phone_unmask_for(test.id('sc60_sales'), jsonb_build_object('masked', '(647) •••-•99', 'lead', '60606060-0000-4000-8000-000000000002'))$$, '%Open the record again%');
select test.throws('another rep does not get a lead they do not hold',
  $$select app.phone_unmask_for(test.id('sc60_other'), jsonb_build_object('masked', '(647) •••-•99', 'lead', '60606060-0000-4000-8000-000000000001'))$$, '%Open the record again%');
insert into lead_claims (lead_id, claimed_by, expires_at, cap_at) values ('60606060-0000-4000-8000-000000000002', test.id('sc60_other'), now() + interval '15 minutes', now() + interval '1 day');
select test.eq('a live claim counts as holding the lead',
  app.phone_unmask_for(test.id('sc60_other'), jsonb_build_object('masked', '(647) •••-•99', 'lead', '60606060-0000-4000-8000-000000000002')), '+16475550161');
update lead_claims set expires_at = now() - interval '1 minute' where lead_id = '60606060-0000-4000-8000-000000000002';
select test.throws('an ended claim does not',
  $$select app.phone_unmask_for(test.id('sc60_other'), jsonb_build_object('masked', '(647) •••-•99', 'lead', '60606060-0000-4000-8000-000000000002'))$$, '%Open the record again%');
select test.eq('browser roles cannot call it', has_function_privilege('authenticated', 'app.phone_unmask_for(uuid, jsonb, boolean)', 'execute'), false);
