-- 7220 (REQ-1173, REQ-1174; Abbas Dec 15).
-- REQ-1173: "Automated replies on text, live chat, email and social": one Admin page (Site health, Reply channels) shows, for each
-- channel, whether it is on and connected, the last message in, the last automatic reply, who answered this week (code, the assistant
-- or a person) and what nobody answered in 10 minutes (6780 app.lead_unanswered). A daily live check runs the answer path (FAQ code,
-- then the assistant) and records it in reply_probes; a channel that is on and connected but fails raises the alert reply_channel_dead.
-- REQ-1174: app.agent_tell: one box, one line, the agent of the role the words name (app.agent_role_for) unless a role is chosen.
-- SCHEMA_MARKER 7220. No applied migration is edited.
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- ================================================================ 1. the daily live check log
create table reply_probes (
  id          uuid primary key default gen_random_uuid(),
  channel     text not null check (channel in ('sms', 'email', 'chat', 'whatsapp', 'messenger', 'instagram')),
  ok          boolean not null,
  answered_by text check (answered_by in ('code', 'assistant')),
  ms          integer check (ms >= 0),
  note        text check (length(note) <= 300),
  created_at  timestamptz not null default now()
);
comment on table reply_probes is '7220 (REQ-1173): one row a channel a day: did the answer path (FAQ code, then the assistant) answer a test question, and how fast.';
create index on reply_probes (channel, created_at desc);
alter table reply_probes enable row level security;
create policy admin_all on reply_probes for all to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on reply_probes from public, anon;
create trigger audit_reply_probes after insert or update or delete on reply_probes for each row execute function app.audit_row();

insert into staff_alert_rules (rule, label, grp, who, tier, topic, wired, fixed, hint, sort)
values ('reply_channel_dead', 'An automatic reply channel stopped answering', 'Leads', '{admin}', 'urgent', 'leads', true, false,
        '7220 (REQ-1173): the daily live check got no answer on a channel that is on and connected.', 12)
on conflict (rule) do nothing;

-- ================================================================ 2. the matrix
create function app.reply_channel_matrix(p_now timestamptz default now()) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  s program_settings := app.settings();
  v_meta boolean := exists (select 1 from meta_publishing m where m.token_ref is not null);
begin
  return (
    select coalesce(jsonb_agg(row order by ord), '[]'::jsonb) from (
      select c.ord, jsonb_build_object(
        'channel', c.ch, 'label', c.label,
        'on', case c.ch when 'sms' then s.auto_reply_sms when 'email' then s.auto_reply_email when 'chat' then s.auto_reply_chat
                        when 'whatsapp' then s.auto_reply_whatsapp when 'messenger' then s.auto_reply_messenger else s.auto_reply_instagram end,
        'connected', case c.ch when 'whatsapp' then s.auto_reply_whatsapp_phone_id is not null when 'messenger' then v_meta when 'instagram' then v_meta else true end,
        'missing', case when c.ch = 'whatsapp' and s.auto_reply_whatsapp_phone_id is null then 'WhatsApp number id (Admin, Settings, Program) and the WHATSAPP_TOKEN secret'
                        when c.ch in ('messenger', 'instagram') and not v_meta then 'The Meta Page token (Admin, Marketing, Social connection)' end,
        'last_in', case c.ch
          when 'sms' then (select max(a.started_at) from phone_activity a where a.kind = 'text' and a.direction = 'in')
          when 'email' then (select max(e.received_at) from inbound_emails e where not e.automated and app.email_lead_inbox_kind(split_part(lower(coalesce(e.to_address, '')), '@', 1)) is not null)
          when 'chat' then (select max(m.at) from chat_messages m where m.sender = 'visitor')
          else (select max(q.created_at) from auto_replies q where q.channel = c.ch) end,
        'last_reply', case c.ch
          when 'sms' then (select max(x) from (select max(q.created_at) x from auto_replies q where q.channel = 'sms' and q.status in ('sent', 'queued')
                                                union all select max(k.created_at) from contact_confirmations k where k.channel = 'text') u)
          when 'email' then (select max(x) from (select max(q.created_at) x from auto_replies q where q.channel = 'email' and q.status in ('sent', 'queued')
                                                  union all select max(k.created_at) from contact_confirmations k where k.channel = 'email') u)
          when 'chat' then (select max(m.at) from chat_messages m where m.sender = 'ai')
          else (select max(q.created_at) from auto_replies q where q.channel = c.ch and q.status in ('sent', 'queued')) end,
        'code_7d', (select count(*) from auto_replies q where q.channel = c.ch and q.status in ('sent', 'queued') and q.model = 'rules' and q.created_at > p_now - interval '7 days'),
        'assistant_7d', (select count(*) from auto_replies q where q.channel = c.ch and q.status in ('sent', 'queued') and coalesce(q.model, '') <> 'rules' and q.created_at > p_now - interval '7 days'),
        'person_7d', (select count(*) from auto_replies q where q.channel = c.ch and q.status = 'handoff' and q.created_at > p_now - interval '7 days'),
        'unanswered', (select count(*) from app.lead_unanswered(p_now) u where u.channel = case c.ch when 'sms' then 'text' else c.ch end),
        'probe', (select jsonb_build_object('ok', p.ok, 'by', p.answered_by, 'ms', p.ms, 'note', p.note, 'at', p.created_at)
                    from reply_probes p where p.channel = c.ch order by p.created_at desc limit 1)
      ) as row
      from (values (1, 'sms', 'Text'), (2, 'email', 'Email'), (3, 'chat', 'Live chat'), (4, 'whatsapp', 'WhatsApp'), (5, 'messenger', 'Messenger'), (6, 'instagram', 'Instagram')) c (ord, ch, label)
    ) q);
end $$;
create function public.server_reply_channel_matrix() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$ select app.reply_channel_matrix(now()) $$;
revoke all on function app.reply_channel_matrix(timestamptz), public.server_reply_channel_matrix() from public, anon, authenticated;
grant execute on function app.reply_channel_matrix(timestamptz), public.server_reply_channel_matrix() to service_role;

-- ================================================================ 3. the daily live check
-- p: {results: [{channel, ok, by, ms, note}]}. A channel that is on and connected but did not answer raises the alert (once a day each).
create function app.reply_probe_record(p jsonb) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r jsonb; v_id uuid; n integer := 0; m jsonb := app.reply_channel_matrix();
begin
  for r in select * from jsonb_array_elements(coalesce(p -> 'results', '[]'::jsonb)) loop
    insert into reply_probes (channel, ok, answered_by, ms, note)
    values (r ->> 'channel', coalesce((r ->> 'ok')::boolean, false), nullif(r ->> 'by', ''), nullif(r ->> 'ms', '')::integer, left(r ->> 'note', 300)) returning id into v_id;
    n := n + 1;
    if not coalesce((r ->> 'ok')::boolean, false) and exists (select 1 from jsonb_array_elements(m) x where x ->> 'channel' = r ->> 'channel' and (x ->> 'on')::boolean and (x ->> 'connected')::boolean) then
      perform app.staff_alert('reply_channel_dead', 'reply_probe', v_id, r ->> 'channel' || ':' || app.today()::text,
        'The ' || (r ->> 'channel') || ' auto reply did not answer the daily test',
        left(coalesce(r ->> 'note', 'No answer'), 200), jsonb_build_object('path_admin', '/admin/reply-channels', 'path_staff', '/staff/messages'));
    end if;
  end loop;
  return n;
end $$;
create function public.server_reply_probe_record(p jsonb) returns integer
language sql security definer set search_path = public, app, pg_temp as $$ select app.reply_probe_record(p) $$;

-- due once a day, from 7 am Toronto
create function app.reply_probe_due() returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select extract(hour from now() at time zone 'America/Toronto') >= 7
     and not exists (select 1 from reply_probes where created_at > now() - interval '20 hours')
$$;
revoke all on function app.reply_probe_record(jsonb), public.server_reply_probe_record(jsonb), app.reply_probe_due() from public, anon, authenticated;
grant execute on function app.reply_probe_record(jsonb), public.server_reply_probe_record(jsonb), app.reply_probe_due() to service_role;

alter function app.server_jobs_due() rename to server_jobs_due_pre7220;
create function app.server_jobs_due() returns jsonb
language plpgsql volatile security definer set search_path = public, app, pg_temp as $$
declare v jsonb := app.server_jobs_due_pre7220();
begin
  return v || jsonb_build_object('reply_probe', app.reply_probe_due());
end $$;
select pg_temp.copy_grants('app.server_jobs_due()'::regprocedure, 'app.server_jobs_due_pre7220()'::regprocedure);

-- ================================================================ 4. tell an agent (REQ-1174)
create function app.agent_tell(p_user uuid, p_text text, p_role text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_text text := btrim(coalesce(p_text, '')); v_role text := coalesce(nullif(btrim(p_role), ''), app.agent_role_for(v_text));
begin
  if length(v_text) < 3 then raise exception 'Say what the agent should do' using errcode = '22023'; end if;
  return app.agent_ask(p_user, v_role, left(regexp_replace(v_text, '\s+', ' ', 'g'), 200), case when length(v_text) > 200 then left(v_text, 4000) end)
    || jsonb_build_object('role', v_role);
end $$;
create function public.server_agent_tell(p_user uuid, p_text text, p_role text default null) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.agent_tell(p_user, p_text, p_role) $$;
revoke all on function app.agent_tell(uuid, text, text), public.server_agent_tell(uuid, text, text) from public, anon, authenticated;
grant execute on function app.agent_tell(uuid, text, text), public.server_agent_tell(uuid, text, text) to service_role;

-- GUIDES 7220 START (generated by supabase/seed/gen-guides.mjs from docs/guides/content; do not edit by hand)
select app.guide_release_section('admin', 'role-agents', 'chapter', 'partner-sign-ups-from-the-website', 'Agents answer chat escalations and auto-reply hand-offs for the role their words name, and take jobs staff send them. They are off until you switch them on.

5. Open **Settings** > **Agents**. The cards are **Ask an agent**, **The agents** and **Every request**.
6. Each agent shows On or Off. Choose its **Agent account (an Admin account with its own API key)**, add **Extra instructions for this agent** and set **Runs an hour at most**.
7. Tick **Switched on** and press **Save**. The box stays disabled until the agent has passed its academy: the quiz of its role''s path, up to 3 tries a section.
8. Under **Every request** open **What the agent did**. Press **Cancel**, **Try again** or **Undo its changes** as needed. A request that Needs a person waits for you.

> Watch out: Money, settings, staff and accepting an offer are in no agent''s role. Each agent runs on its own Admin account and key, so keep the key private.
', 'Agent desk', 'Tell an agent what to do, switch agents on, and read what each did.',
  'Agents answer chat escalations and auto-reply hand-offs for the role their words name, and take jobs you send them. They are off until you switch them on.

1. Open **Site health** > **Agent desk**. The cards are **Tell an agent**, **The agents** and **Agent desk**.
2. In **Tell an agent** type what to do in your own words, for example the booking to enter. **Pick for me** sends it to the agent whose role the words name. Press **Speak instead of typing** to say it. You can also WhatsApp the same words from your own number to the CarmaCars WhatsApp number once WhatsApp is connected. Press **Send**.
3. Each agent shows On or Off. Choose its **Agent account (an Admin account with its own API key)**, add **Extra instructions for this agent** and set **Runs an hour at most**.
4. Tick **Switched on** and press **Save**. The box stays disabled until the agent has passed its academy: the quiz of its role''s path, up to 3 tries a section.
5. On the **Agent desk** card press **Needs a person**, **Failed**, **Working**, **Waiting** or **Done** to filter. Each request links the bookings it names. Open **What the agent did**, then press **Cancel**, **Try again** or **Undo its changes** as needed.

> Watch out: Money, settings, staff and accepting an offer are in no agent''s role. Each agent runs on its own Admin account and key, so keep the key private.
',
  '<p class="gd-p">Agents answer chat escalations and auto-reply hand-offs for the role their words name, and take jobs you send them. They are off until you switch them on.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Site health</b> &gt; <b class="gd-ui">Agent desk</b>. The cards are <b class="gd-ui">Tell an agent</b>, <b class="gd-ui">The agents</b> and <b class="gd-ui">Agent desk</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">In <b class="gd-ui">Tell an agent</b> type what to do in your own words, for example the booking to enter. <b class="gd-ui">Pick for me</b> sends it to the agent whose role the words name. Press <b class="gd-ui">Speak instead of typing</b> to say it. You can also WhatsApp the same words from your own number to the CarmaCars WhatsApp number once WhatsApp is connected. Press <b class="gd-ui">Send</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Each agent shows On or Off. Choose its <b class="gd-ui">Agent account (an Admin account with its own API key)</b>, add <b class="gd-ui">Extra instructions for this agent</b> and set <b class="gd-ui">Runs an hour at most</b>.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Tick <b class="gd-ui">Switched on</b> and press <b class="gd-ui">Save</b>. The box stays disabled until the agent has passed its academy: the quiz of its role&#39;s path, up to 3 tries a section.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">On the <b class="gd-ui">Agent desk</b> card press <b class="gd-ui">Needs a person</b>, <b class="gd-ui">Failed</b>, <b class="gd-ui">Working</b>, <b class="gd-ui">Waiting</b> or <b class="gd-ui">Done</b> to filter. Each request links the bookings it names. Open <b class="gd-ui">What the agent did</b>, then press <b class="gd-ui">Cancel</b>, <b class="gd-ui">Try again</b> or <b class="gd-ui">Undo its changes</b> as needed.</div></li></ol></div><aside class="gd-box gd-box--warn"><span class="gd-lbl">Watch out</span><div>Money, settings, staff and accepting an offer are in no agent&#39;s role. Each agent runs on its own Admin account and key, so keep the key private.</div></aside>');
select app.guide_release_section('va', 'ask-an-agent', 'chapter', 'partner-sign-ups-from-the-website', 'An agent is a Claude account that works one function for you: it reads, prepares and answers, and hands anything it may not do back to a person.

4. Open **To do** > **Ask an agent**.
5. Choose **Which agent**. Type **What should it do** and the details (booking number, name, what you already tried).
6. Press **Send to the agent**. It shows under **Your requests** as Waiting, Working, Done, Needs a person, Failed or Cancelled.
7. When it answers you get the notice "An agent answered: ...".

> Watch out: An agent never moves money, changes settings or staff, or accepts an offer. If it needs one of those it hands the job back to a person.
', 'Ask an agent', 'Send a job to an agent and read its answer.',
  'An agent is a Claude account that works one function for you: it reads, prepares and answers, and hands anything it may not do back to a person.

4. Open **To do** > **Ask an agent**.
5. Type **What should the agent do** with the details (booking number, name, what you already tried). Leave **Agent** on **Pick for me**, or choose one.
6. Press **Send**. It shows under **Your requests** as Waiting, Working, Done, Needs a person, Failed or Cancelled.
7. When it answers you get the notice "An agent answered: ...".

> Watch out: An agent never moves money, changes settings or staff, or accepts an offer. If it needs one of those it hands the job back to a person.
',
  '<p class="gd-p">An agent is a Claude account that works one function for you: it reads, prepares and answers, and hands anything it may not do back to a person.</p><div class="gd-stepblock"><ol class="gd-ol" start="4"><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Open <b class="gd-ui">To do</b> &gt; <b class="gd-ui">Ask an agent</b>.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Type <b class="gd-ui">What should the agent do</b> with the details (booking number, name, what you already tried). Leave <b class="gd-ui">Agent</b> on <b class="gd-ui">Pick for me</b>, or choose one.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">Press <b class="gd-ui">Send</b>. It shows under <b class="gd-ui">Your requests</b> as Waiting, Working, Done, Needs a person, Failed or Cancelled.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">When it answers you get the notice &quot;An agent answered: ...&quot;.</div></li></ol></div><aside class="gd-box gd-box--warn"><span class="gd-lbl">Watch out</span><div>An agent never moves money, changes settings or staff, or accepts an offer. If it needs one of those it hands the job back to a person.</div></aside>');
-- GUIDES 7220 END
