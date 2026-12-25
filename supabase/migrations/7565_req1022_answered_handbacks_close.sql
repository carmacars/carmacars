-- 7565 (REQ-1022, owner Dec 12 2026: open To dos must be the real work): 95 of 652 open To dos were agent hand-backs about a
-- conversation, many of them answered since. The hourly To do sweep (app.dh_resolved_tasks) now closes, with its reason:
--   1. an open hand-back about an inbox conversation when a person answered after the hand-back and the customer has not written since.
--      A person: a staff member's own words, by text, call, chat, email or portal. Never an agent, the assistant or an automatic message.
--   2. the same when a later agent run of that conversation, or of the same person (7563), ended done and they have not written since.
--   3. a hand-back whose own original To do is closed, unless the agent itself closed it.
-- The guide chapter admin/role-agents tells how to have a booking entered (REQ-1174).
-- It stays when only the agent answered and handed back, when a person has taken it (in progress), and when its words are about money
-- (a refund, a deposit, a payment, a waiver, a dispute): an answer moves no money. No other type of To do is touched.
create function app.convo_person_answer(p_convo text, p_after timestamptz) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  with q as materialized (select i.id, i.dir, i.channel, i.at, i.name_of from app.msg_items_raw(p_convo, 60) i where i.at > p_after)
  select exists (
    select 1 from q
      left join phone_activity a on 't' || a.id::text = q.id
      left join phone_outbox o on o.id = a.outbox_id
      left join messages m on 'm' || m.id::text = q.id
      cross join lateral (select coalesce(q.name_of, a.sent_by, o.sent_by, a.staff_user_id) as by_id) w
     where q.dir = 'out' and q.at > coalesce((select max(i.at) from q i where i.dir = 'in'), '-infinity'::timestamptz)
       and not exists (select 1 from agent_roles r where r.user_id = w.by_id)
       and case when a.id is not null
                -- typed in the phone app or on the site by staff, or a call they really had (the rule of 6662)
                then a.sms_kind is null and (a.outbox_id is null or o.kind = 'staff') and (a.kind <> 'call' or (not a.missed and coalesce(a.duration_seconds, 0) >= 30))
                else w.by_id is not null and m.template_code is null end)
$$;

create function app.agent_handbacks_answered() returns table (task_id uuid, why text)
language sql stable security definer set search_path = public, app, pg_temp as $$
  with h as materialized (
    select t.id, e.source, e.source_ref, lower(split_part(coalesce(e.source_ref, ''), '@', 1)) as convo,
           -- a later hand-back is noted on the same To do (7332): the last one counts
           greatest(coalesce(e.finished_at, t.created_at), (select max(x.finished_at) from agent_escalations x where x.task_id = t.id and x.status = 'handed_back')) as at,
           concat_ws(' ', t.title, t.detail, e.outcome) ~* '(refund|deposit|payment|payout|pay out|waive|chargeback|charge back|dispute|e-?transfer|overcharg|double.?charg|invoice|reimburs|money back|credit note)' as money
      from tasks t join agent_escalations e on e.id = t.related_id
     where t.task_type = 'agent_handback' and t.related_table = 'agent_escalations' and t.status = 'open'
  ), c as materialized (
    select h.*, app.convo_person(h.convo) as who from h where h.source = 'inbox' and not h.money and h.convo ~ '^[rolpce]:[0-9a-f-]{36}$'
  ), done as materialized (
    select d.*, app.convo_person(d.convo) as who
      from (select lower(split_part(x.source_ref, '@', 1)) as convo, max(coalesce(x.claimed_at, x.created_at)) as began, max(x.finished_at) as at
              from agent_escalations x where x.source = 'inbox' and x.status = 'done' and x.finished_at > (select min(c.at) from c) group by 1) d
  )
  select c.id, 'A person answered them after the hand-back' from c where app.convo_person_answer(c.convo, c.at)
  union all
  select c.id, 'An agent finished this conversation after the hand-back' from c
   where exists (select 1 from done d where d.began > c.at and (d.convo = c.convo or (d.who && c.who and app.same_person(d.who, c.who)))
                   and not exists (select 1 from unnest(array[c.convo, d.convo]) k cross join lateral app.msg_items_raw(k, 60) i where i.dir = 'in' and i.at > d.at))
  union all
  select h.id, 'The To do it was about is closed' from h join tasks o on o.id = case when h.source_ref ~* '^[0-9a-f-]{36}$' then h.source_ref::uuid end
   where h.source = 'todo' and o.status in ('done', 'cancelled') and not exists (select 1 from agent_roles r where r.user_id = o.completed_by)
$$;

alter function app.dh_resolved_tasks() rename to dh_resolved_tasks_pre7565;
create function app.dh_resolved_tasks() returns table (task_id uuid, why text)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select * from app.dh_resolved_tasks_pre7565() union all select * from app.agent_handbacks_answered()
$$;

revoke all on function app.convo_person_answer(text, timestamptz), app.agent_handbacks_answered(), app.dh_resolved_tasks(), app.dh_resolved_tasks_pre7565() from public, anon, authenticated;
grant execute on function app.convo_person_answer(text, timestamptz), app.agent_handbacks_answered(), app.dh_resolved_tasks(), app.dh_resolved_tasks_pre7565() to service_role;

-- GUIDES 7565 START (generated by supabase/seed/gen-guides.mjs from docs/guides/content; do not edit by hand)
select app.guide_release_section('admin', 'role-agents', 'chapter', 'partner-sign-ups-from-the-website', 'Agents are the person after the code and the assistant. Every 5 minutes they pick up customer and owner messages nobody answered, open To dos nobody took, chat escalations and jobs you send them, and once a day each does a round of its role. They answer in the same chat, text, email or portal message. One person is one conversation: every lead, email and text of the same email or phone, with our answers. They are off until you switch them on.

1. Open **Site health** > **Agent desk**. The cards are **Tell an agent**, **The agents**, **WhatsApp with the owners** and **Agent desk**.
2. In **Tell an agent** type what to do in your own words, for example the booking to enter. **Pick for me** sends it to the agent whose role the words name. Press **Speak instead of typing** to say it. You can also WhatsApp the same words from your own number to the CarmaCars WhatsApp number once WhatsApp is connected. Press **Send**.
3. Each agent shows On or Off. There is one for each kind of staff work; **Field dispatch** works for field staff: it gives field jobs to a person on shift, schedules details and closes field To dos that are done. It never records a pickup or a return. Choose its **Agent account (an Admin account with its own API key)**, add **Extra instructions for this agent** and set **Runs an hour at most**.
4. Tick **Switched on** and press **Save**. The box stays disabled until the agent has passed its academy: the quiz of its role''s path, up to 3 tries a section.
5. In **WhatsApp with the owners** fill in each owner''s **Name** and **WhatsApp number** and press **Add**. Agents send them what they need a person for and a summary at 8 pm. Answer on WhatsApp starting with the AG number, or send a new job in your own words.
6. On the **Agent desk** card press **Needs a person**, **Failed**, **Working**, **Waiting** or **Done** to filter. Each request links the bookings it names. Open **What the agent did**, then press **Cancel**, **Try again** or **Undo its changes** as needed.

> Watch out: Money, settings, staff and accepting an offer are in no agent''s role. Each agent runs on its own Admin account and key, so keep the key private.
', 'Agent desk', 'Tell an agent what to do, switch agents on, add owners for WhatsApp and read what each did.',
  'Agents are the person after the code and the assistant. Every 5 minutes they pick up customer and owner messages nobody answered, open To dos nobody took, chat escalations and jobs you send them, and once a day each does a round of its role. They answer in the same chat, text, email or portal message. One person is one conversation: every lead, email and text of the same email or phone, with our answers. They are off until you switch them on.

1. Open **Site health** > **Agent desk**. The cards are **Tell an agent**, **The agents**, **WhatsApp with the owners** and **Agent desk**.
2. In **Tell an agent** type what to do in your own words. **Pick for me** sends it to the agent whose role the words name. To enter a booking, type the renter, the car, the start, the end and the price in one line, starting with **Book**: the Sales agent enters it unpaid and answers with the booking number, or asks for what is missing. You record the payment. Press **Speak instead of typing** to say it. You can also WhatsApp the same words to the CarmaCars WhatsApp number once WhatsApp is connected, from the phone number on your Admin account. Press **Send**.
3. Each agent shows On or Off. There is one for each kind of staff work; **Field dispatch** works for field staff: it gives field jobs to a person on shift, schedules details and closes field To dos that are done. It never records a pickup or a return. Choose its **Agent account (an Admin account with its own API key)**, add **Extra instructions for this agent** and set **Runs an hour at most**.
4. Tick **Switched on** and press **Save**. The box stays disabled until the agent has passed its academy: the quiz of its role''s path, up to 3 tries a section.
5. In **WhatsApp with the owners** fill in each owner''s **Name** and **WhatsApp number** and press **Add**. Agents send them what they need a person for and a summary at 8 pm. Answer on WhatsApp starting with the AG number, or send a new job in your own words.
6. On the **Agent desk** card press **Needs a person**, **Failed**, **Working**, **Waiting** or **Done** to filter. Each request links the bookings it names. Open **What the agent did**, then press **Cancel**, **Try again** or **Undo its changes** as needed.

> Watch out: Money, settings, staff and accepting an offer are in no agent''s role. Each agent runs on its own Admin account and key, so keep the key private.
',
  '<p class="gd-p">Agents are the person after the code and the assistant. Every 5 minutes they pick up customer and owner messages nobody answered, open To dos nobody took, chat escalations and jobs you send them, and once a day each does a round of its role. They answer in the same chat, text, email or portal message. One person is one conversation: every lead, email and text of the same email or phone, with our answers. They are off until you switch them on.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Site health</b> &gt; <b class="gd-ui">Agent desk</b>. The cards are <b class="gd-ui">Tell an agent</b>, <b class="gd-ui">The agents</b>, <b class="gd-ui">WhatsApp with the owners</b> and <b class="gd-ui">Agent desk</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">In <b class="gd-ui">Tell an agent</b> type what to do in your own words. <b class="gd-ui">Pick for me</b> sends it to the agent whose role the words name. To enter a booking, type the renter, the car, the start, the end and the price in one line, starting with <b class="gd-ui">Book</b>: the Sales agent enters it unpaid and answers with the booking number, or asks for what is missing. You record the payment. Press <b class="gd-ui">Speak instead of typing</b> to say it. You can also WhatsApp the same words to the CarmaCars WhatsApp number once WhatsApp is connected, from the phone number on your Admin account. Press <b class="gd-ui">Send</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Each agent shows On or Off. There is one for each kind of staff work; <b class="gd-ui">Field dispatch</b> works for field staff: it gives field jobs to a person on shift, schedules details and closes field To dos that are done. It never records a pickup or a return. Choose its <b class="gd-ui">Agent account (an Admin account with its own API key)</b>, add <b class="gd-ui">Extra instructions for this agent</b> and set <b class="gd-ui">Runs an hour at most</b>.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Tick <b class="gd-ui">Switched on</b> and press <b class="gd-ui">Save</b>. The box stays disabled until the agent has passed its academy: the quiz of its role&#39;s path, up to 3 tries a section.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">In <b class="gd-ui">WhatsApp with the owners</b> fill in each owner&#39;s <b class="gd-ui">Name</b> and <b class="gd-ui">WhatsApp number</b> and press <b class="gd-ui">Add</b>. Agents send them what they need a person for and a summary at 8 pm. Answer on WhatsApp starting with the AG number, or send a new job in your own words.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">On the <b class="gd-ui">Agent desk</b> card press <b class="gd-ui">Needs a person</b>, <b class="gd-ui">Failed</b>, <b class="gd-ui">Working</b>, <b class="gd-ui">Waiting</b> or <b class="gd-ui">Done</b> to filter. Each request links the bookings it names. Open <b class="gd-ui">What the agent did</b>, then press <b class="gd-ui">Cancel</b>, <b class="gd-ui">Try again</b> or <b class="gd-ui">Undo its changes</b> as needed.</div></li></ol></div><aside class="gd-box gd-box--warn"><span class="gd-lbl">Watch out</span><div>Money, settings, staff and accepting an offer are in no agent&#39;s role. Each agent runs on its own Admin account and key, so keep the key private.</div></aside>');
-- GUIDES 7565 END
