-- 7338 (REQ-1228 and REQ-1217, Dec 20): of 215 texts stuck in the Quo credit outage, about 190 were role-agent texts, many
-- repeated (one customer had 12 queued in 27 hours): an agent texted again each time the sweep brought the person back with no
-- answer, or the send had failed. Now a role agent's text (send_text, or reply_message by text) is refused when
--   1. texts are paused (app.quo_paused(): the provider failed and has not worked since), or
--   2. a role agent already texted that number in the last 24 hours and the person has not texted or called since.
-- The refusal says what to do instead (answer by email or the portal, or hand back). People on the team are not limited.
-- No applied migration is edited: app.api_text_send (7042) is wrapped. SCHEMA_MARKER 7338.
alter function app.api_text_send(uuid, jsonb) rename to api_text_send_pre7338;
create function app.api_text_send(p_by uuid, a jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_number text := app.phone_e164(a ->> 'to');
begin
  if exists (select 1 from agent_roles r where r.user_id = p_by) then
    if app.quo_paused() then
      raise exception 'Texts are paused: the phone provider is failing. Do not text now: answer by email or the portal, or hand back.' using errcode = '23514';
    end if;
    if v_number is not null and exists (
         select 1 from phone_outbox o
          where o.to_number = v_number and o.created_at > now() - interval '24 hours' and o.status <> 'skipped'
            and exists (select 1 from agent_roles r where r.user_id = o.sent_by)
            and not exists (select 1 from phone_activity p join phone_threads t on t.id = p.thread_id
                             where t.number = v_number and p.direction = 'in' and p.started_at > o.created_at)) then
      raise exception 'An agent already texted this number in the last 24 hours and they have not answered. Do not text again today: note it and hand back if a person must call.' using errcode = '23514';
    end if;
  end if;
  return app.api_text_send_pre7338(p_by, a);
end $$;
revoke all on function app.api_text_send_pre7338(uuid, jsonb), app.api_text_send(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.api_text_send_pre7338(uuid, jsonb), app.api_text_send(uuid, jsonb) to service_role;
