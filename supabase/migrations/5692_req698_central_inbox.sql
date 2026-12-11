-- 5692_req698_central_inbox.sql
-- REQ-698 (owner, Dec 1): "some sort of central inbox visible for all staff that are relevant ... for all social media messages
-- and customer emails and text messages and whatever else other form of contact ... filtered by who is relevant to that
-- person. So for example, for field staff, it's filtered to confirm bookings. And for salespeople, it's only the leads that
-- they have claimed. Or leads that are not closed yet. And for VAs, it's everybody."
--
--   app.inbox_scope(user)      'all' (an Admin, or a Customer service, Finance or Fleet assistant), 'sales' (Sales only),
--                              'field' (field work only), or 'none'. Sales with field work get both filters.
--   public.server_inbox(user)  the user's inbox, newest first, 200 at most, from every contact source:
--                                 renter messages (email, text, WhatsApp, portal)   all; field: confirmed or on-rent bookings
--                                 texts and calls (phone threads)                    all; sales: their leads; field: confirmed bookings
--                                 live chats                                         all; sales: their leads or chats; field: confirmed bookings
--                                 leads (contact forms, owner enquiries)             all; sales: claimed by them, or not claimed and not closed
--                                 social and other questions left for a person       all
--                              The website checks the staff session and two-step sign-in first; this checks the person again.
-- Read only. No applied migration is edited.

create function app.inbox_scope(p_user uuid) returns text
language sql stable security definer set search_path = public, app as $$
  select case when app.user_is_admin(p_user) or app.user_va_has(p_user, 'cs', 'finance', 'fleet') then 'all'
              when app.user_va_has(p_user, 'sales') then 'sales'
              when app.user_is_field(p_user) then 'field'
              else 'none' end
$$;

create function public.server_inbox(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare
  v_scope text := app.inbox_scope(p_user);
  v_field boolean := app.user_is_field(p_user);
  v_since timestamptz := now() - interval '30 days';
begin
  if v_scope = 'none' then raise exception 'Not permitted' using errcode = '42501'; end if;
  return jsonb_build_object('scope', v_scope, 'rows', coalesce((select jsonb_agg(to_jsonb(x) order by x.at desc) from (
    select * from (
      -- renter messages
      select 'message:' || m.id as key, 'message' as source, m.channel as channel,
             coalesce(nullif(split_part(btrim(coalesce(r.legal_name, '')), ' ', 1), ''), 'Renter') as who, left(coalesce(m.body, m.subject, ''), 200) as preview, m.occurred_at as at,
             '/staff/bookings/' || b.booking_number || '?tab=messages' as href, b.booking_number as ref, b.status::text as state
        from messages m
        left join bookings b on b.id = m.booking_id left join renters r on r.id = coalesce(m.renter_id, b.renter_id)
       where m.direction = 'inbound' and m.channel in ('email', 'sms', 'whatsapp', 'portal') and m.occurred_at >= v_since
         and (v_scope = 'all' or (v_field and b.status::text in ('confirmed', 'on_rent')))
      union all
      -- texts and calls
      select 'phone:' || t.id, 'phone', 'sms', coalesce(nullif(btrim(t.name), ''), 'Unknown number'), left(coalesce(t.last_preview, ''), 200), t.last_at,
             '/staff/visitors?view=chat&inbox=phone', b.booking_number, coalesce(b.status::text, t.match_kind)
        from phone_threads t left join bookings b on b.id = t.booking_id left join leads l on l.id = t.lead_id
       where t.last_direction = 'in' and t.last_at >= v_since
         and (v_scope = 'all'
              or (v_scope = 'sales' and l.id is not null and (l.assigned_to = p_user or (l.assigned_to is null and l.status not in ('closed', 'converted', 'spam'))))
              or (v_field and b.status::text in ('confirmed', 'on_rent')))
      union all
      -- live chats
      select 'chat:' || c.id, 'chat', 'chat', coalesce(nullif(btrim(c.name), ''), 'Visitor'),
             left(coalesce((select cm.body from chat_messages cm where cm.conversation_id = c.id order by cm.id desc limit 1), ''), 200), c.last_message_at,
             '/staff/visitors?view=chat', b.booking_number, c.status
        from chat_conversations c left join bookings b on b.id = c.booking_id left join leads l on l.id = c.lead_id
       where c.status <> 'closed' and c.last_message_at >= v_since
         and (v_scope = 'all'
              or (v_scope = 'sales' and (c.assigned_to = p_user or (l.id is not null and (l.assigned_to = p_user or (l.assigned_to is null and l.status not in ('closed', 'converted', 'spam'))))))
              or (v_field and b.status::text in ('confirmed', 'on_rent')))
      union all
      -- leads
      select 'lead:' || l.id, 'lead', 'form', coalesce(nullif(btrim(l.name), ''), 'Lead'), left(coalesce(l.message, ''), 200), l.created_at,
             '/staff/leads?lead=' || l.id, null, l.status
        from leads l
       where l.created_at >= v_since
         and (v_scope = 'all' and l.status not in ('closed', 'converted', 'spam')
              or (v_scope = 'sales' and (l.assigned_to = p_user or (l.assigned_to is null and l.status not in ('closed', 'converted', 'spam')))))
      union all
      -- social and other questions left for a person
      select 'auto:' || a.id, 'social', a.channel, left(a.sender, 60), left(coalesce(a.question, ''), 200), a.created_at, '/staff/messages', null, a.status
        from auto_replies a
       where a.status = 'handoff' and a.created_at >= now() - interval '14 days' and v_scope = 'all'
    ) u order by u.at desc nulls last limit 200
  ) x), '[]'::jsonb));
end $$;
revoke all on function app.inbox_scope(uuid) from public, anon, authenticated;
revoke all on function public.server_inbox(uuid) from public, anon, authenticated;
grant execute on function app.inbox_scope(uuid) to service_role;
grant execute on function public.server_inbox(uuid) to service_role;
