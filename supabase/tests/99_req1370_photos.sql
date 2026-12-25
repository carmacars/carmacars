-- REQ-1370, REQ-1371 (Abbas Dec 25): the doors behind photos in one go. A queued save sent twice answers once, the sorting
-- calls stop at their daily limit, and only someone who may hand over moves a photo. Fixtures start with "ph".
select test.suite('99 req1370 photos in one go: saved once, limited, staff only');
grant usage on schema test to service_role;
grant execute on all functions in schema test to authenticated, anon, service_role;
select test.mk_renter('ph_r');

select public.server_save_record(test.id('ph_r'), 'ph-key-0001', '{"status":"applied"}');
select public.server_save_record(test.id('ph_r'), 'ph-key-0001', '{"status":"again"}');
select test.eq('the second try of a save answers as the first did', public.server_save_seen(test.id('ph_r'), 'ph-key-0001') -> 'result' ->> 'status', 'applied');
select test.eq('another person does not see it', public.server_save_seen(gen_random_uuid(), 'ph-key-0001') is null, true);

select test.throws('a renter may not move a report photo',
  format($$select public.server_handover_angle_move(%L, 'x', 'front')$$, test.id('ph_r')), 'Only staff');
insert into handover_ai_use (day, n) values ((now() at time zone 'America/Toronto')::date, 599)
  on conflict (day) do update set n = 599;
select test.eq('the last sorting call of the day passes', public.server_handover_ai_take(), true);
select test.eq('the next is refused', public.server_handover_ai_take(), false);
delete from handover_ai_use;

select test.eq('the new doors are for the server only', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname in ('server_save_seen', 'server_save_record', 'server_review_photos_add', 'server_handover_unsorted',
     'server_handover_angle', 'server_handover_angle_move', 'server_handover_ai_take')
     and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')))::int, 0);
select test.eq('nor may anyone signed in call the field door itself', has_function_privilege('authenticated', 'app.field_do(uuid, text, jsonb)', 'execute'), false);
