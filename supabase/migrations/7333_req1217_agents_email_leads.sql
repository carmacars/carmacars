-- 7333 (REQ-1217 follow-up, Dec 20 live audit): 112 of the open agent hand-backs were Sales leads the agent could not answer.
-- reply_message answered a lead (l:) only by text, so a lead with an email and no phone was refused ("No phone number to text")
-- and handed to a person. Now a lead with no phone is answered by email with the Sales Quick reply of 6441
-- (app.lead_email_reply: the REQ-613 check, the lead contact log, one sales_lead_reply email). message_thread says reply_by
-- email for such a lead, and by email can be chosen for any lead with an address.
-- No applied migration is edited: app.agent_reply_by and app.api_msg_reply (7293) are wrapped. SCHEMA_MARKER 7333.
alter function app.agent_reply_by(text) rename to agent_reply_by_pre7333;
create function app.agent_reply_by(p_key text) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case
    when split_part(p_key, ':', 1) = 'l'
         and exists (select 1 from leads l where l.id::text = split_part(p_key, ':', 2)
                       and app.phone_e164(l.phone) is null and nullif(btrim(coalesce(l.email, '')), '') is not null)
      then 'email'
    else app.agent_reply_by_pre7333(p_key) end
$$;
revoke all on function app.agent_reply_by_pre7333(text), app.agent_reply_by(text) from public, anon, authenticated;
grant execute on function app.agent_reply_by_pre7333(text), app.agent_reply_by(text) to service_role;

alter function app.api_msg_reply(uuid, jsonb) rename to api_msg_reply_pre7333;
create function app.api_msg_reply(p_by uuid, a jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_key text := app.agent_convo_key(a ->> 'convo');
  v_by text := lower(coalesce(nullif(btrim(a ->> 'by'), ''), 'auto'));
  v_body text := btrim(coalesce(a ->> 'body', ''));
  v_out jsonb;
begin
  if v_key is null or split_part(v_key, ':', 1) <> 'l' or v_by not in ('auto', 'email')
     or (v_by = 'auto' and app.agent_reply_by(v_key) <> 'email') then
    return app.api_msg_reply_pre7333(p_by, a);
  end if;
  if length(v_body) > 1600 then raise exception 'Keep a reply under 1,600 characters' using errcode = '22023'; end if;
  if app.staff_message_problem(v_body) is not null then raise exception '%', app.staff_message_problem(v_body) using errcode = '23514'; end if;
  if not app.msg_can(p_by, v_key) then raise exception 'This conversation is not yours to open' using errcode = '42501'; end if;
  v_out := app.lead_email_reply(p_by, jsonb_build_object('lead', split_part(v_key, ':', 2), 'body', v_body));
  perform public.server_msg(p_by, 'replied', jsonb_build_object('key', v_key));
  return jsonb_build_object('convo', v_key, 'by', 'email', 'body', v_body) || v_out;
end $$;
revoke all on function app.api_msg_reply_pre7333(uuid, jsonb), app.api_msg_reply(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.api_msg_reply_pre7333(uuid, jsonb), app.api_msg_reply(uuid, jsonb) to service_role;
