-- 5521 (REQ-132, REQ-543, REQ-544, REQ-545, REQ-547; queue doc sections 2, 38 to 41, 43; docs/changes/2026-12-04-staff-extensions.md).
-- Every staff member gets an extension at once, and callers reach it through one extension line instead of a Twilio number
-- per person. The owner, Dec 4: "the QUO menu has a prompt to tell people to input the extension number if they have it ...
-- whether the Twilio phone number for the staff member is a extension number or their own phone number doesn't really
-- matter. Just do whatever is cheaper." Quo's phone menu takes one digit (0 to 9), so Quo's menu gets one option (Program
-- setting phone_ext_key, for example 9) that forwards to the Twilio business number; Twilio asks for the extension.
--   1. Extensions are given automatically: every active staff member (app.voice_staff_ok) holds one, the lowest free from
--      10, as soon as they are active (triggers on users and user_roles). A person who leaves (no longer active) frees it,
--      and the next hire gets it (REQ-545). Admin can still change one (staff_line_set, now from 10).
--   2. A call for an extension (server_ext_ring) rings only that person's browser phone. Not online or not answered: the
--      blanket greeting with their name and position (REQ-543, Program setting phone_ext_greeting; staff cannot set their
--      own) and a voicemail. Never forwarded to the main line or anyone (REQ-544).
--   3. staff_voicemails: each voicemail, its recording on our storage, the person alerted (staff_line_missed). The person
--      sees and plays theirs on their profile (my_line); an Admin plays any.
--   4. The voicemail script for outbound calls that are not answered (REQ-547): app.ext_script, shown on the call screen.
--   5. Staff are told their extension (alert staff_line_ready) once phone_ext_key is set: at once for a new hire, and for
--      everyone when an Admin first sets the key. Until it is set, nobody is told a menu option Quo does not have yet.
-- No applied migration is edited: functions of 5200 are replaced in place (create or replace).
set local check_function_bodies = off;

-- ================================================================ settings
alter table program_settings
  add column if not exists phone_ext_key text check (phone_ext_key ~ '^[0-9]$'),
  add column if not exists phone_ext_prompt text not null default 'If you know the extension of the person you are calling, enter it now, then press pound. Otherwise, please stay on the line.'
    check (length(phone_ext_prompt) between 1 and 300),
  add column if not exists phone_ext_greeting text not null default 'Hello, thank you for calling my extension. My name is {name}, {position} at CarmaCars. Please leave your name, number and a short message after the tone.'
    check (length(phone_ext_greeting) between 1 and 400 and position('{name}' in phone_ext_greeting) > 0);
select set_config('app.settings_gen', gen_random_uuid()::text, true);
comment on column program_settings.phone_ext_key is 'Staff extensions (5521): the Quo menu option that forwards to the Twilio business number for extensions (0 to 9). Empty: Quo is not set up yet, staff are not told how callers reach them, and the Twilio number does not ask for an extension.';
comment on column program_settings.phone_ext_prompt is 'Staff extensions (5521): what a caller hears on the Twilio business number before entering an extension.';
comment on column program_settings.phone_ext_greeting is 'Staff extensions (5521, REQ-543): the one voicemail greeting of every extension; {name} and {position} are filled in. Staff cannot set their own.';

-- ================================================================ 1. extensions for every active staff member
create function app.staff_ext_position(p_user uuid) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when app.user_is_admin(p_user) and sp.user_id is null then 'Admin'
              when sp.staff_type = 'field' then 'Field team'
              else app.staff_position(case when cardinality(sp.functions) > 0 then sp.functions else array[sp.va_function::text] end) end
    from (select 1) one left join staff_profiles sp on sp.user_id = p_user
$$;

-- how callers reach an extension, for the person and their alerts (null until Quo has the option)
create function app.staff_ext_how(p_ext text) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when s.phone_ext_key is null then null
    else format('Callers dial the CarmaCars number (%s), press %s, then enter %s.', coalesce(app.phone_display(app.phone_our_number()), 'the main line'), s.phone_ext_key, p_ext) end
    from (select (app.settings()).phone_ext_key) s
$$;

create function app.staff_ext_tell(p_user uuid, p_ext text) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if (app.settings()).phone_ext_key is null then return; end if;
  perform app.staff_alert('staff_line_ready', 'user', p_user, 'ext:' || p_ext,
    format('Your extension is %s', p_ext),
    app.staff_ext_how(p_ext) || ' The call rings your browser phone in the portal and the app while you are signed in. A call you miss goes to your voicemail on your profile.',
    jsonb_build_object('assigned_to', p_user, 'path_staff', '/staff/profile', 'path_admin', '/admin/settings/staff'));
exception when others then raise warning 'extension alert not made: %', sqlerrm;
end $$;

-- every active staff member holds an extension; a person who is no longer active frees theirs (a line with a bought
-- number, 5200, is kept until an Admin releases it)
create function app.staff_ext_sync() returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r record;
  v_ext text;
  n integer := 0;
begin
  perform pg_advisory_xact_lock(hashtext('staff_ext_sync'));
  delete from staff_phone_lines l where l.status <> 'active' and not app.voice_staff_ok(l.user_id);
  for r in select u.id from users u left join staff_profiles sp on sp.user_id = u.id
            where app.voice_staff_ok(u.id) and not exists (select 1 from staff_phone_lines l where l.user_id = u.id)
            order by sp.started_on nulls last, u.created_at, u.id loop
    select min(x)::text into v_ext from generate_series(10, 9999) x where not exists (select 1 from staff_phone_lines e where e.extension = x::text);
    insert into staff_phone_lines (user_id, extension) values (r.id, v_ext);
    perform app.staff_ext_tell(r.id, v_ext);
    n := n + 1;
  end loop;
  return n;
end $$;

create function app.staff_ext_sync_trg() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  perform app.staff_ext_sync();
  return null;
-- a sync that fails never blocks the change of a person or a role (the next change syncs again)
exception when others then raise warning 'staff extensions not synced: %', sqlerrm; return null;
end $$;
create trigger staff_ext_sync_users after insert or update of status on users for each statement execute function app.staff_ext_sync_trg();
create trigger staff_ext_sync_roles after insert or delete or update on user_roles for each statement execute function app.staff_ext_sync_trg();

-- a person who holds an extension registers their browser phone for incoming calls whatever their role (5200's
-- server_voice_presence asks app.staff_has_line): an extension is enough now, no own number needed
create or replace function app.staff_has_line(p_user uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from staff_phone_lines l where l.user_id = p_user)
$$;

-- the Admin's Set extension: the next free from 10 when empty (5200 started at 1)
create or replace function app.staff_line_set(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_user uuid := nullif(p ->> 'user_id', '')::uuid;
  v_ext text := btrim(coalesce(p ->> 'extension', ''));
  l staff_phone_lines;
begin
  perform app.assert_admin(p_by);
  if not app.voice_staff_ok(v_user) then raise exception 'Choose an active staff member' using errcode = '22023'; end if;
  if v_ext = '' then
    select extension into v_ext from staff_phone_lines where user_id = v_user;
    if v_ext is null then
      select min(x)::text into v_ext from generate_series(10, 9999) x where not exists (select 1 from staff_phone_lines e where e.extension = x::text);
    end if;
  end if;
  if v_ext !~ '^[0-9]{2,4}$' then raise exception 'An extension is 2 to 4 digits' using errcode = '22023'; end if;
  if exists (select 1 from staff_phone_lines e where e.extension = v_ext and e.user_id <> v_user) then
    raise exception 'Extension % is someone else''s', v_ext using errcode = '23505';
  end if;
  insert into staff_phone_lines (user_id, extension) values (v_user, v_ext)
  on conflict (user_id) do update set extension = excluded.extension,
    quo_added_at = case when staff_phone_lines.extension = excluded.extension then staff_phone_lines.quo_added_at end,
    quo_added_by = case when staff_phone_lines.extension = excluded.extension then staff_phone_lines.quo_added_by end
  returning * into l;
  perform app.staff_ext_tell(v_user, l.extension);
  return jsonb_build_object('ok', true, 'extension', l.extension, 'line', app.staff_line_words(l));
end $$;

-- the words an Admin sees: an extension works without a number of its own now
create or replace function app.staff_line_words(l staff_phone_lines) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select case when l.status = 'active' then 'Ext ' || l.extension || ', own number ending ' || l.last4
              else 'Ext ' || l.extension end
$$;

-- the Admin sets the Quo option for the first time: everyone holding an extension is told
create function app.staff_ext_key_trg() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r record;
begin
  if new.phone_ext_key is not null and old.phone_ext_key is distinct from new.phone_ext_key then
    for r in select l.user_id, l.extension from staff_phone_lines l where app.voice_staff_ok(l.user_id) loop
      perform app.staff_alert('staff_line_ready', 'user', r.user_id, 'ext:' || r.extension || ':key' || new.phone_ext_key,
        format('Your extension is %s', r.extension),
        format('Callers dial the CarmaCars number (%s), press %s, then enter %s.', coalesce(app.phone_display(app.phone_our_number()), 'the main line'), new.phone_ext_key, r.extension)
          || ' The call rings your browser phone in the portal and the app while you are signed in. A call you miss goes to your voicemail on your profile.',
        jsonb_build_object('assigned_to', r.user_id, 'path_staff', '/staff/profile', 'path_admin', '/admin/settings/staff'));
    end loop;
  end if;
  return null;
exception when others then raise warning 'extension alerts not made: %', sqlerrm; return null;
end $$;
create trigger staff_ext_key_told after update of phone_ext_key on program_settings for each row execute function app.staff_ext_key_trg();

-- ================================================================ 2. a call for an extension
-- p: {ext, from}. found: false when nobody holds it. ring: the person's browser while they are online. greeting: REQ-543.
create function app.server_ext_ring(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  s program_settings := app.settings();
  v_ext text := btrim(coalesce(p ->> 'ext', ''));
  v_from text := app.phone_e164(p ->> 'from');
  v_user uuid;
  v_name text;
  v_caller text;
  v_ring jsonb;
begin
  if v_ext !~ '^[0-9]{1,4}$' then return jsonb_build_object('found', false); end if;
  select l.user_id into v_user from staff_phone_lines l where l.extension = v_ext and app.voice_staff_ok(l.user_id);
  if v_user is null then return jsonb_build_object('found', false); end if;
  v_name := app.staff_display_name(v_user);
  if v_from is not null then select t.name into v_caller from phone_threads t where t.number = v_from; end if;
  select coalesce(jsonb_agg(jsonb_build_object('identity', 'staff_' || replace(vp.user_id::text, '-', ''),
           'who', coalesce(v_caller, case when v_from is null then 'Unknown caller' when app.user_sales_only(vp.user_id) and not app.phone_unlocked_for(vp.user_id, v_from) then app.phone_mask_display(v_from) else app.phone_display(v_from) end)
                  || ' (your ext ' || v_ext || ')')), '[]'::jsonb)
    into v_ring
    from voice_presence vp
   where vp.user_id = v_user and vp.online and vp.seen_at > now() - interval '2 minutes';
  return jsonb_build_object('found', true, 'extension', v_ext, 'enabled', s.phone_browser_calls, 'ring', v_ring, 'seconds', s.phone_inbound_ring_seconds,
    'record', s.phone_twilio_record, 'caller_id', app.phone_our_number(),
    'greeting', replace(replace(s.phone_ext_greeting, '{name}', coalesce(v_name, 'a member of our team')), '{position}', coalesce(app.staff_ext_position(v_user), 'Staff')));
end $$;

-- whether the Twilio business number asks for an extension, and what it says
create function app.server_ext_menu() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('on', s.phone_ext_key is not null, 'prompt', s.phone_ext_prompt) from (select (app.settings()).*) s
$$;

-- ================================================================ 3. voicemails
create table staff_voicemails (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references users (id) on delete cascade,
  extension     text not null,
  from_number   text,
  call_sid      text not null unique check (call_sid ~ '^CA[0-9a-fA-F]{32}$'),
  recording_sid text,
  storage_key   text,
  seconds       integer check (seconds >= 0),
  error         text,
  created_at    timestamptz not null default now(),
  saved_at      timestamptz
);
create index staff_voicemails_user on staff_voicemails (user_id, created_at desc);
comment on table staff_voicemails is 'Staff extensions (5521): a voicemail left on a staff member''s extension. The audio is on our storage (storage_key); Twilio''s copy is deleted when Program settings say so.';
alter table staff_voicemails enable row level security;
create policy admin_all on staff_voicemails for select to authenticated using (app.is_admin());
revoke all on staff_voicemails from public, anon, authenticated;
grant select on staff_voicemails to authenticated;
grant select, insert, update, delete on staff_voicemails to service_role;
create trigger audit_staff_voicemails after insert or update or delete on staff_voicemails for each row execute function app.audit_row();

-- p: {ext, from, call_sid}: the caller reached the greeting. The voicemail is opened and the person alerted at once (the
-- caller may hang up without a message: it is still a missed call for them).
create function app.server_ext_voicemail_start(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_ext text := btrim(coalesce(p ->> 'ext', ''));
  v_from text := app.phone_e164(p ->> 'from');
  v_user uuid;
  v_caller text;
  v_id uuid;
begin
  select l.user_id into v_user from staff_phone_lines l where l.extension = v_ext and app.voice_staff_ok(l.user_id);
  if v_user is null or coalesce(p ->> 'call_sid', '') !~ '^CA[0-9a-fA-F]{32}$' then return jsonb_build_object('ok', false); end if;
  insert into staff_voicemails (user_id, extension, from_number, call_sid) values (v_user, v_ext, v_from, p ->> 'call_sid')
  on conflict (call_sid) do nothing returning id into v_id;
  if v_id is null then return jsonb_build_object('ok', true, 'again', true); end if;
  if v_from is not null then select t.name into v_caller from phone_threads t where t.number = v_from; end if;
  begin
    perform app.staff_alert('staff_line_missed', 'user', v_user, 'vm:' || v_id::text,
      format('Missed call on your extension %s', v_ext),
      'From ' || coalesce(v_caller, case when v_from is null then 'an unknown caller' when app.user_sales_only(v_user) and not app.phone_unlocked_for(v_user, v_from) then app.phone_mask_display(v_from) else app.phone_display(v_from) end)
        || '. Any voicemail they left is on your profile. Call them back from the portal.',
      jsonb_build_object('assigned_to', v_user, 'path_staff', '/staff/profile', 'path_admin', '/admin/settings/staff'));
  exception when others then raise warning 'voicemail alert not made: %', sqlerrm;
  end;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- p: {call_sid, recording_sid, seconds, key | error}: the recording is on our storage (or why not)
create function app.server_ext_voicemail_saved(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v staff_voicemails;
begin
  update staff_voicemails set recording_sid = nullif(p ->> 'recording_sid', ''), seconds = nullif(p ->> 'seconds', '')::integer,
         storage_key = coalesce(nullif(p ->> 'key', ''), storage_key), error = case when nullif(p ->> 'key', '') is null then left(p ->> 'error', 200) end,
         saved_at = case when nullif(p ->> 'key', '') is not null then now() else saved_at end
   where call_sid = p ->> 'call_sid' returning * into v;
  if v.id is null then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', v.storage_key is not null, 'delete', v.storage_key is not null and (app.settings()).phone_twilio_delete_recording);
end $$;

-- the id for the storage key, by the call (the recording callback knows the call only)
create function app.server_ext_voicemail_id(p_call_sid text) returns uuid
language sql stable security definer set search_path = public, app, pg_temp as $$ select id from staff_voicemails where call_sid = p_call_sid $$;

-- Play: the person's own voicemail, or an Admin
create function app.server_voicemail_key(p_user uuid, p_id uuid) returns text
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v staff_voicemails;
begin
  select * into v from staff_voicemails where id = p_id;
  if v.id is null or v.storage_key is null then raise exception 'No recording for this voicemail' using errcode = 'P0002'; end if;
  if v.user_id <> p_user and not app.user_is_admin(p_user) then raise exception 'Not your voicemail' using errcode = '42501'; end if;
  return v.storage_key;
end $$;

-- ================================================================ 4. the voicemail script for an outbound call nobody answers (REQ-547)
create function app.ext_script(p_user uuid) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when s.phone_ext_key is null or l.extension is null then null
    else format('Hi, this is %s from CarmaCars. Please call us back at %s, press %s, then enter my extension, %s. Thank you!',
                app.staff_resign_first(p_user), coalesce(app.phone_display(app.phone_our_number()), 'our main number'), s.phone_ext_key, l.extension) end
    from (select (app.settings()).phone_ext_key) s left join staff_phone_lines l on l.user_id = p_user and app.voice_staff_ok(p_user)
$$;
create function public.server_ext_script(p_user uuid) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$ select app.ext_script(p_user) $$;

-- ================================================================ 5. the person's own: extension, how callers reach it, voicemails
create or replace function app.my_line_read(p_user uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('extension', l.extension, 'active', l.extension is not null, 'how', app.staff_ext_how(l.extension), 'script', app.ext_script(p_user),
    'voicemails', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'at', v.created_at, 'seconds', v.seconds, 'has_audio', v.storage_key is not null,
        'from', case when v.from_number is null then 'Unknown caller' when app.user_sales_only(p_user) and not app.phone_unlocked_for(p_user, v.from_number) then app.phone_mask_display(v.from_number) else app.phone_display(v.from_number) end)
        order by v.created_at desc) from (select * from staff_voicemails where user_id = p_user order by created_at desc limit 20) v), '[]'::jsonb))
    from (select 1) one left join staff_phone_lines l on l.user_id = p_user
$$;

-- ================================================================ the door: unchanged names (my_line), new server functions
create function public.server_ext_ring(p jsonb) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$ select app.server_ext_ring(p) $$;
create function public.server_ext_menu() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$ select app.server_ext_menu() $$;
create function public.server_ext_voicemail_start(p jsonb) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.server_ext_voicemail_start(p) $$;
create function public.server_ext_voicemail_saved(p jsonb) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.server_ext_voicemail_saved(p) $$;
create function public.server_ext_voicemail_id(p_call_sid text) returns uuid
language sql stable security definer set search_path = public, app, pg_temp as $$ select app.server_ext_voicemail_id(p_call_sid) $$;
create function public.server_voicemail_key(p_user uuid, p_id uuid) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$ select app.server_voicemail_key(p_user, p_id) $$;

-- ================================================================ privileges: the server only
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where (n.nspname = 'app' and p.proname = any (array['staff_has_line', 'staff_ext_position', 'staff_ext_how', 'staff_ext_tell', 'staff_ext_sync', 'staff_ext_sync_trg', 'staff_ext_key_trg',
                    'staff_line_set', 'staff_line_words', 'server_ext_ring', 'server_ext_menu', 'server_ext_voicemail_start', 'server_ext_voicemail_saved', 'server_ext_voicemail_id',
                    'server_voicemail_key', 'ext_script', 'my_line_read']))
               or (n.nspname = 'public' and p.proname = any (array['server_ext_ring', 'server_ext_menu', 'server_ext_voicemail_start', 'server_ext_voicemail_saved',
                    'server_ext_voicemail_id', 'server_voicemail_key', 'server_ext_script'])) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- ================================================================ now: every active staff member gets their extension
select app.staff_ext_sync();
