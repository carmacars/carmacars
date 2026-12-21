-- 5825 (REQ-665, Nov 29 and Nov 30): backlinks and web presence built on a schedule, with a weekly log.
-- The owner: "We need to regularly be adding back links so we can have insane domain authority ... also a good strategy to
-- build a presence across many different websites, which increases our reputation." Done when: the job runs on a schedule
-- with a log of links per week.
--   1. web_presence_targets: the work list. Business profiles and directories (seeded below: the well-known free ones for a
--      business in Toronto) and backlink asks (the job adds one for each active partner and referral partner). Each with
--      where to do it, the steps, whether it needs the owner's own account, its status and the live link once made.
--   2. app.job_web_presence, weekly (Monday 9:00 Toronto, pg_cron): adds the partner asks, writes the week's run
--      (web_presence_runs: open, needing the owner, live, live links recorded the week before) and logs the week's work list
--      (web_presence_log). The steps that need the owner's accounts go on one Admin To do ("Web presence: steps that need
--      your accounts"); the rest go on one Sales To do with the week's list.
--   3. Admin and Sales record each outcome (live with its link, not live, needs the owner, declined) and add targets:
--      Admin > Marketing > Web presence, Sales > Marketing > Web presence. Every outcome is logged with the week, so the
--      log shows the links made per week. Nothing is posted to another site by the job itself: it has no account there.
-- The owner's reel on this (DfN_Zw2iQtY, REQ-599) is not reviewed yet; its ideas join this list when it is.
set local check_function_bodies = off;

-- ================================================================ 1. tables
create table web_presence_targets (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (length(btrim(name)) between 2 and 120),
  kind          text not null check (kind in ('profile', 'directory', 'backlink')),
  url           text check (url is null or url ~ '^https://[^[:space:]]+$'),
  steps         text not null check (length(steps) between 10 and 1000),
  owner_step    boolean not null default true,
  status        text not null default 'todo' check (status in ('todo', 'owner', 'live', 'declined')),
  live_url      text check (live_url is null or live_url ~ '^https://[^[:space:]]+$'),
  partner_id    uuid unique references partners (id) on delete cascade,
  referral_partner_id uuid unique references referral_partners (id) on delete cascade,
  -- where the ask comes from: a partner and a referral partner with the same business name are two asks
  source        text generated always as (case when partner_id is not null then 'partner' when referral_partner_id is not null then 'referral' else 'list' end) stored,
  live_at       timestamptz,
  updated_by    uuid references users (id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (name, kind, source),
  check (status <> 'live' or live_url is not null)
);
comment on table web_presence_targets is 'REQ-665 (5825): the backlink and web presence work list: profiles, directories and backlink asks, with the live link once made.';
create trigger web_presence_targets_updated before update on web_presence_targets for each row execute function app.set_updated_at();

create table web_presence_runs (
  week_of        date primary key,
  ran_at         timestamptz not null default now(),
  open_count     integer not null default 0,
  owner_count    integer not null default 0,
  live_count     integer not null default 0,
  live_last_week integer not null default 0
);
comment on table web_presence_runs is 'REQ-665 (5825): one row per week the web presence job ran, with the counts.';

create table web_presence_log (
  id          bigint generated always as identity primary key,
  week_of     date not null,
  target_id   uuid references web_presence_targets (id) on delete cascade,
  outcome     text not null check (outcome in ('work_list', 'owner', 'live', 'not_live', 'declined')),
  url         text,
  note        text check (note is null or length(note) <= 500),
  by_user     uuid references users (id),
  created_at  timestamptz not null default now()
);
create index web_presence_log_week_idx on web_presence_log (week_of, outcome);
create index web_presence_log_target_idx on web_presence_log (target_id);
comment on table web_presence_log is 'REQ-665 (5825): what happened each week: the job''s work list and each outcome a person recorded (a live link, not live, needs the owner, declined).';

do $$
declare t text;
begin
  foreach t in array array['web_presence_targets', 'web_presence_runs', 'web_presence_log'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from public, anon, authenticated', t);
    execute format('grant all on %I to service_role', t);
    execute format('create policy admin_all on %I for all to authenticated using (app.is_admin()) with check (app.is_admin())', t);
  end loop;
end $$;
create trigger audit_web_presence_targets after insert or update or delete on web_presence_targets for each row execute function app.audit_row();

-- the profiles and directories to start with: free, well known, for a business in Toronto
insert into web_presence_targets (name, kind, url, steps) values
  ('Google Business Profile', 'profile', 'https://business.google.com/', 'Claim or create the CarmaCars profile with the name, address, phone and website exactly as in the site footer; verify it, add the hours, the services and photos.'),
  ('Bing Places for Business', 'profile', 'https://www.bingplaces.com/', 'Import the Google Business Profile or create the listing with the same name, address, phone and website; verify it.'),
  ('Apple Business Connect', 'profile', 'https://businessconnect.apple.com/', 'Claim the place card for Apple Maps with the same name, address, phone and website; verify it.'),
  ('Yelp for Business', 'profile', 'https://biz.yelp.com/', 'Claim or create the CarmaCars page with the same name, address, phone and website, the category Car Rental.'),
  ('Facebook Page', 'profile', 'https://www.facebook.com/', 'Make sure the CarmaCars Page shows the website link, the address and the hours.'),
  ('LinkedIn company page', 'profile', 'https://www.linkedin.com/', 'Create the CarmaCars company page with the website link and a short description.'),
  ('Better Business Bureau', 'directory', 'https://www.bbb.org/', 'Add the free business listing for CarmaCars with the same name, address, phone and website.'),
  ('Yellow Pages Canada', 'directory', 'https://www.yellowpages.ca/', 'Add or claim the free CarmaCars listing with the same name, address, phone and website.'),
  ('Foursquare', 'directory', 'https://foursquare.com/', 'Claim or add the CarmaCars place with the same name, address, phone and website.'),
  ('Trustpilot', 'profile', 'https://business.trustpilot.com/', 'Claim the free CarmaCars business page with the website; reviews can then be asked for there too.')
on conflict do nothing;

-- ================================================================ 2. the job
create function app.job_web_presence(p_now timestamptz default now()) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_week date := (date_trunc('week', p_now at time zone 'America/Toronto'))::date;
  v_open integer;
  v_owner integer;
  v_live integer;
  v_last_live integer;
  v_owner_list text;
  v_work_list text;
begin
  if exists (select 1 from web_presence_runs where week_of = v_week) then return 'already ran this week'; end if;
  -- a backlink ask for each active partner and referral partner
  insert into web_presence_targets (name, kind, steps, owner_step, partner_id)
  select left('Link from ' || p.business_name, 120), 'backlink',
         'Ask ' || p.business_name || ' to add a link to carmacars.ca on their website (a partners or links page), then record the page with the link here.', false, p.id
    from partners p where p.status = 'active'
  on conflict do nothing;
  insert into web_presence_targets (name, kind, steps, owner_step, referral_partner_id)
  select left('Link from ' || r.business_name, 120), 'backlink',
         'Ask ' || r.business_name || ' to add a link to carmacars.ca on their website (a partners or links page), then record the page with the link here.', false, r.id
    from referral_partners r where r.status = 'active'
  on conflict do nothing;

  select count(*) filter (where status in ('todo', 'owner')), count(*) filter (where status = 'owner' or (status = 'todo' and owner_step)),
         count(*) filter (where status = 'live')
    into v_open, v_owner, v_live from web_presence_targets;
  select count(*) into v_last_live from web_presence_log where outcome = 'live' and week_of = v_week - 7;
  insert into web_presence_runs (week_of, ran_at, open_count, owner_count, live_count, live_last_week)
  values (v_week, p_now, v_open, v_owner, v_live, v_last_live);
  insert into web_presence_log (week_of, target_id, outcome, note, created_at)
  select v_week, t.id, 'work_list', case when t.owner_step or t.status = 'owner' then 'Needs the owner''s account' else 'Sales' end, p_now
    from web_presence_targets t where t.status in ('todo', 'owner');

  select string_agg(t.name || coalesce(' (' || t.url || ')', ''), '; ' order by t.name) into v_owner_list
    from web_presence_targets t where t.status = 'owner' or (t.status = 'todo' and t.owner_step);
  select string_agg(t.name, '; ' order by t.name) into v_work_list
    from web_presence_targets t where t.status = 'todo' and not t.owner_step;
  if v_owner_list is not null then
    insert into tasks (queue, task_type, title, detail, priority, status, dedupe_key)
    values ('admin', 'web_presence_owner', 'Web presence: steps that need your accounts',
            left('Each needs a sign-in only you have. Do them, then record the live link on Admin > Marketing > Web presence: ' || v_owner_list, 2000),
            'normal', 'open', 'web_presence_owner')
    on conflict do nothing;
  end if;
  if v_work_list is not null then
    insert into tasks (queue, task_type, title, detail, priority, status, dedupe_key)
    values ('sales', 'web_presence_work', 'This week''s backlink asks',
            left('Ask each to link to carmacars.ca, then record the outcome on Sales > Marketing > Web presence: ' || v_work_list, 2000),
            'normal', 'open', 'web_presence_work:' || v_week)
    on conflict do nothing;
  end if;
  return format('week %s: %s open, %s need the owner, %s live', v_week, v_open, v_owner, v_live);
end $$;

-- ================================================================ 3. Admin and Sales
create function app.web_presence_read(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if not (app.user_is_admin(p_by) or app.user_va_has(p_by, 'sales')) then raise exception 'Admin or Sales only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'targets', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'kind', t.kind, 'url', t.url, 'steps', t.steps,
                   'owner_step', t.owner_step, 'status', t.status, 'live_url', t.live_url, 'live_at', t.live_at, 'updated_at', t.updated_at)
                 order by case t.status when 'owner' then 0 when 'todo' then 1 when 'live' then 2 else 3 end, t.kind, t.name) from web_presence_targets t), '[]'::jsonb),
    'weeks', coalesce((select jsonb_agg(jsonb_build_object('week_of', r.week_of, 'ran_at', r.ran_at, 'open', r.open_count, 'owner', r.owner_count, 'live', r.live_count,
                   'links', (select coalesce(jsonb_agg(jsonb_build_object('name', t.name, 'url', l.url, 'at', l.created_at) order by l.created_at), '[]'::jsonb)
                               from web_presence_log l join web_presence_targets t on t.id = l.target_id
                              where l.outcome = 'live' and l.week_of = r.week_of)) order by r.week_of desc)
                 from (select * from web_presence_runs order by week_of desc limit 12) r), '[]'::jsonb));
end $$;

create function app.web_presence_save(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  t web_presence_targets;
  v_outcome text := nullif(p ->> 'outcome', '');
  v_url text := nullif(btrim(coalesce(p ->> 'live_url', '')), '');
  v_week date := (date_trunc('week', now() at time zone 'America/Toronto'))::date;
begin
  if not (app.user_is_admin(p_by) or app.user_va_has(p_by, 'sales')) then raise exception 'Admin or Sales only' using errcode = '42501'; end if;
  if nullif(p ->> 'id', '') is null then
    insert into web_presence_targets (name, kind, url, steps, owner_step, updated_by)
    values (btrim(p ->> 'name'), coalesce(nullif(p ->> 'kind', ''), 'directory'), nullif(btrim(coalesce(p ->> 'url', '')), ''),
            btrim(coalesce(p ->> 'steps', '')), coalesce((p ->> 'owner_step')::boolean, false), p_by)
    returning * into t;
    insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
    values (p_by, 'web_presence_add', 'web_presence_targets', t.id::text, null, to_jsonb(t));
    return jsonb_build_object('ok', true, 'id', t.id);
  end if;
  select * into t from web_presence_targets where id = (p ->> 'id')::uuid for update;
  if t.id is null then raise exception 'Not found' using errcode = 'P0002'; end if;
  if v_outcome is null or v_outcome not in ('live', 'not_live', 'owner', 'declined') then
    raise exception 'Choose what happened: live, not live yet, needs the owner, or declined' using errcode = '22023';
  end if;
  if v_outcome = 'live' and (v_url is null or v_url !~ '^https://[^[:space:]]+$') then
    raise exception 'Give the page with the link or the profile (https://...)' using errcode = '22023';
  end if;
  update web_presence_targets set
    status = case v_outcome when 'live' then 'live' when 'owner' then 'owner' when 'declined' then 'declined' else 'todo' end,
    live_url = case when v_outcome = 'live' then v_url else live_url end,
    live_at = case when v_outcome = 'live' then now() else live_at end,
    updated_by = p_by
   where id = t.id;
  insert into web_presence_log (week_of, target_id, outcome, url, note, by_user)
  values (v_week, t.id, v_outcome, v_url, left(nullif(btrim(coalesce(p ->> 'note', '')), ''), 500), p_by);
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (p_by, 'web_presence_save', 'web_presence_targets', t.id::text, jsonb_build_object('status', t.status, 'live_url', t.live_url),
          jsonb_build_object('outcome', v_outcome, 'live_url', v_url));
  return jsonb_build_object('ok', true);
end $$;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5825;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call in ('admin_do', 'va_do', 'ops_do') and p_name = 'web_presence_save' then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return app.web_presence_save(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  if p_call in ('admin_read', 'va_read', 'ops_read') and p_name = 'web_presence' then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return app.web_presence_read(p_user);
  end if;
  return app.door_pre5825(p_user, p_aal, p_call, p_name, p);
end $$;
do $$
declare g text;
begin
  execute 'revoke all on function app.door(uuid, text, text, text, jsonb) from public, anon, authenticated';
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, 'app.door_pre5825(uuid, text, text, text, jsonb)'::regprocedure, 'execute') then
      execute format('grant execute on function app.door(uuid, text, text, text, jsonb) to %I', g);
    end if;
  end loop;
end $$;

revoke all on function app.job_web_presence(timestamptz), app.web_presence_read(uuid), app.web_presence_save(uuid, jsonb),
  app.door_pre5825(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function app.job_web_presence(timestamptz), app.web_presence_read(uuid), app.web_presence_save(uuid, jsonb),
  app.door_pre5825(uuid, text, text, text, jsonb) to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('carmacars-web-presence', '0 14 * * 1', $q$select app.job_web_presence()$q$);
  end if;
end $$;
