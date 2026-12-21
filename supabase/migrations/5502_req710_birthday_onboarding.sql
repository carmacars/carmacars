-- 5502 (REQ-710, Dec 4): staff enter their own birthday as part of their onboarding; an Admin no longer sets it.
-- The owner, Dec 2: "it doesn't seem like staff are forced to enter their birthday anywhere, because it seems like they have to
-- set a birthday for each employee, which is the wrong workflow. Staff should be setting their own birthdays, and they should be
-- told to submit their own birthdays, part of their onboarding."
--   1. app.staff_onboarding_state: a person not yet approved who has no birthday is held at the step "birthday", right before
--      the approval; "Birthday" joins what they wait on (the Approvals card and the Welcome page say so). Approved people are
--      not held again. Month and day only, no year (4600).
--   2. app.staff_whatsapp_approve (the one-press approval) refuses while the birthday is missing. app.staff_onboarding_approve
--      already refuses outside the approval step.
--   3. app.staff_welcome: a last step "birthday" with the form on the page.
--   4. app.staff_birthday_save: only the person's own birthday; an Admin no longer sets someone else's.
--   5. Saving a birthday refreshes the onboarding (the approval To do appears as soon as nothing else waits).
-- No applied migration is edited: the functions are wrapped.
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

create function app.staff_has_birthday(p_user uuid) returns boolean
language sql stable security definer set search_path = public, app as $$
  select coalesce((select sp.birthday_month is not null and sp.birthday_day is not null from staff_profiles sp where sp.user_id = p_user), false)
$$;

-- ================================================================ 1. the onboarding step
alter function app.staff_onboarding_state(uuid) rename to staff_onboarding_state_pre5502;
create function app.staff_onboarding_state(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare
  v jsonb := app.staff_onboarding_state_pre5502(p_user);
  v_has boolean;
  v_need boolean;
begin
  if not coalesce((v ->> 'member')::boolean, false) then return v; end if;
  v_has := app.staff_has_birthday(p_user);
  v_need := not v_has and not coalesce((v ->> 'approved')::boolean, false) and not coalesce((v ->> 'exempt')::boolean, false);
  if not v_need then return v || jsonb_build_object('birthday', v_has, 'birthday_required', false); end if;
  return v || jsonb_build_object('birthday', false, 'birthday_required', true,
    'step', case when v ->> 'step' = 'approval' then 'birthday' else v ->> 'step' end,
    'waiting_on', coalesce((select jsonb_agg(x) from jsonb_array_elements(v -> 'waiting_on') x
                             where v ->> 'step' <> 'approval' or (x #>> '{}') not like 'Approval%' and (x #>> '{}') not like 'Asking again%'), '[]'::jsonb)
                  || to_jsonb('Your birthday (month and day)'::text),
    'done', false);
end $$;
select pg_temp.copy_grants('app.staff_onboarding_state(uuid)'::regprocedure, 'app.staff_onboarding_state_pre5502(uuid)'::regprocedure);

-- ================================================================ 2. the one-press approval
alter function app.staff_whatsapp_approve(uuid, jsonb) rename to staff_whatsapp_approve_pre5502;
create function app.staff_whatsapp_approve(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare v_user uuid := nullif(p ->> 'user', '')::uuid;
begin
  perform app.assert_admin(p_by);
  if v_user is not null and v_user <> p_by and exists (select 1 from staff_profiles where user_id = v_user)
     and coalesce((app.staff_onboarding_state(v_user) ->> 'birthday_required')::boolean, false) then
    raise exception '% cannot be approved yet. Waiting on: their birthday (they enter it on their Welcome page)', app.staff_display_name(v_user) using errcode = '23514';
  end if;
  return app.staff_whatsapp_approve_pre5502(p_by, p);
end $$;
select pg_temp.copy_grants('app.staff_whatsapp_approve(uuid, jsonb)'::regprocedure, 'app.staff_whatsapp_approve_pre5502(uuid, jsonb)'::regprocedure);

-- ================================================================ 3. Welcome: the last step
alter function app.staff_welcome(uuid) rename to staff_welcome_pre5502;
create function app.staff_welcome(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.staff_welcome_pre5502(p_user);
  v_steps jsonb;
  v_has boolean := app.staff_has_birthday(p_user);
  v_need boolean := coalesce((app.staff_onboarding_state(p_user) ->> 'birthday_required')::boolean, false);
begin
  if jsonb_typeof(v -> 'steps') <> 'array' then return v; end if;
  v_steps := (v -> 'steps') || jsonb_build_array(jsonb_build_object('key', 'birthday', 'done', v_has, 'required', v_need));
  return v || jsonb_build_object('steps', v_steps,
    'next', (select s ->> 'key' from jsonb_array_elements(v_steps) with ordinality t(s, n)
              where not coalesce((s ->> 'done')::boolean, false) and s ->> 'key' not in ('welcome', 'tasks')
                and coalesce((s ->> 'open')::boolean, true) order by n limit 1));
end $$;
select pg_temp.copy_grants('app.staff_welcome(uuid)'::regprocedure, 'app.staff_welcome_pre5502(uuid)'::regprocedure);

-- ================================================================ 4. only the person's own birthday
alter function app.staff_birthday_save(uuid, jsonb) rename to staff_birthday_save_pre5502;
create function app.staff_birthday_save(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if nullif(p ->> 'user_id', '') is not null and (p ->> 'user_id') <> p_by::text then
    raise exception 'Staff enter their own birthday' using errcode = '42501';
  end if;
  return app.staff_birthday_save_pre5502(p_by, p - 'user_id');
end $$;
select pg_temp.copy_grants('app.staff_birthday_save(uuid, jsonb)'::regprocedure, 'app.staff_birthday_save_pre5502(uuid, jsonb)'::regprocedure);

-- ================================================================ 5. saving it moves the onboarding on
create trigger staff_profiles_birthday_onboarding after update of birthday_month, birthday_day on staff_profiles
  for each row when (old.birthday_month is distinct from new.birthday_month or old.birthday_day is distinct from new.birthday_day)
  execute function app.staff_onboarding_trg();

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname = any (array['staff_has_birthday', 'staff_onboarding_state_pre5502', 'staff_whatsapp_approve_pre5502', 'staff_welcome_pre5502', 'staff_birthday_save_pre5502']) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- SCHEMA_MARKER 5502
