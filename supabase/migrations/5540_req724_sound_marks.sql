-- 5540 (REQ-724): the newest lead, website visitor, customer chat message and in-app notification for one person, so an
-- open Admin or staff tab plays a short sound when one of them is new (web/src/features/sounds). Owner, Dec 4: "there
-- should be some sort of noise that happens on the website when you are getting a new lead or a new visitor or a new
-- live chat message, or a new notification pops up in your account."
-- Each mark is a number that only grows with newer rows (milliseconds of the row's time, or the chat message id); the
-- browser plays a sound only for a mark above the highest it has seen, so a mark that falls back (a notification read,
-- a lead closed or assigned away) never plays.
-- Never the person's own action: a lead they added or generated, their own visit, a notification their own action
-- caused (app_events.actor_user_id). Never test records: test leads are closed on insert (0440), test and staff visits
-- carry exclude_reason. Scope (the route decides from the person's roles):
--   admin   every lead, visitor and customer chat message, and the person's own notifications
--   office  leads not assigned to someone else, every visitor, chat messages from customers in chats not assigned to
--           someone else (or in a chat whose lead is theirs, REQ-614), and their own notifications
--   self    their own notifications only (field staff)
-- Every read is bounded in time and walks an existing index (leads_status_idx, visitor_sessions_started_idx,
-- chat_conversations_open_idx then chat_messages_conv_idx, notifications_user_idx), so it can run every 15 seconds per
-- open tab. A visit counts after its first heartbeat (last_seen_at past started_at), so one-hit bots stay quiet.

create or replace function app.server_sound_marks(p_user uuid, p_scope text) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare
  v_staff boolean := p_scope in ('admin', 'office');
  v_admin boolean := p_scope = 'admin';
  v_lead bigint; v_visitor bigint; v_chat bigint; v_alert jsonb;
begin
  if p_user is null then return '{}'::jsonb; end if;
  if v_staff then
    select (extract(epoch from l.created_at) * 1000)::bigint into v_lead from leads l
     where l.status in ('new', 'contacted', 'qualified') and l.created_at > now() - interval '1 day'
       and l.sourced_by is distinct from p_user and l.generated_by is distinct from p_user
       and (v_admin or l.assigned_to is null or l.assigned_to = p_user)
     order by l.created_at desc limit 1;
    select (extract(epoch from s.started_at) * 1000)::bigint into v_visitor from visitor_sessions s
     where s.started_at > now() - interval '15 minutes' and s.last_seen_at > s.started_at
       and s.exclude_reason is null and s.user_id is distinct from p_user
     order by s.started_at desc limit 1;
    -- the open chats with a message in the last day, then each one's newest customer message
    select max(m.id) into v_chat
      from chat_conversations c left join leads l on l.id = c.lead_id
      cross join lateral (select x.id from chat_messages x where x.conversation_id = c.id and x.sender = 'visitor'
                           order by x.id desc limit 1) m
     where c.status <> 'closed' and c.last_message_at > now() - interval '1 day'
       and (v_admin or c.assigned_to is null or c.assigned_to = p_user or l.assigned_to = p_user);
  end if;
  select jsonb_build_object('at', (extract(epoch from n.created_at) * 1000)::bigint, 'kind',
           case when n.code like '%chat%' then 'chat' when n.code like '%visitor%' then 'visitor'
                when n.code like '%lead%' then 'lead' else 'alert' end)
    into v_alert
    from notifications n left join app_events e on e.id = n.event_id
   where n.user_id = p_user and n.read_at is null and n.created_at > now() - interval '1 day'
     and e.actor_user_id is distinct from p_user
   order by n.created_at desc limit 1;
  return jsonb_build_object('lead', v_lead, 'visitor', v_visitor, 'chat', v_chat, 'alert', v_alert);
end $$;

create or replace function public.server_sound_marks(p_user uuid, p_scope text) returns jsonb
language sql stable security definer set search_path = public, app as $$ select app.server_sound_marks(p_user, p_scope) $$;

revoke all on function app.server_sound_marks(uuid, text), public.server_sound_marks(uuid, text) from public, anon, authenticated;
grant execute on function app.server_sound_marks(uuid, text), public.server_sound_marks(uuid, text) to service_role;
