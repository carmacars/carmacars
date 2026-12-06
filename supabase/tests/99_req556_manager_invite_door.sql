-- 5993 (REQ-556): the website's call to manager_invite_account reaches the database function, for the service role only.
select test.suite('99 req556 manager invite door (5993)');
select test.ok('manager invite: public entry exists', to_regprocedure('public.manager_invite_account(uuid, jsonb)') is not null);
select test.ok('manager invite: the service role may call it', has_function_privilege('service_role', 'public.manager_invite_account(uuid, jsonb)', 'execute'));
select test.ok('manager invite: visitors and signed-in users may not', not has_function_privilege('anon', 'public.manager_invite_account(uuid, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.manager_invite_account(uuid, jsonb)', 'execute'));
