-- 7221 (REQ-1174, Abbas Dec 15: WhatsApp as the front door to tell an agent what to enter). A WhatsApp message from the phone number
-- of an active Admin becomes a Tell an agent request (7220 app.agent_tell, role from the words). The number is the one Meta
-- verified on the delivery. Any other number is not handled here and goes the normal reply path. The row is the same
-- agent_escalations row the Admin box makes, so the Agent desk shows it. Nothing sends until the WhatsApp number id and token exist.
-- SCHEMA_MARKER 7221. No applied migration is edited.
create function app.agent_tell_whatsapp(p_phone text, p_text text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_user uuid; r jsonb;
begin
  select u.id into v_user from users u where u.status = 'active' and app.phone_e164(u.phone) = app.phone_e164(p_phone) and app.user_is_admin(u.id) order by u.created_at limit 1;
  if v_user is null then return jsonb_build_object('handled', false); end if;
  begin
    r := app.agent_tell(v_user, p_text);
    return jsonb_build_object('handled', true, 'reply', 'Sent to the ' || (r ->> 'role') || ' agent as ' || (r ->> 'number') || '. The result shows on the Agent desk.');
  exception when others then
    return jsonb_build_object('handled', true, 'reply', 'Not sent: ' || left(regexp_replace(sqlerrm, '^.*ERROR:\s*', ''), 160));
  end;
end $$;
create function public.server_agent_tell_whatsapp(p_phone text, p_text text) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.agent_tell_whatsapp(p_phone, p_text) $$;
revoke all on function app.agent_tell_whatsapp(text, text), public.server_agent_tell_whatsapp(text, text) from public, anon, authenticated;
grant execute on function app.agent_tell_whatsapp(text, text), public.server_agent_tell_whatsapp(text, text) to service_role;
