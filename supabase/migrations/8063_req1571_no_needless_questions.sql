-- 8063 (REQ-1571; the owner, Jan 2 2027: "I'm still getting notifications asking me to do stuff that the agents can totally do on their own",
-- "Jamal is working full-time ... He will always be available on standby").
-- 1. A question to a person about a message limit, a fact the customer knows, or who takes a field job goes back to the agents, twice, with
--    what to do. After that it is asked as before, so nothing is dropped. Safety, money, damage, a licence and an upset customer never wait.
-- 2. The field agent read "On shift: nobody" and asked who takes a job. The default field person is always available.
-- Undo: create or replace the two functions as 8011 and 8023 left them.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_sig);
begin
  if position(p_old in v) = 0 then raise exception '8063: % has no "%"', p_sig, p_old; end if;
  execute replace(v, p_old, p_new);
end $$;

create function app.agent_not_for_a_person(p_block text, p_text text) returns boolean
language sql immutable set search_path = public, app, pg_temp as $$
  select not app.agent_never_waits(p_block, p_text)
     and coalesce(p_text, '') !~* '(licen[cs]e|\mupset|unhappy|complain|stolen|theft|\mcash\M|\$ ?[0-9]|\mcosts?\M|\mpays?\M|\mpaid\M|\mcharge)' and (coalesce(p_block, '') = 'nobody_on_shift' or coalesce(p_text, '') ~*
    '(text limit|message limit|limit on (texts|messages)|already (texted|wrote)|(person|someone)( on our team| here)? (wrote|texted|spoke)|refused (my|the|our) (text|message|reply)|send nothing|date of birth|birth ?date|\mDOB\M|\mon shift|who (takes|will take|can take|meets|will meet)|can you take the)')
$$;
revoke all on function app.agent_not_for_a_person(text, text) from public, anon, authenticated;
grant execute on function app.agent_not_for_a_person(text, text) to service_role;

select pg_temp.patch_fn((select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = 'agent_ask_person'),
  $o$  if jsonb_typeof(p_args -> 'ask') is distinct from 'object' and (v_block = 'car_not_recorded'$o$,
  $n$  if e.waits < 2 and (jsonb_typeof(p_args -> 'ask') = 'object' or v_block = 'nobody_on_shift')
     and app.agent_not_for_a_person(v_block, concat_ws(' ', v_text, p_args -> 'ask' ->> 'question', p_args -> 'ask' ->> 'advice')) then   -- 8063
    chk := app.api_key_check(p_hash, 'admin:write', 'agent_finish', p_args - 'summary' - 'ask', p_client);
    if not (chk ->> 'ok')::boolean then return chk; end if;
    update agent_escalations set status = 'queued', claimed_by = null, attempts = 0, waits = waits + 1, not_before = now() + interval '5 minutes', outcome = v_text,
           detail = left(detail, 5000) || E'\nSent back by the site: this is not a question for a person. Ask the customer for a missing fact, give field jobs to the default field person (always available), hand to the agent who can ("to"), or wait: a text limit ends by itself.'
     where id = e.id;
    return jsonb_build_object('ok', true, 'number', e.number, 'status', 'queued', 'actions', 0, 'todo', null);
  end if;
  if jsonb_typeof(p_args -> 'ask') is distinct from 'object' and (v_block = 'car_not_recorded'$n$);

select pg_temp.patch_fn('app.agent_shift_lines(timestamptz)'::regprocedure, $o$select E'\nOn shift, Toronto time$o$,
  $n$select coalesce(E'\nDefault field person, full time and always available, on a shift or not (give every field job to them, ask nobody who takes it): '
         || (select format('%s (%s)', coalesce(nullif(btrim(d.full_name), ''), 'Field staff'), d.id) from users d where d.id = app.field_default_person(p_now)), '')
      || E'\nOn shift, Toronto time$n$);
