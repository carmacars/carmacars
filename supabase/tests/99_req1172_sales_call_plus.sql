-- 99: REQ-1172 (migration 7216). A number stored as "+1..." is masked for Sales without a stray "+", and a masked text that
-- still carries the "+" (a page opened before 7216) finds the number. Fixtures "sp72". No call is placed.
select test.suite('99 REQ-1172 Sales call: "+1" numbers mask cleanly and unmask');

select test.mk_user('sp72_sales', 'va', 'sales');
insert into leads (id, name, phone, kind, source)
  select '72727272-0000-4000-8000-000000000001', 'Sp72 Lead', '+16475550172', 'owner_program', 'manual'
  where not exists (select 1 from leads where id = '72727272-0000-4000-8000-000000000001');

select test.eq('a stored "+1" number is masked with no "+" left',
  app.mask_phone_text(test.id('sp72_sales'), '+16475550172', null), app.phone_mask_display('+16475550172'));
select test.eq('"+1 (647) 555-0172" in a sentence is masked whole',
  app.mask_phone_text(test.id('sp72_sales'), 'Call +1 (647) 555-0172 now', null), 'Call ' || app.phone_mask_display('+16475550172') || ' now');
select test.eq('"(647) 555-0172" is masked as before',
  app.mask_phone_text(test.id('sp72_sales'), 'Call (647) 555-0172', null), 'Call ' || app.phone_mask_display('+16475550172'));
select test.eq('the masked text with a "+" and the record: the number',
  app.phone_unmask_for(test.id('sp72_sales'), jsonb_build_object('masked', '+' || app.phone_mask_display('+16475550172'), 'lead', '72727272-0000-4000-8000-000000000001')), '+16475550172');
select test.eq('the masked text with a "+" and no record: the mask this person was shown',
  app.phone_unmask_for(test.id('sp72_sales'), jsonb_build_object('masked', '+' || app.phone_mask_display('+16475550172'))), '+16475550172');
select test.eq('"+1(647) ..." also finds it',
  app.phone_unmask_for(test.id('sp72_sales'), jsonb_build_object('masked', '+1' || app.phone_mask_display('+16475550172'))), '+16475550172');
