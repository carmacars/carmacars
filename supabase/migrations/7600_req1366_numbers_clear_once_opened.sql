-- 7600 (REQ-1366, Abbas Dec 24: "If it's opened then it shouldn't be numbered there anymore. And if anyone opens a
-- message, it shouldn't show as a number to ANYONE anymore.")
-- 1. A customer conversation (renter, owner, lead, number, live chat) that any staff member has opened counts for no
--    one, until the customer writes again. Staff chats stay per person: a message to a person counts for that person.
--    Waiting (no reply yet) is not an unread number and is unchanged.
-- 2. Opening a conversation reads every staff member's alerts that point at it.
-- 3. Opening the page an alert points at reads that alert (app.server_alert_seen).
-- 4. The backlog behind "99+" counts as read from now. No message or alert is deleted.
set local check_function_bodies = off;

-- when any staff member last had the conversation open (the live chat console and the phone inbox keep their own marks)
create function app.msg_seen_at(p_convo text) returns timestamptz
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  k text := split_part(p_convo, ':', 1);
  v_id uuid := split_part(p_convo, ':', 2)::uuid;
begin
  return greatest(
    (select max(s.read_at) from msg_state s join users u on u.id = s.user_id
      where s.convo = p_convo and app.msg_staff(s.user_id) and coalesce(u.email, '') not like '%@agents.invalid'),
    case k
      when 'c' then (select max(m.at) from chat_messages m join chat_conversations c on c.id = m.conversation_id
                      where c.id = v_id and m.id <= c.staff_read_id)
      when 'p' then (select t.staff_read_at from phone_threads t where t.id = v_id)
    end);
end $$;

-- a person opens a customer conversation: called before their read mark is written
create function app.msg_opened(p_user uuid, p_convo text) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_convo !~ '^[rolpc]:' or exists (select 1 from users u where u.id = p_user and u.email like '%@agents.invalid') then return; end if;
  -- something here was still counting: everyone's kept badge is counted again
  if exists (select 1 from app.msg_items_raw(p_convo, 60) q
              where q.dir = 'in' and q.at > greatest(coalesce(app.msg_seen_at(p_convo), '-infinity'::timestamptz), app.msg_epoch())) then
    delete from msg_badge;
  end if;
  update notifications n set read_at = now()
    from notification_catalogue c
   where c.code = n.code and c.audience like 'staff%' and n.read_at is null
     and position('/messages?c=' || p_convo in coalesce(n.url, '')) > 0;
end $$;

create function app.server_alert_seen(p_user uuid, p_path text) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_base text := rtrim(split_part(split_part(coalesce(p_path, ''), '#', 1), '?', 1), '/');
  v_convo text := substring(coalesce(p_path, '') from '[?&]c=([^&#]+)');
begin
  if p_user is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  -- the Alerts feed marks its own; a path outside the portals reads nothing
  if v_base ~ '^/(admin|staff)(/|$)' and v_base !~ '^/(admin|staff)/alerts(/|$)' then
    update notifications n set read_at = now()
      from notification_catalogue c
     where c.code = n.code and c.audience like 'staff%' and n.user_id = p_user and n.read_at is null
       and rtrim(split_part(split_part(app.push_path(n.url), '#', 1), '?', 1), '/') = v_base
       -- a conversation's alert is read by opening that conversation, not the Messages list
       and coalesce(substring(app.push_path(n.url) from '[?&]c=([^&#]+)'), v_convo, '') = coalesce(v_convo, '');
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
  if position(p_old in d) = 0 then raise exception '7600: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.msg_list_rows(uuid, text)', 'app.msg_summary(y.k, y.read_at)',
  'app.msg_summary(y.k, case when y.kind = ''g'' then y.read_at else app.msg_seen_at(y.k) end)');
select pg_temp.patch_fn('public.server_msg(uuid, text, jsonb)',
  E'elsif p_call = ''thread'' then\n', E'elsif p_call = ''thread'' then\n    perform app.msg_opened(p_user, v_convo);\n');
select pg_temp.patch_fn('public.server_msg(uuid, text, jsonb)',
  E'elsif p_call = ''read'' then\n', E'elsif p_call = ''read'' then\n    perform app.msg_opened(p_user, v_convo);\n');

-- the backlog: what came before now counts as read
do $$ begin
  execute format('create or replace function app.msg_epoch() returns timestamptz language sql immutable set search_path = public, app, pg_temp as %L',
    format('select %L::timestamptz', now()));
end $$;
delete from msg_badge;
update notifications n set read_at = now()
  from notification_catalogue c
 where c.code = n.code and c.audience like 'staff%' and n.read_at is null;
