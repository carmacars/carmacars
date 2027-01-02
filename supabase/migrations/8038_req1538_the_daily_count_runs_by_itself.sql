-- 8038 (REQ-1538, the owner, Jan 1 2027: "There are way too many agent needs a person notifications"):
--   1. The day's count and its Tech To do ran only when the WhatsApp poster asked for its messages, so never while WhatsApp was not linked.
--      They now run every ten minutes from 8 pm to midnight Toronto. One To do and one summary a day, whoever runs it first. Nothing is
--      sent by this: the summary waits for the poster, as before.
--   2. An alert that is open with Tech also counts as the one alert of its booking: the next agent's hand-back is noted on it. When that one
--      asks a person, the alert moves from Tech to that person's list, so that somebody sees it.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '8038: % is not where it was: %', p_sig, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

-- two runs at once raise one To do
select pg_temp.patch_fn('app.agent_alerts_check(timestamptz)'::regprocedure, $o$begin
  if n <= 5 or$o$, $n$begin
  perform pg_advisory_xact_lock(hashtext('agent_alerts_check'));   -- 8038
  if n <= 5 or$n$);

-- who an alert is for: a person, the field person at the car, or Tech (the rules of 7962, in one place)
create function app.agent_alert_for(p_source text, p_block text, p_note text) returns text
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select case
    when app.agent_never_waits(p_block, p_note) then 'person'
    when app.agent_block_code(p_block, p_note) = 'car_not_recorded' or p_note ~* '(\modometer|not recorded|car (is )?still out|record the (pickup|return)|\mat the car\M)' then 'field'
    when app.agent_block_code(p_block, p_note) in ('tool_missing', 'records_differ', 'texts_off') and p_source not in ('inbox', 'chat', 'auto_reply', 'whatsapp') then 'tech'
    else 'person' end
$$;
revoke all on function app.agent_alert_for(text, text, text) from public, anon, authenticated;
grant execute on function app.agent_alert_for(text, text, text) to service_role;
select pg_temp.patch_fn('app.agent_op(text,text,jsonb,text)'::regprocedure,
  $o$if v_block = 'car_not_recorded' or v_text ~* '(\modometer|not recorded|car (is )?still out|record the (pickup|return)|\mat the car\M)' then$o$,
  $n$if app.agent_alert_for(e.source, v_block, v_text) = 'field' then   -- 8038$n$);
select pg_temp.patch_fn('app.agent_op(text,text,jsonb,text)'::regprocedure,
  $o$elsif v_block in ('tool_missing', 'records_differ', 'texts_off') and e.source not in ('inbox', 'chat', 'auto_reply', 'whatsapp') then$o$,
  $n$elsif app.agent_alert_for(e.source, v_block, v_text) = 'tech' then$n$);

-- what is at the car stays apart: it is the field person's. A person's alert is taken before one of Tech
select pg_temp.patch_fn('app.agent_note_handback(uuid,text)'::regprocedure, $o$and t.queue <> 'tech' and t.title$o$,
  $n$and (t.queue <> 'tech' or app.agent_alert_for(e.source, e.block, p_note) <> 'field') and t.title$n$);   -- 8038
select pg_temp.patch_fn('app.agent_note_handback(uuid,text)'::regprocedure, $o$order by t.created_at desc limit 1$o$, $n$order by (t.queue = 'tech'), t.created_at desc limit 1$n$);
select pg_temp.patch_fn('app.agent_op(text,text,jsonb,text)'::regprocedure, $o$  if v_task is null then return r; end if;
$o$, $n$  if v_task is null then return r; end if;
  if app.agent_alert_for(e.source, v_block, v_text) <> 'tech' then   -- 8038: noted on an alert Tech had, and this one asks a person
    update tasks set queue = (select a.queue from agent_roles a where a.role = e.role), title = left('An agent needs a person: ' || e.title, 200), updated_at = now()
     where id = v_task and related_id is distinct from e.id and related_table = 'agent_escalations' and queue = 'tech';
  end if;
$n$);

-- 8 pm to midnight in Toronto is 0:00 to 5:00 UTC in summer and winter together; before 8 pm the function does nothing
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('carmacars-agent-day', '*/10 0-4 * * *', $q$select app.agent_wa_digest()$q$);
  end if;
end $$;
