-- 7562 (REQ-1330, Abbas Dec 24 2026: "Make sure you build the agents for every single type of staff, for every single build"):
-- field staff were the only staff type with no role agent (in-person and remote sales share the Sales agent).
--   1. The role 'field': a dispatcher for field staff. It starts switched off with no account, as the other six did; it takes the
--      academy path 'field' and an Admin switches it on (app.agent_set_role). What it hands back goes to the Fleet queue, where field
--      To dos already are (tasks have no field queue).
--   2. app.agent_todo_role(type, queue): the agent of a To do. The field types go to the field agent and a booking request to
--      Sales (it has the offer tools; Abbas Dec 21: "Keep it sending"). While that agent is off, the queue's own agent has them.
--   3. The words of a staff request that are about field work name the field agent; a customer's words never do (that agent has no
--      way to write to a customer). While it is off, Fleet has the request.
--   4. schedule_detail, a connector tool: the detail job of a returned car, once, never in the past or while the car is out.
--   5. The site refuses the field agent every confirmed write except assign_field_job, schedule_detail and complete_todo, so it
--      can never record a pickup or a return, or write to a renter.
-- The keys need no change: app.agent_setup_make (6341) makes and revokes keys only for the roles it is given.
-- No applied migration is edited: live functions are patched or wrapped. SCHEMA_MARKER 7563.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7562: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. the role
alter table agent_roles drop constraint agent_roles_role_check;
alter table agent_roles add constraint agent_roles_role_check check (role in ('cs', 'sales', 'fleet', 'finance', 'growth', 'admin', 'field'));
insert into agent_roles (role, label, queue) values ('field', 'Field dispatch', 'fleet') on conflict (role) do nothing;

-- ================================================================ 2. the agent of a To do
create function app.agent_todo_role(p_type text, p_queue text) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce((select r.role from agent_roles r
                    where r.enabled and r.user_id is not null
                      and r.role = case when p_type = 'booking_request' then 'sales'
                                        when p_type in ('job_unacknowledged', 'schedule_detail', 'schedule_handover', 'handover_details', 'field_jobs_no_shift',
                                                        'field_receipt_missing', 'field_job_problem', 'field_clock_open', 'field_shift_no_one',
                                                        'field_shift_unclaimed', 'field_slot_unclaimed') then 'field' end), p_queue)
$$;

-- ================================================================ 3. the words of a request
select pg_temp.patch_fn('app.agent_role_for(text)'::regprocedure, $o$  select case
$o$, $n$  select case
    when p_text ~* '(field (job|staff|shift|person|people)|\mdetailers?\M|(schedule|book|assign) (a|the) detail\M|who is on shift|nobody on (the )?shift)' then 'field'
$n$);
-- a customer's words: never the field agent. A staff or owner request: Fleet while the field agent is off.
create function app.agent_role_from(p_text text, p_customer boolean) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when x.r = 'field' and (p_customer or not exists (select 1 from agent_roles a where a.role = 'field' and a.enabled and a.user_id is not null)) then 'fleet' else x.r end
    from (select app.agent_role_for(p_text) as r) x
$$;
select pg_temp.patch_fn('app.agent_chat_escalated()'::regprocedure, $o$app.agent_role_for(coalesce(new.human_reason, ''))$o$, $n$app.agent_role_from(coalesce(new.human_reason, ''), true)$n$);
select pg_temp.patch_fn('app.agent_auto_reply_handoff()'::regprocedure, $o$app.agent_role_for(coalesce(new.question, ''))$o$, $n$app.agent_role_from(coalesce(new.question, ''), true)$n$);
select pg_temp.patch_fn('app.agent_tell(uuid, text, text)'::regprocedure, $o$app.agent_role_for(v_text)$o$, $n$app.agent_role_from(v_text, false)$n$);
select pg_temp.patch_fn(p.oid::regprocedure, $o$app.agent_role_for(v_text)$o$, $n$app.agent_role_from(v_text, false)$n$)
  from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = 'agent_wa_inbound';

-- who is on a shift today and the next 2 days: put in the field agent's items (assign_field_job needs one of them)
create function app.agent_shift_lines(p_now timestamptz) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select E'\nOn shift, Toronto time (assign_field_job takes the id): ' || coalesce(string_agg(x.line, '; ' order by x.starts_at), 'nobody today or in the next 2 days')
    from (select s.starts_at, format('%s (%s) %s to %s', coalesce(nullif(btrim(u.full_name), ''), 'Field staff'), u.id,
                   to_char(s.starts_at at time zone 'America/Toronto', 'Dy Mon FMDD FMHH12:MI a.m.'), to_char(s.ends_at at time zone 'America/Toronto', 'FMHH12:MI a.m.')) as line
            from field_shift_plans s join users u on u.id = s.staff_id and u.status = 'active'
           where s.cancelled_at is null and s.ends_at > p_now and s.starts_at < p_now + interval '3 days'
           order by s.starts_at limit 12) x
$$;

-- ================================================================ 4. schedule a detail
-- p: {vehicle, booking? (CC-... or id), scheduled_at, instructions?}. The job has nobody yet: assign_field_job gives it to a person on shift.
create function app.schedule_detail(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_b bookings;
  v_car uuid := case when p ->> 'vehicle_id' ~* '^[0-9a-f-]{36}$' then (p ->> 'vehicle_id')::uuid end;
  v_at timestamptz := nullif(p ->> 'scheduled_at', '')::timestamptz;
  v_id uuid;
begin
  if not app.user_runs_fleet(p_by) then raise exception 'Only Fleet or an Admin dispatches a field job' using errcode = '42501'; end if;
  if nullif(btrim(coalesce(p ->> 'booking', '')), '') is not null then
    select * into v_b from bookings b where b.booking_number = upper(btrim(p ->> 'booking')) or b.id::text = lower(btrim(p ->> 'booking'));
    if v_b.id is null then raise exception 'No booking %', left(p ->> 'booking', 40) using errcode = 'P0002'; end if;
    if v_car is not null and v_car <> v_b.vehicle_id then raise exception 'That is not the car of booking %', v_b.booking_number using errcode = '23514'; end if;
    v_car := v_b.vehicle_id;
  end if;
  perform 1 from vehicles v where v.id = v_car and v.retired_at is null for update;   -- one at a time for a car
  if not found then raise exception 'Give the car (vehicle_id) or its booking' using errcode = '22023'; end if;
  if v_at is null or v_at < now() then raise exception 'Give a time that has not passed' using errcode = '22023'; end if;
  if v_at > now() + interval '14 days' then raise exception 'A detail is scheduled at most 14 days ahead' using errcode = '22023'; end if;
  if exists (select 1 from field_jobs j where j.vehicle_id = v_car and j.kind = 'detail' and j.status in ('scheduled', 'acknowledged', 'in_progress')) then
    raise exception 'This car already has an open detail job: assign that one (list_field_jobs)' using errcode = '23514';
  end if;
  -- the car is with us then: nobody has it now with no return before the detail, and no rental covers the time
  if exists (select 1 from bookings b where b.vehicle_id = v_car and not coalesce(b.is_placeholder, false)
               and ((b.status::text = 'on_rent' and b.checked_in_at is null) or (b.status::text = 'confirmed' and v_at >= b.pickup_at and v_at < b.return_at))
               and not (b.status::text = 'on_rent' and v_at > b.return_at and b.return_at > now())) then
    raise exception 'The car is with a renter at that time' using errcode = '23514';
  end if;
  v_id := app.create_field_job('detail', v_car, v_at, p_by, v_b.id, null, null, left(nullif(btrim(coalesce(p ->> 'instructions', '')), ''), 500));
  if v_b.id is not null then perform app.resolve_tasks(array['schedule_detail'], v_b.id, p_by, 'The detail is scheduled', false); end if;
  return jsonb_build_object('id', v_id, 'kind', 'detail', 'scheduled_at', v_at, 'car', app.vehicle_name(v_car), 'booking_number', v_b.booking_number);
end $$;

do $$
declare d text := pg_get_functiondef('app.door(uuid, text, text, text, jsonb)'::regprocedure);
begin
  if position(E'AS $function$\nbegin\n' in d) = 0 then raise exception 'app.door does not start with begin: add the branch by hand'; end if;
  execute replace(d, E'AS $function$\nbegin\n', E'AS $function$\nbegin\n'
    || E'  if p_call = ''ops_do'' and p_name = ''schedule_detail'' then\n    perform app.door_begin(p_user, p_aal);\n'
    || E'    return app.schedule_detail(p_user, coalesce(p, ''{}''::jsonb) - ''_va'');\n  end if;\n');
end $$;
alter function app.api_action(text) rename to api_action_pre7562;
create function app.api_action(p_tool text) returns jsonb
language sql immutable set search_path = public, app, pg_temp as $$
  select case p_tool
    when 'schedule_detail' then '{"call":"ops_do","name":"schedule_detail","target":"none"}'::jsonb
    else app.api_action_pre7562(p_tool) end
$$;

-- ================================================================ 5. what the field agent may confirm
alter function app.agent_guard(text, text, boolean) rename to agent_guard_pre7562;
create function app.agent_guard(p_hash text, p_tool text, p_confirm boolean) returns text
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if coalesce(p_confirm, false) and p_tool not in ('assign_field_job', 'schedule_detail', 'complete_todo')
     and exists (select 1 from api_keys k join agent_roles ar on ar.user_id = k.user_id where k.key_hash = p_hash and k.revoked_at is null and ar.role = 'field') then
    return 'The field agent only assigns a field job, schedules a detail and completes a To do. Hand this back to a person.';
  end if;
  return app.agent_guard_pre7562(p_hash, p_tool, p_confirm);
end $$;

revoke all on function app.agent_todo_role(text, text), app.agent_role_from(text, boolean), app.agent_shift_lines(timestamptz), app.schedule_detail(uuid, jsonb),
  app.api_action(text), app.api_action_pre7562(text), app.agent_guard(text, text, boolean), app.agent_guard_pre7562(text, text, boolean) from public, anon, authenticated;
grant execute on function app.agent_todo_role(text, text), app.agent_role_from(text, boolean), app.agent_shift_lines(timestamptz), app.schedule_detail(uuid, jsonb),
  app.api_action(text), app.api_action_pre7562(text), app.agent_guard(text, text, boolean), app.agent_guard_pre7562(text, text, boolean) to service_role;
