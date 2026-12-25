-- 7567 (REQ-1330): every car owner's message goes to the Customer service agent. app.agent_sweep (7293, 7563) chose the role by words, so
-- an owner who wrote "rate", "price" or "offer" was sent to Sales, whose brief knows nothing about owners.
-- No applied migration is edited: the function is patched from its live definition.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7567: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure, $o$case when x.kind = 'e' then 'cs'$o$, $n$case when x.kind in ('e', 'o') then 'cs'$n$);

-- 2. the field agent on (Abbas Dec 24 2026: "Make sure every single agent is live and working"). The rules of app.agent_set_role (6150) stay:
--    its own active Admin account, and every section of its academy passed with that account. Otherwise it stays off.
update agent_roles r set enabled = true, updated_at = now(), note = coalesce(r.note, 'Switched on by 7567 (REQ-1330)')
 where r.role = 'field' and not r.enabled and r.user_id is not null and app.user_is_admin(r.user_id)
   and (select (a ->> 'sections')::integer > 0 and (a ->> 'passed')::integer >= (a ->> 'sections')::integer from (select app.agent_academy('field', r.user_id) a) x);
