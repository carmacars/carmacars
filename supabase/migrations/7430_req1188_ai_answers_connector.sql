-- 7430 (REQ-1188, REQ-1182, owner Dec 15 2026: "I want to be the first result and the first suggestion from AI", "I want to
-- show up for every AI, not just ChatGPT"): the weekly AI answer check (7221) and the AI bot visits (7222) were only on
-- Admin > Settings > Search, so the growth agent, which has no sign-in there, could not run the check and no week was recorded.
--   1. ai_answers (connector, read): the share by week and engine, and each AI bot's visits of the last 7 days.
--   2. record_ai_answers (connector, write): one run of the 30 questions on one engine, as the Admin screen records it.
-- No applied migration is edited: the functions are wrapped.
-- SCHEMA_MARKER 7430.
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- ================================================================ 1. the write: only what was asked, then the door, the action and what the preview shows
create function app.ai_check_run(p_user uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_today date := (now() at time zone 'America/Toronto')::date;
  v_day date;
  v_checked integer;
begin
  perform app.assert_admin(p_user);
  v_day := coalesce((p ->> 'day')::date, v_today);
  if v_day > v_today then raise exception 'The day is in the future' using errcode = '22023'; end if;
  if jsonb_typeof(p -> 'checked') is distinct from 'number' or (p ->> 'checked')::numeric not in (select generate_series(1, 30)) then
    raise exception 'checked: how many questions were asked, from 1 to 30' using errcode = '22023';
  end if;
  v_checked := (p ->> 'checked')::numeric::integer;
  if jsonb_typeof(p -> 'cited') is distinct from 'array' or exists (
       select 1 from jsonb_array_elements(case when jsonb_typeof(p -> 'cited') = 'array' then p -> 'cited' else '[]'::jsonb end) e
        where jsonb_typeof(e) <> 'number' or e::text::numeric not in (select generate_series(1, v_checked))) then
    raise exception 'cited: the numbers of the questions whose answer named us, each from 1 to checked ([] when none did)' using errcode = '22023';
  end if;
  -- the same engine and day again replaces the run
  delete from app.ai_answer_checks where engine = p ->> 'engine' and checked_on = v_day;
  return app.ai_check_record(p_user, jsonb_build_object('engine', p ->> 'engine', 'day', v_day, 'cited', p -> 'cited', 'checked', v_checked));
end $$;
revoke all on function app.ai_check_run(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.ai_check_run(uuid, jsonb) to service_role;

create function pg_temp.door_add(p_branch text) returns void
language plpgsql as $f$
declare d text := pg_get_functiondef('app.door(uuid, text, text, text, jsonb)'::regprocedure);
begin
  if position(E'AS $function$\nbegin\n' in d) = 0 then raise exception 'app.door does not start with begin: add the branch by hand'; end if;
  execute replace(d, E'AS $function$\nbegin\n', E'AS $function$\nbegin\n' || p_branch);
end $f$;
select pg_temp.door_add($b$  if p_call = 'admin_do' and p_name = 'ai_check_record' then
    perform app.door_begin(p_user, p_aal);
    return app.ai_check_run(p_user, coalesce(p, '{}'::jsonb));
  end if;
$b$);

alter function app.api_action(text) rename to api_action_pre7430;
create function app.api_action(p_tool text) returns jsonb
language sql immutable set search_path = public, app, pg_temp as $$
  select case p_tool
    when 'record_ai_answers' then '{"call":"admin_do","name":"ai_check_record","target":"ai_answers"}'::jsonb
    else app.api_action_pre7430(p_tool) end
$$;
select pg_temp.copy_grants('app.api_action(text)'::regprocedure, 'app.api_action_pre7430(text)'::regprocedure);

alter function app.api_target(text, jsonb) rename to api_target_pre7430;
create function app.api_target(p_target text, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if p_target = 'ai_answers' then
    return (select jsonb_build_object('engine', p ->> 'engine', 'last_run', max(c.checked_on),
                                      'last_cited', count(*) filter (where c.cited), 'last_asked', count(*))
              from app.ai_answer_checks c
             where c.engine = p ->> 'engine' and c.checked_on = (select max(x.checked_on) from app.ai_answer_checks x where x.engine = p ->> 'engine'));
  end if;
  return app.api_target_pre7430(p_target, p);
end $$;
select pg_temp.copy_grants('app.api_target(text, jsonb)'::regprocedure, 'app.api_target_pre7430(text, jsonb)'::regprocedure);

-- ================================================================ 2. the read
alter function app.api_call(text, text, jsonb, text) rename to api_call_pre7430;
create function app.api_call(p_hash text, p_tool text, p_args jsonb, p_client text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a jsonb := case when jsonb_typeof(p_args) = 'object' then p_args else '{}'::jsonb end;
  chk jsonb;
  k api_keys;
  v_result jsonb;
begin
  if p_tool is distinct from 'ai_answers' then return app.api_call_pre7430(p_hash, p_tool, p_args, p_client); end if;
  chk := app.api_key_check(p_hash, 'admin:read', p_tool, a, p_client);
  if not (chk ->> 'ok')::boolean then return chk; end if;
  k := jsonb_populate_record(null::api_keys, chk -> 'key');
  perform app.door_begin(k.user_id, 'aal2');
  begin
    v_result := jsonb_build_object('weeks', app.ai_check_weeks(k.user_id), 'bots_7_days', app.ai_bot_week(k.user_id));
  exception when others then
    insert into api_calls (key_id, user_id, tool, target, args, ok, error, client) values (k.id, k.user_id, p_tool, p_tool, a, false, left(sqlerrm, 500), left(p_client, 64));
    return jsonb_build_object('ok', false, 'status', case sqlstate when '42501' then 403 else 400 end, 'error', sqlerrm);
  end;
  insert into api_calls (key_id, user_id, tool, target, args, ok, client) values (k.id, k.user_id, p_tool, p_tool, a, true, left(p_client, 64));
  return jsonb_build_object('ok', true, 'result', v_result);
end $$;
select pg_temp.copy_grants('app.api_call(text, text, jsonb, text)'::regprocedure, 'app.api_call_pre7430(text, text, jsonb, text)'::regprocedure);

-- ================================================================ privileges: the server only
revoke all on function app.api_action_pre7430(text), app.api_target_pre7430(text, jsonb), app.api_call_pre7430(text, text, jsonb, text) from public, anon, authenticated;
grant execute on function app.api_action_pre7430(text), app.api_target_pre7430(text, jsonb), app.api_call_pre7430(text, text, jsonb, text) to service_role;
