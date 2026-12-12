-- REQ-1095 (Abbas Dec 12: "Why does it say the team is away. Shouldn't it be code based and then ai and then people?"):
-- 1. "Our team is away" is only for real after-hours (outside program_settings.opening_hours). In opening hours with nobody
--    on shift the visitor reads "A person will reply shortly" (staff are paged for every hand-over already, app.chat_alert 0370).
--    After hours the text says a person will follow up.
-- 2. A chat handed over to a person while nobody is on shift goes back to the assistant on the visitor's next message, so a
--    visitor is never left with no answer (code, then the assistant, then a person).

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

create function app.chat_open_now(p_at timestamptz default now()) returns boolean
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_hours jsonb := (app.settings(app.local_date(p_at))).opening_hours;
  v_open time := coalesce((v_hours ->> 'open')::time, time '09:00');
  v_close time := coalesce((v_hours ->> 'close')::time, time '18:00');
  v_days integer[] := coalesce((select array_agg(d::integer) from jsonb_array_elements_text(v_hours -> 'days') d), array[1, 2, 3, 4, 5, 6, 7]);
  v_local timestamp := p_at at time zone 'America/Toronto';
begin
  -- always open (settings: opening_hours.always_open, "Open 24 hours") or hours not usable: never say "away"
  if coalesce((v_hours ->> 'always_open')::boolean, false) or v_close <= v_open or cardinality(v_days) = 0 then return true; end if;
  return extract(isodow from v_local)::integer = any (v_days) and v_local::time >= v_open and v_local::time < v_close;
end $$;

revoke all on function app.chat_open_now(timestamptz) from public, anon, authenticated;
grant execute on function app.chat_open_now(timestamptz) to service_role;

alter function app.server_chat_handoff(text, text, text, boolean) rename to server_chat_handoff_pre1095;
create function app.server_chat_handoff(p_token text, p_reason text, p_message text default null, p_escalate boolean default false) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r jsonb := app.server_chat_handoff_pre1095(p_token, p_reason, p_message, p_escalate);
  c chat_conversations;
  v_open boolean := app.chat_open_now();
begin
  if p_message is not null or coalesce((r ->> 'on_shift')::boolean, true) or coalesce((r ->> 'status'), '') <> 'waiting' then return r; end if;
  select * into c from chat_conversations where token = p_token;
  -- only the notice this call just wrote
  update chat_messages set body = case when v_open then 'A person will reply shortly.'
      else 'Our team is away right now, and a person will follow up as soon as we are back. Leave your name and email or phone so they can reach you. We can also email you a copy of this chat.' end
   where id = (select max(m.id) from chat_messages m where m.conversation_id = c.id and m.sender = 'system' and m.meta ? 'handoff' and m.at > now() - interval '5 seconds');
  if v_open then
    update chat_conversations set offline = false where id = c.id;
    r := r || jsonb_build_object('offline', false);
  end if;
  return r;
end $$;
select pg_temp.copy_grants('app.server_chat_handoff(text, text, text, boolean)'::regprocedure, 'app.server_chat_handoff_pre1095(text, text, text, boolean)'::regprocedure);
revoke all on function app.server_chat_handoff_pre1095(text, text, text, boolean) from public, anon, authenticated;
grant execute on function app.server_chat_handoff_pre1095(text, text, text, boolean) to service_role;

alter function app.server_chat_visitor_message(text, text) rename to server_chat_visitor_message_pre1095;
create function app.server_chat_visitor_message(p_token text, p_body text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r jsonb := app.server_chat_visitor_message_pre1095(p_token, p_body);
  c chat_conversations;
begin
  if not coalesce((r ->> 'ok')::boolean, false) or (r ->> 'status') <> 'waiting' then return r; end if;
  if not coalesce((app.chat_budget() ->> 'ai_enabled')::boolean, false) or app.chat_on_shift() > 0 then return r; end if;
  -- handed over, nobody on shift: the assistant answers again (the escalation flag clears with the status; the task and the alert stay)
  update chat_conversations set status = 'ai' where token = p_token and status = 'waiting' returning * into c;
  if c.id is null then return r; end if;
  perform app.chat_staff_note(c.id, 'Nobody was on shift, so the assistant answers this chat again. Reply here to take over.');
  return r || jsonb_build_object('status', 'ai', 'ai', true, 'ai_reason', null, 'reason', null);
end $$;
select pg_temp.copy_grants('app.server_chat_visitor_message(text, text)'::regprocedure, 'app.server_chat_visitor_message_pre1095(text, text)'::regprocedure);
revoke all on function app.server_chat_visitor_message_pre1095(text, text) from public, anon, authenticated;
grant execute on function app.server_chat_visitor_message_pre1095(text, text) to service_role;
