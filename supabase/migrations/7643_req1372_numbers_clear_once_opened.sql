-- 7643 (REQ-1372, owner Dec 24: "If it's opened then it shouldn't be numbered there anymore. And if anyone opens a
-- message, it shouldn't show as a number to ANYONE anymore.")
-- 1. A customer conversation (renter, owner, lead, number, live chat) that any staff member has opened counts for no
--    one, until the customer writes again. Staff chats stay per person: a message to a person counts for that person.
--    Waiting (no reply yet) is not an unread number and is unchanged.
-- 2. Opening a conversation reads every staff member's alerts that point at it.
-- 3. Opening the page an alert points at reads that alert (app.server_alert_seen).
-- 4. The backlog behind "99+" counts as read from now. No message or alert is deleted.
set local check_function_bodies = off;

-- when any staff member last had the conversation open (the live chat console and the phone inbox keep their own marks).
-- Newest read first, so the staff check stops at the first staff reader.
create function app.msg_seen_at(p_convo text) returns timestamptz
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  k text := split_part(p_convo, ':', 1);
  v_id uuid := split_part(p_convo, ':', 2)::uuid;
begin
  return greatest(
    (select x.read_at from (select s.user_id, s.read_at from msg_state s where s.convo = p_convo and s.read_at is not null order by s.read_at desc offset 0) x
      where app.msg_staff(x.user_id) and not exists (select 1 from users u where u.id = x.user_id and u.email like '%@agents.invalid') limit 1),
    case k
      when 'c' then (select max(m.at) from chat_messages m join chat_conversations c on c.id = m.conversation_id
                      where c.id = v_id and m.id <= c.staff_read_id)
      when 'p' then (select t.staff_read_at from phone_threads t where t.id = v_id)
    end);
end $$;

-- a person opens a conversation: called before their read mark is written
create function app.msg_opened(p_user uuid, p_convo text) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  k text := split_part(p_convo, ':', 1);
  v_id uuid := split_part(p_convo, ':', 2)::uuid;
  v_new boolean;
begin
  if exists (select 1 from users u where u.id = p_user and u.email like '%@agents.invalid') then return; end if;
  -- a staff chat is each member's own: only their alerts
  if k = 'g' then
    update notifications n set read_at = now()
      from notification_catalogue c
     where c.code = n.code and c.audience like 'staff%' and n.user_id = p_user and n.read_at is null
       and position('/messages?c=' || p_convo in coalesce(n.url, '')) > 0;
    return;
  end if;
  v_new := exists (select 1 from app.msg_items_raw(p_convo, 60) q
     where q.dir = 'in' and q.at > greatest(coalesce(app.msg_seen_at(p_convo), '-infinity'::timestamptz), app.msg_staff_epoch()));
  -- a chat left open asks every few seconds: nothing new and opened a moment ago, nothing to do
  if not v_new and exists (select 1 from msg_state s where s.user_id = p_user and s.convo = p_convo and s.read_at > now() - interval '1 minute') then return; end if;
  if v_new then delete from msg_badge where true; end if;
  update notifications n set read_at = now()
    from notification_catalogue c
   where c.code = n.code and c.audience like 'staff%' and n.read_at is null
     and position('/messages?c=' || p_convo in coalesce(n.url, '')) > 0;
  -- the phone inbox and the live chat console count the same messages: their numbers go too
  if k = 'c' then
    update chat_conversations c set staff_read_id = x.max_id
      from (select max(m.id) as max_id from chat_messages m where m.conversation_id = v_id) x
     where c.id = v_id and c.staff_read_id < x.max_id;
  else
    update phone_threads t set unread = 0, staff_read_at = now()
     where t.unread > 0 and ((k = 'p' and t.id = v_id) or (k = 'r' and t.renter_id = v_id)
        or (k = 'o' and t.owner_id = v_id and t.renter_id is null) or (k = 'l' and t.lead_id = v_id and t.renter_id is null and t.owner_id is null));
  end if;
end $$;

create function app.server_alert_seen(p_user uuid, p_path text) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  -- the browser writes a conversation key's colon as %3A; the alert holds it plain
  v_path text := split_part(replace(replace(coalesce(p_path, ''), '%3A', ':'), '%3a', ':'), '#', 1);
  v_base text := rtrim(split_part(v_path, '?', 1), '/');
  v_query text := '&' || split_part(v_path, '?', 2) || '&';
begin
  if p_user is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  -- the Alerts feed marks its own; a path outside the portals reads nothing
  if v_base ~ '^/(admin|staff)(/|$)' and v_base !~ '^/(admin|staff)/alerts(/|$)' then
    update notifications n set read_at = now()
      from notification_catalogue c
     where c.code = n.code and c.audience like 'staff%' and n.user_id = p_user and n.read_at is null
       and position(v_base in coalesce(n.url, '')) > 0
       and rtrim(split_part(split_part(app.push_path(n.url), '#', 1), '?', 1), '/') = v_base
       -- what names a record (?lead=, ?ticket=, ?c=) must be open too; a tab or a button of the same page need not be
       and not exists (select 1 from regexp_split_to_table(split_part(split_part(n.url, '#', 1), '?', 2), '&') kv
             where kv <> '' and split_part(kv, '=', 1) not in ('tab', 'do', 'f') and position('&' || kv || '&' in v_query) = 0);
  end if;
  return app.server_alert_unread(p_user);
end $$;

create function public.server_alert_seen(p_user uuid, p_path text) returns integer
language sql security definer set search_path = public, app, pg_temp as $$ select app.server_alert_seen(p_user, p_path) $$;

revoke all on function app.msg_seen_at(text), app.msg_opened(uuid, text), app.server_alert_seen(uuid, text), public.server_alert_seen(uuid, text)
  from public, anon, authenticated;
grant execute on function app.msg_seen_at(text), app.msg_opened(uuid, text), app.server_alert_seen(uuid, text), public.server_alert_seen(uuid, text)
  to service_role;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7643: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.msg_list_rows(uuid, text)', 'app.msg_summary(y.k, y.read_at)',
  'app.msg_summary(y.k, case when y.kind = ''g'' then y.read_at else app.msg_seen_at(y.k) end)');
-- a read through the connector (an AI reading for someone) is a peek: it marks nothing as opened
select pg_temp.patch_fn('public.server_msg(uuid, text, jsonb)',
  E'elsif p_call = ''thread'' then\n    insert into msg_state (user_id, convo, read_at) values (p_user, v_convo, now())\n',
  E'elsif p_call = ''thread'' then\n    if not coalesce((p ->> ''peek'')::boolean, false) then perform app.msg_opened(p_user, v_convo); end if;\n    insert into msg_state (user_id, convo, read_at) select p_user, v_convo, now() where not coalesce((p ->> ''peek'')::boolean, false)\n');
select pg_temp.patch_fn('app.api_msg_thread_pre7339(uuid, jsonb)', '''key'', v_key, ''n'', 80)', '''key'', v_key, ''n'', 80, ''peek'', true)');
select pg_temp.patch_fn('public.server_msg(uuid, text, jsonb)',
  E'elsif p_call = ''read'' then\n', E'elsif p_call = ''read'' then\n    perform app.msg_opened(p_user, v_convo);\n');

-- the backlog: what came before now counts as read for staff (renters' and owners' own numbers are not touched)
do $$ begin
  execute format('create function app.msg_staff_epoch() returns timestamptz language sql immutable set search_path = public, app, pg_temp as %L',
    format('select %L::timestamptz', now()));
end $$;
revoke all on function app.msg_staff_epoch() from public, anon, authenticated;
grant execute on function app.msg_staff_epoch() to service_role;
select pg_temp.patch_fn('app.msg_summary(text, timestamptz)', 'app.msg_epoch()', 'app.msg_staff_epoch()');
select pg_temp.patch_fn('app.msg_list_rows(uuid, text)', 'app.msg_epoch()', 'app.msg_staff_epoch()');
delete from msg_badge;
update notifications n set read_at = now()
  from notification_catalogue c
 where c.code = n.code and c.audience like 'staff%' and n.read_at is null;
