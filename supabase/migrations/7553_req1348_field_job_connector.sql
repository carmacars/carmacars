-- 7553 (REQ-1348, Dec 24 2026: agents can fix a wrong field job): the Admin connector could give a field job to a person, but
-- not take it off them or cancel it.
--   cancel_field_job (id, reason) and unassign_field_job (id, reason, tell): the rules of the Field jobs screen
--   (app.cancel_field_job, app.assign_field_job with nobody). The preview names the job, its booking, its time, who holds it
--   now and who is told. A job that is done, cancelled or started is refused in plain words.
-- No applied migration is edited: the functions are wrapped.
-- SCHEMA_MARKER 7553.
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

-- ================================================================ 1. the write
create function app.field_job_fix(p_user uuid, p_do text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  j field_jobs;
  v_reason text := nullif(btrim(coalesce(p ->> 'reason', '')), '');
  v_holder text;
  v_event bigint;
  v_told text;
  v_job text;
begin
  perform app.assert_admin(p_user);
  select * into j from field_jobs where id::text = lower(btrim(p ->> 'id')) for update;
  if j.id is null then raise exception 'No field job has this id: take it from list_field_jobs' using errcode = 'P0002'; end if;
  v_holder := (select coalesce(nullif(btrim(u.full_name), ''), 'the person who has it') from users u where u.id = j.assigned_to);
  if j.status = 'done' then raise exception 'This job is done: it cannot be cancelled or taken off anyone' using errcode = '23514'; end if;
  if j.status = 'cancelled' then raise exception 'This job is already cancelled' using errcode = '23514'; end if;
  if j.status = 'in_progress' then
    raise exception 'This job has started%: call them first, then cancel it on the Field jobs screen', coalesce(' and ' || v_holder || ' is on it', '') using errcode = '23514';
  end if;
  v_event := coalesce((select max(e.id) from app_events e), 0);
  if p_do = 'cancel' then
    if v_reason is null then raise exception 'Give the reason for cancelling the job' using errcode = '22023'; end if;
    perform app.cancel_field_job(j.id, p_user, v_reason);
  else
    if j.assigned_to is null then raise exception 'Nobody has this job, so there is nobody to take it off' using errcode = '23514'; end if;
    -- as the Field jobs screen: they are told only when asked to (tell)
    perform app.field_assign_do(p_user, 'field_job_unassign', jsonb_build_object('id', j.id, 'tell', coalesce((p ->> 'tell')::boolean, false)));
    if v_reason is not null then
      insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
      values (p_user, 'field_job_unassign', 'field_jobs', j.id::text, jsonb_build_object('taken_off', j.assigned_to, 'reason', v_reason));
    end if;
  end if;
  -- who is told: read from the events this change made, never guessed
  select string_agg(distinct u.full_name, ', ') into v_told
    from app_events e join users u on u.id::text = e.payload ->> 'recipient_user_id'
   where e.id > v_event and e.entity = 'field_job' and e.entity_id = j.id
     and exists (select 1 from notification_catalogue c where c.code = e.code and c.is_enabled);
  v_job := initcap(left(replace(j.kind, '_', ' '), 1)) || substr(replace(j.kind, '_', ' '), 2)
    || coalesce(' for booking ' || (select b.booking_number from bookings b where b.id = j.booking_id), '')
    || coalesce(', ' || app.vehicle_name(j.vehicle_id), '') || ', ' || app.fmt_at(j.scheduled_at);
  return jsonb_build_object('id', j.id, 'job', v_job, 'held_by', v_holder,
    'told', coalesce(v_told, 'nobody'),
    'summary', v_job || case when p_do = 'cancel' then ': cancelled. ' || coalesce('It was ' || v_holder || '''s job. ', 'Nobody had it. ')
                             else ': taken off ' || v_holder || ', nobody has it now. ' end
               || case when v_told is not null then v_told || ' is told.'
                       when p_do = 'unassign' then 'Nobody is told: add tell: true to send ' || v_holder || ' the message.'
                       else 'Nobody is told.' end);
end $$;
revoke all on function app.field_job_fix(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function app.field_job_fix(uuid, text, jsonb) to service_role;

create function pg_temp.door_add(p_branch text) returns void
language plpgsql as $f$
declare d text := pg_get_functiondef('app.door(uuid, text, text, text, jsonb)'::regprocedure);
begin
  if position(E'AS $function$\nbegin\n' in d) = 0 then raise exception 'app.door does not start with begin: add the branch by hand'; end if;
  execute replace(d, E'AS $function$\nbegin\n', E'AS $function$\nbegin\n' || p_branch);
end $f$;
select pg_temp.door_add($b$  if p_call = 'admin_do' and p_name in ('field_job_fix_cancel', 'field_job_fix_unassign') then
    perform app.door_begin(p_user, p_aal);
    return app.field_job_fix(p_user, replace(p_name, 'field_job_fix_', ''), coalesce(p, '{}'::jsonb));
  end if;
$b$);

-- ================================================================ 2. the connector: the action and what the preview shows
alter function app.api_action(text) rename to api_action_pre7553;
create function app.api_action(p_tool text) returns jsonb
language sql immutable set search_path = public, app, pg_temp as $$
  select case p_tool
    when 'cancel_field_job' then '{"call":"admin_do","name":"field_job_fix_cancel","target":"field_job_fix"}'::jsonb
    when 'unassign_field_job' then '{"call":"admin_do","name":"field_job_fix_unassign","target":"field_job_fix"}'::jsonb
    else app.api_action_pre7553(p_tool) end
$$;
select pg_temp.copy_grants('app.api_action(text)'::regprocedure, 'app.api_action_pre7553(text)'::regprocedure);

alter function app.api_target(text, jsonb) rename to api_target_pre7553;
create function app.api_target(p_target text, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if p_target = 'field_job_fix' then
    return (select jsonb_build_object('id', j.id, 'kind', j.kind, 'booking_number', (select b.booking_number from bookings b where b.id = j.booking_id),
                     'car', app.vehicle_name(j.vehicle_id), 'scheduled_at', j.scheduled_at, 'time', app.fmt_at(j.scheduled_at), 'status', j.status,
                     'held_by', (select u.full_name from users u where u.id = j.assigned_to), 'cancel_reason', j.cancel_reason)
              from field_jobs j where j.id::text = lower(btrim(p ->> 'id')));
  end if;
  return app.api_target_pre7553(p_target, p);
end $$;
select pg_temp.copy_grants('app.api_target(text, jsonb)'::regprocedure, 'app.api_target_pre7553(text, jsonb)'::regprocedure);

-- ================================================================ privileges: the server only
revoke all on function app.api_action_pre7553(text), app.api_target_pre7553(text, jsonb) from public, anon, authenticated;
grant execute on function app.api_action_pre7553(text), app.api_target_pre7553(text, jsonb) to service_role;
