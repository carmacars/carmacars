-- 5263 (r50 hotfix 2, REQ-156): townhall attendance comes from the in-site call by itself.
-- The owner (Nov 28 11:35): "Townhall attendance shouldn't be manual. U can definitely figure that out urself"
--   1. Program settings townhall_attend_share_bps (default 5000, 50%): a person counts as attended once they were in the
--      in-site call for that share of it. The call's length is from the first join to the last person out (or last
--      heartbeat), at most the scheduled townhall_minutes. Their time is call_participants.seconds plus an open visit up to
--      its last heartbeat (the page sends one every 30 s).
--   2. app.townhall_attended: a meeting whose in-site call ran counts only that time; without an in-site call (the outside
--      link) the 1505 rules stay (a confirmed join, a check-in). An Admin's correction (townhall_attendance.override,
--      true or false) wins over both. The absences at close (job_townhall) and the two-in-a-row lock read this function.
--   3. A call event no longer clears an absence by itself: only once the person reaches the share.
--   4. The Admin's Attendance card is the list the call filled (minutes, attended or not), no "mark" homework; a Correct
--      action stays for a mistake (townhall_mark, now an override, logged as before).
-- No applied migration is edited: call_event is patched in place (pg_get_functiondef), townhall_view is wrapped (_pre5263).
-- Tests: 99_r50h2_townhall_auto_attendance. SCHEMA_MARKER 5263.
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
  if position(p_old in d) = 0 then raise exception '5263: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. the setting and the override
alter table program_settings add column if not exists townhall_attend_share_bps integer not null default 5000 check (townhall_attend_share_bps between 100 and 10000);
select set_config('app.settings_gen', gen_random_uuid()::text, true);
comment on column program_settings.townhall_attend_share_bps is 'Townhall (5263, REQ-156): the share of the in-site call (basis points, 5000 = 50%) a person must be in to count as attended.';
alter table townhall_attendance add column if not exists override boolean;
comment on column townhall_attendance.override is 'Townhall (5263): an Admin''s correction (true: was there, false: was not); null: the call decides.';
-- the marks made before 5263 were corrections: they keep counting
update townhall_attendance set override = true where method = 'admin' and override is null;

-- ================================================================ 2. the call's length, a person's time, attended
create or replace function app.townhall_call_length(p_meeting timestamptz) returns integer
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when min(cp.joined_at) is null then null
              else greatest(60, least((app.settings()).townhall_minutes * 60,
                     extract(epoch from max(coalesce(cp.left_at, cp.last_seen_at)) - min(cp.joined_at))::int)) end
    from call_rooms r join call_participants cp on cp.room_id = r.id
   where r.kind = 'townhall' and r.meeting_at = p_meeting
$$;

create or replace function app.townhall_call_seconds(p_meeting timestamptz, p_user uuid) returns integer
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(sum(cp.seconds + case when cp.left_at is null then greatest(0, extract(epoch from cp.last_seen_at - cp.last_join_at))::int else 0 end), 0)::int
    from call_rooms r join call_participants cp on cp.room_id = r.id
   where r.kind = 'townhall' and r.meeting_at = p_meeting and cp.user_id = p_user
$$;

create or replace function app.townhall_attended(p_meeting timestamptz, p_user uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce((select coalesce(a.override,
           case when app.townhall_call_length(p_meeting) is not null
                then app.townhall_call_seconds(p_meeting, p_user) * 10000 >= app.townhall_call_length(p_meeting) * (app.settings()).townhall_attend_share_bps
                else a.method <> 'join' or a.confirmed_at is not null end)
     from townhall_attendance a where a.meeting_at = p_meeting and a.user_id = p_user), false)
$$;

-- ================================================================ 3. a call event clears an absence only at the share
select pg_temp.patch_fn('app.call_event(jsonb)'::regprocedure,
  'update townhall_meetings set absent = array_remove(absent, v_user) where meeting_at = r.meeting_at and v_user = any (absent);',
  'update townhall_meetings set absent = array_remove(absent, v_user) where meeting_at = r.meeting_at and v_user = any (absent) and app.townhall_attended(r.meeting_at, v_user);');

-- ================================================================ 4. the Admin's correction
create or replace function app.townhall_mark(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_user uuid := nullif(p ->> 'user_id', '')::uuid;
  v_at timestamptz := coalesce(nullif(p ->> 'meeting_at', '')::timestamptz,
                               (select m from (select app.townhall_next(now()) m) x where m <= now() + interval '15 minutes'),
                               (select max(meeting_at) from townhall_meetings));
  v_present boolean := coalesce((p ->> 'present')::boolean, true);
begin
  perform app.assert_admin(p_by);
  if v_at is null then raise exception 'There is no townhall to correct yet' using errcode = '23514'; end if;
  if not exists (select 1 from staff_profiles sp where sp.user_id = v_user) then raise exception 'Choose the staff member' using errcode = '22023'; end if;
  insert into townhall_attendance (meeting_at, user_id, method, confirmed_at, marked_by, override) values (v_at, v_user, 'admin', now(), p_by, v_present)
  on conflict (meeting_at, user_id) do update set override = v_present, marked_by = p_by;
  if v_present then
    update townhall_meetings set absent = array_remove(absent, v_user) where meeting_at = v_at;
  else
    update townhall_meetings set absent = case when v_user = any (absent) then absent else absent || v_user end where meeting_at = v_at;
  end if;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'townhall_mark', 'townhall_attendance', v_user::text, jsonb_build_object('meeting_at', v_at, 'present', v_present, 'correction', true));
  return jsonb_build_object('meeting_at', v_at, 'user_id', v_user, 'present', v_present);
end $$;

-- the list the call filled, for the Admin: each staff member's minutes in the call and the result
alter function app.townhall_view(uuid, jsonb) rename to townhall_view_pre5263;
create function app.townhall_view(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.townhall_view_pre5263(p_by, p);
  v_at timestamptz;
  v_len integer;
begin
  v := v || jsonb_build_object('attend_share_bps', (app.settings()).townhall_attend_share_bps);
  if not app.user_is_admin(p_by) then return v; end if;
  -- the townhall about to start or under way, else the last one whose call ran or that was closed
  v_at := greatest(nullif(v #>> '{mark,meeting_at}', '')::timestamptz,
                   (select max(r.meeting_at) from call_rooms r where r.kind = 'townhall' and r.started_at is not null and r.meeting_at <= now()));
  v_len := case when v_at is not null then app.townhall_call_length(v_at) end;
  return v || jsonb_build_object('mark', jsonb_build_object('meeting_at', v_at, 'call_minutes', round(coalesce(v_len, 0) / 60.0),
    'share_bps', (app.settings()).townhall_attend_share_bps, 'from_call', v_len is not null,
    'people', coalesce((select jsonb_agg(jsonb_build_object('user_id', sp.user_id, 'name', coalesce(nullif(btrim(u.greeting_name), ''), u.full_name, u.email),
        'present', app.townhall_attended(v_at, sp.user_id), 'minutes', round(app.townhall_call_seconds(v_at, sp.user_id) / 60.0),
        'corrected', (select a.override is not null from townhall_attendance a where a.meeting_at = v_at and a.user_id = sp.user_id),
        'locked', sp.lock_reason = 'townhall') order by app.townhall_attended(v_at, sp.user_id), coalesce(nullif(btrim(u.greeting_name), ''), u.full_name, u.email))
      from staff_profiles sp join users u on u.id = sp.user_id where v_at is not null and (app.staff_is_member(sp.user_id) or sp.lock_reason = 'townhall')), '[]'::jsonb)));
end $$;
select pg_temp.copy_grants('app.townhall_view(uuid, jsonb)'::regprocedure, 'app.townhall_view_pre5263(uuid, jsonb)'::regprocedure);

revoke all on function app.townhall_call_length(timestamptz), app.townhall_call_seconds(timestamptz, uuid), app.townhall_view_pre5263(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.townhall_call_length(timestamptz), app.townhall_call_seconds(timestamptz, uuid), app.townhall_view_pre5263(uuid, jsonb) to service_role;
