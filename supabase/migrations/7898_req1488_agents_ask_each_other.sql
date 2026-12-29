-- REQ-1488 (the owner, Dec 29: "Most of the stuff can be figured out by the agents themselves or by them asking other agents."). 7894 passed
-- only customers' conversations to another agent, so every To do and staff item still became "An agent needs a person". Those are passed too,
-- and Finance can be asked. It is still passed once: what comes back from the second agent is a real hand-back.
do $$
declare
  d text := pg_get_functiondef('app.agent_op_pre7293(text,text,jsonb,text)'::regprocedure);
  o text := $o$a ->> 'to' in ('cs', 'sales', 'fleet') and a ->> 'to' <> e.role and e.source in ('inbox', 'chat', 'auto_reply')$o$;
begin
  if (length(d) - length(replace(d, o, ''))) / length(o) <> 1 then raise exception '7898: the pass-on step is not where it was'; end if;
  execute replace(d, o, $n$a ->> 'to' in ('cs', 'sales', 'fleet', 'finance') and a ->> 'to' <> e.role and e.source in ('inbox', 'chat', 'auto_reply', 'todo', 'staff')$n$);
end $$;
