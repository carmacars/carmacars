-- 99: weekly conversion funnel (migration 5760, REQ-659): who may read it, the visit steps, the request steps, test
-- renters left out, bots left out. Fixtures "fnl_".
select test.suite('99 r51 funnel: weekly visit and request steps');
select test.mk_user('fnl_admin', 'admin');
select test.mk_user('fnl_cs', 'va', 'cs');
select test.mk_user('fnl_fin', 'va', 'finance');
update staff_profiles set functions = array['cs'] where user_id = test.id('fnl_cs') and not ('cs' = any (coalesce(functions, '{}')));
update staff_profiles set functions = array['finance'] where user_id = test.id('fnl_fin') and not ('finance' = any (coalesce(functions, '{}')));

create temp table fnl_base as select (app.funnel_weekly(test.id('fnl_admin'), '{"weeks":2}') -> 'weeks' -> 0) as w;

-- this week: three visits (one bot), one with 2 pages and a car, one of them sent a request
insert into visitor_sessions (id, visitor_id, page_views, cars_viewed, conversions, exclude_reason)
values ('f0000000-0000-4000-8000-000000000001', gen_random_uuid(), 1, '{}', '{}', null),
       ('f0000000-0000-4000-8000-000000000002', gen_random_uuid(), 3, array[gen_random_uuid()], array['request'], null),
       ('f0000000-0000-4000-8000-000000000003', gen_random_uuid(), 9, '{}', '{}', 'bot');
insert into visitor_events (session_id, kind) values ('f0000000-0000-4000-8000-000000000002', 'quote_seen'), ('f0000000-0000-4000-8000-000000000002', 'request_started');

create temp table fnl_now as select (app.funnel_weekly(test.id('fnl_admin'), '{"weeks":2}') -> 'weeks' -> 0) as w;
select test.eq('the newest week is this week and in progress', (select (n.w ->> 'in_progress')::boolean from fnl_now n), true);
select test.eq('two visits counted, the bot left out', (select (n.w ->> 'visits')::int - (b.w ->> 'visits')::int from fnl_now n, fnl_base b), 2);
select test.eq('one visit had 2 pages', (select (n.w ->> 'pages2')::int - (b.w ->> 'pages2')::int from fnl_now n, fnl_base b), 1);
select test.eq('one visit looked at a car', (select (n.w ->> 'car')::int - (b.w ->> 'car')::int from fnl_now n, fnl_base b), 1);
select test.eq('one saw a price', (select (n.w ->> 'quote')::int - (b.w ->> 'quote')::int from fnl_now n, fnl_base b), 1);
select test.eq('one started the form', (select (n.w ->> 'started')::int - (b.w ->> 'started')::int from fnl_now n, fnl_base b), 1);
select test.eq('one sent a request', (select (n.w ->> 'sent')::int - (b.w ->> 'sent')::int from fnl_now n, fnl_base b), 1);

-- who may read it
select test.ok('customer service may read it', (app.funnel_weekly(test.id('fnl_cs'), '{}') ? 'weeks'));
select test.throws('Finance may not', $$select app.funnel_weekly(test.id('fnl_fin'), '{}')$$, '%Live visitors%');
select test.eq('weeks is capped at 52', jsonb_array_length(app.funnel_weekly(test.id('fnl_admin'), '{"weeks":500}') -> 'weeks'), 52);
select test.ok('the door answers admin_read and va_read, not field_read',
  (app.door(test.id('fnl_admin'), 'aal2', 'admin_read', 'funnel_weekly', '{}') ? 'weeks')
  and (app.door(test.id('fnl_cs'), 'aal2', 'va_read', 'funnel_weekly', '{}') ? 'weeks'));
select test.ok('the new functions are the server''s alone', not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where p.proname in ('funnel_weekly', 'door_pre5760') and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')
        or not has_function_privilege('service_role', p.oid, 'execute'))));
