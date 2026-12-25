-- 7545 (REQ-1331, REQ-1334; queue doc sections 236, 12 and 36): every listing site on one list with the same details, checked
-- every week, and a monthly backlink report. It extends the web presence list of 5825, never a second list:
--   1. The 20 platforms of the owner's sheet (and Google Maps' and ChatGPT's own profiles) are on the list. The ones that do not
--      take a car rental company are there as declined, with the reason. A profile already in Site settings starts as live.
--   2. The text to paste comes from Site settings (name, address, phone, hours, website, category, description), so every
--      listing gets the same words. The six-row table in Settings > Search is replaced by it.
--   3. A weekly check of each live listing: same, differs, no_link, gone. The gsc workflow reads the pages a server can read
--      (app.presence_check_due, app.presence_check_store); the Growth agent opens the rest, the ChatGPT profile among them. A
--      listing that is wrong becomes an Admin To do and closes by itself when a later check finds it right.
--   4. A monthly report (the 1st, app.job_web_presence_month): links made and lost, listings live, the sites that sent
--      visitors, image search. It is kept and lands on Admin's To do.
--   5. Kind "post": the renter searches of REQ-1332 (7546) use the same list, and web_phrase_answers holds which AI answers
--      name us for them.
--   6. The connector: web_presence (read), record_web_presence and record_phrase_answers (write).
-- SCHEMA_MARKER 7545.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7545: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;
create function pg_temp.door_add(p_branch text) returns void
language plpgsql as $f$
declare d text := pg_get_functiondef('app.door(uuid, text, text, text, jsonb)'::regprocedure);
begin
  if position(E'AS $function$\nbegin\n' in d) = 0 then raise exception 'app.door does not start with begin: add the branch by hand'; end if;
  execute replace(d, E'AS $function$\nbegin\n', E'AS $function$\nbegin\n' || p_branch);
end $f$;

-- ================================================================ 1. tables
create table web_presence_months (
  month   date primary key check (extract(day from month) = 1),
  ran_at  timestamptz not null default now(),
  report  jsonb not null
);
comment on table web_presence_months is 'REQ-1334 (7545): the monthly backlink report: links made and lost, listings live, the sites that sent visitors, image search.';

create table web_phrase_answers (
  checked_on  date not null,
  engine      text not null check (engine in ('chatgpt', 'google')),
  phrase_no   integer not null check (phrase_no between 1 and 20),
  named       boolean not null,
  by_user     uuid references users (id),
  created_at  timestamptz not null default now(),
  primary key (checked_on, engine, phrase_no)
);
create index web_phrase_answers_by_user_idx on web_phrase_answers (by_user);
comment on table web_phrase_answers is 'REQ-1332 (7545): was CarmaCars named when ChatGPT or Google''s AI answer was asked renter search N on that day.';

do $$
declare t text;
begin
  foreach t in array array['web_presence_months', 'web_phrase_answers'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from public, anon, authenticated', t);
    execute format('grant all on %I to service_role', t);
    execute format('create policy admin_all on %I for all to authenticated using (app.is_admin()) with check (app.is_admin())', t);
  end loop;
end $$;

insert into task_rules (task_type, queue, title, priority, auto_close, auto_close_note) values
  ('web_presence_month', 'admin', 'The monthly backlink report', 'normal', 'expires', null),
  ('web_presence_fix', 'admin', 'A business listing is wrong or gone', 'normal', 'person', 'Closes by itself when a later check finds the listing right (7545).'),
  ('web_presence_check', 'admin', 'Business listings nobody has checked for 2 weeks', 'normal', 'expires', null)
on conflict (task_type) do nothing;

-- ================================================================ 2. the reads
-- the words every listing gets, from Site settings
create function app.web_presence_details() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_array(
    jsonb_build_array('Name', coalesce(nullif(s.business_name, ''), s.brand_name)),
    jsonb_build_array('Address', concat_ws(', ', nullif(s.business_street, ''), nullif(s.business_city, ''), nullif(concat_ws(' ', nullif(s.business_region, ''), nullif(s.business_postal_code, '')), ''))),
    jsonb_build_array('Phone', s.phone_display),
    jsonb_build_array('Website', s.site_url),
    jsonb_build_array('Hours', s.opening_hours_text),
    jsonb_build_array('Category', array_to_string(s.business_categories, ', ')),
    jsonb_build_array('Description', s.business_description))
    from site_settings s limit 1
$$;

create function app.web_presence_month_report(p_month date) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with b as (select (p_month::timestamp at time zone 'America/Toronto') a, ((p_month + interval '1 month')::timestamp at time zone 'America/Toronto') z),
  -- the sites that sent visitors: never ourselves, a search or AI engine, a sign-in or a payment page
  r as (select app.referrer_host(v.referrer) host, count(*) n from visitor_sessions v, b
         where v.started_at >= b.a and v.started_at < b.z and v.exclude_reason is null and v.referrer is not null group by 1),
  sites as (select regexp_replace(host, '^(www|m|l|lm|out)\.', '') host, sum(n) n from r
             where host like '%.%' and host !~ '(^|\.)(carmacars\.ca|google\.[a-z.]+|bing\.com|duckduckgo\.com|yahoo\.[a-z.]+|ecosia\.org|yandex\.[a-z.]+|baidu\.com|brave\.com|chatgpt\.com|openai\.com|perplexity\.ai|claude\.ai|airwallex\.com|openpay\.com|live\.com)$'
             group by 1)
  select jsonb_build_object('month', p_month,
    'made', coalesce((select jsonb_agg(jsonb_build_object('name', x.name, 'kind', x.kind, 'url', x.url) order by x.kind, x.name)
                        from (select distinct on (t.id) t.name, t.kind, l.url from web_presence_log l join web_presence_targets t on t.id = l.target_id, b
                               where l.outcome = 'live' and l.created_at >= b.a and l.created_at < b.z order by t.id, l.created_at desc) x), '[]'::jsonb),
    'lost', coalesce((select jsonb_agg(distinct t.name) from web_presence_log l join web_presence_targets t on t.id = l.target_id, b
                       where l.outcome in ('gone', 'no_link') and l.created_at >= b.a and l.created_at < b.z), '[]'::jsonb),
    'live', (select count(*) from web_presence_targets where status = 'live' and kind <> 'post'),
    'posts', (select count(*) from web_presence_targets where status = 'live' and kind = 'post'),
    'site_count', (select count(*) from sites),
    'sites', coalesce((select jsonb_agg(jsonb_build_array(s.host, s.n) order by s.n desc, s.host) from (select * from sites order by n desc, host limit 20) s), '[]'::jsonb),
    'image_impressions', (select sum(g.impressions) from app.gsc_image_daily g where g.day >= p_month and g.day < p_month + interval '1 month'),
    'image_clicks', (select sum(g.clicks) from app.gsc_image_daily g where g.day >= p_month and g.day < p_month + interval '1 month'))
$$;

create or replace function app.web_presence_read(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if not (app.user_is_admin(p_by) or app.user_va_has(p_by, 'sales')) then raise exception 'Admin or Sales only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'details', app.web_presence_details(),
    'targets', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'kind', t.kind, 'url', t.url, 'steps', t.steps,
                   'owner_step', t.owner_step, 'status', t.status, 'live_url', t.live_url, 'live_at', t.live_at, 'updated_at', t.updated_at,
                   'check', t.check_result, 'checked_at', t.checked_at, 'check_note', t.check_note,
                   'due', t.status = 'live' and (t.checked_at is null or t.checked_at < now() - interval '6 days'))
                 order by case t.status when 'owner' then 0 when 'todo' then 1 when 'live' then 2 else 3 end, t.kind, t.name) from web_presence_targets t where t.kind <> 'post'), '[]'::jsonb),
    'weeks', coalesce((select jsonb_agg(jsonb_build_object('week_of', r.week_of, 'ran_at', r.ran_at, 'open', r.open_count, 'owner', r.owner_count, 'live', r.live_count,
                   'links', (select coalesce(jsonb_agg(jsonb_build_object('name', t.name, 'url', l.url, 'at', l.created_at) order by l.created_at), '[]'::jsonb)
                               from web_presence_log l join web_presence_targets t on t.id = l.target_id
                              where l.outcome = 'live' and l.week_of = r.week_of)) order by r.week_of desc)
                 from (select * from web_presence_runs order by week_of desc limit 12) r), '[]'::jsonb),
    'months', coalesce((select jsonb_agg(m.report order by m.month desc) from (select * from web_presence_months order by month desc limit 12) m), '[]'::jsonb),
    'phrases', coalesce((select jsonb_agg(jsonb_build_object('no', p.no, 'phrase', p.phrase, 'live', p.live, 'posts', p.posts, 'position', q.position, 'impressions', q.impressions,
                   'named', (select coalesce(jsonb_object_agg(a.engine, a.named), '{}'::jsonb) from (select distinct on (engine) engine, named from web_phrase_answers w where w.phrase_no = p.no order by engine, checked_on desc) a)) order by p.no)
                 from (select phrase_no no, min(phrase) phrase, count(*) filter (where status = 'live') live, count(*) posts from web_presence_targets where kind = 'post' group by phrase_no) p
                 left join lateral (select round(g.position, 1) as position, g.impressions from app.gsc_page_query g where g.kind = 'query' and g.key = lower(p.phrase)) q on true), '[]'::jsonb));
end $$;

-- the same, with one renter search's posts in full when asked for ({"phrase": 3})
create function app.web_presence_page(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v jsonb := app.web_presence_read(p_by); v_no integer := case when (p ->> 'phrase') ~ '^\d{1,2}$' then (p ->> 'phrase')::integer end;
begin
  if v_no is null then return v; end if;
  return v || jsonb_build_object('posts', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'phrase', t.phrase, 'no', t.phrase_no, 'channel', t.channel, 'url', t.url,
           'steps', t.steps, 'body', t.body, 'status', t.status, 'live_url', t.live_url, 'live_at', t.live_at) order by array_position(array['linkedin', 'gamma', 'reddit'], t.channel))
      from web_presence_targets t where t.kind = 'post' and t.phrase_no = v_no), '[]'::jsonb));
end $$;

-- ================================================================ 3. the outcome of a person, the agent or the weekly read
create function app.web_presence_checked(p_target uuid, p_result text, p_note text, p_by uuid, p_now timestamptz default now()) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare t web_presence_targets;
begin
  update web_presence_targets set check_result = p_result, check_note = left(nullif(btrim(coalesce(p_note, '')), ''), 500), checked_at = p_now, updated_by = coalesce(p_by, updated_by)
   where id = p_target and status = 'live' returning * into t;
  if t.id is null then raise exception 'Only a live listing can be checked: record it as live first' using errcode = '22023'; end if;
  insert into web_presence_log (week_of, target_id, outcome, url, note, by_user, created_at)
  values ((date_trunc('week', p_now at time zone 'America/Toronto'))::date, t.id, p_result, t.live_url, t.check_note, p_by, p_now);
  if p_result = 'same' then
    update tasks set status = 'done', completed_at = p_now where dedupe_key = 'web_presence_fix:' || t.id and status in ('open', 'in_progress');
  else
    insert into tasks (queue, task_type, title, detail, priority, status, dedupe_key)
    values ('admin', 'web_presence_fix', left(t.name || case p_result when 'differs' then ': the details differ from ours' when 'no_link' then ': our link is gone' else ': the page is gone' end, 200),
            left(concat_ws(' ', t.check_note, 'Page: ' || t.live_url || '.', 'The right details are on Marketing > Web presence > Text to paste.'), 2000), 'normal', 'open', 'web_presence_fix:' || t.id)
    on conflict do nothing;
  end if;
end $$;

select pg_temp.patch_fn('app.web_presence_save(uuid, jsonb)'::regprocedure,
$o$  if v_outcome is null or v_outcome not in ('live', 'not_live', 'owner', 'declined') then
    raise exception 'Choose what happened: live, not live yet, needs the owner, or declined' using errcode = '22023';
  end if;
$o$,
$n$  -- 7545 (REQ-1331, REQ-1334): what a check of a live listing found
  if v_outcome in ('same', 'differs', 'no_link', 'gone') then
    if v_outcome <> 'same' and nullif(btrim(coalesce(p ->> 'note', '')), '') is null then raise exception 'Say what is wrong on the page' using errcode = '22023'; end if;
    perform app.web_presence_checked(t.id, v_outcome, p ->> 'note', p_by);
    insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
    values (p_by, 'web_presence_check', 'web_presence_targets', t.id::text, jsonb_build_object('check', t.check_result), jsonb_build_object('check', v_outcome));
    return jsonb_build_object('ok', true);
  end if;
  if v_outcome is null or v_outcome not in ('live', 'not_live', 'owner', 'declined') then
    raise exception 'Choose what happened: live, not live yet, needs the owner, or declined' using errcode = '22023';
  end if;
$n$);
-- a new address, or a listing no longer live, starts unchecked
select pg_temp.patch_fn('app.web_presence_save(uuid, jsonb)'::regprocedure,
  $o$    live_at = case when v_outcome = 'live' then now() else live_at end,$o$,
  $n$    live_at = case when v_outcome = 'live' then now() else live_at end,
    check_result = case when v_outcome = 'live' and live_url is not distinct from v_url then check_result end,
    checked_at = case when v_outcome = 'live' and live_url is not distinct from v_url then checked_at end,
    check_note = case when v_outcome = 'live' and live_url is not distinct from v_url then check_note end,
    read_at = null,$n$);
-- a listing that moved or is no longer live leaves no To do about the old page
select pg_temp.patch_fn('app.web_presence_save(uuid, jsonb)'::regprocedure,
  $o$  insert into web_presence_log (week_of, target_id, outcome, url, note, by_user)
  values (v_week, t.id, v_outcome,$o$,
  $n$  if v_outcome <> 'live' or t.live_url is distinct from v_url then
    update tasks set status = 'done', completed_at = now() where dedupe_key = 'web_presence_fix:' || t.id and status in ('open', 'in_progress');
  end if;
  insert into web_presence_log (week_of, target_id, outcome, url, note, by_user)
  values (v_week, t.id, v_outcome,$n$);
revoke all on function app.web_presence_checked(uuid, text, text, uuid, timestamptz) from public, anon, authenticated;

-- the pages the workflow reads this week, and what it found: [{id, result, note}], result 'unreadable' = a person or the agent looks
create function app.presence_check_due() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('phone', right(regexp_replace(coalesce((select phone_display from site_settings limit 1), ''), '\D', '', 'g'), 10),
    'postal', coalesce((select business_postal_code from site_settings limit 1), ''),
    'pages', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'url', x.live_url)) from (
      select id, kind, live_url from web_presence_targets
       where status = 'live' and (read_at is null or read_at < now() - interval '6 days') and (checked_at is null or checked_at < now() - interval '6 days')
       order by read_at nulls first limit 60) x), '[]'::jsonb))
$$;
create function app.presence_check_store(p jsonb) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r jsonb; n integer := 0;
begin
  for r in select e from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) e loop
    update web_presence_targets set read_at = now() where id = (r ->> 'id')::uuid and status = 'live';
    -- a person or the agent said the details differ: only one of them says it is right again (a server read sees the phone, the
    -- postal code and our site, never the name or the hours)
    if found and r ->> 'result' in ('same', 'no_link', 'gone')
       and not (r ->> 'result' = 'same' and exists (select 1 from web_presence_targets t where t.id = (r ->> 'id')::uuid and t.check_result = 'differs')) then
      perform app.web_presence_checked((r ->> 'id')::uuid, r ->> 'result', r ->> 'note', null);
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- one run of the 20 renter searches on one engine: {"engine": "chatgpt", "named": [3], "checked": 20, "day": "2026-12-28"}
create function app.web_phrase_run(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_day date := coalesce((p ->> 'day')::date, app.today()); v_n integer;
begin
  perform app.assert_admin(p_by);
  if v_day > app.today() then raise exception 'The day is in the future' using errcode = '22023'; end if;
  if coalesce(p ->> 'engine', '') not in ('chatgpt', 'google') then raise exception 'engine: chatgpt or google' using errcode = '22023'; end if;
  if jsonb_typeof(p -> 'checked') is distinct from 'number' or (p ->> 'checked')::numeric not in (select generate_series(1, 20)) then
    raise exception 'checked: how many searches were asked, from 1 to 20' using errcode = '22023';
  end if;
  v_n := (p ->> 'checked')::numeric::integer;
  if jsonb_typeof(p -> 'named') is distinct from 'array' or exists (
       select 1 from jsonb_array_elements(case when jsonb_typeof(p -> 'named') = 'array' then p -> 'named' else '[]'::jsonb end) e
        where jsonb_typeof(e) <> 'number' or e::text::numeric not in (select generate_series(1, v_n))) then
    raise exception 'named: the numbers of the searches whose answer named us, each from 1 to checked ([] when none did)' using errcode = '22023';
  end if;
  delete from web_phrase_answers where engine = p ->> 'engine' and checked_on = v_day;
  insert into web_phrase_answers (checked_on, engine, phrase_no, named, by_user)
  select v_day, p ->> 'engine', g, (p -> 'named') @> to_jsonb(g), p_by from generate_series(1, v_n) g;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'web_phrase_answers', 'web_phrase_answers', p ->> 'engine', jsonb_build_object('day', v_day, 'searches', v_n));
  return jsonb_build_object('ok', true, 'searches', v_n);
end $$;

-- ================================================================ 4. the jobs
create function app.job_web_presence_month(p_now timestamptz default now()) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_month date := (date_trunc('month', p_now at time zone 'America/Toronto') - interval '1 month')::date; r jsonb;
begin
  if exists (select 1 from web_presence_months where month = v_month) then return 'already reported'; end if;
  r := app.web_presence_month_report(v_month);
  insert into web_presence_months (month, ran_at, report) values (v_month, p_now, r);
  insert into tasks (queue, task_type, title, detail, priority, status, dedupe_key)
  values ('admin', 'web_presence_month', 'Backlink report for ' || to_char(v_month, 'FMMonth YYYY'),
          format('Links and listings made: %s. Lost: %s. Listings live: %s. Other websites that sent visitors: %s. The full report is on Marketing > Web presence > Report.',
                 jsonb_array_length(r -> 'made'), jsonb_array_length(r -> 'lost'), r ->> 'live', r ->> 'site_count'),
          'normal', 'open', 'web_presence_month:' || v_month)
  on conflict do nothing;
  return format('report for %s kept', v_month);
end $$;

-- the weekly job: the posts are counted apart, never listed one by one, and a listing nobody could check is said
select pg_temp.patch_fn('app.job_web_presence(timestamptz)'::regprocedure,
  $o$from web_presence_targets t where t.status = 'owner' or (t.status = 'todo' and t.owner_step);$o$,
  $n$from web_presence_targets t where t.kind <> 'post' and (t.status = 'owner' or (t.status = 'todo' and t.owner_step));
  v_owner_list := nullif(concat_ws('; ', v_owner_list, (select format('%s posts ready to publish (Web presence > Posts)', count(*)) from web_presence_targets t
                                                          where t.kind = 'post' and t.status in ('todo', 'owner') having count(*) > 0)), '');
  insert into tasks (queue, task_type, title, detail, priority, status, dedupe_key)
  select 'admin', 'web_presence_check', 'Business listings nobody has checked for 2 weeks',
         left('Open each, compare it with Web presence > Text to paste and press Record: ' || string_agg(t.name, '; ' order by t.name), 2000), 'normal', 'open', 'web_presence_check'
    from web_presence_targets t where t.status = 'live' and t.kind <> 'post' and coalesce(t.checked_at, t.live_at, t.updated_at) < p_now - interval '14 days' having count(*) > 0
  on conflict do nothing;$n$);
select pg_temp.patch_fn('app.job_web_presence(timestamptz)'::regprocedure,
  $o$from web_presence_targets t where t.status in ('todo', 'owner');$o$, $n$from web_presence_targets t where t.status in ('todo', 'owner') and t.kind <> 'post';$n$);
select pg_temp.patch_fn('app.job_web_presence(timestamptz)'::regprocedure,
  $o$    into v_open, v_owner, v_live from web_presence_targets;$o$, $n$    into v_open, v_owner, v_live from web_presence_targets where kind <> 'post';$n$);

-- ================================================================ 5. the door and the connector
select pg_temp.door_add($b$  if p_call in ('admin_read', 'va_read', 'ops_read') and p_name = 'web_presence' then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return app.web_presence_page(p_user, coalesce(p, '{}'::jsonb));
  end if;
  if p_call = 'admin_do' and p_name = 'web_phrase_answers' then
    perform app.door_begin(p_user, p_aal);
    return app.web_phrase_run(p_user, coalesce(p, '{}'::jsonb));
  end if;
$b$);
select pg_temp.patch_fn('app.api_action(text)'::regprocedure,
  $o$    when 'record_ai_answers' then$o$,
  $n$    when 'record_web_presence' then '{"call":"admin_do","name":"web_presence_save","target":"web_presence"}'::jsonb
    when 'record_phrase_answers' then '{"call":"admin_do","name":"web_phrase_answers","target":"web_phrases"}'::jsonb
    when 'record_ai_answers' then$n$);
select pg_temp.patch_fn('app.api_target(text, jsonb)'::regprocedure,
  $o$  if p_target = 'ai_answers' then$o$,
  $n$  if p_target = 'web_presence' then
    return (select jsonb_build_object('id', t.id, 'name', t.name, 'kind', t.kind, 'status', t.status, 'live_url', t.live_url, 'check', t.check_result, 'checked_at', t.checked_at)
              from web_presence_targets t where t.id::text = p ->> 'id');
  end if;
  if p_target = 'web_phrases' then
    return (select jsonb_build_object('engine', p ->> 'engine', 'last_run', max(w.checked_on)) from web_phrase_answers w where w.engine = p ->> 'engine');
  end if;
  if p_target = 'ai_answers' then$n$);
select pg_temp.patch_fn('app.api_call(text, text, jsonb, text)'::regprocedure,
  $o$if p_tool is distinct from 'ai_answers' then$o$, $n$if p_tool is null or p_tool not in ('ai_answers', 'web_presence') then$n$);
select pg_temp.patch_fn('app.api_call(text, text, jsonb, text)'::regprocedure,
  $o$v_result := jsonb_build_object('weeks', app.ai_check_weeks(k.user_id), 'bots_7_days', app.ai_bot_week(k.user_id));$o$,
  $n$v_result := case when p_tool = 'web_presence' then app.web_presence_page(k.user_id, a)
                     else jsonb_build_object('weeks', app.ai_check_weeks(k.user_id), 'bots_7_days', app.ai_bot_week(k.user_id)) end;$n$);

revoke all on function app.web_presence_details(), app.web_presence_month_report(date), app.web_presence_page(uuid, jsonb),
  app.presence_check_due(), app.presence_check_store(jsonb), app.web_phrase_run(uuid, jsonb), app.job_web_presence_month(timestamptz) from public, anon, authenticated;
grant execute on function app.web_presence_details(), app.web_presence_month_report(date), app.web_presence_page(uuid, jsonb), app.web_presence_checked(uuid, text, text, uuid, timestamptz),
  app.presence_check_due(), app.presence_check_store(jsonb), app.web_phrase_run(uuid, jsonb), app.job_web_presence_month(timestamptz) to service_role;

-- the first days of each month, so a night the server is down does not lose the report; it is written once
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('carmacars-web-presence-month', '30 13 1-7 * *', $q$select app.job_web_presence_month()$q$);
  end if;
end $$;

-- ================================================================ 6. the table changes (last: they lock web_presence_targets for a moment)
alter table web_presence_targets
  add column check_result text check (check_result in ('same', 'differs', 'no_link', 'gone')),
  add column checked_at timestamptz,
  add column check_note text,
  add column read_at timestamptz,
  add column phrase_no integer check (phrase_no between 1 and 20),
  add column phrase text,
  add column channel text check (channel in ('linkedin', 'gamma', 'reddit')),
  add column body text,
  drop constraint web_presence_targets_kind_check,
  add constraint web_presence_targets_kind_check check (kind in ('profile', 'directory', 'backlink', 'post')),
  add constraint web_presence_targets_post_check check ((kind = 'post') = (phrase_no is not null and phrase is not null and channel is not null and body is not null));
create unique index web_presence_targets_post_idx on web_presence_targets (phrase_no, channel) where kind = 'post';
comment on column web_presence_targets.read_at is 'When the weekly workflow last tried to read the page (7545); checked_at is set only when a check had a result.';
alter table web_presence_log
  drop constraint web_presence_log_outcome_check,
  add constraint web_presence_log_outcome_check check (outcome in ('work_list', 'owner', 'live', 'not_live', 'declined', 'same', 'differs', 'no_link', 'gone'));
-- the new platforms and what is live already: 7546 (rows, after this file's locks are gone)
