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

-- GUIDES 7220 END
