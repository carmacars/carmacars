-- R50 hotfix 2 (REQ-149, owner Nov 28 11:10: "Remove my number from Ariyan davani"): the connector tool update_renter.
-- An Admin sets or clears a renter's phone, sets or changes the email (clears it only for a renter with no sign-in) and
-- corrects the legal name. The renter is found by booking number, renter id or email. It runs the Admin screen's own
-- action (app.renter_edit: the same checks, renter_edits and audit_log), then carries the phone to the account holder's
-- driver row, the unverified contact phone of the account (a verified sign-in phone changes only with a texted code),
-- the agreement versions still waiting for the renter's signature, and the matched phone thread of the old number.
-- Previewed by running it and undoing it, then confirmed with the preview_id, as every connector write. The emails and
-- phones never sit in api_calls or api_previews: masked as the e-sign pages mask them.
-- A text with no number is simply not sent: app.phone_outbox_put returns null for an empty number (it raised for a
-- renter who still had an email or an account, 2310). SCHEMA_MARKER 5245. No applied migration is edited.

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- ================================================================ 1. a text with no number is not sent
alter function app.phone_outbox_put(text, text, text, uuid, uuid, text, uuid, text, timestamptz, text, uuid) rename to phone_outbox_put_pre5245;
create function app.phone_outbox_put(p_number text, p_body text, p_kind text, p_booking uuid default null, p_renter uuid default null, p_sms_kind text default null,
                                     p_notification uuid default null, p_dedupe text default null, p_send_after timestamptz default now(), p_status text default 'queued',
                                     p_by uuid default null) returns phone_outbox
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if nullif(btrim(coalesce(p_number, '')), '') is null then return null; end if;
  return app.phone_outbox_put_pre5245(p_number, p_body, p_kind, p_booking, p_renter, p_sms_kind, p_notification, p_dedupe, p_send_after, p_status, p_by);
end $$;
select pg_temp.copy_grants('app.phone_outbox_put(text, text, text, uuid, uuid, text, uuid, text, timestamptz, text, uuid)'::regprocedure,
                           'app.phone_outbox_put_pre5245(text, text, text, uuid, uuid, text, uuid, text, timestamptz, text, uuid)'::regprocedure);
revoke all on function app.phone_outbox_put_pre5245(text, text, text, uuid, uuid, text, uuid, text, timestamptz, text, uuid) from public, anon, authenticated;
grant execute on function app.phone_outbox_put_pre5245(text, text, text, uuid, uuid, text, uuid, text, timestamptz, text, uuid) to service_role;

-- ================================================================ 2. the renter's contact, read and changed
create function app.renter_contact_json(p_renter uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('renter_id', r.id, 'legal_name', r.legal_name, 'email', r.email, 'phone', r.mobile, 'has_sign_in', r.user_id is not null,
    'account_email', u.email, 'account_phone', u.phone, 'account_phone_verified', u.phone_verified_at is not null,
    'driver_phone', (select d.mobile from drivers d where d.renter_id = r.id and d.is_account_holder order by d.created_at limit 1),
    'bookings', (select count(*) from bookings b where b.renter_id = r.id))
    from renters r left join users u on u.id = r.user_id where r.id = p_renter
$$;

-- p: {booking | renter_id | renter_email, changes: {phone, email, legal_name}}; only the keys in changes change; phone null clears it
create function app.renter_contact_update(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  c jsonb := case when jsonb_typeof(p -> 'changes') = 'object' then p -> 'changes' else '{}'::jsonb end;
  r renters;
  v_n integer;
  v_old text;
  v_new text;
  v_edit jsonb := '{}'::jsonb;
  v_res jsonb := '{}'::jsonb;
  v_before jsonb;
  v_after jsonb;
  v_clear_email boolean := false;
begin
  if not coalesce(app.user_is_admin(p_by), false) then raise exception 'Only an Admin changes a renter''s phone or email here' using errcode = '42501'; end if;
  if c = '{}'::jsonb or (c - 'phone' - 'email' - 'legal_name') <> '{}'::jsonb then
    raise exception 'Give changes with phone, email or legal_name, and only those' using errcode = '22023';
  end if;
  if (nullif(btrim(coalesce(p ->> 'booking', '')), '') is not null)::int + (nullif(btrim(coalesce(p ->> 'renter_id', '')), '') is not null)::int
     + (nullif(btrim(coalesce(p ->> 'renter_email', '')), '') is not null)::int <> 1 then
    raise exception 'Name the renter one way: booking, renter_id or renter_email' using errcode = '22023';
  end if;
  if nullif(btrim(coalesce(p ->> 'booking', '')), '') is not null then
    select rn.* into r from renters rn join bookings b on b.renter_id = rn.id where b.booking_number = upper(btrim(p ->> 'booking')) for update of rn;
  elsif nullif(btrim(coalesce(p ->> 'renter_id', '')), '') is not null then
    if btrim(p ->> 'renter_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'renter_id is not an id' using errcode = '22023'; end if;
    select * into r from renters where id = btrim(p ->> 'renter_id')::uuid for update;
  else
    select count(*) into v_n from renters where lower(email) = lower(btrim(p ->> 'renter_email')) and merged_into is null;
    if v_n > 1 then raise exception 'More than one renter has that email: name the booking or the renter_id' using errcode = '22023'; end if;
    select * into r from renters where lower(email) = lower(btrim(p ->> 'renter_email')) and merged_into is null for update;
  end if;
  if r.id is null then raise exception 'Renter not found' using errcode = 'P0002'; end if;
  if r.merged_into is not null then raise exception 'This renter was merged into another one: change that renter' using errcode = '22023'; end if;
  v_before := app.renter_contact_json(r.id);
  v_old := app.phone_e164(r.mobile);

  if c ? 'phone' then
    if jsonb_typeof(c -> 'phone') = 'null' or nullif(btrim(c ->> 'phone'), '') is null then v_new := null;
    else
      v_new := app.phone_e164(c ->> 'phone');
      if v_new is null then raise exception 'The phone does not look right: give it with the area code, for example 416 555 0123' using errcode = '22023'; end if;
    end if;
    v_edit := v_edit || jsonb_build_object('mobile', v_new);
  end if;
  if c ? 'email' then
    if jsonb_typeof(c -> 'email') = 'null' or nullif(btrim(c ->> 'email'), '') is null then
      if r.user_id is not null then raise exception 'This renter signs in with the email: give the new email instead of clearing it' using errcode = '22023'; end if;
      v_clear_email := true;
    else
      v_edit := v_edit || jsonb_build_object('email', c ->> 'email');
    end if;
  end if;
  if c ? 'legal_name' then v_edit := v_edit || jsonb_build_object('full_name', coalesce(c ->> 'legal_name', '')); end if;

  -- the Admin screen's action: its checks (a valid email not on file with another person, a name not empty), its history
  if v_edit <> '{}'::jsonb then
    v_res := app.renter_edit(p_by, v_edit || jsonb_build_object('renter', r.id::text, 'reason', 'Connector: update_renter'));
  end if;
  if v_clear_email then
    update renters set email = null where id = r.id;
    update drivers set email = null where renter_id = r.id and is_account_holder;
  end if;
  select * into r from renters where id = r.id;
  if c ? 'phone' then
    -- renter_edit keeps the driver's old number when the renter's is cleared: the account holder's row follows exactly
    update drivers set mobile = v_new where renter_id = r.id and is_account_holder and mobile is distinct from v_new;
    -- the account's contact phone, when it is the old number and not a verified sign-in phone (that changes with a texted code)
    if v_old is not null and r.user_id is not null and not app.user_is_staff(r.user_id) then
      update users set phone = v_new where id = r.user_id and phone_verified_at is null and app.phone_e164(phone) = v_old and v_old is distinct from v_new;
    end if;
    update agreement_version_signers s set mobile = v_new
      from agreement_versions v, bookings b
     where s.version_id = v.id and v.booking_id = b.id and b.renter_id = r.id and s.role = 'renter' and s.status = 'waiting' and s.mobile is distinct from v_new;
    -- the old number's thread no longer names this renter
    if v_old is not null and v_old is distinct from v_new and exists (select 1 from phone_threads t where t.number = v_old and t.renter_id = r.id and not t.manual) then
      perform app.phone_thread_for(v_old);
    end if;
  end if;
  if c ? 'email' then
    update agreement_version_signers s set email = r.email
      from agreement_versions v, bookings b
     where s.version_id = v.id and v.booking_id = b.id and b.renter_id = r.id and s.role = 'renter' and s.status = 'waiting' and s.email is distinct from r.email;
  end if;
  v_after := app.renter_contact_json(r.id);
  if v_after is distinct from v_before then
    insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after) values (p_by, 'renter_contact_update', 'renters', r.id::text, v_before, v_after);
  end if;
  return jsonb_build_object('renter_id', r.id, 'legal_name', r.legal_name, 'changed', v_after is distinct from v_before,
    'changes', array(select k from jsonb_object_keys(c) k order by k), 'before', v_before, 'after', v_after,
    'email_changed', coalesce((v_res ->> 'email_changed')::boolean, false), 'user_id', r.user_id, 'email', r.email,
    'warnings', coalesce(v_res -> 'warnings', '[]'::jsonb), 'admin_path', '/admin/renters/' || r.id);
end $$;
comment on function app.renter_contact_update(uuid, jsonb) is 'R50 hotfix 2 (5245, REQ-149): an Admin sets or clears a renter''s phone, changes the email or the legal name (the connector''s update_renter).';

-- the connector's logs and previews keep no email or phone: masked as the e-sign pages mask them
create function app.renter_contact_mask(j jsonb) returns jsonb
language plpgsql stable set search_path = public, app, pg_temp as $$
begin
  if jsonb_typeof(j) is distinct from 'object' then return j; end if;
  return coalesce((select jsonb_object_agg(k, case
      when jsonb_typeof(v) = 'object' then app.renter_contact_mask(v)
      when jsonb_typeof(v) = 'string' and k in ('email', 'renter_email', 'account_email') then to_jsonb(coalesce(app.esign_mask_email(v #>> '{}'), ''))
      when jsonb_typeof(v) = 'string' and k in ('phone', 'account_phone', 'driver_phone') then to_jsonb(coalesce(app.esign_mask_phone(v #>> '{}'), ''))
      else v end) from jsonb_each(j) e(k, v)), '{}'::jsonb);
end $$;

-- ================================================================ 3. the connector: update_renter (admin:write), previewed then confirmed
alter function app.api_call(text, text, jsonb, text) rename to api_call_pre5245;
create function app.api_call(p_hash text, p_tool text, p_args jsonb, p_client text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a jsonb := case when jsonb_typeof(p_args) = 'object' then p_args else '{}'::jsonb end;
  chk jsonb;
  k api_keys;
  v_args jsonb;
  v_confirm boolean;
  pv api_previews;
  v_result jsonb;
  v_after jsonb;
  v_before jsonb;
  v_target text;
begin
  if p_tool <> 'update_renter' then return app.api_call_pre5245(p_hash, p_tool, p_args, p_client); end if;
  v_args := a - 'confirm' - 'preview_id';
  v_target := left(coalesce(nullif(a ->> 'booking', ''), nullif(a ->> 'renter_id', ''), app.esign_mask_email(a ->> 'renter_email'), p_tool), 200);
  chk := app.api_key_check(p_hash, 'admin:write', p_tool, app.renter_contact_mask(v_args), p_client);
  if not (chk ->> 'ok')::boolean then return chk; end if;
  k := jsonb_populate_record(null::api_keys, chk -> 'key');
  perform app.door_begin(k.user_id, 'aal2');
  v_confirm := coalesce((a ->> 'confirm')::boolean, false);
  begin
    if not v_confirm then
      -- the dry run: done, read back, undone
      begin
        v_after := app.renter_contact_update(k.user_id, v_args);
        raise exception using errcode = 'P0001', message = 'cc_preview_undo';
      exception when others then
        if sqlerrm <> 'cc_preview_undo' then raise; end if;
      end;
      v_before := v_after -> 'before';
      insert into api_previews (key_id, user_id, tool, args, before, after)
      values (k.id, k.user_id, p_tool, v_args, app.renter_contact_mask(v_before), app.renter_contact_mask(v_after -> 'after')) returning * into pv;
      v_result := jsonb_build_object('preview', true, 'preview_id', pv.id, 'tool', p_tool, 'expires_at', pv.created_at + interval '10 minutes',
        'before', v_before, 'after', v_after -> 'after', 'warnings', v_after -> 'warnings',
        'will_do', format('Change %s for %s (%s booking(s) kept as they are)%s.', array_to_string(array(select x from jsonb_object_keys(v_args -> 'changes') x order by x), ', '),
                          v_after ->> 'legal_name', coalesce(v_before ->> 'bookings', '0'),
                          case when (v_args -> 'changes') ? 'phone' and jsonb_typeof(v_args #> '{changes,phone}') = 'null' then '; with no phone, texts to the renter are not sent' else '' end),
        'next', 'Nothing was changed. To do it, call this tool again with exactly the same arguments plus "confirm": true and "preview_id": "' || pv.id || '".');
    else
      select * into pv from api_previews where id = case when a ->> 'preview_id' ~* '^[0-9a-f-]{36}$' then (a ->> 'preview_id')::uuid end for update;
      if pv.id is null or pv.key_id <> k.id or pv.tool <> p_tool then raise exception 'Preview first: call without confirm, then confirm with its preview_id' using errcode = '22023'; end if;
      if pv.used_at is not null then raise exception 'This preview was already used: preview again' using errcode = '22023'; end if;
      if pv.created_at < now() - interval '10 minutes' then raise exception 'This preview is more than 10 minutes old: preview again' using errcode = '22023'; end if;
      if pv.args is distinct from v_args then raise exception 'The arguments differ from the preview: preview again with these' using errcode = '22023'; end if;
      update api_previews set used_at = now() where id = pv.id;
      v_after := app.renter_contact_update(k.user_id, v_args);
      v_before := v_after -> 'before';
      v_result := jsonb_build_object('done', true, 'tool', p_tool, 'result', v_after, 'admin_path', v_after ->> 'admin_path');
    end if;
  exception when others then
    insert into api_calls (key_id, user_id, tool, target, args, ok, error, client)
    values (k.id, k.user_id, p_tool, v_target, app.renter_contact_mask(v_args), false, left(sqlerrm, 500), left(p_client, 64));
    return jsonb_build_object('ok', false, 'status', case sqlstate when 'P0002' then 404 when '42501' then 403 else 400 end, 'error', regexp_replace(sqlerrm, '^.*?ERROR:\s*', ''));
  end;
  insert into api_calls (key_id, user_id, tool, target, args, before, after, ok, client)
  values (k.id, k.user_id, case when v_confirm then p_tool else p_tool || ':preview' end, v_target, app.renter_contact_mask(v_args), app.renter_contact_mask(v_before),
          app.renter_contact_mask(v_after -> 'after'), true, left(p_client, 64));
  return jsonb_build_object('ok', true, 'result', v_result);
end $$;
select pg_temp.copy_grants('app.api_call(text, text, jsonb, text)'::regprocedure, 'app.api_call_pre5245(text, text, jsonb, text)'::regprocedure);
revoke all on function app.api_call_pre5245(text, text, jsonb, text), app.renter_contact_update(uuid, jsonb), app.renter_contact_json(uuid), app.renter_contact_mask(jsonb)
  from public, anon, authenticated;
grant execute on function app.api_call_pre5245(text, text, jsonb, text), app.renter_contact_update(uuid, jsonb), app.renter_contact_json(uuid), app.renter_contact_mask(jsonb)
  to service_role;
