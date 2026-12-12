-- REQ-910 (Abbas, Dec 8 2026: "Error log is showing increase in errors, wtf. Fix this shit permanently"). Dec 12 review of
-- client_errors (connector site_errors, 72 h): after the database load fixes of Dec 11 the real errors are ~30 a day, and
-- part of what is left is noise filed as a crash or a server error, which opens high Admin To do's:
--   1. app.client_error_kind: "Transition was skipped" and "Navigation aborted" (a page change the browser cut short) are
--      transition; "Object Not Found Matching Id:<n>, MethodName:update" is the link scanner of Outlook (Microsoft
--      SafeLinks) running the page, foreign. The rows kept and their open "Website crash" To do's are reclassified.
--   2. public.server_error_log: a response the client hung up on ("failed to pipe response", aborted, ECONNRESET) is kind
--      network, not server: a crawler or a phone that left before a long sitemap finished is not a site failure.
--   3. app.site_errors: the read timed out for 72 hours and more (statement timeout, Dec 12 03:29, which opened its own
--      "Error spike on /api/mcp" To do). It masked every row and looked up every row's viewer role; it now groups first,
--      then masks each message and looks up each person once.
-- Starts from the live definitions (2895, 4701; no later patch).

-- ================================================================ 1. browser noise
create or replace function app.client_error_kind(p_message text, p_stack text default null) returns text
language sql immutable set search_path = public, app as $$
  select case
    when m ~* '(failed to fetch|network ?error|(^|: )load failed|networkerror|network connection was lost|internet connection appears to be offline|connection closed)' then 'network'
    when m ~* '(transition was aborted|transition was skipped|navigation aborted|skiptransition\(\)|skipping view transition)' then 'transition'
    when m ~* '(failed to find server action|server action .* was not found|unrecognizedactionerror|older or newer deployment|chunkloaderror|loading (css )?chunk|failed to load chunk|dynamically imported module|importing a module script failed)' then 'stale_build'
    when m ~* '(removechild|insertbefore|the object can not be found here|notfounderror|is not a child of this node)' then 'translation'
    when m ~* '(^script error\.?$|chrome-extension:|moz-extension:|safari-web-extension:|metamask|^object not found matching id:\d+, methodname:)' then 'foreign'
    when m ~* 'maximum call stack size exceeded' and coalesce(p_stack, '') !~ '/_next/' then 'foreign'
    else 'crash' end
  from (select coalesce(btrim(p_message), '') m) x
$$;
comment on function app.client_error_kind(text, text) is 'r47 (2895), REQ-910 (6599): the kind of a browser error report: crash, or one of the noise kinds that never open a To do.';

update client_errors set kind = app.client_error_kind(message, stack) where kind = 'crash' and app.client_error_kind(message, stack) <> 'crash';
update tasks set status = 'done', completed_at = now(),
       completion_note = 'Closed by REQ-910 (6599): not a crash of the site. "Transition was skipped" is a page change the browser cut short; "Object Not Found Matching Id" is the Outlook link scanner opening the page. Still kept in client_errors; it no longer opens a To do.'
 where task_type = 'site_alert' and status in ('open', 'in_progress', 'waiting')
   and title ~* '^Website crash.*: (Transition was skipped|Navigation aborted|Object Not Found Matching Id)';

-- ================================================================ 2. the server's errors: a client that hung up is network
create or replace function public.server_error_log(p jsonb) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_user uuid := case when coalesce(p ->> 'user_id', '') ~ '^[0-9a-f-]{36}$' then (p ->> 'user_id')::uuid end;
  v_msg text := left(coalesce(nullif(btrim(p ->> 'message'), ''), 'Unknown server error'), 500);
  v_kind text := case when v_msg ~* '(failed to pipe response|the operation was aborted|request aborted|ECONNRESET|socket hang up|premature close)' then 'network' else 'server' end;
begin
  if (select count(*) from client_errors where kind = 'server' and created_at > now() - interval '1 hour') >= 300 then return 'limited'; end if;
  if v_user is not null and not exists (select 1 from users where id = v_user) then v_user := null; end if;
  insert into client_errors (path, message, stack, ua, digest, user_id, kind)
  values (left(coalesce(nullif(btrim(p ->> 'path'), ''), '/'), 300), v_msg,
          left(p ->> 'stack', 4000), left(coalesce(p ->> 'ua', 'server'), 300), left(p ->> 'digest', 100), v_user, v_kind);
  return 'kept';
end $$;
revoke all on function public.server_error_log(jsonb) from public, anon, authenticated;
grant execute on function public.server_error_log(jsonb) to service_role;

update client_errors set kind = 'network'
 where kind = 'server' and message ~* '(failed to pipe response|the operation was aborted|request aborted|ECONNRESET|socket hang up|premature close)';

-- ================================================================ 3. site_errors: group first, then mask and name roles once
create or replace function app.site_errors(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_hours integer := least(greatest(coalesce(nullif(p ->> 'hours', '')::integer, 24), 1), 720);
  v_kind text := nullif(btrim(coalesce(p ->> 'kind', '')), '');
  v_path text := nullif(btrim(coalesce(p ->> 'path', '')), '');
  v_limit integer := least(greatest(coalesce(nullif(p ->> 'limit', '')::integer, 100), 1), 500);
  v jsonb;
begin
  if not app.user_is_admin(p_by) then raise exception 'Only an Admin reads the site''s errors' using errcode = '42501'; end if;
  if v_kind is not null and v_kind not in ('all', 'real', 'server', 'crash', 'network', 'transition', 'stale_build', 'translation', 'foreign') then
    raise exception 'kind: all, real (server and crash, the default), server, crash, network, transition, stale_build, translation or foreign' using errcode = '22023';
  end if;
  with e as (
    select regexp_replace(split_part(e.path, '?', 1), '/([0-9a-fA-F-]{36}|[A-Za-z]{1,4}-[0-9]{3,}|[0-9]{3,}|[A-Za-z0-9_-]{20,})(?=/|$)', '/:id', 'g') page,
           e.message raw, e.kind, e.created_at, e.user_id, coalesce(e.user_id::text, e.visitor, md5(coalesce(e.ua, ''))) who, e.digest
      from client_errors e
     where e.created_at > now() - make_interval(hours => v_hours)
       and (case coalesce(v_kind, 'real') when 'all' then true when 'real' then e.kind in ('server', 'crash') else e.kind = v_kind end)
       and (v_path is null or e.path like v_path || '%')
  ), r as (
    -- one row per page and exact message: the masking below runs once per message, not once per report
    select page, raw, count(*) n, array_agg(distinct who) whos, array_agg(distinct user_id) users,
           min(created_at) first_seen, max(created_at) last_seen, array_agg(distinct kind) kinds,
           (array_agg(digest order by created_at desc) filter (where digest is not null))[1] digest
      from e group by page, raw
  ), m as (
    select r.*, left(app.redact_text(regexp_replace(raw, 'https://react\.dev/errors/([0-9]+)[^ ]*', 'react.dev/errors/\1', 'g')), 300) msg from r
  ), roles as (
    select u, app.viewer_role(u) role from (select distinct unnest(users) u from m) x
     where u is not null
  ), g as (
    select page, msg, sum(n)::bigint n,
           (select count(distinct w) from m m2, unnest(m2.whos) w where m2.page = m.page and m2.msg = m.msg) people,
           min(first_seen) first_seen, max(last_seen) last_seen,
           (select array_agg(distinct k) from m m2, unnest(m2.kinds) k where m2.page = m.page and m2.msg = m.msg) kinds,
           (select array_agg(distinct coalesce(ro.role, 'visitor')) from m m2 cross join lateral unnest(m2.users) uu(u) left join roles ro on ro.u = uu.u
             where m2.page = m.page and m2.msg = m.msg) roles,
           (array_agg(digest order by last_seen desc) filter (where digest is not null))[1] digest
      from m group by page, msg
  )
  select jsonb_build_object('hours', v_hours, 'kind', coalesce(v_kind, 'real'),
    'total', coalesce((select sum(n) from g), 0), 'groups', (select count(*) from g),
    'by_kind', coalesce((select jsonb_object_agg(kind, n) from (select kind, count(*) n from e group by kind) k), '{}'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object('page', page, 'message', msg, 'count', n, 'people', people, 'first_seen', first_seen,
                        'last_seen', last_seen, 'kinds', to_jsonb(kinds), 'roles', to_jsonb(roles), 'digest', digest) order by n desc, last_seen desc)
                       from (select * from g order by n desc, last_seen desc limit v_limit) x), '[]'::jsonb),
    'note', 'Browser errors and the server''s own (kind server, since 4701). The Worker''s logs outside the app (Cloudflare) are not here.')
    into v;
  return v;
end $$;
