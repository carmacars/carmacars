-- 7905 (REQ-1499, Dec 31 2026; test: supabase/tests/99_req543_staff_extensions.sql): a call to a staff extension rings.
-- server_ext_ring named the person's browser phone only when the portal had been open in the last two minutes, and the phone
-- app says so only while it is on screen. So nearly every extension call went straight to voicemail and no phone rang.
-- Now the website always rings the portal and the app (a closed app is woken by its push), then the phone on the person's own
-- account (Canada or US), then the voicemail as before (REQ-544: never the main line, never anyone else).
-- app.ext_calls keeps, for each extension call, whether a phone really rang. The site check "Staff extensions" fails as soon as
-- a call reached voicemail and nothing rang, and closes with that extension's next call that rings, or once the person has a phone.
-- No applied migration is edited: functions are wrapped (_pre7905) or patched with a guard. SCHEMA_MARKER 7905.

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
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then
    raise exception '7905: the text to change was not found in %: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. which phone an extension rings
create function app.ext_phone(p_user uuid) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select n from (select app.phone_e164(u.phone) as n from users u where u.id = p_user) x
   where app.phone_country(n) in ('CA', 'US') and n is distinct from app.phone_our_number()
     and not exists (select 1 from staff_phone_line_secrets s where s.twilio_number = n)
$$;
revoke all on function app.ext_phone(uuid) from public, anon, authenticated;
grant execute on function app.ext_phone(uuid) to service_role;
comment on function app.ext_phone(uuid) is '7905 (REQ-1499): the phone on a staff account that their extension rings after the portal and the app: a Canada or US number, never one of our own lines.';

-- the person is always in the answer, online or not; their phone goes with it
select pg_temp.patch_fn('app.server_ext_ring(jsonb)'::regprocedure, $o$
    from voice_presence vp
   where vp.user_id = v_user and vp.online and vp.seen_at > now() - interval '2 minutes';$o$, $n$
    from (select v_user as user_id) vp;$n$);
select pg_temp.patch_fn('app.server_ext_ring(jsonb)'::regprocedure, $o$'ring', v_ring, $o$,
  $n$'ring', v_ring, 'phone', nullif(app.ext_phone(v_user), v_from), $n$);

-- the profile (portal and app) says where the extension rings
create function app.ext_rings_words(p_user uuid) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when app.ext_phone(p_user) is null
    then 'It rings in the portal and the app. Add a Canada or US phone number to your account and it rings your phone too.'
    else format('It rings in the portal and the app, then on your phone ending %s: press 1 to take the call.', right(app.ext_phone(p_user), 4)) end
$$;
revoke all on function app.ext_rings_words(uuid) from public, anon, authenticated;
grant execute on function app.ext_rings_words(uuid) to service_role;
select pg_temp.patch_fn('app.my_line_read(uuid)'::regprocedure, $o$'how', app.staff_ext_how(l.extension),$o$,
  $n$'how', concat_ws(' ', app.staff_ext_how(l.extension), app.ext_rings_words(p_user)),$n$);

-- ================================================================ 2. did a phone ring
create table app.ext_calls (
  call_sid text primary key check (call_sid ~ '^CA[0-9a-fA-F]{32}$'),
  user_id uuid not null references public.users (id) on delete cascade,
  extension text not null,
  started_at timestamptz not null default now(),
  had_phone boolean not null,
  ringing_leg text check (ringing_leg in ('portal', 'phone')),
  ringing_at timestamptz,
  rang_seconds integer not null default 0,
  rang_leg text,
  answered_at timestamptz,
  answered_leg text,
  voicemail_at timestamptz,
  hung_up_at timestamptz
);
create index ext_calls_user on app.ext_calls (user_id, started_at desc);
create index ext_calls_started on app.ext_calls (started_at);
alter table app.ext_calls enable row level security;
revoke all on app.ext_calls from public, anon, authenticated;
grant all on app.ext_calls to service_role;
comment on table app.ext_calls is '7905 (REQ-1499): calls to staff extensions, and for how long a phone of that person rang (portal or phone). Read by the site check "Staff extensions". Kept 90 days; no caller number is kept here.';

-- what Twilio reports about one call. A ring counts by its length: a portal nobody has open, or a phone that is off, ends at once.
create function app.server_ext_event(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  c app.ext_calls;
  v_sid text := coalesce(p ->> 'call_sid', '');
  v_kind text := coalesce(p ->> 'kind', '');
  v_leg text := case when p ->> 'leg' in ('portal', 'phone') then p ->> 'leg' end;
  v_user uuid;
begin
  if v_sid !~ '^CA[0-9a-fA-F]{32}$' then return jsonb_build_object('ok', false); end if;
  if v_kind = 'start' then
    select l.user_id into v_user from staff_phone_lines l where l.extension = p ->> 'ext' and app.voice_staff_ok(l.user_id);
    if v_user is null then return jsonb_build_object('ok', false); end if;
    delete from app.ext_calls where started_at < now() - interval '90 days';
    insert into app.ext_calls (call_sid, user_id, extension, had_phone) values (v_sid, v_user, p ->> 'ext', app.ext_phone(v_user) is not null) on conflict (call_sid) do nothing;
  end if;
  select * into c from app.ext_calls where call_sid = v_sid for update;
  if c.call_sid is null then return jsonb_build_object('ok', false); end if;
  case v_kind
    when 'ringing' then
      if v_leg is not null and c.answered_at is null and c.voicemail_at is null then
        update app.ext_calls set ringing_leg = v_leg, ringing_at = clock_timestamp() where call_sid = v_sid;
      end if;
    when 'ring_end' then
      -- a portal or app not opened for 30 days may still be known to Twilio: its ring is heard by nobody
      if c.ringing_leg = v_leg and (v_leg = 'phone' or exists (select 1 from voice_presence vp where vp.user_id = c.user_id and vp.seen_at > now() - interval '30 days')) then
        update app.ext_calls set rang_leg = case when x.s >= rang_seconds then v_leg else rang_leg end, rang_seconds = greatest(rang_seconds, x.s), ringing_leg = null, ringing_at = null
          from (select greatest(extract(epoch from clock_timestamp() - c.ringing_at)::integer, case when coalesce((p ->> 'declined')::boolean, false) then 5 else 0 end) as s) x
         where call_sid = v_sid;
      elsif coalesce((p ->> 'declined')::boolean, false) then
        update app.ext_calls set rang_seconds = greatest(rang_seconds, 5), rang_leg = coalesce(rang_leg, v_leg) where call_sid = v_sid;
      end if;
    when 'answered' then
      update app.ext_calls set answered_at = coalesce(answered_at, now()), answered_leg = coalesce(answered_leg, v_leg) where call_sid = v_sid;
      perform app.server_twilio_inbound(jsonb_build_object('kind', 'answered', 'call_sid', v_sid, 'user_id', c.user_id));
    when 'voicemail' then
      update app.ext_calls set voicemail_at = coalesce(voicemail_at, now()) where call_sid = v_sid;
    when 'hung_up' then
      update app.ext_calls set hung_up_at = coalesce(hung_up_at, now()) where call_sid = v_sid;
    else null;
  end case;
  select * into c from app.ext_calls where call_sid = v_sid;
  return jsonb_build_object('ok', true, 'answered', c.answered_at is not null);
end $$;
create function public.server_ext_event(p jsonb) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.server_ext_event(p) $$;
revoke all on function app.server_ext_event(jsonb), public.server_ext_event(jsonb) from public, anon, authenticated;
grant execute on function app.server_ext_event(jsonb), public.server_ext_event(jsonb) to service_role;

-- ================================================================ 3. the site check
insert into uptime_checks (key, label, kind, path, sort, advice) values
  ('staff_extensions', 'Staff extensions', 'internal', null, 14,
   'A caller entered a staff extension, no phone of that person rang, and the call went to voicemail. That person needs a Canada or US phone number on their account (Admin > Staff), or the CarmaCars app signed in with calls allowed. It closes by itself once they have a phone number, or with the next call to that extension that rings.')
on conflict (key) do nothing;

-- the extensions whose latest call reached voicemail with nothing ringing; null: none. No name, no caller.
create function app.ext_calls_silent(p_now timestamptz default now()) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select 'A call went to voicemail and no phone rang: ' || string_agg(format('extension %s (%s)', x.extension, to_char(x.voicemail_at at time zone 'America/Toronto', 'Mon DD HH24:MI')), ', ' order by x.voicemail_at)
    from (select distinct on (c.user_id) c.* from app.ext_calls c
           where c.started_at > p_now - interval '90 days' and c.hung_up_at is null and (c.voicemail_at is not null or c.answered_at is not null)
           order by c.user_id, c.started_at desc) x
   where x.answered_at is null and x.rang_seconds < 5 and app.voice_staff_ok(x.user_id) and (x.had_phone or app.ext_phone(x.user_id) is null)
  having count(*) > 0
$$;
revoke all on function app.ext_calls_silent(timestamptz) from public, anon, authenticated;
grant execute on function app.ext_calls_silent(timestamptz) to service_role;

alter function app.uptime_internal(timestamptz) rename to uptime_internal_pre7905;
create function app.uptime_internal(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.uptime_internal_pre7905(p_now);
  v_silent text := app.ext_calls_silent(p_now);
begin
  perform app.uptime_record('staff_extensions', v_silent is null, null, null, left(v_silent, 500), p_now);
  return v;
end $$;
select pg_temp.copy_grants('app.uptime_internal(timestamptz)'::regprocedure, 'app.uptime_internal_pre7905(timestamptz)'::regprocedure);
revoke all on function app.uptime_internal_pre7905(timestamptz) from public, anon, authenticated;

-- it alerts at once; the self-heal engine leaves it alone (a restart cannot give a person a phone number)
select pg_temp.patch_fn('app.uptime_notify(timestamptz)'::regprocedure, $o$'quo_credits', 'app_alerts'$o$, $n$'quo_credits', 'app_alerts', 'staff_extensions'$n$);

alter function app.heal_signals(timestamptz) rename to heal_signals_pre7905;
create function app.heal_signals(p_now timestamptz default now())
returns table (source text, key text, fingerprint text, title text, detail text, state text, path text, evidence jsonb)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select * from app.heal_signals_pre7905(p_now) x where not (x.source = 'uptime' and x.key = 'staff_extensions')
$$;
select pg_temp.copy_grants('app.heal_signals(timestamptz)'::regprocedure, 'app.heal_signals_pre7905(timestamptz)'::regprocedure);
revoke all on function app.heal_signals_pre7905(timestamptz) from public, anon, authenticated;
