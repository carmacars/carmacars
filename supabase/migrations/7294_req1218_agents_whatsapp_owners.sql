-- 7294 (REQ-1218, Abbas Dec 18: "they communicate with Mahad and I through WhatsApp"). The role agents talk to the company's
-- owners on WhatsApp, through the server's WhatsApp poster (infra/vps/wa-relay, the CarmaCars number as a linked device):
--   agent_wa_contacts   who the agents report to (name and number), set by an Admin on the Agent desk. Numbers live only here.
--   agent_wa_outbox     the messages to send: an item an agent handed back or could not finish (to every contact), the answer to
--                       a request a contact sent by WhatsApp (to that contact), and one summary of the day at 8 pm Toronto.
--                       The poster asks for them (server_agent_wa_pending: one message per number, up to 6 items in it) and
--                       answers sent or not (server_agent_wa_done: tried again 2 minutes later, 5 tries, a day at most).
--   server_agent_wa_inbound(phone, text): a contact's WhatsApp message to the CarmaCars number. "AG-1234 ..." answers that
--                       request: the same agent takes it again with the answer. Anything else is a new request for the agent
--                       whose role the words name. Either way the result goes back to the sender on WhatsApp.
-- Nothing here goes to a customer. SCHEMA_MARKER 7294. No applied migration is edited: app.agent_op and app.agent_overview are
-- wrapped (_pre7294).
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

-- ================================================================ 1. tables
alter table agent_escalations add column reply_phone text check (reply_phone is null or reply_phone ~ '^\+[0-9]{10,15}$');
comment on column agent_escalations.reply_phone is '7294 (REQ-1218): a request sent by WhatsApp: the result goes back to this number.';

create table agent_wa_contacts (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(btrim(name)) between 1 and 80),
  phone       text not null unique check (phone ~ '^\+[0-9]{10,15}$'),
  active      boolean not null default true,
  created_by  uuid references users (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index agent_wa_contacts_created_by_idx on agent_wa_contacts (created_by);
comment on table agent_wa_contacts is '7294 (REQ-1218): the owners the role agents report to and take requests from on WhatsApp.';

create table agent_wa_outbox (
  id             uuid primary key default gen_random_uuid(),
  to_phone       text not null check (to_phone ~ '^\+[0-9]{10,15}$'),
  body           text not null check (length(body) between 1 and 1500),
  ref            text not null unique,
  escalation_id  uuid references agent_escalations (id) on delete set null,
  created_at     timestamptz not null default now(),
  next_try_at    timestamptz not null default now(),
  tries          integer not null default 0,
  last_error     text,
  sent_at        timestamptz,
  failed_at      timestamptz
);
create index agent_wa_outbox_escalation_idx on agent_wa_outbox (escalation_id);
create index agent_wa_outbox_due on agent_wa_outbox (next_try_at) where sent_at is null and failed_at is null;
comment on table agent_wa_outbox is '7294 (REQ-1218): WhatsApp messages from the role agents to the owners, sent by the server poster.';

do $$
declare t text;
begin
  foreach t in array array['agent_wa_contacts', 'agent_wa_outbox'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on table %I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on table %I to service_role', t);
    execute format('create policy admin_all on %I for all to authenticated using (app.is_admin()) with check (app.is_admin())', t);
    execute format('create trigger %I after insert or update or delete on %I for each row execute function app.audit_row()', 'audit_' || t, t);
  end loop;
end $$;

-- ================================================================ 2. what goes out
create function app.agent_wa_put(p_phone text, p_body text, p_ref text, p_esc uuid default null) returns void
language sql security definer set search_path = public, app, pg_temp as $$
  insert into agent_wa_outbox (to_phone, body, ref, escalation_id) values (p_phone, left(p_body, 1500), p_ref, p_esc) on conflict (ref) do nothing
$$;

-- after a run: a hand-back or a failure goes to every contact; the result of a WhatsApp request goes back to its sender
create function app.agent_wa_after(p_id uuid) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare e agent_escalations; v_label text; c agent_wa_contacts;
begin
  select * into e from agent_escalations where id = p_id;
  if e.id is null or e.status not in ('done', 'handed_back', 'failed') then return; end if;
  select label into v_label from agent_roles where role = e.role;
  if e.reply_phone is not null then
    perform app.agent_wa_put(e.reply_phone,
      format(E'%s, %s agent: %s\n%s', e.number, v_label,
             case e.status when 'done' then 'done' when 'handed_back' then 'needs a person' else 'could not finish' end, left(coalesce(e.outcome, ''), 1200)),
      're:' || e.id, e.id);
  end if;
  if e.status in ('handed_back', 'failed') then
    for c in select * from agent_wa_contacts where active and phone is distinct from e.reply_phone loop
      perform app.agent_wa_put(c.phone,
        format(E'%s needs a person (%s agent): %s\n%s\nAnswer here starting with %s and the agent does it.', e.number, v_label, e.title, left(coalesce(e.outcome, ''), 900), e.number),
        'hb:' || e.id || ':' || c.id, e.id);
    end loop;
  end if;
end $$;

-- one summary a day, from 8 pm Toronto
create function app.agent_wa_digest(p_now timestamptz default now()) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_day date := (p_now at time zone 'America/Toronto')::date;
  v_from timestamptz := v_day::timestamp at time zone 'America/Toronto';
  v_body text; c agent_wa_contacts;
begin
  if extract(hour from p_now at time zone 'America/Toronto') < 20 then return; end if;
  if not exists (select 1 from agent_wa_contacts where active) then return; end if;
  select format(E'CarmaCars agents today: %s customer and owner messages answered, %s To do''s done, %s daily rounds, %s handed to a person, %s failed. Waiting now: %s.\nThe Agent desk has each one: carmacars.ca/admin/agents',
           count(*) filter (where source in ('inbox', 'chat', 'auto_reply') and status = 'done' and finished_at >= v_from),
           count(*) filter (where source = 'todo' and status = 'done' and finished_at >= v_from),
           count(*) filter (where source = 'routine' and status = 'done' and finished_at >= v_from),
           count(*) filter (where status = 'handed_back' and finished_at >= v_from),
           count(*) filter (where status = 'failed' and finished_at >= v_from),
           count(*) filter (where status in ('queued', 'running')))
    into v_body from agent_escalations where created_at >= v_from - interval '14 days';
  for c in select * from agent_wa_contacts where active loop
    perform app.agent_wa_put(c.phone, v_body, 'day:' || v_day || ':' || c.id, null);
  end loop;
end $$;

-- the poster's read: one message per number (its oldest 6 items, oldest first). What it returns is claimed for 5 minutes,
-- so a poster that sent but could not report back does not send the same text again on its next poll.
create function app.agent_wa_pending(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb;
begin
  perform app.agent_wa_digest(p_now);
  update agent_wa_outbox set failed_at = p_now, last_error = coalesce(last_error, 'not sent within a day')
   where sent_at is null and failed_at is null and created_at < p_now - interval '1 day';
  with pick as (
    select o.id from (select x.id, row_number() over (partition by x.to_phone order by x.created_at) as n
                        from agent_wa_outbox x where x.sent_at is null and x.failed_at is null and x.next_try_at <= p_now) o
     where o.n <= 6),
  took as (update agent_wa_outbox x set next_try_at = p_now + interval '5 minutes' from pick where x.id = pick.id returning x.*)
  select coalesce(jsonb_agg(jsonb_build_object('ids', g.ids, 'to', g.to_phone, 'text', g.text)), '[]'::jsonb) into v
    from (select k.to_phone, jsonb_agg(k.id order by k.created_at) as ids, string_agg(k.body, E'\n\n' order by k.created_at) as text
            from took k group by k.to_phone) g;
  return v;
end $$;

create function app.agent_wa_done(p_ids uuid[], p_ok boolean, p_error text default null) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_n integer;
begin
  if p_ok then
    update agent_wa_outbox set sent_at = now(), last_error = null where id = any (p_ids) and sent_at is null;
  else
    update agent_wa_outbox set tries = tries + 1, last_error = left(coalesce(p_error, 'not sent'), 200), next_try_at = now() + interval '2 minutes',
           failed_at = case when tries + 1 >= 5 then now() end
     where id = any (p_ids) and sent_at is null and failed_at is null;
  end if;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- ================================================================ 3. what comes in
create function app.agent_wa_inbound(p_phone text, p_text text, p_check boolean default false, p_message text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  c agent_wa_contacts;
  v_text text := btrim(coalesce(p_text, ''));
  v_num text := upper(substring(v_text from '(?i)\mAG-[0-9]+'));
  e agent_escalations;
  v_role text;
  v_by uuid;
  v_id uuid;
  -- WhatsApp's own message id: a message delivered twice (after a reconnect) is one request
  v_ref text := 'wa:' || coalesce(nullif(btrim(p_message), ''), floor(extract(epoch from now()))::bigint || ':' || substr(md5(v_text), 1, 8));
begin
  select * into c from agent_wa_contacts where active and phone = app.phone_e164(p_phone);
  if c.id is null then return jsonb_build_object('contact', false); end if;
  if p_check or v_text = '' then return jsonb_build_object('contact', true, 'reply', null); end if;
  if (select count(*) from agent_escalations where reply_phone = c.phone and status in ('queued', 'running')) >= 20 then
    return jsonb_build_object('contact', true, 'reply', 'You already have 20 requests waiting. They answer here as each one finishes.');
  end if;
  -- the same WhatsApp message delivered again: already taken, no second reply
  if exists (select 1 from agent_escalations where source = 'whatsapp' and source_ref = v_ref) then return jsonb_build_object('contact', true, 'reply', null); end if;
  -- the request shows as asked by the company's Admin (an owner's number is not a sign-in)
  select u.id into v_by from users u where u.status = 'active' and app.user_is_admin(u.id) and not app.staff_is_test(u.id)
     and not exists (select 1 from agent_roles r where r.user_id = u.id) order by u.created_at limit 1;
  if v_num is not null then select * into e from agent_escalations where number = v_num; end if;
  if e.id is not null then
    v_id := app.agent_enqueue(e.role, 'whatsapp', v_ref, left(format('Answer from %s on %s: %s', c.name, e.number, v_text), 200),
      left(format(E'%s answered by WhatsApp about %s ("%s"). What the agent said then: %s\nTheir answer: %s\nDo what the answer says, within your role''s rules. Your summary goes back to %s on WhatsApp.',
                  c.name, e.number, e.title, coalesce(e.outcome, '(no answer yet)'), v_text, c.name), 4000), v_by, 1);
  else
    v_role := app.agent_role_for(v_text);
    v_id := app.agent_enqueue(v_role, 'whatsapp', v_ref, left(format('%s by WhatsApp: %s', c.name, v_text), 200),
      left(format(E'%s, an owner of the company, asked by WhatsApp: %s\nDo it within your role''s rules. Your summary goes back to %s on WhatsApp.', c.name, v_text, c.name), 4000), v_by, 1);
    if v_id is null and v_role <> 'cs' then
      v_id := app.agent_enqueue('cs', 'whatsapp', v_ref, left(format('%s by WhatsApp: %s', c.name, v_text), 200),
        left(format(E'%s, an owner of the company, asked by WhatsApp: %s\nDo it within your role''s rules. Your summary goes back to %s on WhatsApp.', c.name, v_text, c.name), 4000), v_by, 1);
    end if;
  end if;
  if v_id is null then return jsonb_build_object('contact', true, 'reply', 'Not sent: that agent is switched off. Switch it on in Admin, Agent desk.'); end if;
  update agent_escalations set reply_phone = c.phone where id = v_id returning * into e;
  return jsonb_build_object('contact', true, 'number', e.number,
    'reply', format('Got it: %s, %s agent. The answer comes here when it is done.', e.number, (select label from agent_roles where role = e.role)));
end $$;

-- ================================================================ 4. the Admin sets the contacts (Agent desk)
create function app.agent_wa_contact_save(p_admin uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_phone text := app.phone_e164(p ->> 'phone');
begin
  perform app.assert_admin(p_admin);
  if nullif(p ->> 'id', '') is not null then
    update agent_wa_contacts set active = coalesce((p ->> 'active')::boolean, false) where id = (p ->> 'id')::uuid;
    if not found then raise exception 'That contact is not on the list' using errcode = 'P0002'; end if;
  else
    if length(btrim(coalesce(p ->> 'name', ''))) < 1 then raise exception 'Give the name' using errcode = '22023'; end if;
    if v_phone is null then raise exception 'That is not a phone number' using errcode = '22023'; end if;
    insert into agent_wa_contacts (name, phone, created_by) values (left(btrim(p ->> 'name'), 80), v_phone, p_admin)
      on conflict (phone) do update set name = excluded.name, active = true;
  end if;
  return app.agent_wa_contacts_json();
end $$;
create function app.agent_wa_contacts_json() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone, 'active', c.active,
    'last_sent', (select max(o.sent_at) from agent_wa_outbox o where o.to_phone = c.phone)) order by c.active desc, c.name), '[]'::jsonb)
    from agent_wa_contacts c
$$;

alter function app.agent_overview(uuid) rename to agent_overview_pre7294;
create function app.agent_overview(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  return app.agent_overview_pre7294(p_user)
    || jsonb_build_object('contacts', case when app.user_is_admin(p_user) then app.agent_wa_contacts_json() else '[]'::jsonb end);
end $$;
select pg_temp.copy_grants('app.agent_overview(uuid)'::regprocedure, 'app.agent_overview_pre7294(uuid)'::regprocedure);
revoke all on function app.agent_overview_pre7294(uuid) from public, anon, authenticated;
grant execute on function app.agent_overview_pre7294(uuid) to service_role;

-- every finished run tells WhatsApp what it must (wrapped around the runner's finish step)
alter function app.agent_op(text, text, jsonb, text) rename to agent_op_pre7294;
create function app.agent_op(p_hash text, p_op text, p_args jsonb, p_client text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r jsonb := app.agent_op_pre7294(p_hash, p_op, p_args, p_client);
begin
  if p_op = 'finish' and coalesce((r ->> 'ok')::boolean, false) and (p_args ->> 'id') ~* '^[0-9a-f-]{36}$' then
    begin
      perform app.agent_wa_after((p_args ->> 'id')::uuid);
    exception when others then   -- a WhatsApp problem never undoes the agent's finished run
      raise warning 'agent_wa_after %: %', p_args ->> 'id', sqlerrm;
    end;
  end if;
  return r;
end $$;
select pg_temp.copy_grants('app.agent_op(text, text, jsonb, text)'::regprocedure, 'app.agent_op_pre7294(text, text, jsonb, text)'::regprocedure);
revoke all on function app.agent_op_pre7294(text, text, jsonb, text) from public, anon, authenticated;
grant execute on function app.agent_op_pre7294(text, text, jsonb, text) to service_role;

-- ================================================================ 5. the server entry points
create function public.server_agent_wa_pending() returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.agent_wa_pending() $$;
create function public.server_agent_wa_done(p_ids uuid[], p_ok boolean, p_error text default null) returns integer
language sql security definer set search_path = public, app, pg_temp as $$ select app.agent_wa_done(p_ids, p_ok, p_error) $$;
create function public.server_agent_wa_inbound(p_phone text, p_text text, p_check boolean default false, p_message text default null) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.agent_wa_inbound(p_phone, p_text, p_check, p_message) $$;
create function public.server_agent_wa_contact_save(p_admin uuid, p jsonb) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.agent_wa_contact_save(p_admin, p) $$;

revoke all on function app.agent_wa_put(text, text, text, uuid), app.agent_wa_after(uuid), app.agent_wa_digest(timestamptz), app.agent_wa_pending(timestamptz),
  app.agent_wa_done(uuid[], boolean, text), app.agent_wa_inbound(text, text, boolean, text), app.agent_wa_contact_save(uuid, jsonb), app.agent_wa_contacts_json(),
  public.server_agent_wa_pending(), public.server_agent_wa_done(uuid[], boolean, text), public.server_agent_wa_inbound(text, text, boolean, text),
  public.server_agent_wa_contact_save(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.agent_wa_put(text, text, text, uuid), app.agent_wa_after(uuid), app.agent_wa_digest(timestamptz), app.agent_wa_pending(timestamptz),
  app.agent_wa_done(uuid[], boolean, text), app.agent_wa_inbound(text, text, boolean, text), app.agent_wa_contact_save(uuid, jsonb), app.agent_wa_contacts_json(),
  public.server_agent_wa_pending(), public.server_agent_wa_done(uuid[], boolean, text), public.server_agent_wa_inbound(text, text, boolean, text),
  public.server_agent_wa_contact_save(uuid, jsonb) to service_role;
