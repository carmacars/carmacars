-- 5693_req698_inbox_own_jobs.sql
-- REQ-698 follow-up: field staff see messages, texts and chats only for the bookings of field jobs assigned to them (5692 showed
-- every confirmed or on-rent booking). Everything else in server_inbox is as in 5692. No applied migration is edited.
create or replace function public.server_inbox(p_user uuid) returns jsonb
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
         and (v_scope = 'all' or (v_field and b.status::text in ('confirmed', 'on_rent')
                                and exists (select 1 from field_jobs j where j.booking_id = b.id and j.assigned_to = p_user and j.status <> 'cancelled')))
      union all
      -- texts and calls
      select 'phone:' || t.id, 'phone', 'sms', coalesce(nullif(btrim(t.name), ''), 'Unknown number'), left(coalesce(t.last_preview, ''), 200), t.last_at,
             '/staff/visitors?view=chat&inbox=phone', b.booking_number, coalesce(b.status::text, t.match_kind)
        from phone_threads t left join bookings b on b.id = t.booking_id left join leads l on l.id = t.lead_id
       where t.last_direction = 'in' and t.last_at >= v_since
         and (v_scope = 'all'
              or (v_scope = 'sales' and l.id is not null and (l.assigned_to = p_user or (l.assigned_to is null and l.status not in ('closed', 'converted', 'spam'))))
              or (v_field and b.status::text in ('confirmed', 'on_rent')
                                and exists (select 1 from field_jobs j where j.booking_id = b.id and j.assigned_to = p_user and j.status <> 'cancelled')))
      union all
      -- live chats
      select 'chat:' || c.id, 'chat', 'chat', coalesce(nullif(btrim(c.name), ''), 'Visitor'),
             left(coalesce((select cm.body from chat_messages cm where cm.conversation_id = c.id order by cm.id desc limit 1), ''), 200), c.last_message_at,
             '/staff/visitors?view=chat', b.booking_number, c.status
        from chat_conversations c left join bookings b on b.id = c.booking_id left join leads l on l.id = c.lead_id
       where c.status <> 'closed' and c.last_message_at >= v_since
         and (v_scope = 'all'
              or (v_scope = 'sales' and (c.assigned_to = p_user or (l.id is not null and (l.assigned_to = p_user or (l.assigned_to is null and l.status not in ('closed', 'converted', 'spam'))))))
              or (v_field and b.status::text in ('confirmed', 'on_rent')
                                and exists (select 1 from field_jobs j where j.booking_id = b.id and j.assigned_to = p_user and j.status <> 'cancelled')))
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

-- the Admin's view of REQ-613: every phone number or email address that staff tried to send or the AI had removed
create function public.server_contact_blocks(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
begin
  if not app.user_is_admin(p_user) then raise exception 'Not permitted' using errcode = '42501'; end if;
  return jsonb_build_object('rows', coalesce((select jsonb_agg(to_jsonb(x) order by x.at desc) from (
    select c.at, c.action, c.kind, c.channel, c.masked, coalesce(u.full_name, u.email) as who, c.detail
      from contact_blocks c left join users u on u.id = c.sender_id order by c.at desc limit 200) x), '[]'::jsonb),
    'blocked_30d', (select count(*) from contact_blocks where action = 'blocked' and at > now() - interval '30 days'),
    'removed_30d', (select count(*) from contact_blocks where action = 'removed' and at > now() - interval '30 days'));
end $$;
revoke all on function public.server_contact_blocks(uuid) from public, anon, authenticated;
grant execute on function public.server_contact_blocks(uuid) to service_role;
