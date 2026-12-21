-- 7339 (REQ-1229, Abbas Dec 21: "Make sure the agents have access to text, WhatsApp, social media, as well as email"): a
-- WhatsApp, Instagram or Messenger message the auto reply could not answer opened a staff To do (auto_reply_handoff, 2110)
-- that nobody could answer from the site: there was no way to send on those channels except the auto reply itself. Now:
--   1. social_outbox: an answer on WhatsApp, Instagram or Messenger, queued for the phone job of the Worker, which sends it
--      through Meta (web/src/server/social-outbox.ts) and records sent or failed.
--   2. reply_message and message_thread take convo s:<To do id> for such a To do: the thread is what that sender wrote on
--      that channel (auto_replies); the answer must fall in Meta's 24 hours window after their last message, holds no phone
--      number or email address (REQ-613), is queued, and the To do closes with the agent's note.
--   3. The phone job is due while an answer waits (server_jobs_due 'phone').
-- No applied migration is edited: app.api_msg_reply (7333), app.api_msg_thread (7293) and app.server_jobs_due are wrapped.
-- SCHEMA_MARKER 7339.
create table social_outbox (
  id          uuid primary key default gen_random_uuid(),
  channel     text not null check (channel in ('whatsapp', 'messenger', 'instagram')),
  to_sender   text not null check (length(to_sender) between 1 and 200),
  body        text not null check (length(body) between 1 and 1600),
  status      text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed')),
  last_error  text check (length(last_error) <= 300),
  attempts    integer not null default 0,
  task_id     uuid,
  sent_by     uuid references users (id),
  locked_at   timestamptz,
  sent_at     timestamptz,
  created_at  timestamptz not null default now()
);
comment on table social_outbox is '7339 (REQ-1229): answers on WhatsApp, Instagram and Messenger waiting for the Worker to send them through Meta.';
create index social_outbox_due on social_outbox (status, created_at);
alter table social_outbox enable row level security;
revoke all on social_outbox from public, anon, authenticated;
grant select, insert, update, delete on social_outbox to service_role;
create policy admin_all on social_outbox for all to authenticated using (app.is_admin()) with check (app.is_admin());
create trigger audit_social_outbox after insert or update or delete on social_outbox for each row execute function app.audit_row();
-- REQ-613 (5690): no phone number or email address goes to a customer: a person's answer is refused, anything else scrubbed
create function app.tg_contact_social_outbox() returns trigger language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.sent_by is not null then perform app.contact_refuse(new.body);
  elsif coalesce(array_length(app.contact_leaks(new.body), 1), 0) > 0 then
    perform app.contact_log_removed(new.channel, new.body, null); new.body := app.contact_scrub(new.body);
  end if;
  return new;
end $$;
revoke all on function app.tg_contact_social_outbox() from public, anon, authenticated;
grant execute on function app.tg_contact_social_outbox() to service_role;
create trigger social_outbox_a1_contact before insert on social_outbox for each row execute function app.tg_contact_social_outbox();

-- the auto reply row behind a social To do (s:<To do id>)
create function app.social_convo(p_key text) returns auto_replies
language sql stable security definer set search_path = public, app, pg_temp as $$
  select ar.* from auto_replies ar
   where p_key ~* '^s:[0-9a-f-]{36}$' and ar.task_id = split_part(p_key, ':', 2)::uuid and ar.channel in ('whatsapp', 'messenger', 'instagram')
   order by ar.created_at desc limit 1
$$;

alter function app.api_msg_thread(uuid, jsonb) rename to api_msg_thread_pre7339;
create function app.api_msg_thread(p_by uuid, a jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_key text := lower(btrim(coalesce(a ->> 'convo', '')));
  r auto_replies;
begin
  if v_key !~ '^s:' then return app.api_msg_thread_pre7339(p_by, a); end if;
  if not app.user_is_admin(p_by) then raise exception 'This conversation is not yours to open' using errcode = '42501'; end if;
  r := app.social_convo(v_key);
  if r.id is null then raise exception 'No WhatsApp, Instagram or Messenger message behind this To do' using errcode = 'P0002'; end if;
  return jsonb_build_object('convo', v_key, 'channel', r.channel, 'reply_by', r.channel,
    'reply_window_ends', (select max(x.created_at) from auto_replies x where x.channel = r.channel and x.sender = r.sender) + interval '24 hours',
    'items', (select coalesce(jsonb_agg(i order by i ->> 'at'), '[]'::jsonb) from (
       select jsonb_build_object('dir', 'in', 'channel', x.channel, 'at', x.created_at, 'body', left(x.question, 2000)) i
         from auto_replies x where x.channel = r.channel and x.sender = r.sender and x.question is not null and x.created_at > now() - interval '30 days'
       union all
       select jsonb_build_object('dir', 'out', 'channel', x.channel, 'at', x.created_at, 'by', 'auto reply', 'body', left(x.answer, 2000))
         from auto_replies x where x.channel = r.channel and x.sender = r.sender and x.status = 'sent' and x.answer is not null and x.created_at > now() - interval '30 days'
       union all
       select jsonb_build_object('dir', 'out', 'channel', o.channel, 'at', o.created_at, 'by', 'staff', 'body', o.body, 'status', o.status)
         from social_outbox o where o.channel = r.channel and o.to_sender = r.sender and o.created_at > now() - interval '30 days') q));
end $$;

alter function app.api_msg_reply(uuid, jsonb) rename to api_msg_reply_pre7339;
create function app.api_msg_reply(p_by uuid, a jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_key text := lower(btrim(coalesce(a ->> 'convo', '')));
  v_body text := btrim(coalesce(a ->> 'body', ''));
  r auto_replies;
  v_last timestamptz;
  o social_outbox;
begin
  if v_key !~ '^s:' then return app.api_msg_reply_pre7339(p_by, a); end if;
  if not app.user_is_admin(p_by) then raise exception 'This conversation is not yours to open' using errcode = '42501'; end if;
  r := app.social_convo(v_key);
  if r.id is null then raise exception 'No WhatsApp, Instagram or Messenger message behind this To do' using errcode = 'P0002'; end if;
  if v_body = '' then raise exception 'Write the reply first' using errcode = '22023'; end if;
  if length(v_body) > 1600 then raise exception 'Keep a reply under 1,600 characters' using errcode = '22023'; end if;
  if app.staff_message_problem(v_body) is not null then raise exception '%', app.staff_message_problem(v_body) using errcode = '23514'; end if;
  perform app.contact_refuse(v_body);   -- REQ-613, also in the preview
  select max(created_at) into v_last from auto_replies where channel = r.channel and sender = r.sender;
  if v_last < now() - interval '24 hours' then
    raise exception 'They last wrote over 24 hours ago: Meta allows no free answer on % now. Hand back.', r.channel using errcode = '23514';
  end if;
  insert into social_outbox (channel, to_sender, body, task_id, sent_by) values (r.channel, r.sender, v_body, r.task_id, p_by) returning * into o;
  update tasks set status = 'done', completed_at = now(), completed_by = p_by, completion_note = 'Answered on ' || initcap(r.channel) || ' (social_outbox ' || o.id || ')'
   where id = r.task_id and status in ('open', 'in_progress', 'waiting');
  return jsonb_build_object('convo', v_key, 'by', r.channel, 'body', v_body, 'queued', o.id);
end $$;
revoke all on function app.social_convo(text), app.api_msg_thread(uuid, jsonb), app.api_msg_thread_pre7339(uuid, jsonb),
  app.api_msg_reply(uuid, jsonb), app.api_msg_reply_pre7339(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.social_convo(text), app.api_msg_thread(uuid, jsonb), app.api_msg_thread_pre7339(uuid, jsonb),
  app.api_msg_reply(uuid, jsonb), app.api_msg_reply_pre7339(uuid, jsonb) to service_role;

-- the Worker: claim what is due (a sending row older than 10 minutes is tried again, 3 tries), then record each result
create function public.server_social_outbox_claim(p_limit integer default 10) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb;
begin
  with c as (
    select id from social_outbox
     where (status = 'queued' or (status = 'sending' and locked_at < now() - interval '10 minutes')) and attempts < 3
     order by created_at limit greatest(1, least(coalesce(p_limit, 10), 50)) for update skip locked)
  update social_outbox o set status = 'sending', locked_at = now(), attempts = o.attempts + 1 from c where o.id = c.id;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'channel', channel, 'to', to_sender, 'body', body)), '[]'::jsonb) into v
    from social_outbox where status = 'sending' and locked_at > now() - interval '1 minute';
  return v;
end $$;
create function public.server_social_outbox_done(p_id uuid, p_ok boolean, p_error text default null) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare o social_outbox;
begin
  update social_outbox set status = case when p_ok then 'sent' when attempts >= 3 then 'failed' else 'queued' end,
         sent_at = case when p_ok then now() end, last_error = case when p_ok then null else left(p_error, 300) end, locked_at = null
   where id = p_id returning * into o;
  if o.status = 'failed' then
    perform app.raise_task(p_type => 'social_send_failed', p_title => left(format('Not sent on %s: an answer to a customer', initcap(o.channel)), 200),
      p_detail => left(format('Meta refused it 3 times: %s. Answer them in the %s app.', coalesce(o.last_error, 'no reason'),
                    case o.channel when 'whatsapp' then 'WhatsApp Business' when 'messenger' then 'Facebook Page' else 'Instagram' end), 1000),
      p_queue => 'cs', p_dedupe => 'social_send_failed:' || o.id);
  end if;
end $$;
revoke all on function public.server_social_outbox_claim(integer), public.server_social_outbox_done(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.server_social_outbox_claim(integer), public.server_social_outbox_done(uuid, boolean, text) to service_role;
insert into task_rules (task_type, queue, title, priority, auto_close, auto_close_note)
values ('social_send_failed', 'cs', 'Not sent on WhatsApp, Instagram or Messenger', 'high', 'expires', null)
on conflict (task_type) do nothing;

alter function app.server_jobs_due() rename to server_jobs_due_pre7339;
create function app.server_jobs_due() returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb := app.server_jobs_due_pre7339();
begin
  if exists (select 1 from social_outbox where status = 'queued' or (status = 'sending' and locked_at < now() - interval '10 minutes' and attempts < 3)) then
    v := v || jsonb_build_object('phone', true);
  end if;
  return v;
end $$;
revoke all on function app.server_jobs_due(), app.server_jobs_due_pre7339() from public, anon, authenticated;
grant execute on function app.server_jobs_due(), app.server_jobs_due_pre7339() to service_role;
