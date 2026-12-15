-- 7042 (REQ-523, owner Nov 29: "There are a ton of unanswered messages on WhatsApp, email, and QUO so I need you to look
-- through those and answer them" / "No need for drafts"; added rule: when the connector cannot send a Quo text, add a send
-- tool to the connector). The connector read every conversation (list_comms, list_unmatched_comms) but had no way to answer
-- a text, so a reply needed the web app in a browser. New write tool send_text: one text from the company's Quo number to one
-- number, as an Admin's own reply (the same checks as the phone inbox's New text, app.phone_compose: a number we can text,
-- phones on, not opted out, at most 1,600 characters; the contact guard of REQ-613 on phone_outbox applies). Previewed, then
-- confirmed with the preview_id (one text per preview); queued for the phone job, which sends it through Quo. Admins only.
-- In api_calls and the audit log. SCHEMA_MARKER 7042. No applied migration is edited: app.api_call is wrapped (_pre7042).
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

-- one text, queued: {to, body, booking}
create function app.api_text_send(p_by uuid, a jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_number text := app.phone_e164(a ->> 'to');
  v_body text := btrim(coalesce(a ->> 'body', ''));
  v_booking uuid;
  t phone_threads;
  o phone_outbox;
begin
  if not app.user_is_admin(p_by) then raise exception 'Only an Admin sends a text here' using errcode = '42501'; end if;
  if v_number is null then raise exception 'That is not a phone number we can text' using errcode = '22023'; end if;
  if v_body = '' then raise exception 'Write the text first' using errcode = '22023'; end if;
  if length(v_body) > 1600 then raise exception 'A text is at most 1,600 characters' using errcode = '22023'; end if;
  if not (app.settings()).phone_enabled then raise exception 'Phone and texts are off in Program settings' using errcode = '23514'; end if;
  if nullif(a ->> 'booking', '') is not null then
    select id into v_booking from bookings where booking_number = upper(btrim(a ->> 'booking'));
    if v_booking is null then raise exception 'Booking % not found', a ->> 'booking' using errcode = 'P0002'; end if;
  end if;
  t := app.phone_thread_for(v_number);
  if t.opted_out_at is not null then raise exception 'This number opted out of texts. They can text START to allow them again.' using errcode = '23514'; end if;
  o := app.phone_outbox_put(t.number, v_body, 'staff', coalesce(v_booking, t.booking_id), t.renter_id, null, null, null, now(), 'queued', p_by);
  if o.status = 'skipped' then raise exception '%', coalesce(o.status_reason, 'This text cannot be sent') using errcode = '23514'; end if;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'phone_compose', 'phone_threads', t.id::text, jsonb_build_object('outbox', o.id, 'booking', v_booking, 'chars', length(v_body), 'via', 'connector'));
  return jsonb_build_object('to', o.to_number, 'name', t.name, 'body', o.body, 'status', o.status, 'thread_id', t.id,
    'booking_number', (select booking_number from bookings where id = o.booking_id), 'from', app.phone_our_number());
end $$;
revoke all on function app.api_text_send(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.api_text_send(uuid, jsonb) to service_role;

alter function app.api_call(text, text, jsonb, text) rename to api_call_pre7042;
create function app.api_call(p_hash text, p_tool text, p_args jsonb, p_client text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a jsonb := case when jsonb_typeof(p_args) = 'object' then p_args else '{}'::jsonb end;
  chk jsonb;
  k api_keys;
  v_args jsonb;
  v_confirm boolean;
  pv api_previews;
  v_out jsonb;
  v_result jsonb;
  v_target text := left(coalesce(nullif(a ->> 'to', ''), p_tool), 200);
begin
  if p_tool <> 'send_text' then return app.api_call_pre7042(p_hash, p_tool, p_args, p_client); end if;
  v_args := a - 'confirm' - 'preview_id';
  chk := app.api_key_check(p_hash, 'admin:write', p_tool, v_args, p_client);
  if not (chk ->> 'ok')::boolean then return chk; end if;
  k := jsonb_populate_record(null::api_keys, chk -> 'key');
  perform app.door_begin(k.user_id, 'aal2');
  v_confirm := coalesce((a ->> 'confirm')::boolean, false);
  begin
    if not v_confirm then
      begin
        v_out := app.api_text_send(k.user_id, v_args);
        raise exception using errcode = 'P0001', message = 'cc_preview_undo';
      exception when others then
        if sqlerrm <> 'cc_preview_undo' then raise; end if;
      end;
      insert into api_previews (key_id, user_id, tool, args, before, after) values (k.id, k.user_id, p_tool, v_args, '{}'::jsonb, v_out) returning * into pv;
      v_result := jsonb_build_object('preview', true, 'preview_id', pv.id, 'tool', p_tool, 'expires_at', pv.created_at + interval '10 minutes', 'would_be', v_out,
        'will_do', format('Text %s%s from the company number: "%s"', v_out ->> 'to', coalesce(' (' || (v_out ->> 'name') || ')', ''), left(v_out ->> 'body', 200)),
        'next', 'Nothing was sent. To send it, call this tool again with exactly the same arguments plus "confirm": true and "preview_id": "' || pv.id || '".');
    else
      select * into pv from api_previews where id = case when a ->> 'preview_id' ~* '^[0-9a-f-]{36}$' then (a ->> 'preview_id')::uuid end for update;
      if pv.id is null or pv.key_id <> k.id or pv.tool <> p_tool then raise exception 'Preview first: call without confirm, then confirm with its preview_id' using errcode = '22023'; end if;
      if pv.used_at is not null then raise exception 'This preview was already used: preview again' using errcode = '22023'; end if;
      if pv.created_at < now() - interval '10 minutes' then raise exception 'This preview is more than 10 minutes old: preview again' using errcode = '22023'; end if;
      if pv.args is distinct from v_args then raise exception 'The arguments differ from the preview: preview again with these' using errcode = '22023'; end if;
      update api_previews set used_at = now() where id = pv.id;
      v_out := app.api_text_send(k.user_id, v_args);
      v_result := jsonb_build_object('done', true, 'tool', p_tool, 'result', v_out);
    end if;
  exception when others then
    insert into api_calls (key_id, user_id, tool, target, args, ok, error, client)
    values (k.id, k.user_id, p_tool, v_target, v_args, false, left(sqlerrm, 500), left(p_client, 64));
    return jsonb_build_object('ok', false, 'status', case sqlstate when 'P0002' then 404 when '42501' then 403 else 400 end, 'error', regexp_replace(sqlerrm, '^.*?ERROR:\s*', ''));
  end;
  insert into api_calls (key_id, user_id, tool, target, args, after, ok, client)
  values (k.id, k.user_id, case when v_confirm then p_tool else p_tool || ':preview' end, v_target, v_args, v_out, true, left(p_client, 64));
  return jsonb_build_object('ok', true, 'result', v_result);
end $$;
select pg_temp.copy_grants('app.api_call(text, text, jsonb, text)'::regprocedure, 'app.api_call_pre7042(text, text, jsonb, text)'::regprocedure);
revoke all on function app.api_call_pre7042(text, text, jsonb, text) from public, anon, authenticated;
grant execute on function app.api_call_pre7042(text, text, jsonb, text) to service_role;
