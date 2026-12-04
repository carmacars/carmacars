-- 5670 (REQ-556, REQ-559). No applied migration is edited.
--   1. REQ-556: End access takes a reason (admin_do staff_end {user, reason}); staff_profiles.end_reason keeps it, and
--      app.staff_access_facts returns end_reason and ended_on for an ended account, so Admin shows why.
--   2. REQ-559: program_settings.townhall_min_attendees (default 4): a held townhall with fewer staff than that is
--      recorded as not held (nobody absent, nobody locked out), as a townhall nobody attended is (2863).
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

-- ================================================================ 1. reason for an ended account
alter table staff_profiles add column if not exists end_reason text;
comment on column staff_profiles.end_reason is 'REQ-556 (5670): why an Admin ended this account''s access (shown to Admin and on the restore page).';

alter function app.admin_do(uuid, text, jsonb) rename to admin_do_pre5670;
create function app.admin_do(p_admin uuid, p_action text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb;
begin
  v := app.admin_do_pre5670(p_admin, p_action, p);
  if p_action = 'staff_end' then
    update staff_profiles set end_reason = nullif(left(btrim(coalesce(p ->> 'reason', '')), 300), '') where user_id = (p ->> 'user')::uuid;
  end if;
  return v;
end $$;
select pg_temp.copy_grants('app.admin_do(uuid, text, jsonb)'::regprocedure, 'app.admin_do_pre5670(uuid, text, jsonb)'::regprocedure);
revoke all on function app.admin_do_pre5670(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function app.admin_do_pre5670(uuid, text, jsonb) to service_role;

-- restoring access clears the reason
create function app.staff_end_reason_clear() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.is_active and not old.is_active then new.end_reason := null; end if;
  return new;
end $$;
revoke all on function app.staff_end_reason_clear() from public, anon, authenticated;
grant execute on function app.staff_end_reason_clear() to service_role;
create trigger staff_end_reason_clear before update of is_active on staff_profiles for each row execute function app.staff_end_reason_clear();

create or replace function app.staff_access_facts(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.assert_admin(p_by);
  return coalesce((select jsonb_object_agg(sp.user_id::text, jsonb_build_object('last_sign_in_at', u.last_sign_in_at, 'last_active_at', app.staff_last_active(sp),
           'locked_at', sp.inactive_locked_at, 'lock_reason', case when sp.inactive_locked_at is not null then coalesce(sp.lock_reason, 'inactivity') end,
           'end_reason', case when not sp.is_active then sp.end_reason end, 'ended_on', case when not sp.is_active then sp.ended_on end,
           'preferred_name', nullif(btrim(u.greeting_name), ''), 'location', nullif(concat_ws(', ', sp.location_city, sp.location_country), ''),
           'townhalls_missed', (select count(*) from townhall_meetings m where sp.user_id = any (m.absent) and m.meeting_at > now() - interval '56 days')))
    from staff_profiles sp join users u on u.id = sp.user_id), '{}'::jsonb);
end $$;

-- ================================================================ 2. a townhall under the minimum does not count
alter table program_settings add column if not exists townhall_min_attendees integer not null default 4 check (townhall_min_attendees between 0 and 50);
comment on column program_settings.townhall_min_attendees is 'REQ-559 (5670): a townhall with fewer staff than this is recorded as not held: nobody is absent or locked out for it (0 or 1: off).';
select set_config('app.settings_gen', gen_random_uuid()::text, true);

alter function app.job_townhall(timestamptz) rename to job_townhall_pre5670;
create function app.job_townhall(p_now timestamptz default now()) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s program_settings := app.settings();
  v_m timestamptz;
  v_n integer;
  n integer := 0;
begin
  -- before the absences are counted: a held meeting with fewer attendees than the minimum is recorded as not held
  if s.townhall_min_attendees > 1 then
    for v_m in select m from (select app.townhall_next(p_now - make_interval(days => d)) m from generate_series(1, 8) d) x
                where m is not null and m + make_interval(mins => s.townhall_minutes + 15) <= p_now and m > p_now - interval '7 days' group by m loop
      continue when exists (select 1 from townhall_meetings t where t.meeting_at = v_m);
      continue when exists (select 1 from townhall_cancellations c where c.meeting_at = v_m);
      select count(*) into v_n from staff_profiles sp where sp.is_active and not app.staff_is_test(sp.user_id) and app.townhall_attended(v_m, sp.user_id);
      if v_n > 0 and v_n < s.townhall_min_attendees then
        insert into townhall_meetings (meeting_at, absent, not_held, not_held_reason, not_held_at)
        values (v_m, '{}', true, format('Fewer than %s attended (%s): does not count', s.townhall_min_attendees, v_n), now());
        n := n + 1;
      end if;
    end loop;
  end if;
  return app.job_townhall_pre5670(p_now) || format(', %s under the minimum', n);
end $$;
select pg_temp.copy_grants('app.job_townhall(timestamptz)'::regprocedure, 'app.job_townhall_pre5670(timestamptz)'::regprocedure);
revoke all on function app.job_townhall_pre5670(timestamptz) from public, anon, authenticated;
grant execute on function app.job_townhall_pre5670(timestamptz) to service_role;

-- ================================================================ 3. REQ-560: a submitted dispute closes its To do
--   Marking the pack submitted (0154) closed only the "pack ready" To do; the "answer in Stripe" To do (stripe_dispute, 0139)
--   stayed open, and the Admin's "Evidence submitted" button (0030) closed nothing. One trigger closes it whenever evidence is
--   recorded or the dispute is decided.
create function app.dispute_close_todo() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if (new.evidence_submitted_at is not null and old.evidence_submitted_at is null) or (new.status is distinct from old.status and new.status in ('evidence_submitted', 'won', 'lost')) then
    update tasks set status = 'done', completed_at = now()
     where related_table = 'disputes' and related_id = new.id and task_type = 'stripe_dispute' and status in ('open', 'in_progress', 'waiting');
  end if;
  return new;
end $$;
revoke all on function app.dispute_close_todo() from public, anon, authenticated;
grant execute on function app.dispute_close_todo() to service_role;
create trigger disputes_close_todo after update on disputes for each row execute function app.dispute_close_todo();

-- disputes already submitted or decided: their To do closes now
update tasks t set status = 'done', completed_at = now()
  from disputes d
 where t.related_table = 'disputes' and t.related_id = d.id and t.task_type = 'stripe_dispute' and t.status in ('open', 'in_progress', 'waiting')
   and (d.evidence_submitted_at is not null or d.status in ('evidence_submitted', 'won', 'lost'));

-- ================================================================ 4. REQ-554, REQ-555: add staff by form, managers invite salespeople
--   The invitation (0036, 0197) already skips the application and the interview. It now also keeps the basic info the
--   application would have collected: phone, city, country (two letters) and the start date (app.staff_basic_info_apply).
--   A manager invites a salesperson under themselves (app.manager_invite_account): role staff, function sales only,
--   manager_id set to them. It runs the same body as admin_invite_account without its Admin check; only service_role may
--   call it (the website checks the session first), and it is not on the door.
create function app.staff_basic_info_apply(p_user uuid, p jsonb) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_phone text := nullif(left(btrim(coalesce(p ->> 'phone', '')), 30), '');
  v_city text := nullif(left(btrim(coalesce(p ->> 'city', '')), 80), '');
  v_country text := nullif(upper(btrim(coalesce(p ->> 'country', ''))), '');
  v_start date := nullif(p ->> 'started_on', '')::date;
begin
  if v_country is not null and v_country !~ '^[A-Z]{2}$' then raise exception 'Use the two-letter country code' using errcode = '22023'; end if;
  if v_phone is not null then update users set phone = v_phone where id = p_user and phone is null; end if;
  update staff_profiles set location_city = coalesce(v_city, location_city), location_country = coalesce(v_country, location_country),
         started_on = coalesce(v_start, started_on)
   where user_id = p_user;
end $$;
revoke all on function app.staff_basic_info_apply(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.staff_basic_info_apply(uuid, jsonb) to service_role;

alter function app.admin_invite_account(uuid, jsonb) rename to admin_invite_account_pre5670;
create function app.admin_invite_account(p_admin uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb := app.admin_invite_account_pre5670(p_admin, p);
begin
  if p ?| array['phone', 'city', 'country', 'started_on'] and (p ->> 'role') in ('staff', 'va', 'field') then
    perform app.staff_basic_info_apply((p ->> 'user_id')::uuid, p);
  end if;
  return v;
end $$;
select pg_temp.copy_grants('app.admin_invite_account(uuid, jsonb)'::regprocedure, 'app.admin_invite_account_pre5670(uuid, jsonb)'::regprocedure);
revoke all on function app.admin_invite_account_pre5670(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.admin_invite_account_pre5670(uuid, jsonb) to service_role;

-- the core: the live body of admin_invite_account (before this migration) without its Admin check
do $do$
declare d text := pg_get_functiondef('app.admin_invite_account_pre5670(uuid, jsonb)'::regprocedure);
begin
  if position('perform app.assert_admin(p_admin);' in d) = 0 then raise exception '5670: the Admin check was not found in admin_invite_account'; end if;
  d := replace(replace(d, 'perform app.assert_admin(p_admin);', ''), 'app.admin_invite_account_pre5670(', 'app.invite_account_core(');
  execute d;
end $do$;
revoke all on function app.invite_account_core(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.invite_account_core(uuid, jsonb) to service_role;

-- p_admin is the manager who invites (the same argument names as admin_invite_account, so the website calls both alike)
create function app.manager_invite_account(p_admin uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb;
  v_user uuid := (p ->> 'user_id')::uuid;
begin
  if not app.staff_is_manager(p_admin) then raise exception 'Only a manager invites a salesperson' using errcode = '42501'; end if;
  if exists (select 1 from staff_profiles sp where sp.user_id = v_user) or exists (select 1 from user_roles r where r.user_id = v_user) then
    raise exception 'That person already has a role. Ask an Admin to add them to your team' using errcode = '23505';
  end if;
  v := app.invite_account_core(p_admin, jsonb_build_object('user_id', v_user, 'email', p ->> 'email', 'full_name', p ->> 'full_name', 'role', 'staff',
         'functions', jsonb_build_array('sales')));
  perform app.staff_basic_info_apply(v_user, p);
  -- the sales mode is set here: app.staff_set_sales_mode is Admin only
  update staff_profiles set manager_id = p_admin, sales_work_mode = case when p ->> 'work_mode' = 'remote' then 'remote' else 'in_person' end where user_id = v_user;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_admin, 'manager_invite_salesperson', 'staff_profiles', v_user::text, jsonb_build_object('manager', p_admin));
  perform app.team_notify(p_admin, v_user, true);
  return v;
end $$;
revoke all on function app.manager_invite_account(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.manager_invite_account(uuid, jsonb) to service_role;
