-- 7313 (REQ-811, Dec 19): the dispute pack's evidence goes to Airwallex on the dispute itself, not only kept in Admin.
-- The website uploads the licence, selfie and report photos to Airwallex's File Service and posts the challenge
-- (web/src/server/airwallex-dispute-submit.ts); the database only finds the target, checks the Admin, and records it.
--   1. app.dispute_airwallex_target(by, booking): an Admin; the latest built pack, not yet submitted, on a card dispute
--      paid through Airwallex (its Airwallex dispute id when the webhook recorded it, else the payment intent).
--   2. public.server_dispute_airwallex_sent(by, pack, p): after Airwallex took it: the booking event, then the pack marked
--      submitted exactly as Mark submitted does (the dispute becomes evidence_submitted, the To dos close).
--   3. The connector: airwallex_dispute_submit (booking), preview then confirm; no agent key may use it.
-- No money moves anywhere here.

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

create function app.dispute_airwallex_target(p_by uuid, p_booking text) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  k dispute_packs;
  d disputes;
  pd payment_processor_details;
begin
  if not app.user_is_admin(p_by) then raise exception 'An Admin sends dispute evidence to Airwallex' using errcode = '42501'; end if;
  select * into b from bookings where id::text = coalesce(p_booking, '') or booking_number = upper(btrim(coalesce(p_booking, '')));
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  select * into k from dispute_packs where booking_id = b.id order by created_at desc limit 1;
  if k.id is null then raise exception 'Booking % has no dispute pack: prepare it first', b.booking_number using errcode = 'P0002'; end if;
  if k.status = 'submitted' then raise exception 'The pack was already submitted on %', to_char(k.submitted_at at time zone 'America/Toronto', 'Mon FMDD') using errcode = '23514'; end if;
  if k.document_id is null then raise exception 'The pack is not built yet: wait a minute' using errcode = '23514'; end if;
  select * into d from disputes where id = k.dispute_id;
  if d.id is null then raise exception 'Booking % has no card dispute: download the pack and send it where it goes', b.booking_number using errcode = '23514'; end if;
  if d.status <> 'open' then raise exception 'The dispute is %, not open', d.status using errcode = '23514'; end if;
  select * into pd from payment_processor_details where payment_id = d.payment_id;
  if coalesce(pd.processor, '') <> 'airwallex' then raise exception 'The disputed payment was not taken through Airwallex' using errcode = '23514'; end if;
  return jsonb_build_object('pack_id', k.id, 'booking_id', b.id, 'booking_number', b.booking_number, 'dispute_ref', d.processor_dispute_ref,
                            'intent_id', pd.processor_payment_id, 'amount_cents', d.amount_cents);
end $$;

create function public.server_dispute_airwallex_target(p_by uuid, p_booking text) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$ select app.dispute_airwallex_target(p_by, p_booking) $$;

create function public.server_dispute_airwallex_sent(p_by uuid, p_pack uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  k dispute_packs;
begin
  select * into k from dispute_packs where id = p_pack;
  if k.id is null then raise exception 'Pack not found' using errcode = 'P0002'; end if;
  perform app.log_booking_event(k.booking_id, 'dispute_pack', null, null, null,
    format('Dispute evidence sent to Airwallex (%s photos and IDs)', coalesce(p ->> 'files', '0')), p_by, 'staff',
    jsonb_build_object('pack_id', k.id, 'airwallex_dispute', p ->> 'dispute', 'airwallex_status', p ->> 'status', 'files', p -> 'files'));
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'dispute_airwallex_submit', 'dispute_packs', k.id::text, jsonb_build_object('booking_id', k.booking_id, 'airwallex_dispute', p ->> 'dispute', 'files', p -> 'files'));
  return app.dispute_pack_mark_submitted(p_by, jsonb_build_object('booking', k.booking_id, 'pack', k.id));
end $$;

-- ================================================================ the connector
alter function app.api_call(text, text, jsonb, text) rename to api_call_pre7313;
create function app.api_call(p_hash text, p_tool text, p_args jsonb, p_client text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a jsonb := case when jsonb_typeof(p_args) = 'object' then p_args else '{}'::jsonb end;
  chk jsonb;
  k api_keys;
  v_args jsonb;
  v_confirm boolean;
  pv api_previews;
  t jsonb;
  v_result jsonb;
  v_target text := left(coalesce(nullif(a ->> 'booking', ''), p_tool), 200);
begin
  if p_tool <> 'airwallex_dispute_submit' then
    return app.api_call_pre7313(p_hash, p_tool, p_args, p_client);
  end if;
  v_args := a - 'confirm' - 'preview_id';
  chk := app.api_key_check(p_hash, 'admin:write', p_tool, v_args, p_client);
  if not (chk ->> 'ok')::boolean then return chk; end if;
  k := jsonb_populate_record(null::api_keys, chk -> 'key');
  perform app.door_begin(k.user_id, 'aal2');
  v_confirm := coalesce((a ->> 'confirm')::boolean, false);
  begin
    t := app.dispute_airwallex_target(k.user_id, v_args ->> 'booking');
    v_target := t ->> 'booking_number';
    if not v_confirm then
      insert into api_previews (key_id, user_id, tool, args, before, after) values (k.id, k.user_id, p_tool, v_args, null, t) returning * into pv;
      v_result := jsonb_build_object('preview', true, 'preview_id', pv.id, 'tool', p_tool, 'expires_at', pv.created_at + interval '10 minutes', 'run', 'airwallex_dispute_preview',
        'params', t, 'will_do', format('Send the dispute evidence of %s to Airwallex on the dispute itself (the renter''s licence and selfie, the condition report photos, the agreement and rental facts), then mark the pack submitted. Airwallex takes one answer per dispute. No money moves.', v_target),
        'next', 'Nothing was changed. To do it, call this tool again with exactly the same arguments plus "confirm": true and "preview_id": "' || pv.id || '".');
    else
      select * into pv from api_previews where id = case when a ->> 'preview_id' ~* '^[0-9a-f-]{36}$' then (a ->> 'preview_id')::uuid end for update;
      if pv.id is null or pv.key_id <> k.id or pv.tool <> p_tool then raise exception 'Preview first: call without confirm, then confirm with its preview_id' using errcode = '22023'; end if;
      if pv.used_at is not null then raise exception 'This preview was already used: preview again' using errcode = '22023'; end if;
      if pv.created_at < now() - interval '10 minutes' then raise exception 'This preview is more than 10 minutes old: preview again' using errcode = '22023'; end if;
      if pv.args is distinct from v_args then raise exception 'The arguments differ from the preview: preview again with these' using errcode = '22023'; end if;
      update api_previews set used_at = now() where id = pv.id;
      v_result := jsonb_build_object('run', 'airwallex_dispute', 'actor', k.user_id, 'params', t);
    end if;
  exception when others then
    insert into api_calls (key_id, user_id, tool, target, args, ok, error, client) values (k.id, k.user_id, p_tool, v_target, v_args, false, left(sqlerrm, 500), left(p_client, 64));
    return jsonb_build_object('ok', false, 'status', case sqlstate when 'P0002' then 404 when '42501' then 403 else 400 end, 'error', regexp_replace(sqlerrm, '^.*?ERROR:\s*', ''));
  end;
  insert into api_calls (key_id, user_id, tool, target, args, ok, client)
  values (k.id, k.user_id, case when v_confirm then p_tool else p_tool || ':preview' end, v_target, v_args, true, left(p_client, 64));
  return jsonb_build_object('ok', true, 'result', v_result);
end $$;
select pg_temp.copy_grants('app.api_call(text, text, jsonb, text)'::regprocedure, 'app.api_call_pre7313(text, text, jsonb, text)'::regprocedure);

-- no agent key sends dispute evidence (as dispute_pack_mark_submitted, 6343)
alter function app.agent_guard(text, text, boolean) rename to agent_guard_pre7313;
create function app.agent_guard(p_hash text, p_tool text, p_confirm boolean) returns text
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if p_tool = 'airwallex_dispute_submit' and exists (select 1 from api_keys k join agent_roles ar on ar.user_id = k.user_id where k.key_hash = p_hash and k.revoked_at is null) then
    return 'This tool is not allowed for an agent: a person does it in Admin.';
  end if;
  return app.agent_guard_pre7313(p_hash, p_tool, p_confirm);
end $$;

revoke all on function app.dispute_airwallex_target(uuid, text), public.server_dispute_airwallex_target(uuid, text), public.server_dispute_airwallex_sent(uuid, uuid, jsonb),
  app.api_call_pre7313(text, text, jsonb, text), app.agent_guard(text, text, boolean), app.agent_guard_pre7313(text, text, boolean) from public, anon, authenticated;
grant execute on function app.dispute_airwallex_target(uuid, text), public.server_dispute_airwallex_target(uuid, text), public.server_dispute_airwallex_sent(uuid, uuid, jsonb), app.agent_guard(text, text, boolean) to service_role;
