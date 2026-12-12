-- 6678_req1096_lens.sql
-- REQ-1096 Lens (Abbas Dec 12, reel Dg0mQw8ucw0): the site's own page analytics, built here and not taken from a service:
-- where people click, rage clicks, dead clicks, how far down they read, replays of a page with a cursor, and the channel a
-- visit came from (AI answer engines named). REQ-1097: a staff member watches the page a live visitor has open.
-- Recorded only for sessions with analytics consent (visitor_sessions.consent), never for staff or test visits, and never what
-- a person types: the page copy is masked in the browser (features/lens/snapshot.ts) and cleaned again when staff read it.
-- Nothing here is readable by the browser roles: the recorder's route and the staff routes reach it through service_role.

-- ================================================================ 1. settings
alter table program_settings
  add column if not exists lens_enabled boolean not null default true,
  add column if not exists lens_sample_percent integer not null default 20 check (lens_sample_percent between 0 and 100),
  add column if not exists lens_keep_days integer not null default 30 check (lens_keep_days between 7 and 180),
  add column if not exists lens_live_enabled boolean not null default true;
comment on column program_settings.lens_enabled is 'Lens (6678): record clicks, scroll depth and page copies of visitors who accepted analytics.';
comment on column program_settings.lens_sample_percent is 'Lens (6678): the share of visits (0 to 100) whose page copy and cursor replay are kept. Clicks and scroll depth are kept for every visit.';
comment on column program_settings.lens_keep_days is 'Lens (6678): days a recording, click and scroll record is kept.';
comment on column program_settings.lens_live_enabled is 'Lens (6678, REQ-1097): staff may watch a live visitor''s page (the visitor''s browser sends a frame every 2 seconds only while someone watches).';
select set_config('app.settings_gen', gen_random_uuid()::text, true);

-- ================================================================ 2. tables
create table lens_views (
  id          bigint generated always as identity primary key,
  session_id  uuid not null references visitor_sessions (id) on delete cascade,
  view_key    uuid not null,
  path        text not null,
  device      text not null check (device in ('phone', 'tablet', 'desktop')),
  vw          integer, vh integer, doc_h integer,
  max_depth   integer not null default 0 check (max_depth between 0 and 100),
  active_ms   integer not null default 0,
  clicks      integer not null default 0,
  rage        integer not null default 0,
  dead        integer not null default 0,
  at          timestamptz not null default now(),
  unique (session_id, view_key)
);
create index lens_views_path_idx on lens_views (path, device, at desc);
create index lens_views_at_idx on lens_views (at desc);
create index lens_views_flag_idx on lens_views (at desc) where rage > 0 or dead > 0;
comment on table lens_views is 'Lens (6678): one page view with its summary: how far down it was read, time on it, clicks, rage clicks and dead clicks.';

create table lens_clicks (
  id        bigint generated always as identity primary key,
  view_id   bigint not null references lens_views (id) on delete cascade,
  path      text not null,
  device    text not null check (device in ('phone', 'tablet', 'desktop')),
  kind      text not null check (kind in ('c', 'r', 'd')),
  x         smallint not null check (x between 0 and 1000),
  y         integer not null check (y >= 0),
  sel       text not null default '',
  at        timestamptz not null default now()
);
create index lens_clicks_view_idx on lens_clicks (view_id);
create index lens_clicks_heat_idx on lens_clicks (path, device, at desc);
comment on table lens_clicks is 'Lens (6678): where a click landed (x in thousandths of the page width, y in pixels from the top) and the kind of element (tag and classes, never its text). c click, r rage click, d dead click.';

create table lens_recordings (
  view_id   bigint primary key references lens_views (id) on delete cascade,
  session_id uuid not null references visitor_sessions (id) on delete cascade,
  path      text not null,
  device    text not null check (device in ('phone', 'tablet', 'desktop')),
  vw integer, vh integer, doc_h integer,
  html      bytea not null,
  track     jsonb not null default '[]'::jsonb,
  at        timestamptz not null default now()
);
create index lens_recordings_page_idx on lens_recordings (path, device, at desc);
create index lens_recordings_session_idx on lens_recordings (session_id);
comment on table lens_recordings is 'Lens (6678): the masked copy of a page (gzip) with the cursor and scroll track of that view. Inputs emptied, emails and phone numbers hidden, no scripts.';

create table lens_watch (
  session_id uuid primary key references visitor_sessions (id) on delete cascade,
  by_user    uuid references users (id) on delete set null,
  started_at timestamptz not null default now(),
  until      timestamptz not null
);
comment on table lens_watch is 'Lens (6678, REQ-1097): a staff member is watching this live visitor until this time (10 minutes, renewed by the staff screen). Each start is written to audit_log.';
create index lens_watch_by_user_idx on lens_watch (by_user);

create table lens_frame (
  session_id uuid primary key references visitor_sessions (id) on delete cascade,
  seq        bigint not null default 0,
  html_seq   bigint not null default 0,
  html       bytea,
  pos        jsonb not null default '{}'::jsonb,
  at         timestamptz not null default now()
);
comment on table lens_frame is 'Lens (6678, REQ-1097): the latest frame of a watched live visitor (one row, replaced every 2 seconds, deleted when the watch ends).';

do $$
declare t text;
begin
  foreach t in array array['lens_views', 'lens_clicks', 'lens_recordings', 'lens_watch', 'lens_frame'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy admin_all on %I for all to authenticated using (app.is_admin()) with check (app.is_admin())', t);
    execute format('revoke all on %I from public, anon, authenticated', t);
    execute format('grant all on %I to service_role', t);
  end loop;
end $$;

-- ================================================================ 3. the recorder (service role only)
create or replace function app.lens_state() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('on', s.lens_enabled and s.visitor_tracking_enabled, 'sample', s.lens_sample_percent, 'live', s.lens_live_enabled,
    'watching', coalesce((select jsonb_agg(w.session_id) from lens_watch w where w.until > now()), '[]'::jsonb))
    from (select (app.settings()).*) s
$$;

-- p: the cleaned batch (web/src/features/lens/model.ts cleanLens). Writes only for a session that exists with analytics consent
-- and no exclusion (bot, staff, test). Returns whether a staff member watches it.
create or replace function app.lens_ingest(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  ps program_settings := app.settings();
  s visitor_sessions;
  v_sid uuid := (p ->> 'sid')::uuid;
  v_view bigint;
  v_watch boolean;
  v_dev text := p ->> 'dev';
  c jsonb;
  n_c integer := 0; n_r integer := 0; n_d integer := 0;
  v_have integer;
  v_z bytea;
  v_track jsonb := coalesce(p -> 'track', '[]'::jsonb);
begin
  if not (ps.lens_enabled and ps.visitor_tracking_enabled) then return jsonb_build_object('on', false); end if;
  select * into s from visitor_sessions where id = v_sid and visitor_id = (p ->> 'vid')::uuid;
  if s.id is null or s.consent <> 'analytics' or s.exclude_reason is not null then return jsonb_build_object('on', true, 'watch', false); end if;
  -- a signed-in or known person's pages carry their name, bookings and amounts: clicks and scrolling only, never a page copy
  if s.user_id is not null or s.renter_id is not null then p := p - 'z'; end if;
  v_watch := ps.lens_live_enabled and exists (select 1 from lens_watch w where w.session_id = v_sid and w.until > now());
  -- a live frame: replaces the one row of this session, and only while someone watches
  if coalesce((p ->> 'live')::boolean, false) then
    if v_watch then
      if p ? 'z' then v_z := decode(p ->> 'z', 'base64'); if get_byte(v_z, 0) <> 31 or get_byte(v_z, 1) <> 139 then v_z := null; end if; end if;
      insert into lens_frame (session_id, seq, html_seq, html, pos) values (v_sid, 1, case when v_z is not null then 1 else 0 end, v_z, coalesce(p -> 'pos', '{}'::jsonb))
        on conflict (session_id) do update set seq = lens_frame.seq + 1, at = now(), pos = excluded.pos,
          html = coalesce(excluded.html, lens_frame.html),
          html_seq = case when excluded.html is not null then lens_frame.seq + 1 else lens_frame.html_seq end;
    end if;
    return jsonb_build_object('on', true, 'watch', v_watch);
  end if;
  for c in select * from jsonb_array_elements(coalesce(p -> 'clicks', '[]'::jsonb)) loop
    case c ->> 'k' when 'r' then n_r := n_r + 1; when 'd' then n_d := n_d + 1; else n_c := n_c + 1; end case;
  end loop;
  insert into lens_views (session_id, view_key, path, device, vw, vh, doc_h, max_depth, active_ms, clicks, rage, dead)
  values (v_sid, (p ->> 'pv')::uuid, p ->> 'path', v_dev, (p ->> 'vw')::int, (p ->> 'vh')::int, (p ->> 'dh')::int, coalesce((p ->> 'depth')::int, 0), coalesce((p ->> 'act')::int, 0),
          n_c + n_r + n_d, n_r, n_d)
  on conflict (session_id, view_key) do update
     set max_depth = greatest(lens_views.max_depth, excluded.max_depth), active_ms = greatest(lens_views.active_ms, excluded.active_ms),
         doc_h = greatest(coalesce(lens_views.doc_h, 0), coalesce(excluded.doc_h, 0)), clicks = lens_views.clicks + excluded.clicks,
         rage = lens_views.rage + excluded.rage, dead = lens_views.dead + excluded.dead
  returning id into v_view;
  if n_c + n_r + n_d > 0 and (select clicks from lens_views where id = v_view) <= 400 then
    insert into lens_clicks (view_id, path, device, kind, x, y, sel)
    select v_view, p ->> 'path', v_dev, x.k, x.x, x.y, left(x.sel, 80)
      from jsonb_to_recordset(p -> 'clicks') as x (k text, x int, y int, sel text);
  end if;
  if p ? 'z' then
    v_z := decode(p ->> 'z', 'base64');
    select count(*) into v_have from lens_recordings r where r.session_id = v_sid;
    if get_byte(v_z, 0) = 31 and get_byte(v_z, 1) = 139 and (v_have < 12 or exists (select 1 from lens_recordings r where r.view_id = v_view)) then
      insert into lens_recordings (view_id, session_id, path, device, vw, vh, doc_h, html, track)
      values (v_view, v_sid, p ->> 'path', v_dev, (p ->> 'vw')::int, (p ->> 'vh')::int, (p ->> 'dh')::int, v_z, v_track)
      on conflict (view_id) do update set html = excluded.html, doc_h = excluded.doc_h, at = now(),
        track = case when jsonb_array_length(excluded.track) > 0 then excluded.track else lens_recordings.track end;
    end if;
  elsif jsonb_array_length(v_track) > 0 then
    update lens_recordings set track = v_track, doc_h = greatest(coalesce(doc_h, 0), (p ->> 'dh')::int) where view_id = v_view;
  end if;
  return jsonb_build_object('on', true, 'watch', v_watch);
end $$;

create or replace function public.server_lens_state() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$ select app.lens_state() $$;
create or replace function public.server_lens_ingest(p jsonb) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.lens_ingest(p) $$;

-- ================================================================ 4. staff reads and actions (through the door)
create or replace function app.lens_since(p jsonb) returns timestamptz
language sql stable as $$ select now() - make_interval(days => least(greatest(coalesce(nullif(p ->> 'days', '')::int, 7), 1), 90)) $$;

create or replace function app.lens_staff_read(p_by uuid, p_name text, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_since timestamptz := app.lens_since(p);
  v_path text := nullif(p ->> 'path', '');
  v_dev text := nullif(p ->> 'device', '');
  v_kind text := coalesce(nullif(p ->> 'kind', ''), 'all');
  v_limit integer := least(greatest(coalesce(nullif(p ->> 'limit', '')::int, 40), 1), 100);
  v_out jsonb;
  r lens_recordings;
  w lens_watch;
  f lens_frame;
begin
  perform app.assert_live_staff(p_by);
  if p_name = 'lens_overview' then
    return jsonb_build_object(
      'days', extract(day from now() - v_since)::int,
      'totals', (select jsonb_build_object('views', count(*), 'sessions', count(distinct session_id), 'rage', coalesce(sum(rage), 0), 'dead', coalesce(sum(dead), 0),
                   'avg_depth', coalesce(round(avg(max_depth)), 0), 'recorded', (select count(*) from lens_recordings x where x.at >= v_since))
                   from lens_views where at >= v_since),
      'pages', coalesce((select jsonb_agg(t order by (t ->> 'rage')::int + (t ->> 'dead')::int desc, (t ->> 'views')::int desc) from (
                  select jsonb_build_object('path', path, 'label', app.path_label(path), 'device', device, 'views', count(*), 'rage', sum(rage), 'dead', sum(dead),
                           'avg_depth', round(avg(max_depth)), 'has_copy', exists (select 1 from lens_recordings x where x.path = v.path and x.device = v.device)) t
                    from lens_views v where at >= v_since group by path, device
                   having sum(rage) + sum(dead) > 0 order by sum(rage) + sum(dead) desc, count(*) desc limit 12) q), '[]'::jsonb),
      'channels', coalesce((select jsonb_agg(jsonb_build_object('channel', ch, 'label', app.ad_channel_label(ch), 'group', app.traffic_channel_group(ch), 'sessions', n) order by n desc) from (
                  select app.traffic_channel(utm ->> 'source', utm ->> 'medium', referrer, null) ch, count(*) n
                    from visitor_sessions where started_at >= v_since and consent = 'analytics' and exclude_reason is null group by 1 order by 2 desc limit 12) q), '[]'::jsonb),
      'sessions', (select count(*) from visitor_sessions where started_at >= v_since and consent = 'analytics' and exclude_reason is null));
  elsif p_name = 'lens_pages' then
    return jsonb_build_object('pages', coalesce((select jsonb_agg(t order by (t ->> 'views')::int desc) from (
      select jsonb_build_object('path', path, 'label', app.path_label(path), 'device', device, 'views', count(*), 'clicks', sum(clicks), 'rage', sum(rage), 'dead', sum(dead),
               'has_copy', exists (select 1 from lens_recordings x where x.path = v.path and x.device = v.device)) t
        from lens_views v where at >= v_since group by path, device order by count(*) desc limit 120) q), '[]'::jsonb));
  elsif p_name = 'lens_recordings' then
    return jsonb_build_object('rows', coalesce((select jsonb_agg(t order by (t ->> 'at') desc) from (
      select jsonb_build_object('view', v.id, 'session', v.session_id, 'at', v.at, 'path', v.path, 'label', app.path_label(v.path), 'device', v.device, 'seconds', v.active_ms / 1000,
               'depth', v.max_depth, 'rage', v.rage, 'dead', v.dead, 'who', app.visitor_who(s), 'city', s.city,
               'channel', app.ad_channel_label(app.traffic_channel(s.utm ->> 'source', s.utm ->> 'medium', s.referrer, null))) t
        from lens_views v join lens_recordings rc on rc.view_id = v.id join visitor_sessions s on s.id = v.session_id
       where v.at >= v_since and (v_path is null or v.path = v_path) and (v_dev is null or v.device = v_dev)
         and (v_kind = 'all' or (v_kind = 'rage' and v.rage > 0) or (v_kind = 'dead' and v.dead > 0) or (v_kind = 'any' and v.rage + v.dead > 0))
       order by v.at desc limit v_limit) q), '[]'::jsonb));
  elsif p_name = 'lens_recording' then
    select * into r from lens_recordings where view_id = nullif(p ->> 'view', '')::bigint;
    if r.view_id is null then raise exception 'That recording is no longer kept' using errcode = 'P0002'; end if;
    return jsonb_build_object('view', r.view_id, 'path', r.path, 'label', app.path_label(r.path), 'device', r.device, 'vw', r.vw, 'vh', r.vh, 'doc_h', r.doc_h, 'at', r.at, 'track', r.track,
      'clicks', coalesce((select jsonb_agg(jsonb_build_object('k', c.kind, 'x', c.x, 'y', c.y, 'sel', c.sel) order by c.id) from lens_clicks c where c.view_id = r.view_id), '[]'::jsonb),
      'others', coalesce((select jsonb_agg(jsonb_build_object('view', v.id, 'at', v.at, 'path', v.path, 'label', app.path_label(v.path), 'rage', v.rage, 'dead', v.dead) order by v.at)
                            from lens_views v join lens_recordings x on x.view_id = v.id where v.session_id = r.session_id), '[]'::jsonb));
  elsif p_name = 'lens_snapshot' then
    if nullif(p ->> 'view', '') is not null then
      select * into r from lens_recordings where view_id = (p ->> 'view')::bigint;
    else
      -- the newest copy of this page for this device (else any device) kept in the window
      select * into r from lens_recordings where path = v_path and (device = v_dev or v_dev is null) order by at desc limit 1;
      if r.view_id is null then select * into r from lens_recordings where path = v_path order by (device = v_dev) desc, at desc limit 1; end if;
    end if;
    if r.view_id is null then return jsonb_build_object('found', false); end if;
    return jsonb_build_object('found', true, 'z', encode(r.html, 'base64'), 'vw', r.vw, 'vh', r.vh, 'doc_h', r.doc_h, 'device', r.device, 'at', r.at);
  elsif p_name = 'lens_heatmap' then
    if v_path is null then raise exception 'Choose a page' using errcode = '22023'; end if;
    v_dev := coalesce(v_dev, 'desktop');
    select jsonb_build_object('path', v_path, 'label', app.path_label(v_path), 'device', v_dev,
      'views', (select count(*) from lens_views v where v.path = v_path and v.device = v_dev and v.at >= v_since),
      'clicks', (select count(*) from lens_clicks c where c.path = v_path and c.device = v_dev and c.at >= v_since),
      'rage', (select count(*) from lens_clicks c where c.path = v_path and c.device = v_dev and c.at >= v_since and c.kind = 'r'),
      'dead', (select count(*) from lens_clicks c where c.path = v_path and c.device = v_dev and c.at >= v_since and c.kind = 'd'),
      'doc_h', (select max(doc_h) from lens_views v where v.path = v_path and v.device = v_dev and v.at >= v_since),
      'cells', coalesce((select jsonb_agg(t) from (
                 select jsonb_build_object('x', (c.x / 25) * 25 + 12, 'y', (c.y / 20) * 20 + 10, 'n', count(*), 'r', count(*) filter (where c.kind = 'r'), 'd', count(*) filter (where c.kind = 'd')) t
                   from lens_clicks c where c.path = v_path and c.device = v_dev and c.at >= v_since group by c.x / 25, c.y / 20 order by count(*) desc limit 3000) q), '[]'::jsonb),
      'depth', (select coalesce(jsonb_agg(pct order by b), '[]'::jsonb) from (
                 select b, case when tot = 0 then 0 else round(100.0 * n / tot) end pct from (
                   select g.b, (select count(*) from lens_views v where v.path = v_path and v.device = v_dev and v.at >= v_since and v.max_depth >= g.b) n,
                          (select count(*) from lens_views v where v.path = v_path and v.device = v_dev and v.at >= v_since) tot
                     from generate_series(10, 100, 10) g (b)) z) y),
      'targets', coalesce((select jsonb_agg(t) from (
                 select jsonb_build_object('sel', c.sel, 'n', count(*), 'r', count(*) filter (where c.kind = 'r'), 'd', count(*) filter (where c.kind = 'd')) t
                   from lens_clicks c where c.path = v_path and c.device = v_dev and c.at >= v_since and c.sel <> '' group by c.sel order by count(*) desc limit 8) q), '[]'::jsonb))
      into v_out;
    return v_out;
  elsif p_name = 'lens_frame' then
    select * into w from lens_watch where session_id = nullif(p ->> 'session', '')::uuid;
    if w.session_id is null or w.until <= now() then return jsonb_build_object('watching', false); end if;
    select * into f from lens_frame where session_id = w.session_id;
    if f.session_id is null then return jsonb_build_object('watching', true, 'waiting', true, 'until', w.until); end if;
    return jsonb_build_object('watching', true, 'until', w.until, 'seq', f.seq, 'at', f.at, 'pos', f.pos,
      'z', case when f.html is not null and f.html_seq > coalesce(nullif(p ->> 'since', '')::bigint, -1) then encode(f.html, 'base64') end,
      'stale', f.at < now() - interval '15 seconds');
  end if;
  raise exception 'Unknown read %', p_name using errcode = '22023';
end $$;

create or replace function app.lens_staff_do(p_by uuid, p_name text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  ps program_settings := app.settings();
  s visitor_sessions;
  v_sid uuid := nullif(p ->> 'session', '')::uuid;
  v_until timestamptz := now() + interval '10 minutes';
  v_new boolean;
begin
  perform app.assert_live_staff(p_by);
  if p_name = 'lens_watch' then
    if not ps.lens_live_enabled then raise exception 'Watching live visitors is off in Program settings' using errcode = '22023'; end if;
    select * into s from visitor_sessions where id = v_sid;
    if s.id is null or s.consent <> 'analytics' or s.exclude_reason is not null then raise exception 'This visitor did not accept analytics, so their page cannot be shown' using errcode = '22023'; end if;
    if s.user_id is not null or s.renter_id is not null then raise exception 'This visitor is signed in, so their page is never shown' using errcode = '22023'; end if;
    if s.last_seen_at < now() - make_interval(mins => ps.visitor_live_minutes) or s.ended_at is not null then raise exception 'This visitor has left the site' using errcode = '22023'; end if;
    v_new := not exists (select 1 from lens_watch w where w.session_id = v_sid and w.until > now());
    insert into lens_watch (session_id, by_user, until) values (v_sid, p_by, v_until)
      on conflict (session_id) do update set by_user = p_by, until = v_until, started_at = case when lens_watch.until > now() then lens_watch.started_at else now() end;
    if v_new then
      delete from lens_frame where session_id = v_sid;
      insert into audit_log (actor_user_id, action, entity_table, entity_id, after) values (p_by, 'lens_watch', 'visitor_sessions', v_sid::text, jsonb_build_object('until', v_until));
    end if;
    return jsonb_build_object('ok', true, 'until', v_until);
  elsif p_name = 'lens_unwatch' then
    update lens_watch set until = now() where session_id = v_sid and until > now();
    delete from lens_frame where session_id = v_sid;
    return jsonb_build_object('ok', true);
  end if;
  raise exception 'Unknown action %', p_name using errcode = '22023';
end $$;

-- ================================================================ 5. the door
do $$ begin
  if exists (select 1 from pg_proc where proname = 'door_pre6678' and pronamespace = 'app'::regnamespace) then raise exception '6678 ran twice'; end if;
end $$;
create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6678;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if (p_call in ('va_read', 'admin_read') and p_name in ('lens_overview', 'lens_pages', 'lens_recordings', 'lens_recording', 'lens_snapshot', 'lens_heatmap', 'lens_frame'))
     or (p_call in ('va_do', 'admin_do') and p_name in ('lens_watch', 'lens_unwatch')) then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return case when p_call like '%\_read' then app.lens_staff_read(p_user, p_name, coalesce(p, '{}'::jsonb) - '_va')
                else app.lens_staff_do(p_user, p_name, coalesce(p, '{}'::jsonb) - '_va') end;
  end if;
  return app.door_pre6678(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6678(uuid, text, text, text, jsonb)'::regprocedure);

-- ================================================================ 6. housekeeping
create or replace function app.job_lens_housekeeping() returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_keep integer := (app.settings()).lens_keep_days;
  n_views integer; n_watch integer;
begin
  delete from lens_views where at < now() - make_interval(days => v_keep);
  get diagnostics n_views = row_count;
  delete from lens_watch where until < now() - interval '1 hour';
  get diagnostics n_watch = row_count;
  delete from lens_frame f where not exists (select 1 from lens_watch w where w.session_id = f.session_id and w.until > now());
  return jsonb_build_object('views', n_views, 'watches', n_watch);
end $$;

-- ================================================================ 7. grants: the server only
do $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig from pg_proc p
            where (p.pronamespace = 'app'::regnamespace and p.proname in ('lens_state', 'lens_ingest', 'lens_since', 'lens_staff_read', 'lens_staff_do', 'job_lens_housekeeping', 'door_pre6678'))
               or (p.pronamespace = 'public'::regnamespace and p.proname in ('server_lens_state', 'server_lens_ingest'))
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
    execute format('grant execute on function %s to service_role', r.sig);
  end loop;
end $$;

do $$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then return; end if;
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise warning 'pg_cron could not be created in this database (%): the Lens housekeeping job is not scheduled', sqlerrm;
    return;
  end;
  perform cron.schedule('carmacars-req1096-lens-housekeeping', '25 * * * *', $q$select app.job_lens_housekeeping()$q$);
end $$;

-- GUIDES 6678 START (generated by supabase/seed/gen-guides.mjs from docs/guides/content; do not edit by hand)
select app.guide_release_section('admin', 'live-visitors-and-live-chat', 'chapter', 'tolls-and-tickets', 'See who is on the site right now and what they look at, with buying signals, and answer the live chat. The CarmaCars assistant answers the chat first; you take over whenever you want, and it hands over by itself for complaints, damage, payments and anything it should not answer.

## Live visitors

Visitors who accepted analytics (or got the notice in Canada outside Quebec and the US), known customers on their own booking pages and anyone in a chat.

1. Open **Today** > **Visitors**. Three tabs sit on top: **Live now**, **Chat** (live chat, with Texts and calls) and **History**; the menu''s count is the chats waiting plus the hot visitors. On Live now the map is at the top (see Live map below); under it, **Live now** lists who is on the site now (seen in the last 5 minutes; an open page says it is still there every 45 seconds, so someone reading one page stays on the list), and **History** the visits before (see Past visits below). The line at the top of Live now counts who is live, the visitors today (people, with their visits), hot visitors now, known customers now and chats today. The menu shows how many hot visitors are on the site. Each visitor has an icon for what they are doing (in a chat, a form sent or started, a known customer, on the site); a known person shows what they are to us (Owner, Owner · renter, Investor, Partner, Staff, Renter) from all their records, never just "renter" for an owner; press it, or **Show on the map**, to see them on the map with their card. Filter the list by type, city and source.
2. Visitors who chose necessary cookies only are never recorded: a line under the counts says how many chose that today. Closing the tab takes a visitor off the list at once.
3. Each visitor shows a booking likelihood from 0 to 100, with Hot (60 or more), Warm (30 or more) or Cold. The list is sorted by it; choose "Most recent" in Sort, or tick "Hot and warm only".
4. "Why" gives the three strongest reasons, for example "Pickup tomorrow · Reached step 3 of the request form · Tapped to call". The badges are all the signals of the visit; the dots say how strong each is.
5. Each visitor also shows their name when known (signed in, or arrived from one of our emails), otherwise "Visitor from Toronto, phone"; the page and car they are on, and how many others look at that car now; the device, city, the site or campaign that sent them and "from an ad".
6. Suggested: the best next step and the message to send. Press **Invite to chat with this message** to send it at once, **Edit the message** to change it first, **Offer a 10% discount code**, **Assign to Sales** or, when their dates are taken, **Suggest a similar free car**.
7. Press **Pages** for every page and event of the visit with each signal''s points, or **Start a chat** to write your own message. They see it in a bubble and reply from it.
8. Below: hot visitors today (and whether someone acted), the signals of the last 24 hours, and the most viewed cars of the week with prices shown and the car most compared with each. The page refreshes by itself every 15 seconds.

## Name a visitor

When you learn who a visitor is (they called, or told you in the chat), give them a name. Only staff see it.

1. On their line, press **Name**. Type the name and, if you have them, their phone, email and a note. Press **Save the name**.
2. The name shows on Visitors (Live now and History), the visit''s pages and Live chat, and on every later visit from the same browser. The line says who named them, with the phone, email and note.
3. A phone you add also saves them as a contact in Quo, and a call or text from that number shows the name in Texts and calls.
4. Kept consistent: if they later book or sign in, the name the booking has replaces yours ("Booked"). A chat from another browser with the same email or phone gets the same name, and a chat''s email or phone fills in the ones you left empty.
5. **Edit name** changes it; **Remove the name** takes it off.

## Live map

A map of the Greater Toronto Area from Hamilton at the bottom to Barrie at the top, Toronto in the middle, with a dot for every lead, made for a TV or monitor in the office. It reads like a real map: every city and town is outlined (the GTA''s regions, Toronto, Peel, York, Durham, Halton and Hamilton, a little stronger), with the highways and the major roads, the cities'' names, a soft glow where people live and the Niagara Escarpment and the Oak Ridges Moraine as gentle ridges; the lake stays dark and quiet. A lead outside that area widens the map, keeping Toronto in the middle.

1. Open **Today** > **Visitors**: the map is at the top. The four numbers: who is on the site now, requests today, cars on rent now and the money collected this month.
2. Each dot is one person, coloured by their stage: green on rent or booked, amber requests and forms (a request, a form sent or a form started), cyan on the site now or a game played, grey past renters. The stages under the map count each one; press one to hide or show it. Renters on rent, bookings and hot leads show as a small card with a photo of their car, framed in their stage colour (the make''s initial when the car has no photo); a hot lead not yet booked has a rose ring. Cards that would cover each other move apart, with a fine line back to their place. Each card and dot carries the person''s first name and last initial ("Visitor in Mississauga" when we do not know who it is). A visitor on the site breathes slowly, a new event sends one ripple, and crowded dots join in a count bubble, coloured by the hottest person in it (press it to zoom in until it splits; people on one spot open as a ring). Names show only for leads and hot visitors, from city zoom up, and pins are a little smaller at city zoom. Busy areas glow softly. The C marker is home base (the delivery origin in **Settings** > **Program**), with a thin line running to each car on rent or booked.
3. Rest the pointer on a lead (a dot or a car card), or move to it with Tab, to preview its card; press it to keep the card open (on a phone or tablet, tap it). The card shows the full name, the stage, the score from 0 to 100 with every signal, the car they looked at last with its photo and daily price, the city, how long they were on the site or when they were last seen, and a link to open the booking, the renter, Live visitors or Renter leads. Press × or Escape to close it. In the list under the map (Live now or History), press a visitor''s icon or **Show on the map** to bring them to the middle of the map with their card.
4. Phones and emails are hidden until you turn on **Show contact** (above the map, and at the top of the side panel in TV mode); the switch works for the map and for the list under it. The choice is remembered on that computer. While it is off, the page never receives them, so a TV left on holds none. Only Admins see them, as on the renter and lead pages.
5. Press **Open TV mode** on the computer connected to the TV and make the browser full screen (F11 on Windows, Control Command F on a Mac). The map fills the screen with the four numbers on top and the stages on On the road''s title line (no pin hides under the numbers or On the road); along the bottom, On the road: the cars on rent and those picked up today, with the renter and when the car is due back (a booking with no car yet shows Car not assigned); on the right, the hottest lead with the car''s photo and the signals that put them there (leads only: never someone on rent or booked; "No hot leads right now" when there is none; changing every 10 seconds) and the live feed, one line per event. Press a lead on the map, in the live feed or in On the road for its card; on the TV the card closes by itself after 20 seconds. It refreshes every 30 seconds and hides the pointer when the mouse is still.

- Where a dot goes: the approximate place of the visitor''s network (about 1 km, from Cloudflare), else the centre of the renter''s home city or of the visit''s city. Nothing is looked up and no address is shown. People with no place are counted under the map.
- The score adds up the points of the signals: what they did (on rent, booking, request, form sent or started), a game played or its prize claimed, past rentals, a returning visit, pages, minutes on the site, cars viewed, on the site now, from an ad, and the strongest Live visitors reasons. 60 or more is hot, 30 or more warm.
- No hardware acceleration: when the browser has WebGL turned off (in Chrome, Settings > System > Use graphics acceleration when available), the same map is drawn another way, a little slower, and a note in the corner says so. Turning hardware acceleration on makes it faster.
- The fleet layer: once CarmaCars'' trackers report, each car shows on the map with its photo, the direction it is going and its status (on rent, available, in service). Tick **Fleet** to show or hide it.

> Good to know: When one part of the map cannot be read (the numbers at the top, the visitors and leads, or the fleet), the map says which under the legend and draws the rest; it tries again every 30 seconds.

## Past visits (History)

Press **History** under the map for the visits before now, in one list grouped by day (Today, Yesterday, then the date). Each visit is one row: the time, who (a name when we know it, with what they are to us: Owner, Owner · renter, Investor, Partner, Staff or Renter), the city, where they came from (ad, search, direct), the pages and small photos of the cars they looked at (up to 3 and "+n"), a dot for the score and what it led to (Request sent, Booked, Account, Lead, Chat or Left). Press a row for the pages in order, how long and where; **Open the visit** has every page and event, and **Show on the map** finds them there when they are still on it. Pick **Today**, **7 days**, **30 days** or **90 days** to set the dates in one press, or **Custom** to type them; the Source and Led to filters are next to the dates and **More filters** has the city, the device, the landing page, the country, new or returning, and bots and staff. The search box above the list narrows the rows on the page. One line shows the totals; **Day by day and top pages** opens the chart and the top lists. Visitor history and Live visitors are now this one page; their old links open it.

## The signals

Each signal adds points to the booking likelihood. They come from what the visitor does on the site, never from what they type.

- Intent: dates searched again and again, saw the full price, reached the booking form (and which step), came back for the same car on another day, comparing two or three cars, read the cancellation policy, read about the deposit, insurance or requirements, tapped to call, text or WhatsApp us or copied our number, checked delivery, looked through many photos or stayed long on one car.
- Urgency: pickup within 72 hours, weekend or holiday dates, on a phone late at night, came from a city or model page or a "near me" search.
- Value: a weekly or monthly rental, a premium car, SUV or van, adding a driver, asked about young drivers, a business email.
- Hesitation: watching the price (sorted by lowest price, lowered the price limit), left after seeing the price, unsure about the deposit, trouble with a form, the car not free for their dates.
- Context: came from an ad, a past renter, an offer or payment waiting, a game code not used yet, a popular car. The signals of known customers (offer opened, pay page left, change proposal, request stopped, returning visitor, viewing spree) count too.

## Hot visitors and the actions

- When a visitor turns hot, everyone with Live visitors open sees an alert at the top of the page. Turn on desktop alerts in Live chat to get one on your computer too; none come in the quiet hours (11 pm to 7 am). No email is sent.
- A discount code is single use, 10% off the rental charge (at most $75), valid 3 days, one per visitor a week and 10 a day per person. Admins and Sales send them; the code goes in the chat with the message.
- Assign to Sales gives the visitor to the Sales person on shift (or to you if you work Sales) and raises a task with the reasons and the contact when we know who they are.
- Each action shows on the visitor ("Invited by Lena, 2 min ago") so two people do not write to the same visitor.

## Signal settings

1. Open **Today** > **Visitors** and press **Signal settings** (above the Live now list).
2. Score and actions: from how many points a visitor is hot or warm, when a signal is strong or medium, the hot alert, and the discount code (percent, most off a booking, days valid, codes a day per person, whether customer service may send codes, and the message).
3. Each signal: on or off, its points, its thresholds (for example 72 hours for "Pickup soon", 3 searches for "Searching dates again and again"), the suggested action and the message. {car}, {days}, {pickup} and the other words in braces are filled in from the visit.
4. Press **Save the signals**. The next look at each visit uses them.

## Follow-up tasks

Signals of known visitors become tasks with a suggested action, for example "Call or message Maya Chen: opened offer CC-1042 twice, no answer for 6 hours".

- An offer opened and not answered: after 6 hours, to Sales when the booking is credited to someone in Sales, otherwise customer service.
- The pay page left without paying: after 30 minutes, customer service. The change proposal opened twice: customer service.
- A booking request started and stopped, or a viewing spree, by a known visitor: Sales.
- A task closes by itself when the renter answers the offer, pays or answers the proposal. Each signal raises one task only.
- The thresholds are in **Settings** > **Program**, group "Live visitors and live chat", with how long "on the site now" lasts (5 minutes) and how often an open page says it is still there (45 seconds). Follow-ups done count in My sales.

## Recovery emails

Known renters who stop before finishing get one polite reminder, and at most one more a day later.

- An offer opened and not answered: after 4 hours. The pay page left without paying: after an hour. A change proposal opened and not answered: after 4 hours.
- A booking request started and not sent: after 2 hours, and only to renters who agreed to hear from us (marketing consent).
- Sent only between 9:00 and 21:00 Toronto time, never to someone who unsubscribed, and never while a staff member is handling the renter (a task they took, a chat with a person, a message from staff).
- They stop as soon as the renter answers, pays or sends the request; a reminder still waiting is not sent. The delays and hours are in Program settings, "Booking recovery emails".

## Interest in a car

**Cars** > **Vehicles**, a car, Overview: "Interest on the site" shows who is looking now, views today and in 7 days, the people who saw the price for their dates, conversion over 30 days (requests from the people who viewed it), the cars most often compared with it, and the last 14 days. The Vehicles list has "Most viewed cars this week".

## A renter''s visits

On a renter''s page (People > Renters, the name) and on a booking''s Messages & history section, the Activity log (chip **Website**) lists each visit, when they viewed the offer, opened the change proposal, viewed or left the pay page, searched, the signals, and (chip **Live chat**) their chats line by line.

## Live chat

1. A visitor who asks for a person is a line on To do, marked Now: press **Open the chat**. Or open **Today** > **Visitors** and press the **Chat** tab (the old Live chat address opens it). The menu counts the chats that need a reply: a chat waiting for a person, or one a person has where the visitor wrote last. Live chat shows the same number. Those chats come first, with their minutes against the first reply target (5 minutes).
2. Choose a conversation. Beside it you see the visitor''s page, pages, signals, and the renter with their bookings when known.
3. Press **Take over**: the assistant stops and the visitor reads that you joined. Writing a reply also takes over. Press **Send** (or Enter).
4. **Hand back to the assistant** lets it answer again. **Close** ends the chat; if the visitor gave an email they get a copy. **Email the transcript** sends it any time.
5. Alerts: each new visitor message that waits for staff sends one alert to the bell and, with phone alerts on, to your phone (topic Messages), on shift or not. A chat someone has goes to that person only. The alert clears when someone replies or the chat closes. "Email me when a chat waits (while I am on shift)" and desktop alerts in this browser are in Notify me.

> Tip: The assistant only repeats prices from our pricing (a quote or the car''s rates), never offers discounts or promises a car, never talks about insurance and never names a provider. Each reply it was not allowed to send says so in the conversation. When nobody is on shift, the chat asks for the visitor''s name, email or phone and raises a task. A booking from a chat you handled is credited only when you choose "I sourced this client" on the quote or offer.

## When the visitor leaves

- A visitor not seen on the site for 10 minutes has left (Settings > Program, "Live chat: a visitor not seen on the site for this many minutes has left").
- No phone or email: the chat closes by itself, marked **Visitor left, no contact**. It leaves the count and its alerts clear.
- A phone or email (typed in the chat, left in the contact box, or on their renter account): the chat stays open as **Follow up by text/email**, out of the count, and customer service gets the task "Follow up by text/email" in their queue. Text or email them, then mark the task done.
- A visitor who comes back to the site opens the chat again where it was.

## When the assistant does not answer

The assistant answers first, within seconds, and asks for a phone number or email early so we can follow up. It hands over when the visitor asks for a person or when it is not sure. Since Dec 7 it runs on plain rules, not an AI model: it reads dates, car, price, availability, a booking request and a request for a person, and answers in under a second. A question it cannot match goes to a person.

- When it cannot answer, Live chat shows **AI replies paused** with the reason: turned off in Settings or the last reply failed. The chat goes to a person and the conversation shows a staff note (only staff see it).
- Common questions (the deposit, age and licence, how booking works, cancellation, hours, delivery) are answered from our own facts with no AI use.
- AI is paid by use (Cloudflare Workers AI): open **Settings**, then **Usage** for the month''s spend. A To do appears at US$20; at US$40 background AI pauses until next month. Chat, live checks and the staff assistant are never stopped.

## The assistant''s settings

In Program settings, "Live visitors and live chat": the chat on or off, the AI first or not (on by default), its model (Llama 3.1 8B), the neurons it may use a day (6,000, a few hundred replies; then chats wait for a person), when a visitor has left (10 minutes), the greeting on car pages after some seconds (off by default), how long chats and visits are kept, as the privacy policy says: chats 12 months, the pages of a visit 90 days, the visit''s summary in History 13 months, and the daily totals, which name no one, 3 years.

## What a visitor typed

A visitor who typed contact details into a form shows them on their line: "Typed into the booking request, not sent: Maya Chen, maya@example.com", with **Email not confirmed** until they open the link we emailed, and **Renter page**.


## Visitors for customer service and Sales

Customer service and Sales have the same Visitors page in their menu: the map with its clusters, Live now, Chat and History, the roles and Show contact. Their map has no fleet layer and no money figure; History opens a visit''s details in the list (the visit''s own page stays in Admin). The staff Live visitors and Live chat addresses open it.

## Signals that alert on their own (release 34)
Open Signal settings. Each signal has a box, Alert on its own. When it is ticked and that signal turns on in a visit, the Admins and the customer service and Sales staff on duty get an alert at once, without waiting for the visitor to turn Hot, once a visitor a day. It is ticked for Came back for the same car. Untick it to stop those alerts; the signal still counts towards the score.

## Working now and the leaderboard

The live map (and its TV mode) shows **Working now**: staff clocked in or on a field shift, with their role and since when, and **Sales this week**, the bookings credited to each salesperson. **On rent now** counts every booking on a trip, those whose pickup was never recorded included.

## A booking confirmed (release 35)

When a booking is confirmed, the live map celebrates it once on each screen: confetti and a pulse at the renter''s place (the middle of the map when it is not placed), and a note with the car and who gets the Sales credit. A screen set to reduce motion shows the note only.', 'Live visitors and live chat', 'Who is on the site now and who came before, on the map and in one list (Today > Visitors): how likely each visitor is to book and why, one-click actions, follow-ups, interest per car, the chat inbox, and TV mode for the office.',
  'See who is on the site right now and what they look at, with buying signals, and answer the live chat. The CarmaCars assistant answers the chat first; you take over whenever you want, and it hands over by itself for complaints, damage, payments and anything it should not answer.

## Live visitors

Visitors who accepted analytics (or got the notice in Canada outside Quebec and the US), known customers on their own booking pages and anyone in a chat.

1. Open **Today** > **Visitors**. Three tabs sit on top: **Live now**, **Chat** (live chat, with Texts and calls) and **History**; the menu''s count is the chats waiting plus the hot visitors. On Live now the map is at the top (see Live map below); under it, **Live now** lists who is on the site now (seen in the last 5 minutes; an open page says it is still there every 45 seconds, so someone reading one page stays on the list), and **History** the visits before (see Past visits below). The line at the top of Live now counts who is live, the visitors today (people, with their visits), hot visitors now, known customers now and chats today. The menu shows how many hot visitors are on the site. Each visitor has an icon for what they are doing (in a chat, a form sent or started, a known customer, on the site); a known person shows what they are to us (Owner, Owner · renter, Investor, Partner, Staff, Renter) from all their records, never just "renter" for an owner; press it, or **Show on the map**, to see them on the map with their card. Filter the list by type, city and source.
2. Visitors who chose necessary cookies only are never recorded: a line under the counts says how many chose that today. Closing the tab takes a visitor off the list at once.
3. Each visitor shows a booking likelihood from 0 to 100, with Hot (60 or more), Warm (30 or more) or Cold. The list is sorted by it; choose "Most recent" in Sort, or tick "Hot and warm only".
4. "Why" gives the three strongest reasons, for example "Pickup tomorrow · Reached step 3 of the request form · Tapped to call". The badges are all the signals of the visit; the dots say how strong each is.
5. Each visitor also shows their name when known (signed in, or arrived from one of our emails), otherwise "Visitor from Toronto, phone"; the page and car they are on, and how many others look at that car now; the device, city, the site or campaign that sent them and "from an ad".
6. Suggested: the best next step and the message to send. Press **Invite to chat with this message** to send it at once, **Edit the message** to change it first, **Offer a 10% discount code**, **Assign to Sales** or, when their dates are taken, **Suggest a similar free car**.
7. Press **Pages** for every page and event of the visit with each signal''s points, or **Start a chat** to write your own message. They see it in a bubble and reply from it.
8. Below: hot visitors today (and whether someone acted), the signals of the last 24 hours, and the most viewed cars of the week with prices shown and the car most compared with each. The page refreshes by itself every 15 seconds.

## Watch a visitor''s page and see where people click

For visitors who accepted analytics only. Public pages only; nothing a visitor types is ever shown.

1. On a live visitor, press **Watch page**. A picture of the page they are on opens, with their cursor and scroll, and refreshes every 2 seconds for up to 10 minutes. Press **Stop watching** to close it. Each watch is logged.
2. Open Visitors, then **Lens**. Overview shows where visitors come from (including AI assistants) and the pages with rage clicks and dead clicks. **Recordings** replays a visit. **Heat maps** shows clicks and how far people scroll on a page.

## Name a visitor

When you learn who a visitor is (they called, or told you in the chat), give them a name. Only staff see it.

1. On their line, press **Name**. Type the name and, if you have them, their phone, email and a note. Press **Save the name**.
2. The name shows on Visitors (Live now and History), the visit''s pages and Live chat, and on every later visit from the same browser. The line says who named them, with the phone, email and note.
3. A phone you add also saves them as a contact in Quo, and a call or text from that number shows the name in Texts and calls.
4. Kept consistent: if they later book or sign in, the name the booking has replaces yours ("Booked"). A chat from another browser with the same email or phone gets the same name, and a chat''s email or phone fills in the ones you left empty.
5. **Edit name** changes it; **Remove the name** takes it off.

## Live map

A map of the Greater Toronto Area from Hamilton at the bottom to Barrie at the top, Toronto in the middle, with a dot for every lead, made for a TV or monitor in the office. It reads like a real map: every city and town is outlined (the GTA''s regions, Toronto, Peel, York, Durham, Halton and Hamilton, a little stronger), with the highways and the major roads, the cities'' names, a soft glow where people live and the Niagara Escarpment and the Oak Ridges Moraine as gentle ridges; the lake stays dark and quiet. A lead outside that area widens the map, keeping Toronto in the middle.

1. Open **Today** > **Visitors**: the map is at the top. The four numbers: who is on the site now, requests today, cars on rent now and the money collected this month.
2. Each dot is one person, coloured by their stage: green on rent or booked, amber requests and forms (a request, a form sent or a form started), cyan on the site now or a game played, grey past renters. The stages under the map count each one; press one to hide or show it. Renters on rent, bookings and hot leads show as a small card with a photo of their car, framed in their stage colour (the make''s initial when the car has no photo); a hot lead not yet booked has a rose ring. Cards that would cover each other move apart, with a fine line back to their place. Each card and dot carries the person''s first name and last initial ("Visitor in Mississauga" when we do not know who it is). A visitor on the site breathes slowly, a new event sends one ripple, and crowded dots join in a count bubble, coloured by the hottest person in it (press it to zoom in until it splits; people on one spot open as a ring). Names show only for leads and hot visitors, from city zoom up, and pins are a little smaller at city zoom. Busy areas glow softly. The C marker is home base (the delivery origin in **Settings** > **Program**), with a thin line running to each car on rent or booked.
3. Rest the pointer on a lead (a dot or a car card), or move to it with Tab, to preview its card; press it to keep the card open (on a phone or tablet, tap it). The card shows the full name, the stage, the score from 0 to 100 with every signal, the car they looked at last with its photo and daily price, the city, how long they were on the site or when they were last seen, and a link to open the booking, the renter, Live visitors or Renter leads. Press × or Escape to close it. In the list under the map (Live now or History), press a visitor''s icon or **Show on the map** to bring them to the middle of the map with their card.
4. Phones and emails are hidden until you turn on **Show contact** (above the map, and at the top of the side panel in TV mode); the switch works for the map and for the list under it. The choice is remembered on that computer. While it is off, the page never receives them, so a TV left on holds none. Only Admins see them, as on the renter and lead pages.
5. Press **Open TV mode** on the computer connected to the TV and make the browser full screen (F11 on Windows, Control Command F on a Mac). The map fills the screen with the four numbers on top and the stages on On the road''s title line (no pin hides under the numbers or On the road); along the bottom, On the road: the cars on rent and those picked up today, with the renter and when the car is due back (a booking with no car yet shows Car not assigned); on the right, the hottest lead with the car''s photo and the signals that put them there (leads only: never someone on rent or booked; "No hot leads right now" when there is none; changing every 10 seconds) and the live feed, one line per event. Press a lead on the map, in the live feed or in On the road for its card; on the TV the card closes by itself after 20 seconds. It refreshes every 30 seconds and hides the pointer when the mouse is still.

- Where a dot goes: the approximate place of the visitor''s network (about 1 km, from Cloudflare), else the centre of the renter''s home city or of the visit''s city. Nothing is looked up and no address is shown. People with no place are counted under the map.
- The score adds up the points of the signals: what they did (on rent, booking, request, form sent or started), a game played or its prize claimed, past rentals, a returning visit, pages, minutes on the site, cars viewed, on the site now, from an ad, and the strongest Live visitors reasons. 60 or more is hot, 30 or more warm.
- No hardware acceleration: when the browser has WebGL turned off (in Chrome, Settings > System > Use graphics acceleration when available), the same map is drawn another way, a little slower, and a note in the corner says so. Turning hardware acceleration on makes it faster.
- The fleet layer: once CarmaCars'' trackers report, each car shows on the map with its photo, the direction it is going and its status (on rent, available, in service). Tick **Fleet** to show or hide it.

> Good to know: When one part of the map cannot be read (the numbers at the top, the visitors and leads, or the fleet), the map says which under the legend and draws the rest; it tries again every 30 seconds.

## Past visits (History)

Press **History** under the map for the visits before now, in one list grouped by day (Today, Yesterday, then the date). Each visit is one row: the time, who (a name when we know it, with what they are to us: Owner, Owner · renter, Investor, Partner, Staff or Renter), the city, where they came from (ad, search, direct), the pages and small photos of the cars they looked at (up to 3 and "+n"), a dot for the score and what it led to (Request sent, Booked, Account, Lead, Chat or Left). Press a row for the pages in order, how long and where; **Open the visit** has every page and event, and **Show on the map** finds them there when they are still on it. Pick **Today**, **7 days**, **30 days** or **90 days** to set the dates in one press, or **Custom** to type them; the Source and Led to filters are next to the dates and **More filters** has the city, the device, the landing page, the country, new or returning, and bots and staff. The search box above the list narrows the rows on the page. One line shows the totals; **Day by day and top pages** opens the chart and the top lists. Visitor history and Live visitors are now this one page; their old links open it.

## The signals

Each signal adds points to the booking likelihood. They come from what the visitor does on the site, never from what they type.

- Intent: dates searched again and again, saw the full price, reached the booking form (and which step), came back for the same car on another day, comparing two or three cars, read the cancellation policy, read about the deposit, insurance or requirements, tapped to call, text or WhatsApp us or copied our number, checked delivery, looked through many photos or stayed long on one car.
- Urgency: pickup within 72 hours, weekend or holiday dates, on a phone late at night, came from a city or model page or a "near me" search.
- Value: a weekly or monthly rental, a premium car, SUV or van, adding a driver, asked about young drivers, a business email.
- Hesitation: watching the price (sorted by lowest price, lowered the price limit), left after seeing the price, unsure about the deposit, trouble with a form, the car not free for their dates.
- Context: came from an ad, a past renter, an offer or payment waiting, a game code not used yet, a popular car. The signals of known customers (offer opened, pay page left, change proposal, request stopped, returning visitor, viewing spree) count too.

## Hot visitors and the actions

- When a visitor turns hot, everyone with Live visitors open sees an alert at the top of the page. Turn on desktop alerts in Live chat to get one on your computer too; none come in the quiet hours (11 pm to 7 am). No email is sent.
- A discount code is single use, 10% off the rental charge (at most $75), valid 3 days, one per visitor a week and 10 a day per person. Admins and Sales send them; the code goes in the chat with the message.
- Assign to Sales gives the visitor to the Sales person on shift (or to you if you work Sales) and raises a task with the reasons and the contact when we know who they are.
- Each action shows on the visitor ("Invited by Lena, 2 min ago") so two people do not write to the same visitor.

## Signal settings

1. Open **Today** > **Visitors** and press **Signal settings** (above the Live now list).
2. Score and actions: from how many points a visitor is hot or warm, when a signal is strong or medium, the hot alert, and the discount code (percent, most off a booking, days valid, codes a day per person, whether customer service may send codes, and the message).
3. Each signal: on or off, its points, its thresholds (for example 72 hours for "Pickup soon", 3 searches for "Searching dates again and again"), the suggested action and the message. {car}, {days}, {pickup} and the other words in braces are filled in from the visit.
4. Press **Save the signals**. The next look at each visit uses them.

## Follow-up tasks

Signals of known visitors become tasks with a suggested action, for example "Call or message Maya Chen: opened offer CC-1042 twice, no answer for 6 hours".

- An offer opened and not answered: after 6 hours, to Sales when the booking is credited to someone in Sales, otherwise customer service.
- The pay page left without paying: after 30 minutes, customer service. The change proposal opened twice: customer service.
- A booking request started and stopped, or a viewing spree, by a known visitor: Sales.
- A task closes by itself when the renter answers the offer, pays or answers the proposal. Each signal raises one task only.
- The thresholds are in **Settings** > **Program**, group "Live visitors and live chat", with how long "on the site now" lasts (5 minutes) and how often an open page says it is still there (45 seconds). Follow-ups done count in My sales.

## Recovery emails

Known renters who stop before finishing get one polite reminder, and at most one more a day later.

- An offer opened and not answered: after 4 hours. The pay page left without paying: after an hour. A change proposal opened and not answered: after 4 hours.
- A booking request started and not sent: after 2 hours, and only to renters who agreed to hear from us (marketing consent).
- Sent only between 9:00 and 21:00 Toronto time, never to someone who unsubscribed, and never while a staff member is handling the renter (a task they took, a chat with a person, a message from staff).
- They stop as soon as the renter answers, pays or sends the request; a reminder still waiting is not sent. The delays and hours are in Program settings, "Booking recovery emails".

## Interest in a car

**Cars** > **Vehicles**, a car, Overview: "Interest on the site" shows who is looking now, views today and in 7 days, the people who saw the price for their dates, conversion over 30 days (requests from the people who viewed it), the cars most often compared with it, and the last 14 days. The Vehicles list has "Most viewed cars this week".

## A renter''s visits

On a renter''s page (People > Renters, the name) and on a booking''s Messages & history section, the Activity log (chip **Website**) lists each visit, when they viewed the offer, opened the change proposal, viewed or left the pay page, searched, the signals, and (chip **Live chat**) their chats line by line.

## Live chat

1. A visitor who asks for a person is a line on To do, marked Now: press **Open the chat**. Or open **Today** > **Visitors** and press the **Chat** tab (the old Live chat address opens it). The menu counts the chats that need a reply: a chat waiting for a person, or one a person has where the visitor wrote last. Live chat shows the same number. Those chats come first, with their minutes against the first reply target (5 minutes).
2. Choose a conversation. Beside it you see the visitor''s page, pages, signals, and the renter with their bookings when known.
3. Press **Take over**: the assistant stops and the visitor reads that you joined. Writing a reply also takes over. Press **Send** (or Enter).
4. **Hand back to the assistant** lets it answer again. **Close** ends the chat; if the visitor gave an email they get a copy. **Email the transcript** sends it any time.
5. Alerts: each new visitor message that waits for staff sends one alert to the bell and, with phone alerts on, to your phone (topic Messages), on shift or not. A chat someone has goes to that person only. The alert clears when someone replies or the chat closes. "Email me when a chat waits (while I am on shift)" and desktop alerts in this browser are in Notify me.

> Tip: The assistant only repeats prices from our pricing (a quote or the car''s rates), never offers discounts or promises a car, never talks about insurance and never names a provider. Each reply it was not allowed to send says so in the conversation. When nobody is on shift, the chat asks for the visitor''s name, email or phone and raises a task. A booking from a chat you handled is credited only when you choose "I sourced this client" on the quote or offer.

## When the visitor leaves

- A visitor not seen on the site for 10 minutes has left (Settings > Program, "Live chat: a visitor not seen on the site for this many minutes has left").
- No phone or email: the chat closes by itself, marked **Visitor left, no contact**. It leaves the count and its alerts clear.
- A phone or email (typed in the chat, left in the contact box, or on their renter account): the chat stays open as **Follow up by text/email**, out of the count, and customer service gets the task "Follow up by text/email" in their queue. Text or email them, then mark the task done.
- A visitor who comes back to the site opens the chat again where it was.

## When the assistant does not answer

The assistant answers first, within seconds, and asks for a phone number or email early so we can follow up. It hands over when the visitor asks for a person or when it is not sure. Since Dec 7 it runs on plain rules, not an AI model: it reads dates, car, price, availability, a booking request and a request for a person, and answers in under a second. A question it cannot match goes to a person.

- When it cannot answer, Live chat shows **AI replies paused** with the reason: turned off in Settings or the last reply failed. The chat goes to a person and the conversation shows a staff note (only staff see it).
- Common questions (the deposit, age and licence, how booking works, cancellation, hours, delivery) are answered from our own facts with no AI use.
- AI is paid by use (Cloudflare Workers AI): open **Settings**, then **Usage** for the month''s spend. A To do appears at US$20; at US$40 background AI pauses until next month. Chat, live checks and the staff assistant are never stopped.

## The assistant''s settings

In Program settings, "Live visitors and live chat": the chat on or off, the AI first or not (on by default), its model (Llama 3.1 8B), the neurons it may use a day (6,000, a few hundred replies; then chats wait for a person), when a visitor has left (10 minutes), the greeting on car pages after some seconds (off by default), how long chats and visits are kept, as the privacy policy says: chats 12 months, the pages of a visit 90 days, the visit''s summary in History 13 months, and the daily totals, which name no one, 3 years.

## What a visitor typed

A visitor who typed contact details into a form shows them on their line: "Typed into the booking request, not sent: Maya Chen, maya@example.com", with **Email not confirmed** until they open the link we emailed, and **Renter page**.


## Visitors for customer service and Sales

Customer service and Sales have the same Visitors page in their menu: the map with its clusters, Live now, Chat and History, the roles and Show contact. Their map has no fleet layer and no money figure; History opens a visit''s details in the list (the visit''s own page stays in Admin). The staff Live visitors and Live chat addresses open it.

## Signals that alert on their own (release 34)
Open Signal settings. Each signal has a box, Alert on its own. When it is ticked and that signal turns on in a visit, the Admins and the customer service and Sales staff on duty get an alert at once, without waiting for the visitor to turn Hot, once a visitor a day. It is ticked for Came back for the same car. Untick it to stop those alerts; the signal still counts towards the score.

## Working now and the leaderboard

The live map (and its TV mode) shows **Working now**: staff clocked in or on a field shift, with their role and since when, and **Sales this week**, the bookings credited to each salesperson. **On rent now** counts every booking on a trip, those whose pickup was never recorded included.

## A booking confirmed (release 35)

When a booking is confirmed, the live map celebrates it once on each screen: confetti and a pulse at the renter''s place (the middle of the map when it is not placed), and a note with the car and who gets the Sales credit. A screen set to reduce motion shows the note only.',
  '<p class="gd-p">See who is on the site right now and what they look at, with buying signals, and answer the live chat. The CarmaCars assistant answers the chat first; you take over whenever you want, and it hands over by itself for complaints, damage, payments and anything it should not answer.</p><section class="gd-task" id="live-visitors-and-live-chat-live-visitors" data-gd-task><h2 class="gd-h2">Live visitors</h2><p class="gd-p">Visitors who accepted analytics (or got the notice in Canada outside Quebec and the US), known customers on their own booking pages and anyone in a chat.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Today</b> &gt; <b class="gd-ui">Visitors</b>. Three tabs sit on top: <b class="gd-ui">Live now</b>, <b class="gd-ui">Chat</b> (live chat, with Texts and calls) and <b class="gd-ui">History</b>; the menu&#39;s count is the chats waiting plus the hot visitors. On Live now the map is at the top (see Live map below); under it, <b class="gd-ui">Live now</b> lists who is on the site now (seen in the last 5 minutes; an open page says it is still there every 45 seconds, so someone reading one page stays on the list), and <b class="gd-ui">History</b> the visits before (see Past visits below). The line at the top of Live now counts who is live, the visitors today (people, with their visits), hot visitors now, known customers now and chats today. The menu shows how many hot visitors are on the site. Each visitor has an icon for what they are doing (in a chat, a form sent or started, a known customer, on the site); a known person shows what they are to us (Owner, Owner · renter, Investor, Partner, Staff, Renter) from all their records, never just &quot;renter&quot; for an owner; press it, or <b class="gd-ui">Show on the map</b>, to see them on the map with their card. Filter the list by type, city and source.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Visitors who chose necessary cookies only are never recorded: a line under the counts says how many chose that today. Closing the tab takes a visitor off the list at once.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Each visitor shows a booking likelihood from 0 to 100, with Hot (60 or more), Warm (30 or more) or Cold. The list is sorted by it; choose &quot;Most recent&quot; in Sort, or tick &quot;Hot and warm only&quot;.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">&quot;Why&quot; gives the three strongest reasons, for example &quot;Pickup tomorrow · Reached step 3 of the request form · Tapped to call&quot;. The badges are all the signals of the visit; the dots say how strong each is.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Each visitor also shows their name when known (signed in, or arrived from one of our emails), otherwise &quot;Visitor from Toronto, phone&quot;; the page and car they are on, and how many others look at that car now; the device, city, the site or campaign that sent them and &quot;from an ad&quot;.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">Suggested: the best next step and the message to send. Press <b class="gd-ui">Invite to chat with this message</b> to send it at once, <b class="gd-ui">Edit the message</b> to change it first, <b class="gd-ui">Offer a 10% discount code</b>, <b class="gd-ui">Assign to Sales</b> or, when their dates are taken, <b class="gd-ui">Suggest a similar free car</b>.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">Press <b class="gd-ui">Pages</b> for every page and event of the visit with each signal&#39;s points, or <b class="gd-ui">Start a chat</b> to write your own message. They see it in a bubble and reply from it.</div></li><li><span class="gd-n" aria-hidden="true">8</span><div class="gd-t">Below: hot visitors today (and whether someone acted), the signals of the last 24 hours, and the most viewed cars of the week with prices shown and the car most compared with each. The page refreshes by itself every 15 seconds.</div></li></ol></div></section><section class="gd-task" id="live-visitors-and-live-chat-watch-a-visitor-s-page-and-see-where-people-click" data-gd-task><h2 class="gd-h2">Watch a visitor&#39;s page and see where people click</h2><p class="gd-p">For visitors who accepted analytics only. Public pages only; nothing a visitor types is ever shown.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On a live visitor, press <b class="gd-ui">Watch page</b>. A picture of the page they are on opens, with their cursor and scroll, and refreshes every 2 seconds for up to 10 minutes. Press <b class="gd-ui">Stop watching</b> to close it. Each watch is logged.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Open Visitors, then <b class="gd-ui">Lens</b>. Overview shows where visitors come from (including AI assistants) and the pages with rage clicks and dead clicks. <b class="gd-ui">Recordings</b> replays a visit. <b class="gd-ui">Heat maps</b> shows clicks and how far people scroll on a page.</div></li></ol></div></section><section class="gd-task" id="live-visitors-and-live-chat-name-a-visitor" data-gd-task><h2 class="gd-h2">Name a visitor</h2><p class="gd-p">When you learn who a visitor is (they called, or told you in the chat), give them a name. Only staff see it.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On their line, press <b class="gd-ui">Name</b>. Type the name and, if you have them, their phone, email and a note. Press <b class="gd-ui">Save the name</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The name shows on Visitors (Live now and History), the visit&#39;s pages and Live chat, and on every later visit from the same browser. The line says who named them, with the phone, email and note.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A phone you add also saves them as a contact in Quo, and a call or text from that number shows the name in Texts and calls.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Kept consistent: if they later book or sign in, the name the booking has replaces yours (&quot;Booked&quot;). A chat from another browser with the same email or phone gets the same name, and a chat&#39;s email or phone fills in the ones you left empty.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Edit name</b> changes it; <b class="gd-ui">Remove the name</b> takes it off.</div></li></ol></div></section><section class="gd-task" id="live-visitors-and-live-chat-live-map" data-gd-task><h2 class="gd-h2">Live map</h2><p class="gd-p">A map of the Greater Toronto Area from Hamilton at the bottom to Barrie at the top, Toronto in the middle, with a dot for every lead, made for a TV or monitor in the office. It reads like a real map: every city and town is outlined (the GTA&#39;s regions, Toronto, Peel, York, Durham, Halton and Hamilton, a little stronger), with the highways and the major roads, the cities&#39; names, a soft glow where people live and the Niagara Escarpment and the Oak Ridges Moraine as gentle ridges; the lake stays dark and quiet. A lead outside that area widens the map, keeping Toronto in the middle.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Today</b> &gt; <b class="gd-ui">Visitors</b>: the map is at the top. The four numbers: who is on the site now, requests today, cars on rent now and the money collected this month.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Each dot is one person, coloured by their stage: green on rent or booked, amber requests and forms (a request, a form sent or a form started), cyan on the site now or a game played, grey past renters. The stages under the map count each one; press one to hide or show it. Renters on rent, bookings and hot leads show as a small card with a photo of their car, framed in their stage colour (the make&#39;s initial when the car has no photo); a hot lead not yet booked has a rose ring. Cards that would cover each other move apart, with a fine line back to their place. Each card and dot carries the person&#39;s first name and last initial (&quot;Visitor in Mississauga&quot; when we do not know who it is). A visitor on the site breathes slowly, a new event sends one ripple, and crowded dots join in a count bubble, coloured by the hottest person in it (press it to zoom in until it splits; people on one spot open as a ring). Names show only for leads and hot visitors, from city zoom up, and pins are a little smaller at city zoom. Busy areas glow softly. The C marker is home base (the delivery origin in <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program</b>), with a thin line running to each car on rent or booked.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Rest the pointer on a lead (a dot or a car card), or move to it with Tab, to preview its card; press it to keep the card open (on a phone or tablet, tap it). The card shows the full name, the stage, the score from 0 to 100 with every signal, the car they looked at last with its photo and daily price, the city, how long they were on the site or when they were last seen, and a link to open the booking, the renter, Live visitors or Renter leads. Press × or Escape to close it. In the list under the map (Live now or History), press a visitor&#39;s icon or <b class="gd-ui">Show on the map</b> to bring them to the middle of the map with their card.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Phones and emails are hidden until you turn on <b class="gd-ui">Show contact</b> (above the map, and at the top of the side panel in TV mode); the switch works for the map and for the list under it. The choice is remembered on that computer. While it is off, the page never receives them, so a TV left on holds none. Only Admins see them, as on the renter and lead pages.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Press <b class="gd-ui">Open TV mode</b> on the computer connected to the TV and make the browser full screen (F11 on Windows, Control Command F on a Mac). The map fills the screen with the four numbers on top and the stages on On the road&#39;s title line (no pin hides under the numbers or On the road); along the bottom, On the road: the cars on rent and those picked up today, with the renter and when the car is due back (a booking with no car yet shows Car not assigned); on the right, the hottest lead with the car&#39;s photo and the signals that put them there (leads only: never someone on rent or booked; &quot;No hot leads right now&quot; when there is none; changing every 10 seconds) and the live feed, one line per event. Press a lead on the map, in the live feed or in On the road for its card; on the TV the card closes by itself after 20 seconds. It refreshes every 30 seconds and hides the pointer when the mouse is still.</div></li></ol></div><ul class="gd-ul"><li>Where a dot goes: the approximate place of the visitor&#39;s network (about 1 km, from Cloudflare), else the centre of the renter&#39;s home city or of the visit&#39;s city. Nothing is looked up and no address is shown. People with no place are counted under the map.</li><li>The score adds up the points of the signals: what they did (on rent, booking, request, form sent or started), a game played or its prize claimed, past rentals, a returning visit, pages, minutes on the site, cars viewed, on the site now, from an ad, and the strongest Live visitors reasons. 60 or more is hot, 30 or more warm.</li><li>No hardware acceleration: when the browser has WebGL turned off (in Chrome, Settings &gt; System &gt; Use graphics acceleration when available), the same map is drawn another way, a little slower, and a note in the corner says so. Turning hardware acceleration on makes it faster.</li><li>The fleet layer: once CarmaCars&#39; trackers report, each car shows on the map with its photo, the direction it is going and its status (on rent, available, in service). Tick <b class="gd-ui">Fleet</b> to show or hide it.</li></ul><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>When one part of the map cannot be read (the numbers at the top, the visitors and leads, or the fleet), the map says which under the legend and draws the rest; it tries again every 30 seconds.</div></aside></section><section class="gd-task" id="live-visitors-and-live-chat-past-visits-history" data-gd-task><h2 class="gd-h2">Past visits (History)</h2><p class="gd-p">Press <b class="gd-ui">History</b> under the map for the visits before now, in one list grouped by day (Today, Yesterday, then the date). Each visit is one row: the time, who (a name when we know it, with what they are to us: Owner, Owner · renter, Investor, Partner, Staff or Renter), the city, where they came from (ad, search, direct), the pages and small photos of the cars they looked at (up to 3 and &quot;+n&quot;), a dot for the score and what it led to (Request sent, Booked, Account, Lead, Chat or Left). Press a row for the pages in order, how long and where; <b class="gd-ui">Open the visit</b> has every page and event, and <b class="gd-ui">Show on the map</b> finds them there when they are still on it. Pick <b class="gd-ui">Today</b>, <b class="gd-ui">7 days</b>, <b class="gd-ui">30 days</b> or <b class="gd-ui">90 days</b> to set the dates in one press, or <b class="gd-ui">Custom</b> to type them; the Source and Led to filters are next to the dates and <b class="gd-ui">More filters</b> has the city, the device, the landing page, the country, new or returning, and bots and staff. The search box above the list narrows the rows on the page. One line shows the totals; <b class="gd-ui">Day by day and top pages</b> opens the chart and the top lists. Visitor history and Live visitors are now this one page; their old links open it.</p></section><section class="gd-task" id="live-visitors-and-live-chat-the-signals" data-gd-task><h2 class="gd-h2">The signals</h2><p class="gd-p">Each signal adds points to the booking likelihood. They come from what the visitor does on the site, never from what they type.</p><ul class="gd-ul"><li>Intent: dates searched again and again, saw the full price, reached the booking form (and which step), came back for the same car on another day, comparing two or three cars, read the cancellation policy, read about the deposit, insurance or requirements, tapped to call, text or WhatsApp us or copied our number, checked delivery, looked through many photos or stayed long on one car.</li><li>Urgency: pickup within 72 hours, weekend or holiday dates, on a phone late at night, came from a city or model page or a &quot;near me&quot; search.</li><li>Value: a weekly or monthly rental, a premium car, SUV or van, adding a driver, asked about young drivers, a business email.</li><li>Hesitation: watching the price (sorted by lowest price, lowered the price limit), left after seeing the price, unsure about the deposit, trouble with a form, the car not free for their dates.</li><li>Context: came from an ad, a past renter, an offer or payment waiting, a game code not used yet, a popular car. The signals of known customers (offer opened, pay page left, change proposal, request stopped, returning visitor, viewing spree) count too.</li></ul></section><section class="gd-task" id="live-visitors-and-live-chat-hot-visitors-and-the-actions" data-gd-task><h2 class="gd-h2">Hot visitors and the actions</h2><ul class="gd-ul"><li>When a visitor turns hot, everyone with Live visitors open sees an alert at the top of the page. Turn on desktop alerts in Live chat to get one on your computer too; none come in the quiet hours (11 pm to 7 am). No email is sent.</li><li>A discount code is single use, 10% off the rental charge (at most $75), valid 3 days, one per visitor a week and 10 a day per person. Admins and Sales send them; the code goes in the chat with the message.</li><li>Assign to Sales gives the visitor to the Sales person on shift (or to you if you work Sales) and raises a task with the reasons and the contact when we know who they are.</li><li>Each action shows on the visitor (&quot;Invited by Lena, 2 min ago&quot;) so two people do not write to the same visitor.</li></ul></section><section class="gd-task" id="live-visitors-and-live-chat-signal-settings" data-gd-task><h2 class="gd-h2">Signal settings</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Today</b> &gt; <b class="gd-ui">Visitors</b> and press <b class="gd-ui">Signal settings</b> (above the Live now list).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Score and actions: from how many points a visitor is hot or warm, when a signal is strong or medium, the hot alert, and the discount code (percent, most off a booking, days valid, codes a day per person, whether customer service may send codes, and the message).</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Each signal: on or off, its points, its thresholds (for example 72 hours for &quot;Pickup soon&quot;, 3 searches for &quot;Searching dates again and again&quot;), the suggested action and the message. {car}, {days}, {pickup} and the other words in braces are filled in from the visit.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Save the signals</b>. The next look at each visit uses them.</div></li></ol></div></section><section class="gd-task" id="live-visitors-and-live-chat-follow-up-tasks" data-gd-task><h2 class="gd-h2">Follow-up tasks</h2><p class="gd-p">Signals of known visitors become tasks with a suggested action, for example &quot;Call or message Maya Chen: opened offer CC-1042 twice, no answer for 6 hours&quot;.</p><ul class="gd-ul"><li>An offer opened and not answered: after 6 hours, to Sales when the booking is credited to someone in Sales, otherwise customer service.</li><li>The pay page left without paying: after 30 minutes, customer service. The change proposal opened twice: customer service.</li><li>A booking request started and stopped, or a viewing spree, by a known visitor: Sales.</li><li>A task closes by itself when the renter answers the offer, pays or answers the proposal. Each signal raises one task only.</li><li>The thresholds are in <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program</b>, group &quot;Live visitors and live chat&quot;, with how long &quot;on the site now&quot; lasts (5 minutes) and how often an open page says it is still there (45 seconds). Follow-ups done count in My sales.</li></ul></section><section class="gd-task" id="live-visitors-and-live-chat-recovery-emails" data-gd-task><h2 class="gd-h2">Recovery emails</h2><p class="gd-p">Known renters who stop before finishing get one polite reminder, and at most one more a day later.</p><ul class="gd-ul"><li>An offer opened and not answered: after 4 hours. The pay page left without paying: after an hour. A change proposal opened and not answered: after 4 hours.</li><li>A booking request started and not sent: after 2 hours, and only to renters who agreed to hear from us (marketing consent).</li><li>Sent only between 9:00 and 21:00 Toronto time, never to someone who unsubscribed, and never while a staff member is handling the renter (a task they took, a chat with a person, a message from staff).</li><li>They stop as soon as the renter answers, pays or sends the request; a reminder still waiting is not sent. The delays and hours are in Program settings, &quot;Booking recovery emails&quot;.</li></ul></section><section class="gd-task" id="live-visitors-and-live-chat-interest-in-a-car" data-gd-task><h2 class="gd-h2">Interest in a car</h2><p class="gd-p"><b class="gd-ui">Cars</b> &gt; <b class="gd-ui">Vehicles</b>, a car, Overview: &quot;Interest on the site&quot; shows who is looking now, views today and in 7 days, the people who saw the price for their dates, conversion over 30 days (requests from the people who viewed it), the cars most often compared with it, and the last 14 days. The Vehicles list has &quot;Most viewed cars this week&quot;.</p></section><section class="gd-task" id="live-visitors-and-live-chat-a-renter-s-visits" data-gd-task><h2 class="gd-h2">A renter&#39;s visits</h2><p class="gd-p">On a renter&#39;s page (People &gt; Renters, the name) and on a booking&#39;s Messages &amp; history section, the Activity log (chip <b class="gd-ui">Website</b>) lists each visit, when they viewed the offer, opened the change proposal, viewed or left the pay page, searched, the signals, and (chip <b class="gd-ui">Live chat</b>) their chats line by line.</p></section><section class="gd-task" id="live-visitors-and-live-chat-live-chat" data-gd-task><h2 class="gd-h2">Live chat</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A visitor who asks for a person is a line on To do, marked Now: press <b class="gd-ui">Open the chat</b>. Or open <b class="gd-ui">Today</b> &gt; <b class="gd-ui">Visitors</b> and press the <b class="gd-ui">Chat</b> tab (the old Live chat address opens it). The menu counts the chats that need a reply: a chat waiting for a person, or one a person has where the visitor wrote last. Live chat shows the same number. Those chats come first, with their minutes against the first reply target (5 minutes).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Choose a conversation. Beside it you see the visitor&#39;s page, pages, signals, and the renter with their bookings when known.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Take over</b>: the assistant stops and the visitor reads that you joined. Writing a reply also takes over. Press <b class="gd-ui">Send</b> (or Enter).</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Hand back to the assistant</b> lets it answer again. <b class="gd-ui">Close</b> ends the chat; if the visitor gave an email they get a copy. <b class="gd-ui">Email the transcript</b> sends it any time.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Alerts: each new visitor message that waits for staff sends one alert to the bell and, with phone alerts on, to your phone (topic Messages), on shift or not. A chat someone has goes to that person only. The alert clears when someone replies or the chat closes. &quot;Email me when a chat waits (while I am on shift)&quot; and desktop alerts in this browser are in Notify me.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>The assistant only repeats prices from our pricing (a quote or the car&#39;s rates), never offers discounts or promises a car, never talks about insurance and never names a provider. Each reply it was not allowed to send says so in the conversation. When nobody is on shift, the chat asks for the visitor&#39;s name, email or phone and raises a task. A booking from a chat you handled is credited only when you choose &quot;I sourced this client&quot; on the quote or offer.</div></aside></section><section class="gd-task" id="live-visitors-and-live-chat-when-the-visitor-leaves" data-gd-task><h2 class="gd-h2">When the visitor leaves</h2><ul class="gd-ul"><li>A visitor not seen on the site for 10 minutes has left (Settings &gt; Program, &quot;Live chat: a visitor not seen on the site for this many minutes has left&quot;).</li><li>No phone or email: the chat closes by itself, marked <b class="gd-ui">Visitor left, no contact</b>. It leaves the count and its alerts clear.</li><li>A phone or email (typed in the chat, left in the contact box, or on their renter account): the chat stays open as <b class="gd-ui">Follow up by text/email</b>, out of the count, and customer service gets the task &quot;Follow up by text/email&quot; in their queue. Text or email them, then mark the task done.</li><li>A visitor who comes back to the site opens the chat again where it was.</li></ul></section><section class="gd-task" id="live-visitors-and-live-chat-when-the-assistant-does-not-answer" data-gd-task><h2 class="gd-h2">When the assistant does not answer</h2><p class="gd-p">The assistant answers first, within seconds, and asks for a phone number or email early so we can follow up. It hands over when the visitor asks for a person or when it is not sure. Since Dec 7 it runs on plain rules, not an AI model: it reads dates, car, price, availability, a booking request and a request for a person, and answers in under a second. A question it cannot match goes to a person.</p><ul class="gd-ul"><li>When it cannot answer, Live chat shows <b class="gd-ui">AI replies paused</b> with the reason: turned off in Settings or the last reply failed. The chat goes to a person and the conversation shows a staff note (only staff see it).</li><li>Common questions (the deposit, age and licence, how booking works, cancellation, hours, delivery) are answered from our own facts with no AI use.</li><li>AI is paid by use (Cloudflare Workers AI): open <b class="gd-ui">Settings</b>, then <b class="gd-ui">Usage</b> for the month&#39;s spend. A To do appears at US$20; at US$40 background AI pauses until next month. Chat, live checks and the staff assistant are never stopped.</li></ul></section><section class="gd-task" id="live-visitors-and-live-chat-the-assistant-s-settings" data-gd-task><h2 class="gd-h2">The assistant&#39;s settings</h2><p class="gd-p">In Program settings, &quot;Live visitors and live chat&quot;: the chat on or off, the AI first or not (on by default), its model (Llama 3.1 8B), the neurons it may use a day (6,000, a few hundred replies; then chats wait for a person), when a visitor has left (10 minutes), the greeting on car pages after some seconds (off by default), how long chats and visits are kept, as the privacy policy says: chats 12 months, the pages of a visit 90 days, the visit&#39;s summary in History 13 months, and the daily totals, which name no one, 3 years.</p></section><section class="gd-task" id="live-visitors-and-live-chat-what-a-visitor-typed" data-gd-task><h2 class="gd-h2">What a visitor typed</h2><p class="gd-p">A visitor who typed contact details into a form shows them on their line: &quot;Typed into the booking request, not sent: Maya Chen, maya@example.com&quot;, with <b class="gd-ui">Email not confirmed</b> until they open the link we emailed, and <b class="gd-ui">Renter page</b>.</p></section><section class="gd-task" id="live-visitors-and-live-chat-visitors-for-customer-service-and-sales" data-gd-task><h2 class="gd-h2">Visitors for customer service and Sales</h2><p class="gd-p">Customer service and Sales have the same Visitors page in their menu: the map with its clusters, Live now, Chat and History, the roles and Show contact. Their map has no fleet layer and no money figure; History opens a visit&#39;s details in the list (the visit&#39;s own page stays in Admin). The staff Live visitors and Live chat addresses open it.</p></section><section class="gd-task" id="live-visitors-and-live-chat-signals-that-alert-on-their-own-release-34" data-gd-task><h2 class="gd-h2">Signals that alert on their own (release 34)</h2><p class="gd-p">Open Signal settings. Each signal has a box, Alert on its own. When it is ticked and that signal turns on in a visit, the Admins and the customer service and Sales staff on duty get an alert at once, without waiting for the visitor to turn Hot, once a visitor a day. It is ticked for Came back for the same car. Untick it to stop those alerts; the signal still counts towards the score.</p></section><section class="gd-task" id="live-visitors-and-live-chat-working-now-and-the-leaderboard" data-gd-task><h2 class="gd-h2">Working now and the leaderboard</h2><p class="gd-p">The live map (and its TV mode) shows <b class="gd-ui">Working now</b>: staff clocked in or on a field shift, with their role and since when, and <b class="gd-ui">Sales this week</b>, the bookings credited to each salesperson. <b class="gd-ui">On rent now</b> counts every booking on a trip, those whose pickup was never recorded included.</p></section><section class="gd-task" id="live-visitors-and-live-chat-a-booking-confirmed-release-35" data-gd-task><h2 class="gd-h2">A booking confirmed (release 35)</h2><p class="gd-p">When a booking is confirmed, the live map celebrates it once on each screen: confetti and a pulse at the renter&#39;s place (the middle of the map when it is not placed), and a note with the car and who gets the Sales credit. A screen set to reduce motion shows the note only.</p></section>');
select app.guide_release_section('admin', 'search-car-pages-landing-pages-and-guides', 'chapter', 'advertising-and-owner-recruitment', 'The text of every car page, the landing pages for each area and way of renting, and the guides are written every day by a scheduled Claude session from the facts in the database, checked with the site''s own checks and published by themselves. Nobody has to type or review anything. You can still change any line; what you change is kept.

## The copy of a car

**Cars** > **Vehicles**, then the car, then its Listing tab. The same card is on the listing review.

1. The card says who wrote the text: a plain copy from the car''s facts while the written copy is prepared (the next daily batch), then the batch (claude-batch) or Workers AI.
2. Every field is shown: search title and description, heading, introduction, highlights, good for, what''s included, pickup and delivery, requirements, questions and the photo descriptions.
3. To change a field press **Change**, then **Save and lock**. A locked field is kept by every new version. **Unlock** lets it be written again.
4. **Write again** asks for a new version now. A new version is also written by itself when the car''s facts change: its rates, specs, area or photos.

> Good to know: The checks refuse long dashes, sales words, the numbered company, any number that is not in the car''s facts (a price, a seat count) and equipment the facts do not list. A version that fails is asked again with the problems named; if it still fails, the page keeps its current text and it is tried again later.

## Landing pages and guides

**Settings**, then Search.

1. Today: the Workers AI used for search copy and in all, and IndexNow (addresses waiting and sent).
2. Car copy: every real car, who wrote its text, and whether its facts changed since.
3. Landing pages: each place and way of renting, whether it is in search, its cars and who wrote it. Every page is in search: a page with no matching car lists the nearest similar ones instead.
4. Open **Edit** on a page or a guide to change its text. Edited fields are locked. **Write again** asks for a new version; on a guide, the brief says what it must cover.

## Vehicle pages

**Settings** > **Vehicle pages**. A page for every make, model, model year and Canadian trim of every year, at carmacars.ca/cars/make/model/year/trim, with our cars below it; each trim also in every place and in 12 colours (a black 2020 Volkswagen Jetta Sportline in Mississauga, for example); every page again for sale (carmacars.ca/buy/...) and for each search term: renting (car hire), sale (financing), detailing (ceramic coating) and body shop (bumper repair), at carmacars.ca/t/term/...

1. Pages: how many pages each level and each tier has, the total, and how many are in search. Every page is in search by default; nothing needs setting up.
2. One switch per tier takes it out of search at once: **Index the place pages**, **Index the colour pages**, **Index the search term pages**, **Index the /buy pages**, **Index the detailing pages**, **Index the body shop pages**. Off, those pages stay visible but leave the sitemaps and search.
3. The places are the place list of the local search release (every city, town and neighbourhood, with GTA and country levels); until it is filled, the area landing pages. The search terms are edited with them.
4. **Oldest model year with vehicle pages** (2005): cars from that year on. An older model year has no page in any tree (it answers not found) and is in no sitemap or list of years; a model with only older years has no page either.
5. **Financing disclaimer**: the text on financing and leasing pages. CarmaCars never says it lends or leases.
6. Database: its size against the cap the catalog and places imports keep under: the cap of the Database plan (the standard cap, 16,384 MB, by default: our own server''s disk; the small one, 450 MB). IndexNow: the addresses sent today, where the sweep is, and any back-off; nothing to do.
7. Each page is built from data: the EPA fuel-use ratings in litres per 100 km, the cost to drive 100 km at the gas or electricity price set here, what changed from the year before, how a trim differs from the others, similar models, and the rental questions from the program settings.
8. Below the facts: our cars of that exact year, model and trim, then the same model in other years, then similar cars free now, and Request it, which sends an enquiry to People > Renters, the Leads tab.
9. Settings: every page is in search; the switch per tier above is the only way to take a tier out.
10. Canadian trims: open a model and type one line per run of years, entry trim first: 2020-2021: Comfortline, Highline, Sportline, Execline. Your lines are kept by every import; empty them to go back to the CarmaCars list. **Add trims for another model** adds a model that has none.
11. Catalog import: the last import and its counts. **Import now** asks for a new one; it runs at the next daily check, at 07:17 UTC.

> Good to know: A car joins its pages by itself once it is on the site: its make, model, year and trim are read from the car. A trim that names several (S / SE / R-Line) leaves the car on the year page only; set the car''s trim to one Canadian name to put it on the trim page.

## Stock photos on the vehicle pages

**Settings** > **Vehicle pages**, card Stock photos. The vehicle pages show a real photo of the make, model and generation at the top (a 2015 Camry page shows a Camry of the 2012 to 2017 generation), with the credit always under it: "Photo: author, licence, Wikimedia Commons". The place pages and the detailing and body shop pages show a photo of a road, a car being detailed or a body shop. Our own cars always show their own photos.

1. Nothing to set up: the photos come by themselves every day, our fleet''s models and the popular models first. Only free licences are used (public domain, CC0, CC BY, CC BY-SA), from Wikimedia Commons, or Openverse when Commons has none. A year without a photo of its own generation shows the nearest photo of the model, marked "not the exact year"; a model with no photo keeps the studio drawing.
2. The card shows how many models and model years have a photo, the popular models still without one, and the last run.
3. Open a make to see its photos. A wrong car, a poor photo or a photo you do not want: press **Hide**. The page goes back to the studio drawing at once, and that photo is never picked again.
4. **Pick again** asks for the next best photo; **Replace** takes a photo you found on Wikimedia Commons: paste its address (https://commons.wikimedia.org/wiki/File:...). Either is done at the next daily run, after its licence is checked. A photo whose licence is not allowed is refused, with the reason.
5. **Show stock photos** in the settings above turns every stock photo off at once (on by default).

> Good to know: Never upload or use a photo from Google, a dealer or a manufacturer''s site here: only Wikimedia Commons files, with the credit the page shows.

## A car for sale

**Cars** > **Vehicles**, then the car. On the For sale card, tick **For sale**, enter the Asking price and press **Save**.

1. The car then shows at the top of its /buy pages (its make, model, year and trim) with the asking price, the only time a page says a car is for sale.
2. Untick it when the car is sold or no longer for sale: the pages say so at once.
3. "Find me this car" on the /buy pages sends a buyer lead to Sales (staff portal: **Owner leads**, Buyer leads), with a To do line.

## Search engines and business listings

**Settings**, then Site settings.

1. Search engines: paste the Google Search Console value (HTML tag) or the file name (HTML file), and the Bing value. The steps are on the card.
2. Business name, address and phone: the exact text for every listing, and the description and categories.
3. Business listings: press **Copy** beside each line and paste it into Google Business Profile, Bing Places, Apple Business Connect, Yelp, Yellow Pages and Facebook. Tick each one when it is done.

> Good to know: Changed pages are sent to IndexNow (Bing and the other engines that use it) by themselves. Google reads the sitemap: submit carmacars.ca/sitemap.xml once in Search Console.

## Place pages

Every place we have, from a country down to a neighbourhood, gets a page for every term people search with: renting (car hire, SUV rental, monthly car rental ...), buying help (used cars, car financing ...), detailing (ceramic coating, window tint ...) and body work (collision repair, dent repair ...). Each page is written from real data only: the distance from us, the delivery price within our reach, the nearest airport, the landmarks near it, our live cars and the places around it. A place far from Toronto says we serve the Toronto area and takes a request instead. **Settings**, then Search.

1. Place pages: four switches, one for each family, put the pages in search and in the sitemaps. All four are on.
2. Every place page is in search and filled with its own data; there is no quality gate.
3. Delivery reach: places within this distance of our location are offered delivery. Database size cap: the places import stops before the database passes it.
4. Regions and places: Ontario is on, every city, town and neighbourhood in it; every other province, state and territory is off (kept, not deleted): its place pages answer not found and are in no sitemap. Tick a region to put its pages back.
5. Terms and services: change a term''s title or what is true about it, point a synonym to another term, switch a term off, or add one. Give a service a starting price, or leave it empty for "price on request".
6. One page per service: terms people search with the same meaning are one group (car hire, cars for hire and vehicle rental are car rental; auto body repair is collision repair; auto detailing is car detailing). A synonym''s pages, by place and by car, send the visitor to its group''s page, which lists them ("Also searched as: ..."); only the group''s pages are in the sitemaps. Different services keep their own pages: interior and exterior detailing, ceramic coating, window tint, PPF, financing, leasing, lease takeover, insurance replacement rental and each mechanical service.

> Good to know: A region has pages once the places workflow has loaded it: GitHub, Actions, places, Run workflow, with the regions or all. The run loads Ontario first and names any region it skipped because of the size cap.

## Alternative searches

People also search for an alternative to another service. Turo alternative, RideAlike alternative and Luup alternative for rideshare drivers have their place pages like every way of renting ("Turo Alternative in Mississauga"), in the sitemaps. Each page says plainly that CarmaCars is not affiliated with the company named and says nothing about that company. Nothing to set up.

## Requests from the place pages

The buying help, detailing and body shop pages, and the pages of places beyond our reach, have a request form. Each request is a lead with a task in **To do**: detailing and body shop requests are due within an hour of opening and show in Today. Buying help pages offer to rent the model first and help find the car; the notice at the top is set under Place pages.

Mechanical work has pages too, under the body shop pages and listed apart as "Auto services we arrange": a mechanic, oil changes, brakes, tires and winter tires, towing, batteries and boosts, alignment, transmission and engine repair, diagnostics, inspections and the Ontario safety certificate, emissions, AC, exhaust and suspension. The pages say a trusted shop does the work, which CarmaCars arranges: each takes a request (a "Mechanical work to arrange" task, due within an hour of opening) and offers a rental while the car is in. They have no questions of their own; their per car pages (for each make, model, year and trim) say the same and take the same request.

## One name, address and phone

The footer, the contact page, the structured data and every business listing show the business address of Site settings. Keep it the address renters come to, and change it there only.

## What search engines may read

**Settings**, **Vehicle pages**, **Search scope** says what search engines are invited to read:

- **Full (every page)**, the default: every vehicle, place, colour, search term and for-sale page is in the sitemaps and open to crawlers. It costs more of the website''s CPU time as crawlers read them.
- **Core (about 23,000 pages)**: the fixed pages, the fleet''s cars, the landing pages, the guides and the vehicle pages down to the trim. The other pages stay up for people, but robots.txt keeps crawlers out and they are in no sitemap.

The change takes effect within minutes, with no deploy. In either scope, from 70% of the month''s included CPU time crawlers get no catalog page at all ("try again tomorrow") until the month resets. People always get every page.

## IndexNow

**Search**, Today shows IndexNow in two lines. Changed pages: a car, a landing page or a guide that changed, sent first and on their own, 100 at a time; a refusal waits an hour, then longer, and a server error 10 minutes, doubling up to 6 hours. Sweep: the priority list once a week, 1,000 addresses a request (Program settings); a refusal from Bing waits until the next day, a day longer for each refusal in a row, and a server error 10 minutes, doubling up to 6 hours, then the sweep goes on from where it was.

### Index coverage

**Index coverage (Search Console sample)** shows, by day, how many of the addresses the gsc workflow inspected Google knows, how many of those are indexed (the share Search Console itself counts), the priority pages indexed, the crawled and discovered but not indexed, and apart the addresses still unknown to Google (most of the long tail). A car page is sent to IndexNow again whenever its copy, prices or photos change, and each place page now names its drive time, the landmarks and places near it and the real cars with their prices.

**Indexed share by page family (last 4 weeks)** is a card in **Settings** > **Search**: the same sample by kind of page (car, place, vehicle, guide, other), by week, so you can see which family Google keeps and which it skips. The connector tool search_console_issues returns the same as "families".

**Sitemaps: the place ring.** **Settings** > **Program settings**, Sitemaps: the place sitemap files list only the biggest places of each term first (countries and provinces always). The fields: **sitemap_place_ring** (how many places a term the files list, 500 to start; empty lists every place), **sitemap_place_ring_step** (500) and **sitemap_place_ring_max** (20,000). Once a week, when at least 100 place addresses were inspected in the last 7 days and at least half are indexed, the ring grows by the step on its own, up to the max; below half nothing changes, and each growth is in the audit log. Every place page stays live, linked and open to crawlers: only the sitemap lists fewer of them, and the pages inside the ring are linked first from the hub pages. search_console_issues also returns "sitemap_place_ring".

### Longer pages from real data

Every place page, landing page, car page and vehicle page has sections written from its own data: the cars and their daily, weekly and 30-day prices and deposits (or the nearest similar cars when none match), the delivery fee, the distance and drive time from us, the nearest airport and GO station, the highways and the 407 ETR''s tolls, the city''s parking rule, the age, licence, coverage and deposit rules, the fee schedule, the car''s figures and the cost to drive 100 km, and questions answered from those facts. Nothing to set up: the stops, hotels and specs come from the seo-data workflow every week, each with its source shown on the page.

> Good to know: After a release that changes these pages, press Validate fix in Search Console on "Crawled - currently not indexed" (Indexing > Pages). Google has no way to press it for you.

### Release 36: more pages, more data, every page positive

- **Positive pages**: a search page never says what we lack. A page whose own list is empty shows the cars ready to book now and **Request this exact car**; the checks refuse copy that says "not available", "we don''t have" or "we don''t offer".
- **Popular cars**: a car with more than its share of the requests (Program settings, Demand steering: 25% by default) is placed lower in Trending (no higher than 6th), its page says **Popular** with similar cars first, and the search pages list it after the others. A pin still leads.
- **Car figures**: every car and vehicle page shows what the free sources give, each with its source: the manufacturer''s price, production years and plants (Wikidata), dimensions (NHTSA vPIC, Canada), recall campaigns (NHTSA and Transport Canada), the parts owners complain about most (NHTSA), charging, equipment, and ratings out of 10 with how each is worked out (fuel economy, performance, space, crash safety, recall record, parkability). The seo-data workflow loads them weekly; a curated CSV adds the manufacturer''s colours, prices and equipment.
- **Parking**: place, event and airport pages list the parking lots, garages and streets with parking nearby (OpenStreetMap).
- **Events**: **Sales and marketing** > **Event pages** lists the Toronto and GTA events with a "Rent a car for" page. Add an event, or set its dates once the organiser announces them; until then the page says the months it is usually held. Sales sees the same list on its Marketing page.
- Pages for Turo searches: five landing pages for people searching Turo cancellations, deposits, fees, damage and missed handovers. They describe our own process and say CarmaCars is not affiliated with Turo.
- **GPS tracker**: its page (/gps-tracker) and a short section on the search pages, from Program settings (name, prices, features, details; off hides both).
- **Airports**: a page for Pearson and Billy Bishop: the car delivered to the terminal at the standard delivery price.
- **Renting vs owning**: a page per popular model year (and the nearest cities) with the monthly cost of owning, line by line with sources, against our monthly rate. The financing rate and term, kilometres, depreciation and cleaning are Program settings; insurance and parking figures are added with their source.
- **Languages**: the landing, event and airport pages in 18 languages (French, Punjabi, Mandarin, Cantonese, Arabic, Urdu, Tagalog, Spanish, Portuguese, Italian, Tamil, Farsi, Korean, Russian, Hindi, Gujarati, Vietnamese, Polish) at carmacars.ca/fr/... The seo-i18n workflow translates the templates once; a language is in search and named to Google only once 90% of its text is translated (Program settings).
- **Reviews**: real reviews show on every car page and search page with their source. **Reviews** > **Add a customer review** enters one that came another way (Turo, an earlier platform, a text, a call, email, in person, Google): the first name and last initial, the source, the date, the rating, the customer''s words exactly as received, and a screenshot if you have one. Never write or change a review for a customer. Hide one only for cause.
- Sitemaps: two more files, the new page families and the language versions (with each page''s languages), each with its own dates.

> Good to know: The Cantonese pages are translated by a person (the translation model has no Cantonese): until then they stay out of search.

## Search footprint and the clicks goal (releases 35 and 36)

- The search pages are in 18 languages spoken across the GTA, with page families for places, landing needs, cars and models, events, airports, comparisons with other rental companies and renting vs owning.
- Real reviews show on every car and search page, each with where it was received. Staff add a review that came by text, call, email or another platform exactly as received, with a screenshot.
- The SEO page in the Admin portal follows Search Console: clicks and impressions by week, pages indexed, and the progress to the goal of 5 million clicks, with the page families that bring the most.

## The tracker pages, every service on every page, and the new page design (release 48)

**The GPS tracker and kill switch** has its own pages now:

- `/trackers`: the product page, with the price (free for vehicle owners and for the first pre-orders, then the pre-order price, then the regular price after launch), the install and the monthly service by number of cars, what it does, a comparison table, questions and the form. `/gps-tracker` sends people there.
- `/trackers/kill-switch-for-car`, `starter-interrupt-device`, `gps-tracker-for-rental-car`, `anti-theft-tracker-toronto`, `fleet-tracking`, `turo-host-gps-tracker` and `toll-and-ticket-billing`: one page for each way people search.
- `/trackers/install` and `/trackers/install/` followed by the place: "tracker install near me", one page per Ontario place, with the same gate as the place pages.

Every price on those pages comes from **Settings** > **Program settings** (the tracker''s prices and the install price). While "Trackers can be installed" is off, every page says **Join the waitlist** with the words of "GPS tracker product: the words beside Join the waitlist" ("Shipping soon") and never says a tracker is in stock. Turn "Trackers can be installed" on when trackers can be installed: the same pages then take orders.

1. Someone joins the waitlist or pre-orders: a lead appears in **Sales and marketing** > **Leads** > **All leads** with the source "GPS tracker waitlist" or "GPS tracker pre-order", the number of cars and the price quoted, with its To do and the usual new-lead alert. The source ends with "(vehicle owner)" for an owner and "(free tracker)" for a free pre-order. The form has a box "My car is listed with CarmaCars (vehicle owner)": when the email is not an active owner''s, the lead says "check before the install", so confirm the person is an owner before the free tracker is promised.
2. The person gets a confirmation email that says how they joined (vehicle owner, pre-order or waitlist), what the tracker costs them, the install price and the monthly service for their number of cars. Nothing is charged.

**Every service on every page.** Each search page (landing pages, place pages, vehicle pages, the car page, events, airports) ends with the module **More from CarmaCars**: the tracker, List your car, chauffeur, delivery, coverage, monthly rentals, insurance replacement, rideshare, young drivers and the add-ons, each with its price when the database has one. `/services` lists every service with its pages.

**New landing pages**, edited like the others in **Settings** > **Search**: `rideshare`, `g2-licence`, `with-a-charger`, `with-flowers` and `with-child-seat`. The add-on pages show the add-on''s own price card from **Add-ons**, so change the price there, never in the copy.

**The page design.** Long pages are built from blocks: the short answer, the cars, price cards, the copy and the detail as folds (tap a heading to open it), questions, and on a phone a bar at the bottom with one button. The text is all still in the page for search engines.

> Good to know: a visitor who follows a Google, Bing, ChatGPT or Perplexity result to a place or vehicle page now gets the page at once. Before, a first visit could show "One moment, loading the page" for a second.


## Offers on every search page, and the rental software page

- Every search page (car rental by place and by term, buying help, search terms, detailing, body shop, the vehicle pages and the place directory) ends with the services: the GPS tracker, List your car, the chauffeur and a car rental come first, each opening its form (the tracker waitlist, the owner application, the chauffeur request, the cars).
- `carmacars.ca/rental-software` describes the platform for other rental companies. No menu links it; search engines and AI assistants find it (it is in the sitemap and in llms.txt). Its form makes a lead with the topic **Rental software (white label)**: reply with pricing.
- `carmacars.ca/car-rental/opcf-27` answers renting with your own insurance (OPCF 27). The requirements and credit card coverage pages link it.

## Search Console checks

The gsc job also checks the pages Google shows in search on the live site. A page that answers not found or a server error is stored as a Search Console error, where self-healing finds it (a missing car page gets its redirect to the closest live car). The sitemaps in **Search Console issues** are those of the last run only.
', 'Search: car pages, landing pages and guides', 'Car copy written by itself, landing pages, place pages for every place and term, detailing and body shop, guides, business listings and IndexNow.',
  'The text of every car page, the landing pages for each area and way of renting, and the guides are written every day by a scheduled Claude session from the facts in the database, checked with the site''s own checks and published by themselves. Nobody has to type or review anything. You can still change any line; what you change is kept.

## The copy of a car

**Cars** > **Vehicles**, then the car, then its Listing tab. The same card is on the listing review.

1. The card says who wrote the text: a plain copy from the car''s facts while the written copy is prepared (the next daily batch), then the batch (claude-batch) or Workers AI.
2. Every field is shown: search title and description, heading, introduction, highlights, good for, what''s included, pickup and delivery, requirements, questions and the photo descriptions.
3. To change a field press **Change**, then **Save and lock**. A locked field is kept by every new version. **Unlock** lets it be written again.
4. **Write again** asks for a new version now. A new version is also written by itself when the car''s facts change: its rates, specs, area or photos.

> Good to know: The checks refuse long dashes, sales words, the numbered company, any number that is not in the car''s facts (a price, a seat count) and equipment the facts do not list. A version that fails is asked again with the problems named; if it still fails, the page keeps its current text and it is tried again later.

## Landing pages and guides

**Settings**, then Search.

1. Today: the Workers AI used for search copy and in all, and IndexNow (addresses waiting and sent).
2. Car copy: every real car, who wrote its text, and whether its facts changed since.
3. Landing pages: each place and way of renting, whether it is in search, its cars and who wrote it. Every page is in search: a page with no matching car lists the nearest similar ones instead.
4. Open **Edit** on a page or a guide to change its text. Edited fields are locked. **Write again** asks for a new version; on a guide, the brief says what it must cover.

## Vehicle pages

**Settings** > **Vehicle pages**. A page for every make, model, model year and Canadian trim of every year, at carmacars.ca/cars/make/model/year/trim, with our cars below it; each trim also in every place and in 12 colours (a black 2020 Volkswagen Jetta Sportline in Mississauga, for example); every page again for sale (carmacars.ca/buy/...) and for each search term: renting (car hire), sale (financing), detailing (ceramic coating) and body shop (bumper repair), at carmacars.ca/t/term/...

1. Pages: how many pages each level and each tier has, the total, and how many are in search. Every page is in search by default; nothing needs setting up.
2. One switch per tier takes it out of search at once: **Index the place pages**, **Index the colour pages**, **Index the search term pages**, **Index the /buy pages**, **Index the detailing pages**, **Index the body shop pages**. Off, those pages stay visible but leave the sitemaps and search.
3. The places are the place list of the local search release (every city, town and neighbourhood, with GTA and country levels); until it is filled, the area landing pages. The search terms are edited with them.
4. **Oldest model year with vehicle pages** (2005): cars from that year on. An older model year has no page in any tree (it answers not found) and is in no sitemap or list of years; a model with only older years has no page either.
5. **Financing disclaimer**: the text on financing and leasing pages. CarmaCars never says it lends or leases.
6. Database: its size against the cap the catalog and places imports keep under: the cap of the Database plan (the standard cap, 16,384 MB, by default: our own server''s disk; the small one, 450 MB). IndexNow: the addresses sent today, where the sweep is, and any back-off; nothing to do.
7. Each page is built from data: the EPA fuel-use ratings in litres per 100 km, the cost to drive 100 km at the gas or electricity price set here, what changed from the year before, how a trim differs from the others, similar models, and the rental questions from the program settings.
8. Below the facts: our cars of that exact year, model and trim, then the same model in other years, then similar cars free now, and Request it, which sends an enquiry to People > Renters, the Leads tab.
9. Settings: every page is in search; the switch per tier above is the only way to take a tier out.
10. Canadian trims: open a model and type one line per run of years, entry trim first: 2020-2021: Comfortline, Highline, Sportline, Execline. Your lines are kept by every import; empty them to go back to the CarmaCars list. **Add trims for another model** adds a model that has none.
11. Catalog import: the last import and its counts. **Import now** asks for a new one; it runs at the next daily check, at 07:17 UTC.

> Good to know: A car joins its pages by itself once it is on the site: its make, model, year and trim are read from the car. A trim that names several (S / SE / R-Line) leaves the car on the year page only; set the car''s trim to one Canadian name to put it on the trim page.

## Stock photos on the vehicle pages

**Settings** > **Vehicle pages**, card Stock photos. The vehicle pages show a real photo of the make, model and generation at the top (a 2015 Camry page shows a Camry of the 2012 to 2017 generation), with the credit always under it: "Photo: author, licence, Wikimedia Commons". The place pages and the detailing and body shop pages show a photo of a road, a car being detailed or a body shop. Our own cars always show their own photos.

1. Nothing to set up: the photos come by themselves every day, our fleet''s models and the popular models first. Only free licences are used (public domain, CC0, CC BY, CC BY-SA), from Wikimedia Commons, or Openverse when Commons has none. A year without a photo of its own generation shows the nearest photo of the model, marked "not the exact year"; a model with no photo keeps the studio drawing.
2. The card shows how many models and model years have a photo, the popular models still without one, and the last run.
3. Open a make to see its photos. A wrong car, a poor photo or a photo you do not want: press **Hide**. The page goes back to the studio drawing at once, and that photo is never picked again.
4. **Pick again** asks for the next best photo; **Replace** takes a photo you found on Wikimedia Commons: paste its address (https://commons.wikimedia.org/wiki/File:...). Either is done at the next daily run, after its licence is checked. A photo whose licence is not allowed is refused, with the reason.
5. **Show stock photos** in the settings above turns every stock photo off at once (on by default).

> Good to know: Never upload or use a photo from Google, a dealer or a manufacturer''s site here: only Wikimedia Commons files, with the credit the page shows.

## A car for sale

**Cars** > **Vehicles**, then the car. On the For sale card, tick **For sale**, enter the Asking price and press **Save**.

1. The car then shows at the top of its /buy pages (its make, model, year and trim) with the asking price, the only time a page says a car is for sale.
2. Untick it when the car is sold or no longer for sale: the pages say so at once.
3. "Find me this car" on the /buy pages sends a buyer lead to Sales (staff portal: **Owner leads**, Buyer leads), with a To do line.

## Search engines and business listings

**Settings**, then Site settings.

1. Search engines: paste the Google Search Console value (HTML tag) or the file name (HTML file), and the Bing value. The steps are on the card.
2. Business name, address and phone: the exact text for every listing, and the description and categories.
3. Business listings: press **Copy** beside each line and paste it into Google Business Profile, Bing Places, Apple Business Connect, Yelp, Yellow Pages and Facebook. Tick each one when it is done.

> Good to know: Changed pages are sent to IndexNow (Bing and the other engines that use it) by themselves. Google reads the sitemap: submit carmacars.ca/sitemap.xml once in Search Console.

## Place pages

Every place we have, from a country down to a neighbourhood, gets a page for every term people search with: renting (car hire, SUV rental, monthly car rental ...), buying help (used cars, car financing ...), detailing (ceramic coating, window tint ...) and body work (collision repair, dent repair ...). Each page is written from real data only: the distance from us, the delivery price within our reach, the nearest airport, the landmarks near it, our live cars and the places around it. A place far from Toronto says we serve the Toronto area and takes a request instead. **Settings**, then Search.

1. Place pages: four switches, one for each family, put the pages in search and in the sitemaps. All four are on.
2. Every place page is in search and filled with its own data; there is no quality gate.
3. Delivery reach: places within this distance of our location are offered delivery. Database size cap: the places import stops before the database passes it.
4. Regions and places: Ontario is on, every city, town and neighbourhood in it; every other province, state and territory is off (kept, not deleted): its place pages answer not found and are in no sitemap. Tick a region to put its pages back.
5. Terms and services: change a term''s title or what is true about it, point a synonym to another term, switch a term off, or add one. Give a service a starting price, or leave it empty for "price on request".
6. One page per service: terms people search with the same meaning are one group (car hire, cars for hire and vehicle rental are car rental; auto body repair is collision repair; auto detailing is car detailing). A synonym''s pages, by place and by car, send the visitor to its group''s page, which lists them ("Also searched as: ..."); only the group''s pages are in the sitemaps. Different services keep their own pages: interior and exterior detailing, ceramic coating, window tint, PPF, financing, leasing, lease takeover, insurance replacement rental and each mechanical service.

> Good to know: A region has pages once the places workflow has loaded it: GitHub, Actions, places, Run workflow, with the regions or all. The run loads Ontario first and names any region it skipped because of the size cap.

## Alternative searches

People also search for an alternative to another service. Turo alternative, RideAlike alternative and Luup alternative for rideshare drivers have their place pages like every way of renting ("Turo Alternative in Mississauga"), in the sitemaps. Each page says plainly that CarmaCars is not affiliated with the company named and says nothing about that company. Nothing to set up.

## Requests from the place pages

The buying help, detailing and body shop pages, and the pages of places beyond our reach, have a request form. Each request is a lead with a task in **To do**: detailing and body shop requests are due within an hour of opening and show in Today. Buying help pages offer to rent the model first and help find the car; the notice at the top is set under Place pages.

Mechanical work has pages too, under the body shop pages and listed apart as "Auto services we arrange": a mechanic, oil changes, brakes, tires and winter tires, towing, batteries and boosts, alignment, transmission and engine repair, diagnostics, inspections and the Ontario safety certificate, emissions, AC, exhaust and suspension. The pages say a trusted shop does the work, which CarmaCars arranges: each takes a request (a "Mechanical work to arrange" task, due within an hour of opening) and offers a rental while the car is in. They have no questions of their own; their per car pages (for each make, model, year and trim) say the same and take the same request.

## One name, address and phone

The footer, the contact page, the structured data and every business listing show the business address of Site settings. Keep it the address renters come to, and change it there only.

## What search engines may read

**Settings**, **Vehicle pages**, **Search scope** says what search engines are invited to read:

- **Full (every page)**, the default: every vehicle, place, colour, search term and for-sale page is in the sitemaps and open to crawlers. It costs more of the website''s CPU time as crawlers read them.
- **Core (about 23,000 pages)**: the fixed pages, the fleet''s cars, the landing pages, the guides and the vehicle pages down to the trim. The other pages stay up for people, but robots.txt keeps crawlers out and they are in no sitemap.

The change takes effect within minutes, with no deploy. In either scope, from 70% of the month''s included CPU time crawlers get no catalog page at all ("try again tomorrow") until the month resets. People always get every page.

## IndexNow

**Search**, Today shows IndexNow in two lines. Changed pages: a car, a landing page or a guide that changed, sent first and on their own, 100 at a time; a refusal waits an hour, then longer, and a server error 10 minutes, doubling up to 6 hours. Sweep: the priority list once a week, 1,000 addresses a request (Program settings); a refusal from Bing waits until the next day, a day longer for each refusal in a row, and a server error 10 minutes, doubling up to 6 hours, then the sweep goes on from where it was.

### Index coverage

**Index coverage (Search Console sample)** shows, by day, how many of the addresses the gsc workflow inspected Google knows, how many of those are indexed (the share Search Console itself counts), the priority pages indexed, the crawled and discovered but not indexed, and apart the addresses still unknown to Google (most of the long tail). A car page is sent to IndexNow again whenever its copy, prices or photos change, and each place page now names its drive time, the landmarks and places near it and the real cars with their prices.

Indexed share by page family (last 4 weeks) is a card in **Settings** > **Search**: the same sample by kind of page (car, place, vehicle, guide, other), by week, so you can see which family Google keeps and which it skips. The connector tool search_console_issues returns the same as "families".

Sitemaps: the place ring. **Settings** > **Program settings**, Sitemaps: the place sitemap files list only the biggest places of each term first (countries and provinces always). The fields: sitemap_place_ring (how many places a term the files list, 500 to start; empty lists every place), sitemap_place_ring_step (500) and sitemap_place_ring_max (20,000). Once a week, when at least 100 place addresses were inspected in the last 7 days and at least half are indexed, the ring grows by the step on its own, up to the max; below half nothing changes, and each growth is in the audit log. Every place page stays live, linked and open to crawlers: only the sitemap lists fewer of them, and the pages inside the ring are linked first from the hub pages. search_console_issues also returns "sitemap_place_ring".

### Longer pages from real data

Every place page, landing page, car page and vehicle page has sections written from its own data: the cars and their daily, weekly and 30-day prices and deposits (or the nearest similar cars when none match), the delivery fee, the distance and drive time from us, the nearest airport and GO station, the highways and the 407 ETR''s tolls, the city''s parking rule, the age, licence, coverage and deposit rules, the fee schedule, the car''s figures and the cost to drive 100 km, and questions answered from those facts. Nothing to set up: the stops, hotels and specs come from the seo-data workflow every week, each with its source shown on the page.

> Good to know: After a release that changes these pages, press Validate fix in Search Console on "Crawled - currently not indexed" (Indexing > Pages). Google has no way to press it for you.

### Release 36: more pages, more data, every page positive

- **Positive pages**: a search page never says what we lack. A page whose own list is empty shows the cars ready to book now and **Request this exact car**; the checks refuse copy that says "not available", "we don''t have" or "we don''t offer".
- **Popular cars**: a car with more than its share of the requests (Program settings, Demand steering: 25% by default) is placed lower in Trending (no higher than 6th), its page says **Popular** with similar cars first, and the search pages list it after the others. A pin still leads.
- **Car figures**: every car and vehicle page shows what the free sources give, each with its source: the manufacturer''s price, production years and plants (Wikidata), dimensions (NHTSA vPIC, Canada), recall campaigns (NHTSA and Transport Canada), the parts owners complain about most (NHTSA), charging, equipment, and ratings out of 10 with how each is worked out (fuel economy, performance, space, crash safety, recall record, parkability). The seo-data workflow loads them weekly; a curated CSV adds the manufacturer''s colours, prices and equipment.
- **Parking**: place, event and airport pages list the parking lots, garages and streets with parking nearby (OpenStreetMap).
- **Events**: **Sales and marketing** > **Event pages** lists the Toronto and GTA events with a "Rent a car for" page. Add an event, or set its dates once the organiser announces them; until then the page says the months it is usually held. Sales sees the same list on its Marketing page.
- Pages for Turo searches: five landing pages for people searching Turo cancellations, deposits, fees, damage and missed handovers. They describe our own process and say CarmaCars is not affiliated with Turo.
- **GPS tracker**: its page (/gps-tracker) and a short section on the search pages, from Program settings (name, prices, features, details; off hides both).
- **Airports**: a page for Pearson and Billy Bishop: the car delivered to the terminal at the standard delivery price.
- **Renting vs owning**: a page per popular model year (and the nearest cities) with the monthly cost of owning, line by line with sources, against our monthly rate. The financing rate and term, kilometres, depreciation and cleaning are Program settings; insurance and parking figures are added with their source.
- **Languages**: the landing, event and airport pages in 18 languages (French, Punjabi, Mandarin, Cantonese, Arabic, Urdu, Tagalog, Spanish, Portuguese, Italian, Tamil, Farsi, Korean, Russian, Hindi, Gujarati, Vietnamese, Polish) at carmacars.ca/fr/... The seo-i18n workflow translates the templates once; a language is in search and named to Google only once 90% of its text is translated (Program settings).
- **Reviews**: real reviews show on every car page and search page with their source. **Reviews** > **Add a customer review** enters one that came another way (Turo, an earlier platform, a text, a call, email, in person, Google): the first name and last initial, the source, the date, the rating, the customer''s words exactly as received, and a screenshot if you have one. Never write or change a review for a customer. Hide one only for cause.
- Sitemaps: two more files, the new page families and the language versions (with each page''s languages), each with its own dates.

> Good to know: The Cantonese pages are translated by a person (the translation model has no Cantonese): until then they stay out of search.

## Search footprint and the clicks goal (releases 35 and 36)

- The search pages are in 18 languages spoken across the GTA, with page families for places, landing needs, cars and models, events, airports, comparisons with other rental companies and renting vs owning.
- Real reviews show on every car and search page, each with where it was received. Staff add a review that came by text, call, email or another platform exactly as received, with a screenshot.
- The SEO page in the Admin portal follows Search Console: clicks and impressions by week, pages indexed, and the progress to the goal of 5 million clicks, with the page families that bring the most.

## The tracker pages, every service on every page, and the new page design (release 48)

**The GPS tracker and kill switch** has its own pages now:

- `/trackers`: the product page, with the price (free for vehicle owners and for the first pre-orders, then the pre-order price, then the regular price after launch), the install and the monthly service by number of cars, what it does, a comparison table, questions and the form. `/gps-tracker` sends people there.
- `/trackers/kill-switch-for-car`, `starter-interrupt-device`, `gps-tracker-for-rental-car`, `anti-theft-tracker-toronto`, `fleet-tracking`, `turo-host-gps-tracker` and `toll-and-ticket-billing`: one page for each way people search.
- `/trackers/install` and `/trackers/install/` followed by the place: "tracker install near me", one page per Ontario place, with the same gate as the place pages.

Every price on those pages comes from **Settings** > **Program settings** (the tracker''s prices and the install price). While "Trackers can be installed" is off, every page says **Join the waitlist** with the words of "GPS tracker product: the words beside Join the waitlist" ("Shipping soon") and never says a tracker is in stock. Turn "Trackers can be installed" on when trackers can be installed: the same pages then take orders.

1. Someone joins the waitlist or pre-orders: a lead appears in **Sales and marketing** > **Leads** > **All leads** with the source "GPS tracker waitlist" or "GPS tracker pre-order", the number of cars and the price quoted, with its To do and the usual new-lead alert. The source ends with "(vehicle owner)" for an owner and "(free tracker)" for a free pre-order. The form has a box "My car is listed with CarmaCars (vehicle owner)": when the email is not an active owner''s, the lead says "check before the install", so confirm the person is an owner before the free tracker is promised.
2. The person gets a confirmation email that says how they joined (vehicle owner, pre-order or waitlist), what the tracker costs them, the install price and the monthly service for their number of cars. Nothing is charged.

**Every service on every page.** Each search page (landing pages, place pages, vehicle pages, the car page, events, airports) ends with the module **More from CarmaCars**: the tracker, List your car, chauffeur, delivery, coverage, monthly rentals, insurance replacement, rideshare, young drivers and the add-ons, each with its price when the database has one. `/services` lists every service with its pages.

**New landing pages**, edited like the others in **Settings** > **Search**: `rideshare`, `g2-licence`, `with-a-charger`, `with-flowers` and `with-child-seat`. The add-on pages show the add-on''s own price card from **Add-ons**, so change the price there, never in the copy.

**The page design.** Long pages are built from blocks: the short answer, the cars, price cards, the copy and the detail as folds (tap a heading to open it), questions, and on a phone a bar at the bottom with one button. The text is all still in the page for search engines.

> Good to know: a visitor who follows a Google, Bing, ChatGPT or Perplexity result to a place or vehicle page now gets the page at once. Before, a first visit could show "One moment, loading the page" for a second.


## Offers on every search page, and the rental software page

- Every search page (car rental by place and by term, buying help, search terms, detailing, body shop, the vehicle pages and the place directory) ends with the services: the GPS tracker, List your car, the chauffeur and a car rental come first, each opening its form (the tracker waitlist, the owner application, the chauffeur request, the cars).
- `carmacars.ca/rental-software` describes the platform for other rental companies. No menu links it; search engines and AI assistants find it (it is in the sitemap and in llms.txt). Its form makes a lead with the topic **Rental software (white label)**: reply with pricing.
- `carmacars.ca/car-rental/opcf-27` answers renting with your own insurance (OPCF 27). The requirements and credit card coverage pages link it.

## Search Console checks

The gsc job also checks the pages Google shows in search on the live site. A page that answers not found or a server error is stored as a Search Console error, where self-healing finds it (a missing car page gets its redirect to the closest live car). The sitemaps in **Search Console issues** are those of the last run only.
',
  '<p class="gd-p">The text of every car page, the landing pages for each area and way of renting, and the guides are written every day by a scheduled Claude session from the facts in the database, checked with the site&#39;s own checks and published by themselves. Nobody has to type or review anything. You can still change any line; what you change is kept.</p><section class="gd-task" id="search-car-pages-landing-pages-and-guides-the-copy-of-a-car" data-gd-task><h2 class="gd-h2">The copy of a car</h2><p class="gd-p"><b class="gd-ui">Cars</b> &gt; <b class="gd-ui">Vehicles</b>, then the car, then its Listing tab. The same card is on the listing review.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The card says who wrote the text: a plain copy from the car&#39;s facts while the written copy is prepared (the next daily batch), then the batch (claude-batch) or Workers AI.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Every field is shown: search title and description, heading, introduction, highlights, good for, what&#39;s included, pickup and delivery, requirements, questions and the photo descriptions.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">To change a field press <b class="gd-ui">Change</b>, then <b class="gd-ui">Save and lock</b>. A locked field is kept by every new version. <b class="gd-ui">Unlock</b> lets it be written again.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Write again</b> asks for a new version now. A new version is also written by itself when the car&#39;s facts change: its rates, specs, area or photos.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>The checks refuse long dashes, sales words, the numbered company, any number that is not in the car&#39;s facts (a price, a seat count) and equipment the facts do not list. A version that fails is asked again with the problems named; if it still fails, the page keeps its current text and it is tried again later.</div></aside></section><section class="gd-task" id="search-car-pages-landing-pages-and-guides-landing-pages-and-guides" data-gd-task><h2 class="gd-h2">Landing pages and guides</h2><p class="gd-p"><b class="gd-ui">Settings</b>, then Search.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Today: the Workers AI used for search copy and in all, and IndexNow (addresses waiting and sent).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Car copy: every real car, who wrote its text, and whether its facts changed since.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Landing pages: each place and way of renting, whether it is in search, its cars and who wrote it. Every page is in search: a page with no matching car lists the nearest similar ones instead.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Open <b class="gd-ui">Edit</b> on a page or a guide to change its text. Edited fields are locked. <b class="gd-ui">Write again</b> asks for a new version; on a guide, the brief says what it must cover.</div></li></ol></div></section><section class="gd-task" id="search-car-pages-landing-pages-and-guides-vehicle-pages" data-gd-task><h2 class="gd-h2">Vehicle pages</h2><p class="gd-p"><b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Vehicle pages</b>. A page for every make, model, model year and Canadian trim of every year, at carmacars.ca/cars/make/model/year/trim, with our cars below it; each trim also in every place and in 12 colours (a black 2020 Volkswagen Jetta Sportline in Mississauga, for example); every page again for sale (carmacars.ca/buy/...) and for each search term: renting (car hire), sale (financing), detailing (ceramic coating) and body shop (bumper repair), at carmacars.ca/t/term/...</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Pages: how many pages each level and each tier has, the total, and how many are in search. Every page is in search by default; nothing needs setting up.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">One switch per tier takes it out of search at once: <b class="gd-ui">Index the place pages</b>, <b class="gd-ui">Index the colour pages</b>, <b class="gd-ui">Index the search term pages</b>, <b class="gd-ui">Index the /buy pages</b>, <b class="gd-ui">Index the detailing pages</b>, <b class="gd-ui">Index the body shop pages</b>. Off, those pages stay visible but leave the sitemaps and search.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The places are the place list of the local search release (every city, town and neighbourhood, with GTA and country levels); until it is filled, the area landing pages. The search terms are edited with them.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Oldest model year with vehicle pages</b> (2005): cars from that year on. An older model year has no page in any tree (it answers not found) and is in no sitemap or list of years; a model with only older years has no page either.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Financing disclaimer</b>: the text on financing and leasing pages. CarmaCars never says it lends or leases.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">Database: its size against the cap the catalog and places imports keep under: the cap of the Database plan (the standard cap, 16,384 MB, by default: our own server&#39;s disk; the small one, 450 MB). IndexNow: the addresses sent today, where the sweep is, and any back-off; nothing to do.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">Each page is built from data: the EPA fuel-use ratings in litres per 100 km, the cost to drive 100 km at the gas or electricity price set here, what changed from the year before, how a trim differs from the others, similar models, and the rental questions from the program settings.</div></li><li><span class="gd-n" aria-hidden="true">8</span><div class="gd-t">Below the facts: our cars of that exact year, model and trim, then the same model in other years, then similar cars free now, and Request it, which sends an enquiry to People &gt; Renters, the Leads tab.</div></li><li><span class="gd-n" aria-hidden="true">9</span><div class="gd-t">Settings: every page is in search; the switch per tier above is the only way to take a tier out.</div></li><li><span class="gd-n" aria-hidden="true">10</span><div class="gd-t">Canadian trims: open a model and type one line per run of years, entry trim first: 2020-2021: Comfortline, Highline, Sportline, Execline. Your lines are kept by every import; empty them to go back to the CarmaCars list. <b class="gd-ui">Add trims for another model</b> adds a model that has none.</div></li><li><span class="gd-n" aria-hidden="true">11</span><div class="gd-t">Catalog import: the last import and its counts. <b class="gd-ui">Import now</b> asks for a new one; it runs at the next daily check, at 07:17 UTC.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A car joins its pages by itself once it is on the site: its make, model, year and trim are read from the car. A trim that names several (S / SE / R-Line) leaves the car on the year page only; set the car&#39;s trim to one Canadian name to put it on the trim page.</div></aside></section><section class="gd-task" id="search-car-pages-landing-pages-and-guides-stock-photos-on-the-vehicle-pages" data-gd-task><h2 class="gd-h2">Stock photos on the vehicle pages</h2><p class="gd-p"><b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Vehicle pages</b>, card Stock photos. The vehicle pages show a real photo of the make, model and generation at the top (a 2015 Camry page shows a Camry of the 2012 to 2017 generation), with the credit always under it: &quot;Photo: author, licence, Wikimedia Commons&quot;. The place pages and the detailing and body shop pages show a photo of a road, a car being detailed or a body shop. Our own cars always show their own photos.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Nothing to set up: the photos come by themselves every day, our fleet&#39;s models and the popular models first. Only free licences are used (public domain, CC0, CC BY, CC BY-SA), from Wikimedia Commons, or Openverse when Commons has none. A year without a photo of its own generation shows the nearest photo of the model, marked &quot;not the exact year&quot;; a model with no photo keeps the studio drawing.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The card shows how many models and model years have a photo, the popular models still without one, and the last run.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Open a make to see its photos. A wrong car, a poor photo or a photo you do not want: press <b class="gd-ui">Hide</b>. The page goes back to the studio drawing at once, and that photo is never picked again.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Pick again</b> asks for the next best photo; <b class="gd-ui">Replace</b> takes a photo you found on Wikimedia Commons: paste its address (https://commons.wikimedia.org/wiki/File:...). Either is done at the next daily run, after its licence is checked. A photo whose licence is not allowed is refused, with the reason.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Show stock photos</b> in the settings above turns every stock photo off at once (on by default).</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Never upload or use a photo from Google, a dealer or a manufacturer&#39;s site here: only Wikimedia Commons files, with the credit the page shows.</div></aside></section><section class="gd-task" id="search-car-pages-landing-pages-and-guides-a-car-for-sale" data-gd-task><h2 class="gd-h2">A car for sale</h2><p class="gd-p"><b class="gd-ui">Cars</b> &gt; <b class="gd-ui">Vehicles</b>, then the car. On the For sale card, tick <b class="gd-ui">For sale</b>, enter the Asking price and press <b class="gd-ui">Save</b>.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The car then shows at the top of its /buy pages (its make, model, year and trim) with the asking price, the only time a page says a car is for sale.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Untick it when the car is sold or no longer for sale: the pages say so at once.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">&quot;Find me this car&quot; on the /buy pages sends a buyer lead to Sales (staff portal: <b class="gd-ui">Owner leads</b>, Buyer leads), with a To do line.</div></li></ol></div></section><section class="gd-task" id="search-car-pages-landing-pages-and-guides-search-engines-and-business-listings" data-gd-task><h2 class="gd-h2">Search engines and business listings</h2><p class="gd-p"><b class="gd-ui">Settings</b>, then Site settings.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Search engines: paste the Google Search Console value (HTML tag) or the file name (HTML file), and the Bing value. The steps are on the card.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Business name, address and phone: the exact text for every listing, and the description and categories.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Business listings: press <b class="gd-ui">Copy</b> beside each line and paste it into Google Business Profile, Bing Places, Apple Business Connect, Yelp, Yellow Pages and Facebook. Tick each one when it is done.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Changed pages are sent to IndexNow (Bing and the other engines that use it) by themselves. Google reads the sitemap: submit carmacars.ca/sitemap.xml once in Search Console.</div></aside></section><section class="gd-task" id="search-car-pages-landing-pages-and-guides-place-pages" data-gd-task><h2 class="gd-h2">Place pages</h2><p class="gd-p">Every place we have, from a country down to a neighbourhood, gets a page for every term people search with: renting (car hire, SUV rental, monthly car rental ...), buying help (used cars, car financing ...), detailing (ceramic coating, window tint ...) and body work (collision repair, dent repair ...). Each page is written from real data only: the distance from us, the delivery price within our reach, the nearest airport, the landmarks near it, our live cars and the places around it. A place far from Toronto says we serve the Toronto area and takes a request instead. <b class="gd-ui">Settings</b>, then Search.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Place pages: four switches, one for each family, put the pages in search and in the sitemaps. All four are on.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Every place page is in search and filled with its own data; there is no quality gate.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Delivery reach: places within this distance of our location are offered delivery. Database size cap: the places import stops before the database passes it.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Regions and places: Ontario is on, every city, town and neighbourhood in it; every other province, state and territory is off (kept, not deleted): its place pages answer not found and are in no sitemap. Tick a region to put its pages back.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Terms and services: change a term&#39;s title or what is true about it, point a synonym to another term, switch a term off, or add one. Give a service a starting price, or leave it empty for &quot;price on request&quot;.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">One page per service: terms people search with the same meaning are one group (car hire, cars for hire and vehicle rental are car rental; auto body repair is collision repair; auto detailing is car detailing). A synonym&#39;s pages, by place and by car, send the visitor to its group&#39;s page, which lists them (&quot;Also searched as: ...&quot;); only the group&#39;s pages are in the sitemaps. Different services keep their own pages: interior and exterior detailing, ceramic coating, window tint, PPF, financing, leasing, lease takeover, insurance replacement rental and each mechanical service.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A region has pages once the places workflow has loaded it: GitHub, Actions, places, Run workflow, with the regions or all. The run loads Ontario first and names any region it skipped because of the size cap.</div></aside></section><section class="gd-task" id="search-car-pages-landing-pages-and-guides-alternative-searches" data-gd-task><h2 class="gd-h2">Alternative searches</h2><p class="gd-p">People also search for an alternative to another service. Turo alternative, RideAlike alternative and Luup alternative for rideshare drivers have their place pages like every way of renting (&quot;Turo Alternative in Mississauga&quot;), in the sitemaps. Each page says plainly that CarmaCars is not affiliated with the company named and says nothing about that company. Nothing to set up.</p></section><section class="gd-task" id="search-car-pages-landing-pages-and-guides-requests-from-the-place-pages" data-gd-task><h2 class="gd-h2">Requests from the place pages</h2><p class="gd-p">The buying help, detailing and body shop pages, and the pages of places beyond our reach, have a request form. Each request is a lead with a task in <b class="gd-ui">To do</b>: detailing and body shop requests are due within an hour of opening and show in Today. Buying help pages offer to rent the model first and help find the car; the notice at the top is set under Place pages.</p><p class="gd-p">Mechanical work has pages too, under the body shop pages and listed apart as &quot;Auto services we arrange&quot;: a mechanic, oil changes, brakes, tires and winter tires, towing, batteries and boosts, alignment, transmission and engine repair, diagnostics, inspections and the Ontario safety certificate, emissions, AC, exhaust and suspension. The pages say a trusted shop does the work, which CarmaCars arranges: each takes a request (a &quot;Mechanical work to arrange&quot; task, due within an hour of opening) and offers a rental while the car is in. They have no questions of their own; their per car pages (for each make, model, year and trim) say the same and take the same request.</p></section><section class="gd-task" id="search-car-pages-landing-pages-and-guides-one-name-address-and-phone" data-gd-task><h2 class="gd-h2">One name, address and phone</h2><p class="gd-p">The footer, the contact page, the structured data and every business listing show the business address of Site settings. Keep it the address renters come to, and change it there only.</p></section><section class="gd-task" id="search-car-pages-landing-pages-and-guides-what-search-engines-may-read" data-gd-task><h2 class="gd-h2">What search engines may read</h2><p class="gd-p"><b class="gd-ui">Settings</b>, <b class="gd-ui">Vehicle pages</b>, <b class="gd-ui">Search scope</b> says what search engines are invited to read:</p><ul class="gd-ul"><li><b class="gd-ui">Full (every page)</b>, the default: every vehicle, place, colour, search term and for-sale page is in the sitemaps and open to crawlers. It costs more of the website&#39;s CPU time as crawlers read them.</li><li><b class="gd-ui">Core (about 23,000 pages)</b>: the fixed pages, the fleet&#39;s cars, the landing pages, the guides and the vehicle pages down to the trim. The other pages stay up for people, but robots.txt keeps crawlers out and they are in no sitemap.</li></ul><p class="gd-p">The change takes effect within minutes, with no deploy. In either scope, from 70% of the month&#39;s included CPU time crawlers get no catalog page at all (&quot;try again tomorrow&quot;) until the month resets. People always get every page.</p></section><section class="gd-task" id="search-car-pages-landing-pages-and-guides-indexnow" data-gd-task><h2 class="gd-h2">IndexNow</h2><p class="gd-p"><b class="gd-ui">Search</b>, Today shows IndexNow in two lines. Changed pages: a car, a landing page or a guide that changed, sent first and on their own, 100 at a time; a refusal waits an hour, then longer, and a server error 10 minutes, doubling up to 6 hours. Sweep: the priority list once a week, 1,000 addresses a request (Program settings); a refusal from Bing waits until the next day, a day longer for each refusal in a row, and a server error 10 minutes, doubling up to 6 hours, then the sweep goes on from where it was.</p><h3 class="gd-h3">Index coverage</h3><p class="gd-p"><b class="gd-ui">Index coverage (Search Console sample)</b> shows, by day, how many of the addresses the gsc workflow inspected Google knows, how many of those are indexed (the share Search Console itself counts), the priority pages indexed, the crawled and discovered but not indexed, and apart the addresses still unknown to Google (most of the long tail). A car page is sent to IndexNow again whenever its copy, prices or photos change, and each place page now names its drive time, the landmarks and places near it and the real cars with their prices.</p><p class="gd-p">Indexed share by page family (last 4 weeks) is a card in <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Search</b>: the same sample by kind of page (car, place, vehicle, guide, other), by week, so you can see which family Google keeps and which it skips. The connector tool search_console_issues returns the same as &quot;families&quot;.</p><p class="gd-p">Sitemaps: the place ring. <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program settings</b>, Sitemaps: the place sitemap files list only the biggest places of each term first (countries and provinces always). The fields: sitemap_place_ring (how many places a term the files list, 500 to start; empty lists every place), sitemap_place_ring_step (500) and sitemap_place_ring_max (20,000). Once a week, when at least 100 place addresses were inspected in the last 7 days and at least half are indexed, the ring grows by the step on its own, up to the max; below half nothing changes, and each growth is in the audit log. Every place page stays live, linked and open to crawlers: only the sitemap lists fewer of them, and the pages inside the ring are linked first from the hub pages. search_console_issues also returns &quot;sitemap_place_ring&quot;.</p><h3 class="gd-h3">Longer pages from real data</h3><p class="gd-p">Every place page, landing page, car page and vehicle page has sections written from its own data: the cars and their daily, weekly and 30-day prices and deposits (or the nearest similar cars when none match), the delivery fee, the distance and drive time from us, the nearest airport and GO station, the highways and the 407 ETR&#39;s tolls, the city&#39;s parking rule, the age, licence, coverage and deposit rules, the fee schedule, the car&#39;s figures and the cost to drive 100 km, and questions answered from those facts. Nothing to set up: the stops, hotels and specs come from the seo-data workflow every week, each with its source shown on the page.</p><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>After a release that changes these pages, press Validate fix in Search Console on &quot;Crawled - currently not indexed&quot; (Indexing &gt; Pages). Google has no way to press it for you.</div></aside><h3 class="gd-h3">Release 36: more pages, more data, every page positive</h3><ul class="gd-ul"><li><b class="gd-ui">Positive pages</b>: a search page never says what we lack. A page whose own list is empty shows the cars ready to book now and <b class="gd-ui">Request this exact car</b>; the checks refuse copy that says &quot;not available&quot;, &quot;we don&#39;t have&quot; or &quot;we don&#39;t offer&quot;.</li><li><b class="gd-ui">Popular cars</b>: a car with more than its share of the requests (Program settings, Demand steering: 25% by default) is placed lower in Trending (no higher than 6th), its page says <b class="gd-ui">Popular</b> with similar cars first, and the search pages list it after the others. A pin still leads.</li><li><b class="gd-ui">Car figures</b>: every car and vehicle page shows what the free sources give, each with its source: the manufacturer&#39;s price, production years and plants (Wikidata), dimensions (NHTSA vPIC, Canada), recall campaigns (NHTSA and Transport Canada), the parts owners complain about most (NHTSA), charging, equipment, and ratings out of 10 with how each is worked out (fuel economy, performance, space, crash safety, recall record, parkability). The seo-data workflow loads them weekly; a curated CSV adds the manufacturer&#39;s colours, prices and equipment.</li><li><b class="gd-ui">Parking</b>: place, event and airport pages list the parking lots, garages and streets with parking nearby (OpenStreetMap).</li><li><b class="gd-ui">Events</b>: <b class="gd-ui">Sales and marketing</b> &gt; <b class="gd-ui">Event pages</b> lists the Toronto and GTA events with a &quot;Rent a car for&quot; page. Add an event, or set its dates once the organiser announces them; until then the page says the months it is usually held. Sales sees the same list on its Marketing page.</li><li>Pages for Turo searches: five landing pages for people searching Turo cancellations, deposits, fees, damage and missed handovers. They describe our own process and say CarmaCars is not affiliated with Turo.</li><li><b class="gd-ui">GPS tracker</b>: its page (/gps-tracker) and a short section on the search pages, from Program settings (name, prices, features, details; off hides both).</li><li><b class="gd-ui">Airports</b>: a page for Pearson and Billy Bishop: the car delivered to the terminal at the standard delivery price.</li><li><b class="gd-ui">Renting vs owning</b>: a page per popular model year (and the nearest cities) with the monthly cost of owning, line by line with sources, against our monthly rate. The financing rate and term, kilometres, depreciation and cleaning are Program settings; insurance and parking figures are added with their source.</li><li><b class="gd-ui">Languages</b>: the landing, event and airport pages in 18 languages (French, Punjabi, Mandarin, Cantonese, Arabic, Urdu, Tagalog, Spanish, Portuguese, Italian, Tamil, Farsi, Korean, Russian, Hindi, Gujarati, Vietnamese, Polish) at carmacars.ca/fr/... The seo-i18n workflow translates the templates once; a language is in search and named to Google only once 90% of its text is translated (Program settings).</li><li><b class="gd-ui">Reviews</b>: real reviews show on every car page and search page with their source. <b class="gd-ui">Reviews</b> &gt; <b class="gd-ui">Add a customer review</b> enters one that came another way (Turo, an earlier platform, a text, a call, email, in person, Google): the first name and last initial, the source, the date, the rating, the customer&#39;s words exactly as received, and a screenshot if you have one. Never write or change a review for a customer. Hide one only for cause.</li><li>Sitemaps: two more files, the new page families and the language versions (with each page&#39;s languages), each with its own dates.</li></ul><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>The Cantonese pages are translated by a person (the translation model has no Cantonese): until then they stay out of search.</div></aside></section><section class="gd-task" id="search-car-pages-landing-pages-and-guides-search-footprint-and-the-clicks-goal-releases-35-and-36" data-gd-task><h2 class="gd-h2">Search footprint and the clicks goal (releases 35 and 36)</h2><ul class="gd-ul"><li>The search pages are in 18 languages spoken across the GTA, with page families for places, landing needs, cars and models, events, airports, comparisons with other rental companies and renting vs owning.</li><li>Real reviews show on every car and search page, each with where it was received. Staff add a review that came by text, call, email or another platform exactly as received, with a screenshot.</li><li>The SEO page in the Admin portal follows Search Console: clicks and impressions by week, pages indexed, and the progress to the goal of 5 million clicks, with the page families that bring the most.</li></ul></section><section class="gd-task" id="search-car-pages-landing-pages-and-guides-the-tracker-pages-every-service-on-every-page-and-the-new-pa" data-gd-task><h2 class="gd-h2">The tracker pages, every service on every page, and the new page design (release 48)</h2><p class="gd-p"><b class="gd-ui">The GPS tracker and kill switch</b> has its own pages now:</p><ul class="gd-ul"><li><span class="gd-url">/trackers</span>: the product page, with the price (free for vehicle owners and for the first pre-orders, then the pre-order price, then the regular price after launch), the install and the monthly service by number of cars, what it does, a comparison table, questions and the form. <span class="gd-url">/gps-tracker</span> sends people there.</li><li><span class="gd-url">/trackers/kill-switch-for-car</span>, <span class="gd-url">starter-interrupt-device</span>, <span class="gd-url">gps-tracker-for-rental-car</span>, <span class="gd-url">anti-theft-tracker-toronto</span>, <span class="gd-url">fleet-tracking</span>, <span class="gd-url">turo-host-gps-tracker</span> and <span class="gd-url">toll-and-ticket-billing</span>: one page for each way people search.</li><li><span class="gd-url">/trackers/install</span> and <span class="gd-url">/trackers/install/</span> followed by the place: &quot;tracker install near me&quot;, one page per Ontario place, with the same gate as the place pages.</li></ul><p class="gd-p">Every price on those pages comes from <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program settings</b> (the tracker&#39;s prices and the install price). While &quot;Trackers can be installed&quot; is off, every page says <b class="gd-ui">Join the waitlist</b> with the words of &quot;GPS tracker product: the words beside Join the waitlist&quot; (&quot;Shipping soon&quot;) and never says a tracker is in stock. Turn &quot;Trackers can be installed&quot; on when trackers can be installed: the same pages then take orders.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Someone joins the waitlist or pre-orders: a lead appears in <b class="gd-ui">Sales and marketing</b> &gt; <b class="gd-ui">Leads</b> &gt; <b class="gd-ui">All leads</b> with the source &quot;GPS tracker waitlist&quot; or &quot;GPS tracker pre-order&quot;, the number of cars and the price quoted, with its To do and the usual new-lead alert. The source ends with &quot;(vehicle owner)&quot; for an owner and &quot;(free tracker)&quot; for a free pre-order. The form has a box &quot;My car is listed with CarmaCars (vehicle owner)&quot;: when the email is not an active owner&#39;s, the lead says &quot;check before the install&quot;, so confirm the person is an owner before the free tracker is promised.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The person gets a confirmation email that says how they joined (vehicle owner, pre-order or waitlist), what the tracker costs them, the install price and the monthly service for their number of cars. Nothing is charged.</div></li></ol></div><p class="gd-p"><b class="gd-ui">Every service on every page.</b> Each search page (landing pages, place pages, vehicle pages, the car page, events, airports) ends with the module <b class="gd-ui">More from CarmaCars</b>: the tracker, List your car, chauffeur, delivery, coverage, monthly rentals, insurance replacement, rideshare, young drivers and the add-ons, each with its price when the database has one. <span class="gd-url">/services</span> lists every service with its pages.</p><p class="gd-p"><b class="gd-ui">New landing pages</b>, edited like the others in <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Search</b>: <span class="gd-url">rideshare</span>, <span class="gd-url">g2-licence</span>, <span class="gd-url">with-a-charger</span>, <span class="gd-url">with-flowers</span> and <span class="gd-url">with-child-seat</span>. The add-on pages show the add-on&#39;s own price card from <b class="gd-ui">Add-ons</b>, so change the price there, never in the copy.</p><p class="gd-p"><b class="gd-ui">The page design.</b> Long pages are built from blocks: the short answer, the cars, price cards, the copy and the detail as folds (tap a heading to open it), questions, and on a phone a bar at the bottom with one button. The text is all still in the page for search engines.</p><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>a visitor who follows a Google, Bing, ChatGPT or Perplexity result to a place or vehicle page now gets the page at once. Before, a first visit could show &quot;One moment, loading the page&quot; for a second.</div></aside></section><section class="gd-task" id="search-car-pages-landing-pages-and-guides-offers-on-every-search-page-and-the-rental-software-page" data-gd-task><h2 class="gd-h2">Offers on every search page, and the rental software page</h2><ul class="gd-ul"><li>Every search page (car rental by place and by term, buying help, search terms, detailing, body shop, the vehicle pages and the place directory) ends with the services: the GPS tracker, List your car, the chauffeur and a car rental come first, each opening its form (the tracker waitlist, the owner application, the chauffeur request, the cars).</li><li><span class="gd-url">carmacars.ca/rental-software</span> describes the platform for other rental companies. No menu links it; search engines and AI assistants find it (it is in the sitemap and in llms.txt). Its form makes a lead with the topic <b class="gd-ui">Rental software (white label)</b>: reply with pricing.</li><li><span class="gd-url">carmacars.ca/car-rental/opcf-27</span> answers renting with your own insurance (OPCF 27). The requirements and credit card coverage pages link it.</li></ul></section><section class="gd-task" id="search-car-pages-landing-pages-and-guides-search-console-checks" data-gd-task><h2 class="gd-h2">Search Console checks</h2><p class="gd-p">The gsc job also checks the pages Google shows in search on the live site. A page that answers not found or a server error is stored as a Search Console error, where self-healing finds it (a missing car page gets its redirect to the closest live car). The sitemaps in <b class="gd-ui">Search Console issues</b> are those of the last run only.</p></section>');
-- GUIDES 6678 END
