-- REQ-1059 (Abbas, Dec 12: "It should be at 0"). Dec 16 review of the crashes left (30 h): every React #418 came from a
-- translated page. Its report starts with the hydration hints (noise.ts hydrationHints): <font> elements in the page
-- (font=50, 625: Chrome's Google Translate, which also adds div#goog-gt-tt and __gcrremoteframetoken; font=10, 11: Edge's
-- translator) before React hydrated. The site renders no <font> element. The browser rewrote the text, React rendered
-- that part again, and the visitor saw the page. These reports are now kind translation, like the translator's
-- NotFoundError (2895), and no longer open a "Website crash" To do.
-- Starts from the live definition (6599; no later patch).

create or replace function app.client_error_kind(p_message text, p_stack text default null) returns text
language sql immutable set search_path = public, app as $$
  select case
    when m ~* '(failed to fetch|network ?error|(^|: )load failed|networkerror|network connection was lost|internet connection appears to be offline|connection closed)' then 'network'
    when m ~* '(transition was aborted|transition was skipped|navigation aborted|skiptransition\(\)|skipping view transition)' then 'transition'
    when m ~* '(failed to find server action|server action .* was not found|unrecognizedactionerror|older or newer deployment|chunkloaderror|loading (css )?chunk|failed to load chunk|dynamically imported module|importing a module script failed)' then 'stale_build'
    when m ~* '(removechild|insertbefore|the object can not be found here|notfounderror|is not a child of this node)' then 'translation'
    when m ~* '#4(18|23|25)\M' and coalesce(p_stack, '') ~ '^hints .*( font=[1-9]|goog-gt-tt|__gcrremoteframetoken)' then 'translation'
    when m ~* '(^script error\.?$|chrome-extension:|moz-extension:|safari-web-extension:|metamask|^object not found matching id:\d+, methodname:)' then 'foreign'
    when m ~* 'maximum call stack size exceeded' and coalesce(p_stack, '') !~ '/_next/' then 'foreign'
    else 'crash' end
  from (select coalesce(btrim(p_message), '') m) x
$$;
comment on function app.client_error_kind(text, text) is 'r47 (2895), REQ-910 (6599), REQ-1059 (7218): the kind of a browser error report: crash, or one of the noise kinds that never open a To do.';

update client_errors set kind = app.client_error_kind(message, stack) where kind = 'crash' and app.client_error_kind(message, stack) <> 'crash';
update tasks set status = 'done', completed_at = now(),
       completion_note = 'Closed by REQ-1059 (7218): React #418 on a page the browser had translated (Google Translate or Edge). Still kept in client_errors; it no longer opens a To do.'
 where task_type = 'site_alert' and status in ('open', 'in_progress', 'waiting')
   and title ~* '^Website crash.*#418'
   and not exists (select 1 from client_errors e where e.kind = 'crash' and e.message ~* '#418' and e.created_at > now() - interval '7 days');

-- A request body the client stopped sending ("POST route /api/lens: aborted", Node's IncomingMessage error when a phone
-- leaves during an upload) is network, like the other hang-ups (6599). Starts from the live definition (6599).
create or replace function public.server_error_log(p jsonb) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_user uuid := case when coalesce(p ->> 'user_id', '') ~ '^[0-9a-f-]{36}$' then (p ->> 'user_id')::uuid end;
  v_msg text := left(coalesce(nullif(btrim(p ->> 'message'), ''), 'Unknown server error'), 500);
  v_kind text := case when v_msg ~* '(failed to pipe response|the operation was aborted|request aborted|ECONNRESET|socket hang up|premature close|: aborted$)' then 'network' else 'server' end;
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
update client_errors set kind = 'network' where kind = 'server' and message ~* ': aborted$';
