-- 5504 (REQ-369, 396, 505, 565, 674; Dec 4 gap list "Close every open queue item and bug"). No applied migration is edited;
-- every function changed here is patched from its live definition (pg_get_functiondef on a database built from every migration).
--   REQ-369  the evening-before interview reminder is on (owner Nov 29 13:41: "on"); the setting still turns it off.
--   REQ-396  the 12-hour confirm-or-cancel rule is for every role's call, not only the remote roles (owner Nov 29 13:41).
--   REQ-505  no "Offer accepted: set their function and first day" alert for a Sales hire (the role fixes the function; the training is the first step).
--   REQ-565  every active manager gets the booked interview call on their calendar (the invite is the notice).
--   REQ-674  with hiring_auto_hire_sales off, a Sales applicant who passes the AI interview books the same call as every
--            other role (a call in the hour before the Wednesday townhall). On (today's default), Sales is still hired by itself.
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
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '5504: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ REQ-369
alter table program_settings alter column hiring_evening_reminder set default true;
update program_settings set hiring_evening_reminder = true where not hiring_evening_reminder;

-- ================================================================ REQ-396: every role's call is confirmed within 12 hours
select pg_temp.patch_fn('app.hiring_confirm_state(job_applications)'::regprocedure,
  $o$case when not coalesce((select r.remote from hiring_roles r where r.id = a.role_id), false) then null$o$,
  $n$case when false then null$n$);
select pg_temp.patch_fn('app.job_hiring_pre0380(timestamptz)'::regprocedure,
  $o$where r.remote and x.status = 'booked' and x.confirm_sent_at is null$o$,
  $n$where x.status = 'booked' and x.confirm_sent_at is null$n$);
select pg_temp.patch_fn('app.job_hiring_pre0380(timestamptz)'::regprocedure,
  $o$where r.remote and x.status = 'booked' and x.confirm_sent_at is not null and x.confirmed_at is null$o$,
  $n$where x.status = 'booked' and x.confirm_sent_at is not null and x.confirmed_at is null$n$);

-- ================================================================ REQ-505
select pg_temp.patch_fn('app.sa_applicant_hired()'::regprocedure,
  $o$if exists (select 1 from staff_profiles sp where sp.user_id = new.hired_user_id and sp.started_on is not null) then return null; end if;$o$,
  $n$if exists (select 1 from staff_profiles sp where sp.user_id = new.hired_user_id and sp.started_on is not null) then return null; end if;
    -- a Sales hire starts with the training (owner Nov 8: "shouldn't this just be them doing their sales training?"): no alert
    if exists (select 1 from hiring_roles r where r.id = new.role_id and r.va_function = 'sales') then return null; end if;$n$);

-- ================================================================ REQ-565: managers get the interview calls
create function app.interview_invitees() returns table (user_id uuid, email text, name text, first_name text)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select i.user_id, i.email, i.name, i.first_name from app.admin_call_invitees() i
  union
  select u.id, lower(btrim(u.email)), coalesce(nullif(btrim(u.full_name), ''), u.email),
         coalesce(nullif(btrim(u.greeting_name), ''), nullif(split_part(btrim(coalesce(u.full_name, '')), ' ', 1), ''), 'there')
    from users u join staff_profiles sp on sp.user_id = u.id
   where sp.is_manager and u.status = 'active' and nullif(btrim(coalesce(u.email, '')), '') is not null
$$;
revoke all on function app.interview_invitees() from public, anon, authenticated;
grant execute on function app.interview_invitees() to service_role;
select pg_temp.patch_fn('app.staff_calendar_events(timestamptz)'::regprocedure,
  $o$cross join app.admin_call_invitees() ad, base
   where a.status = 'booked'$o$,
  $n$cross join app.interview_invitees() ad, base
   where a.status = 'booked'$n$);

-- ================================================================ REQ-674: Sales books the same call when it is not hired by itself
select pg_temp.patch_fn('app.hiring_field_to_call(timestamptz)'::regprocedure,
  $o$(r.staff_kind = 'field' or r.va_function is distinct from 'sales')$o$,
  $n$(r.staff_kind = 'field' or r.va_function is distinct from 'sales' or not coalesce((app.settings()).hiring_auto_hire_sales, true))$n$);
select pg_temp.patch_fn('app.townhall_field_slots(timestamptz)'::regprocedure,
  $o$r.staff_kind = 'field' or r.va_function is distinct from 'sales' order by r.id)$o$,
  $n$r.staff_kind = 'field' or r.va_function is distinct from 'sales' or not coalesce((app.settings()).hiring_auto_hire_sales, true) order by r.id)$n$);
select pg_temp.patch_fn('app.hiring_ai_auto_decide_pre5503(timestamptz)'::regprocedure,
  $o$v_out := case when r.va_function = 'sales' and r.staff_kind is distinct from 'field' then 'hire' else 'live_call' end;$o$,
  $n$v_out := case when r.va_function = 'sales' and r.staff_kind is distinct from 'field' and coalesce((app.settings()).hiring_auto_hire_sales, true) then 'hire' else 'live_call' end;$n$);
