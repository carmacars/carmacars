-- 7711 (REQ-1391, Dec 25 2026): the agents' 5-minute check (app.agent_sweep) reached the 8 second limit of the database on every try
-- from 05:15 UTC on, so no agent got new work.
--   1. 7563 tied two counts to each To do (the types an agent never finishes, and the 20 To dos a day of a role), so both were read
--      again for every To do: 40 s on the live data. They are read once now: 0.2 s, with the same To dos in the same order.
--   2. The field agent is switched on by the rule of 7567. Its academy was passed at 05:14 UTC, minutes after 7567 had looked.
-- No applied migration is edited: the function is patched from its live definition.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7711: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- one patch for both counts: each part of the text appears once
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure,
  $o$or t.task_type not in (select t2.task_type from agent_escalations e2$o$,
  $n$or (tr.to_role, t.task_type) not in (select e2.role, t2.task_type from agent_escalations e2   -- 7711: read once$n$ || E'\n                               ');
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure,
  $o$where e2.source = 'todo' and e2.role = tr.to_role and$o$, $n$where e2.source = 'todo' and$n$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure,
  $o$group by t2.task_type having$o$, $n$group by e2.role, t2.task_type having$n$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure,
  $o$(select count(*) from agent_escalations e3 where e3.source = 'todo' and e3.role = tr.to_role$o$,
  $n$tr.to_role not in (select e3.role from agent_escalations e3 where e3.source = 'todo'$n$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure,
  $o$at time zone 'America/Toronto')) < 20$o$, $n$at time zone 'America/Toronto') group by e3.role having count(*) >= 20)$n$);

-- the rules of app.agent_set_role (6150) stay: its own active Admin account and every academy section passed, else it stays off
update agent_roles r set enabled = true, updated_at = now(), note = coalesce(r.note, 'Switched on by 7711 (REQ-1330)')
 where r.role = 'field' and not r.enabled and r.user_id is not null and app.user_is_admin(r.user_id)
   and (select (a ->> 'sections')::integer > 0 and (a ->> 'passed')::integer >= (a ->> 'sections')::integer from (select app.agent_academy('field', r.user_id) a) x);
