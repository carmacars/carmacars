-- 6141_req814_inbox_no_automated.sql
-- REQ-814: the central inbox (5693) and the Unanswered list and its urgent alert (1061, app.job_unanswered) without automated
-- texts. A sign-in code texted to the Quo line was an "unanswered" conversation: an urgent alert to Admin and customer service.
-- Everything else in server_inbox and unanswered_rows is as before.
create or replace function app.unanswered_rows(p_now timestamptz default now()) returns table (thread_id uuid, waiting_since timestamptz, kind text, preview text)
language sql stable security definer set search_path = public, app as $$
  select t.id, x.at, x.kind, x.preview
    from phone_threads t
    join lateral (select a.started_at at, case when a.kind = 'call' then 'missed_call' else 'text' end kind,
                         case when a.kind = 'call' then coalesce('Voicemail: ' || left(a.voicemail_text, 140), 'Missed call') else left(a.body, 160) end preview
                    from phone_activity a
                   where a.thread_id = t.id and a.direction = 'in' and (a.kind = 'text' or (a.missed and not a.missed_handled))
                   order by a.started_at desc limit 1) x on true
   where t.last_at > p_now - interval '14 days' and t.match_kind <> 'staff' and t.opted_out_at is null and not t.automated
     and x.at > coalesce(t.answered_mark_at, '-infinity'::timestamptz)
     and not exists (select 1 from phone_activity o where o.thread_id = t.id and o.direction = 'out' and o.started_at >= x.at)
$$;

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
       where t.last_direction = 'in' and t.last_at >= v_since and not t.automated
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

