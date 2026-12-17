-- 5961 (REQ-543, REQ-545, REQ-729; follows 5521): two gaps the review of 5521 found.
--   1. A leaver who holds a bought Twilio number (release 51, 5200) kept their extension, so the next hire could not reuse it.
--      Now the extension is freed at once (the column may be empty) while the line row stays, because the number costs money
--      at Twilio until an Admin releases it. A person who comes back gets a free extension again. staff_has_line needs an
--      extension now.
--   2. An Admin could play a voicemail only with a hand-typed id. admin_read staff_voicemails lists the last 50 voicemails of
--      every extension (who, from, length, Play) and the numbers still paid for by people who left (with Release).
-- No applied migration is edited: app.door is wrapped (door_pre5961).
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

alter table staff_phone_lines alter column extension drop not null;

create or replace function app.staff_has_line(p_user uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from staff_phone_lines l where l.user_id = p_user and l.extension is not null)
$$;

create or replace function app.staff_line_words(l staff_phone_lines) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select case when l.extension is null and l.status = 'active' then 'Left: own number ending ' || l.last4 || ' still paid for'
              when l.extension is null then 'No extension'
              when l.status = 'active' then 'Ext ' || l.extension || ', own number ending ' || l.last4
              else 'Ext ' || l.extension end
$$;

create or replace function app.staff_ext_sync() returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r record;
  v_ext text;
  n integer := 0;
begin
  perform pg_advisory_xact_lock(hashtext('staff_ext_sync'));
  -- a leaver frees their extension; a bought number stays on the row until an Admin releases it
  delete from staff_phone_lines l where l.status <> 'active' and not app.voice_staff_ok(l.user_id);
  update staff_phone_lines l set extension = null where l.extension is not null and l.status = 'active' and not app.voice_staff_ok(l.user_id);
  -- everyone active holds one (a line row without one, or no row)
  for r in select u.id, exists (select 1 from staff_phone_lines l where l.user_id = u.id) as has_row
             from users u left join staff_profiles sp on sp.user_id = u.id
            where app.voice_staff_ok(u.id) and not exists (select 1 from staff_phone_lines l where l.user_id = u.id and l.extension is not null)
            order by sp.started_on nulls last, u.created_at, u.id loop
    select min(x)::text into v_ext from generate_series(10, 9999) x where not exists (select 1 from staff_phone_lines e where e.extension = x::text);
    if r.has_row then update staff_phone_lines set extension = v_ext where user_id = r.id;
    else insert into staff_phone_lines (user_id, extension) values (r.id, v_ext); end if;
    perform app.staff_ext_tell(r.id, v_ext);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Admin > Settings > Staff: the voicemails and the numbers left behind
create function app.staff_voicemails_read(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.assert_admin(p_by);
  return jsonb_build_object(
    'voicemails', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'at', v.created_at, 'seconds', v.seconds, 'has_audio', v.storage_key is not null,
        'extension', v.extension, 'name', app.staff_display_name(v.user_id), 'from', case when v.from_number is null then 'Unknown caller' else app.phone_display(v.from_number) end)
        order by v.created_at desc) from (select * from staff_voicemails order by created_at desc limit 50) v), '[]'::jsonb),
    'leavers', coalesce((select jsonb_agg(jsonb_build_object('user_id', l.user_id, 'name', app.staff_display_name(l.user_id), 'line', jsonb_build_object('extension', l.extension,
        'status', l.status, 'words', app.staff_line_words(l), 'quo_added', l.quo_added_at is not null, 'monthly_cents', l.monthly_cents, 'currency', l.currency))
        order by l.updated_at desc) from staff_phone_lines l where l.status = 'active' and not app.voice_staff_ok(l.user_id)), '[]'::jsonb));
end $$;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5961;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call = 'admin_read' and p_name = 'staff_voicemails' then
    perform app.door_begin(p_user, p_aal);
    return app.staff_voicemails_read(p_user);
  end if;
  return app.door_pre5961(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5961(uuid, text, text, text, jsonb)'::regprocedure);

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname = any (array['staff_has_line', 'staff_line_words', 'staff_ext_sync', 'staff_voicemails_read', 'door_pre5961']) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
