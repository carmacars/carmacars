-- 5540 (REQ-724): the newest lead, website visitor, customer chat message and in-app notification for one person, so an
-- open Admin or staff tab plays a short sound when one of them is new (web/src/features/sounds). Owner, Dec 4: "there
-- should be some sort of noise that happens on the website when you are getting a new lead or a new visitor or a new
-- live chat message, or a new notification pops up in your account."
-- Each mark is an opaque text that changes when a newer row arrives; the browser compares it with the last one it saw.
-- Never the person's own action: a lead they added or generated, their own visit, a notification their own action
-- caused (app_events.actor_user_id). Never test records: test leads are closed on insert (0440), test and staff visits
-- carry exclude_reason. Scope (the route decides from the person's roles):
--   admin   every lead, visitor and customer chat message, and the person's own notifications
--   office  leads not assigned to someone else, every visitor, chat messages from customers in chats not assigned to
--           someone else (or in a chat whose lead is theirs, REQ-614), and their own notifications
--   self    their own notifications only (field staff)
-- Every read is bounded in time and uses an existing index, so the read is small enough to run every 15 seconds per open tab.

create or replace function app.server_sound_marks(p_user uuid, p_scope text) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare
  v_staff boolean := p_scope in ('admin', 'office');
  v_admin boolean := p_scope = 'admin';
  v_lead text; v_visitor text; v_chat text; v_alert jsonb;
begin
  if p_user is null then return '{}'::jsonb; end if;
  if v_staff then
    select l.id::text into v_lead from leads l
     where l.status in ('new', 'contacted', 'qualified') and l.created_at > now() - interval '1 day'
       and l.sourced_by is distinct from p_user and l.generated_by is distinct from p_user
       and (v_admin or l.assigned_to is null or l.assigned_to = p_user)
     order by l.created_at desc, l.id desc limit 1;
    -- a visit just started: last_seen_at is at or after started_at, so the seen index bounds the read
    select s.id::text into v_visitor from visitor_sessions s
     where s.last_seen_at > now() - interval '15 minutes' and s.started_at > now() - interval '15 minutes'
       and s.exclude_reason is null and s.user_id is distinct from p_user
     order by s.started_at desc, s.id desc limit 1;
    select m.id::text into v_chat from chat_messages m join chat_conversations c on c.id = m.conversation_id
      left join leads l on l.id = c.lead_id
     where m.sender = 'visitor' and m.at > now() - interval '1 day'
       and (v_admin or c.assigned_to is null or c.assigned_to = p_user or l.assigned_to = p_user)
     order by m.id desc limit 1;
  end if;
  select jsonb_build_object('id', n.id, 'kind',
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
