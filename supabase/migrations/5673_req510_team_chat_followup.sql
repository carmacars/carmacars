-- 5673 (REQ-510). No applied migration is edited.
--   A staff member whose only open onboarding step is the Team WhatsApp group (the academy and the agreement are done, the
--   group is not confirmed, or an Admin took the confirmation back because they left) gets ONE follow-up with a deadline
--   (program_settings.team_chat_followup_days, default 3). If they have not joined by the deadline their access ends and the
--   Admins get a To do. Joining closes the follow-up. Settings > Staff shows "Not in the Team chat, deadline ..." for them.
--   Test and exempt accounts, and someone who has resigned, are left out.
set local check_function_bodies = off;

alter table program_settings add column if not exists team_chat_followup_days integer not null default 3 check (team_chat_followup_days between 1 and 30);
comment on column program_settings.team_chat_followup_days is 'REQ-510 (5673): days a staff member has to join the Team WhatsApp group after the one follow-up, before their access ends.';
select set_config('app.settings_gen', gen_random_uuid()::text, true);

create table staff_team_chat_followups (
  user_id    uuid primary key references users (id) on delete cascade,
  asked_at   timestamptz not null default now(),
  deadline   timestamptz not null,
  closed_at  timestamptz,
  outcome    text check (outcome in ('joined', 'access_ended', 'left_staff')),
  check ((closed_at is null) = (outcome is null))
);
comment on table staff_team_chat_followups is 'REQ-510 (5673): the one follow-up a staff member gets for not being in the Team WhatsApp group, its deadline and how it ended.';
alter table staff_team_chat_followups enable row level security;
create policy admin_all on staff_team_chat_followups for select to authenticated using (app.is_admin());
revoke all on staff_team_chat_followups from anon, authenticated;
grant select on staff_team_chat_followups to authenticated;
grant select, insert, update, delete on staff_team_chat_followups to service_role;
create trigger audit_staff_team_chat_followups after insert or update or delete on staff_team_chat_followups for each row execute function app.audit_row();

insert into staff_alert_rules (rule, label, grp, who, tier, topic, enabled, wired, hint, sort) values
  ('team_chat_followup', 'Join the Team chat (follow-up)', 'Staff', '{assigned}', 'normal', 'alerts', true, true, 'You are not in the CarmaCars Team WhatsApp group. Join it before the deadline or your staff access ends.', 133),
  ('team_chat_access_ended', 'Access ended: not in the Team chat', 'Staff', '{admin}', 'normal', 'alerts', true, true, 'A staff member did not join the Team WhatsApp group by their deadline: their access ended.', 134)
on conflict (rule) do nothing;

-- who is missing from the Team chat only (the other steps are done)
create function app.team_chat_missing(p_user uuid) returns boolean
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare st jsonb := app.staff_onboarding_state(p_user);
begin
  return coalesce((st ->> 'member')::boolean, false) and not coalesce((st ->> 'exempt')::boolean, false)
     and coalesce((st ->> 'academy')::boolean, false) and coalesce((st ->> 'agreement')::boolean, false)
     and not ('team' = any (coalesce((select sp.whatsapp_joined from staff_profiles sp where sp.user_id = p_user), '{}')));
end $$;
revoke all on function app.team_chat_missing(uuid) from public, anon, authenticated;
grant execute on function app.team_chat_missing(uuid) to service_role;

create function app.job_team_chat_followups(p_now timestamptz default now()) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s program_settings := app.settings();
  r record;
  n_ask integer := 0;
  n_join integer := 0;
  n_end integer := 0;
begin
  -- joined (or no longer staff): close
  for r in select f.user_id from staff_team_chat_followups f where f.closed_at is null loop
    if not exists (select 1 from staff_profiles sp where sp.user_id = r.user_id and sp.is_active) then
      update staff_team_chat_followups set closed_at = p_now, outcome = 'left_staff' where user_id = r.user_id;
    elsif not app.team_chat_missing(r.user_id) then
      update staff_team_chat_followups set closed_at = p_now, outcome = 'joined' where user_id = r.user_id;
      n_join := n_join + 1;
    end if;
  end loop;
  -- the one follow-up
  for r in select sp.user_id from staff_profiles sp join users u on u.id = sp.user_id and u.status = 'active'
            where sp.is_active and not app.staff_is_test(sp.user_id)
              and not exists (select 1 from staff_team_chat_followups f where f.user_id = sp.user_id)
              and not exists (select 1 from staff_resignations x where x.user_id = sp.user_id and x.status = 'pending') loop
    continue when not app.team_chat_missing(r.user_id);
    insert into staff_team_chat_followups (user_id, asked_at, deadline) values (r.user_id, p_now, p_now + make_interval(days => s.team_chat_followup_days));
    perform app.staff_alert('team_chat_followup', 'user', r.user_id, 'ask', 'Join the CarmaCars Team WhatsApp group',
      format('You are not in the Team group. Join it within %s days (open Welcome in your portal for the link), or your staff access ends.', s.team_chat_followup_days),
      jsonb_build_object('assigned_to', r.user_id, 'path_staff', '/staff', 'path_admin', '/admin/settings/staff'));
    n_ask := n_ask + 1;
  end loop;
  -- the deadline: access ends
  for r in select f.user_id from staff_team_chat_followups f where f.closed_at is null and f.deadline <= p_now loop
    perform app.staff_access_end(r.user_id);
    update staff_profiles set end_reason = 'Did not join the Team WhatsApp group by the deadline' where user_id = r.user_id;
    update staff_team_chat_followups set closed_at = p_now, outcome = 'access_ended' where user_id = r.user_id;
    perform app.staff_alert('team_chat_access_ended', 'user', r.user_id, 'ended', format('%s: access ended, not in the Team chat', app.staff_display_name(r.user_id)),
      'They had one follow-up and a deadline. Restore them on Settings > Staff if this was a mistake.', jsonb_build_object('path_admin', '/admin/settings/staff'));
    n_end := n_end + 1;
  end loop;
  return format('%s asked, %s joined, %s access ended', n_ask, n_join, n_end);
end $$;
revoke all on function app.job_team_chat_followups(timestamptz) from public, anon, authenticated;
grant execute on function app.job_team_chat_followups(timestamptz) to service_role;

-- Admin: who is outside the Team chat (the staff list reads it)
create function app.staff_team_chat_facts(p_by uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.assert_admin(p_by);
  return coalesce((select jsonb_object_agg(f.user_id::text, jsonb_build_object('deadline', f.deadline, 'asked_at', f.asked_at)) from staff_team_chat_followups f where f.closed_at is null), '{}'::jsonb);
end $$;
revoke all on function app.staff_team_chat_facts(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.staff_team_chat_facts(uuid, jsonb) to service_role;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5673;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call = 'admin_read' and p_name = 'staff_team_chat' then
    perform app.door_begin(p_user, p_aal);
    return app.staff_team_chat_facts(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  return app.door_pre5673(p_user, p_aal, p_call, p_name, p);
end $$;
do $$
declare g text;
begin
  execute 'revoke all on function app.door(uuid, text, text, text, jsonb) from public, anon, authenticated';
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, 'app.door_pre5673(uuid, text, text, text, jsonb)'::regprocedure, 'execute') then execute format('grant execute on function app.door(uuid, text, text, text, jsonb) to %I', g); end if;
  end loop;
end $$;
revoke all on function app.door_pre5673(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function app.door_pre5673(uuid, text, text, text, jsonb) to service_role;

do $$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then return; end if;
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise warning 'pg_cron could not be created in this database (%): the Team chat follow-up job is not scheduled', sqlerrm;
    return;
  end;
  perform cron.schedule('carmacars-req510-team-chat', '31 * * * *', $q$select app.job_team_chat_followups()$q$);
end $$;
