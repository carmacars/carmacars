-- R50 hotfix 2 review fixes for 5245 (REQ-149). No applied migration is edited.
--  1. api_previews.args keeps no phone or email: it holds {"sha256": hash of the normalised arguments} and the confirm compares hashes.
--     (The 5245 header said the logs hold no emails or phones; this closes the one place that did.)
--  2. app.renter_edit names the other person's email masked (first letter and domain) in its error, so api_calls.error and the
--     reply hold no plain email.
--  3. app.renter_edit refuses an email any other user already uses, also for a renter with no sign-in (u2.id <> NULL was NULL).
--  4. app.signing_link_send: an empty-string mobile counts as no phone (it returned status null before).
--  5. app.api_call: a malformed confirm value is read inside the exception block, so it is logged as an error.

-- 1. the hash of the normalised arguments (jsonb text is normalised: sorted keys, one spacing)
create function app.renter_contact_args_hash(p jsonb) returns jsonb
language sql immutable set search_path = public, app, pg_temp as $$
  select jsonb_build_object('sha256', encode(sha256(convert_to(coalesce(p, '{}'::jsonb)::text, 'UTF8')), 'hex'))
$$;
revoke all on function app.renter_contact_args_hash(jsonb) from public, anon, authenticated;
grant execute on function app.renter_contact_args_hash(jsonb) to service_role;
comment on column api_previews.args is 'The previewed call''s arguments (0732); for update_renter (5246) {"sha256": hash of the arguments}, so no phone or email is kept.';
delete from api_previews where tool = 'update_renter';

-- 2 and 3. app.renter_edit (0139) with the masked email and the null-safe check
create or replace function app.renter_edit(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r renters;
  u users;
  v_before jsonb;
  v_after jsonb;
  v_email text := lower(nullif(btrim(coalesce(p ->> 'email', '')), ''));
  v_other text;
  v_warn jsonb := '[]'::jsonb;
  v_changed boolean := false;
begin
  if not app.may_edit_renter(p_by) then raise exception 'An Admin, customer service or sales corrects a renter''s details' using errcode = '42501'; end if;
  select * into r from renters where id::text = p ->> 'renter'
     or id = (select b.renter_id from bookings b where b.id::text = p ->> 'booking' or b.booking_number = upper(btrim(coalesce(p ->> 'booking', ''))))
   for update;
  if r.id is null then raise exception 'Renter not found' using errcode = 'P0002'; end if;
  select * into u from users where id = r.user_id for update;
  v_before := app.renter_snapshot(r.id);
  if p ? 'full_name' and nullif(btrim(p ->> 'full_name'), '') is null then raise exception 'The full legal name cannot be empty' using errcode = '22023'; end if;
  if p ? 'email' then
    if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email address (like name@example.com)' using errcode = '22023'; end if;
    select coalesce(r2.legal_name, u2.full_name, u2.email) into v_other from users u2 left join renters r2 on r2.user_id = u2.id
     where lower(u2.email) = v_email and u2.id is distinct from r.user_id limit 1;
    if v_other is null then
      select r2.legal_name into v_other from renters r2 where lower(r2.email) = v_email and r2.id <> r.id limit 1;
    end if;
    if v_other is not null then
      raise exception '% is already on file with %: open that renter instead (or ask an Admin to merge the two)', v_other, app.esign_mask_email(v_email) using errcode = '23505';
    end if;
    v_changed := v_email is distinct from lower(coalesce(r.email, u.email));
  end if;
  if p ? 'mobile' and nullif(regexp_replace(coalesce(p ->> 'mobile', ''), '\D', '', 'g'), '') is not null then
    select coalesce(jsonb_agg(jsonb_build_object('renter_id', r2.id, 'name', r2.legal_name)), '[]'::jsonb) into v_warn from renters r2
     where r2.id <> r.id and right(regexp_replace(coalesce(r2.mobile, ''), '\D', '', 'g'), 10) = right(regexp_replace(p ->> 'mobile', '\D', '', 'g'), 10);
  end if;
  if p ? 'date_of_birth' and nullif(p ->> 'date_of_birth', '') is not null and (p ->> 'date_of_birth')::date > current_date - interval '16 years' then
    raise exception 'Check the date of birth' using errcode = '22023';
  end if;
  update renters set
    legal_name = case when p ? 'full_name' then btrim(p ->> 'full_name') else legal_name end,
    email = case when p ? 'email' then v_email else email end,
    mobile = case when p ? 'mobile' then nullif(btrim(p ->> 'mobile'), '') else mobile end,
    date_of_birth = case when p ? 'date_of_birth' then nullif(p ->> 'date_of_birth', '')::date else date_of_birth end,
    address_line1 = case when p ? 'address_line1' then nullif(btrim(p ->> 'address_line1'), '') else address_line1 end,
    address_line2 = case when p ? 'address_line2' then nullif(btrim(p ->> 'address_line2'), '') else address_line2 end,
    city = case when p ? 'city' then nullif(btrim(p ->> 'city'), '') else city end,
    province = case when p ? 'province' then nullif(btrim(p ->> 'province'), '') else province end,
    postal_code = case when p ? 'postal_code' then upper(nullif(btrim(p ->> 'postal_code'), '')) else postal_code end,
    staff_note = case when p ? 'staff_note' then nullif(btrim(p ->> 'staff_note'), '') else staff_note end
   where id = r.id returning * into r;
  if u.id is not null then
    update users set email = case when p ? 'email' then v_email else email end,
                     full_name = case when p ? 'full_name' then btrim(p ->> 'full_name') else full_name end
     where id = u.id;
  end if;
  update drivers set full_name = r.legal_name, date_of_birth = coalesce(r.date_of_birth, date_of_birth), email = coalesce(r.email, email), mobile = coalesce(r.mobile, mobile),
         licence_number = case when p ? 'licence_number' then nullif(btrim(p ->> 'licence_number'), '') else licence_number end,
         licence_class = case when p ? 'licence_class' then upper(coalesce(nullif(btrim(p ->> 'licence_class'), ''), licence_class)) else licence_class end,
         licence_issuer = case when p ? 'licence_issuer' then coalesce(nullif(btrim(p ->> 'licence_issuer'), ''), licence_issuer) else licence_issuer end,
         licence_expiry = case when p ? 'licence_expiry' then nullif(p ->> 'licence_expiry', '')::date else licence_expiry end
   where renter_id = r.id and is_account_holder;
  -- the bookings not yet over print the corrected name, birth date and licence; unsigned agreements go to the new address
  update booking_drivers bd set full_name = d.full_name, date_of_birth = d.date_of_birth, licence_number = d.licence_number, licence_class = d.licence_class,
         licence_issuer = d.licence_issuer, licence_expiry = d.licence_expiry
    from drivers d, bookings b
   where d.id = bd.driver_id and d.renter_id = r.id and d.is_account_holder and b.id = bd.booking_id and b.status::text not in ('closed', 'cancelled', 'declined', 'expired', 'no_show');
  update rental_agreement_signers g set signer_email = r.email, signer_name = r.legal_name
    from rental_agreements a, bookings b
   where g.agreement_id = a.id and a.booking_id = b.id and b.renter_id = r.id and g.signer_role = 'renter' and g.signed_at is null and a.status = 'open';
  v_after := app.renter_snapshot(r.id);
  if v_after = v_before then return jsonb_build_object('ok', true, 'changed', false, 'warnings', v_warn); end if;
  insert into renter_edits (renter_id, edited_by, reason, before, after, email_changed) values (r.id, p_by, nullif(btrim(coalesce(p ->> 'reason', '')), ''), v_before, v_after, v_changed);
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after) values (p_by, 'renter_edit', 'renters', r.id::text, v_before, v_after);
  return jsonb_build_object('ok', true, 'changed', true, 'renter_id', r.id, 'user_id', r.user_id, 'email_changed', v_changed, 'email', r.email,
    'full_name', r.legal_name, 'warnings', v_warn, 'before', v_before, 'after', v_after);
end $$;

-- 4. the signing link by text (0130)
create or replace function app.signing_link_send(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  a rental_agreements;
  g rental_agreement_signers;
  r renters;
  v_channel text := coalesce(p ->> 'channel', 'email');
  v_mobile text;
  v_link text;
  o phone_outbox;
  v_ev bigint;
begin
  if not app.user_may_handover(p_by) then raise exception 'Not permitted' using errcode = '42501'; end if;
  select * into b from bookings where id = (p ->> 'booking')::uuid;
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  select * into a from rental_agreements where booking_id = b.id and status = 'open' order by opened_at desc limit 1;
  select * into g from rental_agreement_signers where agreement_id = a.id and signer_role = 'renter' and signed_at is null;
  if g.id is null then raise exception 'There is no rental agreement waiting for the renter''s signature' using errcode = '23514'; end if;
  select * into r from renters where id = b.renter_id;
  if v_channel = 'text' then
    v_mobile := coalesce(nullif(btrim(r.mobile), ''), nullif(btrim((select u.phone from users u where u.id = r.user_id)), ''));
    if v_mobile is null then raise exception 'The renter has no mobile number on file' using errcode = '23514'; end if;
    v_link := rtrim(coalesce((select s.site_url from site_settings s limit 1), 'https://carmacars.ca'), '/') || '/account/bookings/' || b.booking_number || '/sign';
    o := app.phone_outbox_put(v_mobile, format('CarmaCars: sign your rental agreement for booking %s here: %s', b.booking_number, v_link),
                              'staff', b.id, r.id, null, null, null, now(), 'queued', p_by);
    return jsonb_build_object('channel', 'text', 'to', v_mobile, 'status', o.status);
  end if;
  v_ev := app.emit_event('renter_agreement_ready', 'rental_agreement', a.id,
    jsonb_build_object('booking_id', b.id, 'signer_id', g.id, 'signer_role', 'renter', 'signer_name', g.signer_name, 'signer_email', g.signer_email,
                       'signer_user_id', g.user_id, 'resent_by_staff', true),
    'renter_agreement_ready:' || a.id || ':' || g.id || ':staff:' || to_char(now(), 'YYYYMMDDHH24MI'));
  return jsonb_build_object('channel', 'email', 'to', coalesce(g.signer_email, r.email), 'sent', v_ev is not null);
end $$;

-- 5. app.api_call (5245) with the hash and the confirm read inside the exception block
create or replace function app.api_call(p_hash text, p_tool text, p_args jsonb, p_client text default null) returns jsonb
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
  begin
    v_confirm := coalesce((a ->> 'confirm')::boolean, false);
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
      values (k.id, k.user_id, p_tool, app.renter_contact_args_hash(v_args), app.renter_contact_mask(v_before), app.renter_contact_mask(v_after -> 'after')) returning * into pv;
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
      if pv.args is distinct from app.renter_contact_args_hash(v_args) then raise exception 'The arguments differ from the preview: preview again with these' using errcode = '22023'; end if;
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
