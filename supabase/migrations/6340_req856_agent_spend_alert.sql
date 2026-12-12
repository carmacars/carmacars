-- 6340 (REQ-856): the role agents' runner reports its monthly API spend. At 75% (warn) and 90% (pause) of the plan's credit it
-- calls the runner step "spend", which opens one To do in the Admin queue for each level and credit period (dedupe), so the Admin
-- hears about it even when no item is waiting. The step works for an agent that is switched off. Tests: supabase/tests/99_req556_manager_invite_door.sql (REQ-781 block).
-- No applied migration is edited: app.agent_op is replaced with its own live definition, two texts added.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6340: the text to change was not found in %', p_sig; end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.agent_op(text, text, jsonb, text)'::regprocedure,
  $o$'academy', 'academy_submit') then$o$, $n$'academy', 'academy_submit', 'spend') then$n$);

select pg_temp.patch_fn('app.agent_op(text, text, jsonb, text)'::regprocedure,
  $o$  -- the academy: the next section of the role's path not passed yet$o$,
  $n$  -- the spend alert: one Admin To do for each level (warn, pause) and credit period
  if p_op = 'spend' then
    if a ->> 'level' not in ('warn', 'pause') then return jsonb_build_object('ok', false, 'status', 400, 'error', 'level must be warn or pause'); end if;
    v_task := app.raise_task('agent_handback',
      case when a ->> 'level' = 'pause' then 'Agents paused: the monthly API credit is nearly used' else 'Agents have used 75% of the monthly API credit' end,
      format('The %s agent runner reports $%s of the $%s monthly credit used (period from %s). %s', r.label,
        case when a ->> 'spent' ~ '^[0-9]{1,6}(\.[0-9]{1,4})?$' then a ->> 'spent' else '?' end,
        case when a ->> 'credit' ~ '^[0-9]{1,6}$' then a ->> 'credit' else '?' end,
        case when a ->> 'period' ~ '^[0-9-]{10}$' then a ->> 'period' else '?' end,
        case when a ->> 'level' = 'pause' then 'The agents take no new work until the credit resets or the Admin raises the limit; waiting items are handed to people.' else 'At 90% the agents pause.' end),
      null, null, null, null, null, null, null, case when a ->> 'level' = 'pause' then 'high' end,
      'agent_spend:' || (a ->> 'level') || ':' || case when a ->> 'period' ~ '^[0-9-]{10}$' then a ->> 'period' else '' end, 'admin', null, null);
    return jsonb_build_object('ok', true, 'todo', v_task);
  end if;
  -- the academy: the next section of the role's path not passed yet$n$);
