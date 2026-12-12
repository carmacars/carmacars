-- 6394 (REQ-999, owner Dec 11 2026): every text, call and email is tied to its booking.
-- The owner: "Please make sure to finish linking every single card payment to a booking, and also make sure all the transfers
-- are connected to bookings, and all of the QUO messages and calls, and possibly emails as well, are connected to bookings,
-- and everything is recorded properly."
--   1. inbound_emails: every email to the company's inboxes (rent@ is forwarded to in.carmacars.ca) is kept, card and ID
--      numbers taken out (app.comms_redact), and matched by itself: a booking number (CC-#####) in the subject or text, the
--      sender's email (renter, then owner), and the renter's current booking. Written by public.server_inbound_email_store
--      from /api/inbound/store; a message id is kept once. An e-Transfer notice is kept as automatic (its money goes to
--      etransfer_receipts through the same route).
--   2. app.comms_link (door ops_do comms_link): staff tie a phone conversation (a number nobody knew, for example a payer who
--      is not the renter) or an email to a renter, an owner or a booking; move one call or text, or one email, to another
--      booking; or mark it "not a customer" with a reason. Admins, customer service, Sales and Fleet (app.assert_phone_staff).
--   3. app.comms_unmatched (door ops_read comms_unmatched): the Unmatched list, phone conversations and emails from the last
--      30 days (up to 90) that are tied to nobody, not automatic and not marked.
--   4. app.comms_list shows the emails received; the connector gets list_unmatched_comms and link_comms (preview, confirm).
-- No applied migration is edited: app.door and app.api_call are wrapped (_pre6394); app.comms_list is patched in place.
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

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then
    raise exception '6394: the text to change was not found in %: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. the emails received
create table inbound_emails (
  id           uuid primary key default gen_random_uuid(),
  message_id   text not null unique check (char_length(message_id) between 1 and 300),
  from_address text not null check (char_length(from_address) <= 320),
  from_name    text check (char_length(from_name) <= 200),
  to_address   text check (char_length(to_address) <= 320),
  subject      text check (char_length(subject) <= 500),
  body         text check (char_length(body) <= 20000),
  received_at  timestamptz not null default now(),
  automated    boolean not null default false,
  renter_id    uuid references renters (id) on delete set null,
  owner_id     uuid references owners (id) on delete set null,
  booking_id   uuid references bookings (id) on delete set null,
  match_how    text check (match_how in ('booking_number', 'renter_email', 'owner_email', 'staff')),
  linked_by    uuid references users (id) on delete set null,
  linked_at    timestamptz,
  created_at   timestamptz not null default now()
);
create index inbound_emails_received_idx on inbound_emails (received_at desc);
create index inbound_emails_from_idx on inbound_emails (lower(from_address));
create index inbound_emails_renter_idx on inbound_emails (renter_id);
create index inbound_emails_owner_idx on inbound_emails (owner_id);
create index inbound_emails_booking_idx on inbound_emails (booking_id);
create index inbound_emails_linked_by_idx on inbound_emails (linked_by);
comment on table inbound_emails is 'Emails received at the company inboxes (6394, REQ-999), card and ID numbers taken out, each tied to a renter, owner and booking by itself or by staff (app.comms_link).';
alter table inbound_emails enable row level security;
create policy admin_all on inbound_emails for all to authenticated using (app.is_admin()) with check (app.is_admin());
create trigger audit_inbound_emails after update or delete on inbound_emails for each row execute function app.audit_row();
revoke all on inbound_emails from public, anon, authenticated;
grant all on inbound_emails to service_role;

-- what staff marked "not a customer" (a phone conversation or an email), so it leaves the Unmatched list
create table comms_reviewed (
  kind      text not null check (kind in ('thread', 'email')),
  item_id   uuid not null,
  reason    text not null check (char_length(btrim(reason)) between 1 and 300),
  marked_by uuid references users (id) on delete set null,
  marked_at timestamptz not null default now(),
  primary key (kind, item_id)
);
create index comms_reviewed_marked_by_idx on comms_reviewed (marked_by);
comment on table comms_reviewed is 'Phone conversations and emails marked "not a customer" on the Unmatched list (6394, REQ-999).';
alter table comms_reviewed enable row level security;
create policy admin_all on comms_reviewed for all to authenticated using (app.is_admin()) with check (app.is_admin());
create trigger audit_comms_reviewed after insert or update or delete on comms_reviewed for each row execute function app.audit_row();
revoke all on comms_reviewed from public, anon, authenticated;
grant all on comms_reviewed to service_role;

-- p: {message_id, from, name?, to?, subject?, body?, received_at?, automated?}
create function app.inbound_email_store(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_ref text := left(btrim(coalesce(p ->> 'message_id', '')), 300);
  v_from text := lower(left(btrim(coalesce(p ->> 'from', '')), 320));
  v_subject text := left(app.comms_redact(nullif(btrim(coalesce(p ->> 'subject', '')), '')), 500);
  v_body text := left(app.comms_redact(nullif(btrim(coalesce(p ->> 'body', '')), '')), 20000);
  v_auto boolean := coalesce((p ->> 'automated')::boolean, false) or app.sender_is_automated(lower(btrim(coalesce(p ->> 'from', ''))), null);
  v_num text;
  v_b uuid;
  v_r uuid;
  v_o uuid;
  v_how text;
  v_id uuid;
begin
  if v_ref = '' then raise exception 'message_id: the email''s message id' using errcode = '22023'; end if;
  if v_from !~ '^[^@\s]+@[^@\s]+$' then raise exception 'from: the sender''s email address' using errcode = '22023'; end if;
  select e.id into v_id from inbound_emails e where e.message_id = v_ref;
  if v_id is not null then return jsonb_build_object('id', v_id, 'stored', false); end if;
  if not v_auto then
    v_num := upper((regexp_match(coalesce(v_subject, '') || ' ' || coalesce(v_body, ''), '\m(CC-\d{4,6})\M', 'i'))[1]);
    if v_num is not null then select b.id, b.renter_id into v_b, v_r from bookings b where b.booking_number = v_num; end if;
    if v_b is not null then v_how := 'booking_number'; end if;
    if v_r is null then
      v_r := app.comms_renter(v_from, null);
      if v_r is not null then v_how := coalesce(v_how, 'renter_email'); v_b := coalesce(v_b, app.phone_current_booking(v_r)); end if;
    end if;
    if v_r is null and v_b is null then
      select o.id into v_o from owners o left join users u on u.id = o.user_id where lower(o.email) = v_from or lower(u.email) = v_from order by o.created_at limit 1;
      if v_o is not null then v_how := 'owner_email'; end if;
    end if;
  end if;
  insert into inbound_emails (message_id, from_address, from_name, to_address, subject, body, received_at, automated, renter_id, owner_id, booking_id, match_how)
  values (v_ref, v_from, left(nullif(btrim(coalesce(p ->> 'name', '')), ''), 200), left(lower(nullif(btrim(coalesce(p ->> 'to', '')), '')), 320), v_subject, v_body,
          coalesce(nullif(p ->> 'received_at', '')::timestamptz, now()), v_auto, v_r, v_o, v_b, v_how)
  on conflict (message_id) do nothing
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'stored', v_id is not null, 'matched', v_how, 'booking_number', (select b.booking_number from bookings b where b.id = v_b));
end $$;
revoke all on function app.inbound_email_store(jsonb) from public, anon, authenticated;
grant execute on function app.inbound_email_store(jsonb) to service_role;
create function public.server_inbound_email_store(p jsonb) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.inbound_email_store(p) $$;
revoke all on function public.server_inbound_email_store(jsonb) from public, anon, authenticated;
grant execute on function public.server_inbound_email_store(jsonb) to service_role;

-- ================================================================ 2. tie or move one
-- p: {kind: thread | activity | email, id, booking? (CC-... or id), renter? (id, user id, email or phone), owner_id?,
--     dismiss?: true, reason?}
create function app.comms_link(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_kind text := lower(btrim(coalesce(p ->> 'kind', '')));
  v_id uuid := case when p ->> 'id' ~* '^[0-9a-f-]{36}$' then (p ->> 'id')::uuid end;
  v_b uuid := app.comms_booking(p ->> 'booking');
  v_r uuid;
  v_o uuid := case when p ->> 'owner_id' ~* '^[0-9a-f-]{36}$' then (p ->> 'owner_id')::uuid end;
  v_dismiss boolean := coalesce((p ->> 'dismiss')::boolean, false);
  v_reason text := nullif(btrim(coalesce(p ->> 'reason', '')), '');
  t phone_threads;
  a phone_activity;
  e inbound_emails;
  v_old uuid;
  v_before jsonb;
  v_after jsonb;
begin
  perform app.assert_phone_staff(p_by);
  if v_kind not in ('thread', 'activity', 'email') then raise exception 'kind: thread, activity or email' using errcode = '22023'; end if;
  if v_id is null then raise exception 'id: the conversation, call, text or email' using errcode = '22023'; end if;
  if nullif(p ->> 'booking', '') is not null and v_b is null then raise exception 'No booking %', p ->> 'booking' using errcode = 'P0002'; end if;
  if v_dismiss then
    if v_kind = 'activity' then raise exception 'Mark the whole conversation, not one call or text' using errcode = '22023'; end if;
    if v_reason is null then raise exception 'Say why it is not a customer' using errcode = '22023'; end if;
    if v_kind = 'thread' and not exists (select 1 from phone_threads x where x.id = v_id) then raise exception 'That conversation is no longer kept' using errcode = 'P0002'; end if;
    if v_kind = 'email' and not exists (select 1 from inbound_emails x where x.id = v_id) then raise exception 'That email is no longer kept' using errcode = 'P0002'; end if;
    insert into comms_reviewed (kind, item_id, reason, marked_by) values (v_kind, v_id, left(v_reason, 300), p_by)
    on conflict (kind, item_id) do update set reason = excluded.reason, marked_by = excluded.marked_by, marked_at = now();
    insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
    values (p_by, 'comms_not_customer', case v_kind when 'thread' then 'phone_threads' else 'inbound_emails' end, v_id::text, jsonb_build_object('reason', left(v_reason, 300)));
    return jsonb_build_object('ok', true, 'kind', v_kind, 'id', v_id, 'not_a_customer', true);
  end if;
  v_r := case when v_b is not null then (select b.renter_id from bookings b where b.id = v_b) else app.comms_renter(p ->> 'renter', null) end;
  if nullif(p ->> 'renter', '') is not null and v_b is null and v_r is null then raise exception 'No renter matches %', left(p ->> 'renter', 80) using errcode = 'P0002'; end if;
  if v_o is not null and not exists (select 1 from owners o where o.id = v_o) then raise exception 'Owner not found' using errcode = 'P0002'; end if;
  if v_r is null and v_o is null then raise exception 'Choose a booking, a renter or an owner' using errcode = '22023'; end if;

  if v_kind = 'thread' then
    select * into t from phone_threads where id = v_id for update;
    if t.id is null then raise exception 'That conversation is no longer kept' using errcode = 'P0002'; end if;
    v_before := to_jsonb(t) - 'last_preview';
    v_old := t.booking_id;
    if v_r is not null then
      update phone_threads set renter_id = v_r, owner_id = null, match_kind = 'renter', manual = true, linked_by = p_by, linked_at = now(),
             name = coalesce((select r.legal_name from renters r where r.id = v_r), name), booking_id = coalesce(v_b, app.phone_current_booking(v_r))
       where id = t.id returning * into t;
    else
      update phone_threads set owner_id = v_o, renter_id = null, match_kind = 'owner', manual = true, linked_by = p_by, linked_at = now(), booking_id = null,
             name = coalesce((select o.legal_name from owners o where o.id = v_o), name)
       where id = t.id returning * into t;
    end if;
    -- the conversation so far follows the link; a booking chosen here also takes the calls and texts that had none or the old one
    update phone_activity set renter_id = t.renter_id, owner_id = t.owner_id,
           booking_id = case when v_b is not null and (booking_id is null or booking_id is not distinct from v_old) then v_b else coalesce(booking_id, t.booking_id) end
     where thread_id = t.id;
    delete from comms_reviewed where kind = 'thread' and item_id = t.id;
    v_after := to_jsonb(t) - 'last_preview';
  elsif v_kind = 'activity' then
    if v_b is null then raise exception 'Choose the booking to move it to' using errcode = '22023'; end if;
    select * into a from phone_activity where id = v_id for update;
    if a.id is null then raise exception 'That call or text is no longer kept' using errcode = 'P0002'; end if;
    v_before := jsonb_build_object('booking_id', a.booking_id, 'renter_id', a.renter_id);
    update phone_activity set booking_id = v_b, renter_id = v_r where id = a.id;
    v_after := jsonb_build_object('booking_id', v_b, 'renter_id', v_r);
  else
    select * into e from inbound_emails where id = v_id for update;
    if e.id is null then raise exception 'That email is no longer kept' using errcode = 'P0002'; end if;
    v_before := jsonb_build_object('booking_id', e.booking_id, 'renter_id', e.renter_id, 'owner_id', e.owner_id);
    update inbound_emails set renter_id = v_r, owner_id = case when v_r is null then v_o end,
           booking_id = coalesce(v_b, case when v_r is not null then app.phone_current_booking(v_r) end),
           match_how = 'staff', linked_by = p_by, linked_at = now()
     where id = e.id returning * into e;
    delete from comms_reviewed where kind = 'email' and item_id = e.id;
    v_after := jsonb_build_object('booking_id', e.booking_id, 'renter_id', e.renter_id, 'owner_id', e.owner_id);
  end if;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (p_by, 'comms_link', case v_kind when 'thread' then 'phone_threads' when 'activity' then 'phone_activity' else 'inbound_emails' end, v_id::text, v_before, v_after);
  return jsonb_build_object('ok', true, 'kind', v_kind, 'id', v_id,
    'renter', (select r.legal_name from renters r where r.id = coalesce((v_after ->> 'renter_id')::uuid, v_r)),
    'owner', (select o.legal_name from owners o where o.id = coalesce((v_after ->> 'owner_id')::uuid, v_o)),
    'booking_number', (select b.booking_number from bookings b where b.id = coalesce((v_after ->> 'booking_id')::uuid, v_b)));
end $$;
revoke all on function app.comms_link(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.comms_link(uuid, jsonb) to service_role;

-- ================================================================ 3. the Unmatched list
-- p: {days? (default 30, up to 90)}
create function app.comms_unmatched(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_days integer := least(greatest(coalesce(nullif(p ->> 'days', '')::integer, 30), 1), 90);
  v_since timestamptz := now() - make_interval(days => v_days);
begin
  perform app.assert_phone_staff(p_by);
  return jsonb_build_object('days', v_days,
    'threads', coalesce((select jsonb_agg(x.j order by x.at desc) from (
      select t.last_at at, jsonb_build_object('id', t.id, 'number', t.number, 'name', t.name, 'last_at', t.last_at,
               'last_direction', t.last_direction, 'preview', app.comms_redact(left(t.last_preview, 200)),
               'calls', (select count(*) from phone_activity a where a.thread_id = t.id and a.kind = 'call' and a.started_at >= v_since),
               'texts', (select count(*) from phone_activity a where a.thread_id = t.id and a.kind = 'text' and a.started_at >= v_since)) j
        from phone_threads t
       where t.match_kind = 'unknown' and t.renter_id is null and t.owner_id is null and t.lead_id is null and t.staff_user_id is null
         and t.booking_id is null and not coalesce(t.automated, false) and t.last_at >= v_since
         and not exists (select 1 from comms_reviewed c where c.kind = 'thread' and c.item_id = t.id)
       order by t.last_at desc limit 200) x), '[]'::jsonb),
    'emails', coalesce((select jsonb_agg(x.j order by x.at desc) from (
      select e.received_at at, jsonb_build_object('id', e.id, 'from', e.from_address, 'name', e.from_name, 'to', e.to_address,
               'subject', e.subject, 'preview', left(e.body, 300), 'received_at', e.received_at) j
        from inbound_emails e
       where e.renter_id is null and e.owner_id is null and e.booking_id is null and not e.automated and e.received_at >= v_since
         and not exists (select 1 from comms_reviewed c where c.kind = 'email' and c.item_id = e.id)
       order by e.received_at desc limit 200) x), '[]'::jsonb));
end $$;
revoke all on function app.comms_unmatched(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.comms_unmatched(uuid, jsonb) to service_role;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6394;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call in ('ops_read', 'va_read', 'admin_read') and p_name = 'comms_unmatched' then
    perform app.door_begin(p_user, p_aal);
    return app.comms_unmatched(p_user, coalesce(p, '{}'::jsonb) - '_va');
  elsif p_call in ('ops_do', 'va_do', 'admin_do') and p_name = 'comms_link' then
    perform app.door_begin(p_user, p_aal);
    return app.comms_link(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  return app.door_pre6394(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6394(uuid, text, text, text, jsonb)'::regprocedure);

-- ================================================================ 4. a renter's comms show the emails received
select pg_temp.patch_fn('app.comms_list(jsonb)'::regprocedure,
$o$    union all
    -- the website chat and portal messages$o$,
$n$    union all
    -- 6394 (REQ-999): the emails received at the company inboxes
    select ie.received_at, 'email:' || ie.id, jsonb_build_object('kind', 'email', 'id', ie.id, 'at', ie.received_at, 'channel', 'email',
        'direction', 'in', 'from', ie.from_address, 'to', ie.to_address, 'sender', coalesce(ie.from_name, 'renter'),
        'subject', ie.subject, 'template', null, 'status', 'received', 'provider', 'inbox',
        'body', left(ie.body, 4000), 'booking_number', (select b.booking_number from bookings b where b.id = ie.booking_id))
      from inbound_emails ie
     where 'email' = any (v_kinds) and not ie.automated
       and (ie.renter_id = v_r or ie.booking_id = any (v_bks) or lower(ie.from_address) = any (v_emails))
    union all
    -- the website chat and portal messages$n$);

-- ================================================================ 5. the connector
create function app.api_6394_run(p_by uuid, p_tool text, a jsonb) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$
  select case p_tool
    when 'list_unmatched_comms' then app.comms_unmatched(p_by, a)
    when 'link_comms' then app.comms_link(p_by, a) end
$$;
revoke all on function app.api_6394_run(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function app.api_6394_run(uuid, text, jsonb) to service_role;

alter function app.api_call(text, text, jsonb, text) rename to api_call_pre6394;
create function app.api_call(p_hash text, p_tool text, p_args jsonb, p_client text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a jsonb := case when jsonb_typeof(p_args) = 'object' then p_args else '{}'::jsonb end;
  v_read boolean := p_tool = 'list_unmatched_comms';
  chk jsonb;
  k api_keys;
  v_args jsonb;
  v_confirm boolean;
  pv api_previews;
  v_out jsonb;
  v_result jsonb;
  v_target text := left(coalesce(nullif(a ->> 'id', ''), p_tool), 200);
begin
  if p_tool not in ('list_unmatched_comms', 'link_comms') then return app.api_call_pre6394(p_hash, p_tool, p_args, p_client); end if;
  v_args := a - 'confirm' - 'preview_id';
  chk := app.api_key_check(p_hash, case when v_read then 'admin:read' else 'admin:write' end, p_tool, v_args, p_client);
  if not (chk ->> 'ok')::boolean then return chk; end if;
  k := jsonb_populate_record(null::api_keys, chk -> 'key');
  perform app.door_begin(k.user_id, 'aal2');
  v_confirm := coalesce((a ->> 'confirm')::boolean, false);
  begin
    if v_read then
      v_result := app.api_6394_run(k.user_id, p_tool, v_args);
    elsif not v_confirm then
      begin
        v_out := app.api_6394_run(k.user_id, p_tool, v_args);
        raise exception using errcode = 'P0001', message = 'cc_preview_undo';
      exception when others then
        if sqlerrm <> 'cc_preview_undo' then raise; end if;
      end;
      insert into api_previews (key_id, user_id, tool, args, before, after) values (k.id, k.user_id, p_tool, v_args, '{}'::jsonb, v_out) returning * into pv;
      v_result := jsonb_build_object('preview', true, 'preview_id', pv.id, 'tool', p_tool, 'expires_at', pv.created_at + interval '10 minutes', 'would_be', v_out,
        'will_do', case when coalesce((v_args ->> 'dismiss')::boolean, false)
            then format('Mark this %s "not a customer" (%s): it leaves the Unmatched list.', v_args ->> 'kind', v_args ->> 'reason')
            else format('Tie this %s to %s.', v_args ->> 'kind',
                   concat_ws(', ', 'booking ' || (v_out ->> 'booking_number'), 'renter ' || (v_out ->> 'renter'), 'owner ' || (v_out ->> 'owner'))) end,
        'next', 'Nothing was changed. To do it, call this tool again with exactly the same arguments plus "confirm": true and "preview_id": "' || pv.id || '".');
    else
      select * into pv from api_previews where id = case when a ->> 'preview_id' ~* '^[0-9a-f-]{36}$' then (a ->> 'preview_id')::uuid end for update;
      if pv.id is null or pv.key_id <> k.id or pv.tool <> p_tool then raise exception 'Preview first: call without confirm, then confirm with its preview_id' using errcode = '22023'; end if;
      if pv.used_at is not null then raise exception 'This preview was already used: preview again' using errcode = '22023'; end if;
      if pv.created_at < now() - interval '10 minutes' then raise exception 'This preview is more than 10 minutes old: preview again' using errcode = '22023'; end if;
      if pv.args is distinct from v_args then raise exception 'The arguments differ from the preview: preview again with these' using errcode = '22023'; end if;
      update api_previews set used_at = now() where id = pv.id;
      v_out := app.api_6394_run(k.user_id, p_tool, v_args);
      v_result := jsonb_build_object('done', true, 'tool', p_tool, 'result', v_out);
    end if;
  exception when others then
    insert into api_calls (key_id, user_id, tool, target, args, ok, error, client)
    values (k.id, k.user_id, p_tool, v_target, v_args, false, left(sqlerrm, 500), left(p_client, 64));
    return jsonb_build_object('ok', false, 'status', case sqlstate when 'P0002' then 404 when '42501' then 403 else 400 end, 'error', regexp_replace(sqlerrm, '^.*?ERROR:\s*', ''));
  end;
  insert into api_calls (key_id, user_id, tool, target, args, after, ok, client)
  values (k.id, k.user_id, case when v_read or v_confirm then p_tool else p_tool || ':preview' end, v_target, v_args, case when v_read then null else v_out end, true, left(p_client, 64));
  return jsonb_build_object('ok', true, 'result', v_result);
end $$;
select pg_temp.copy_grants('app.api_call(text, text, jsonb, text)'::regprocedure, 'app.api_call_pre6394(text, text, jsonb, text)'::regprocedure);
revoke all on function app.api_call_pre6394(text, text, jsonb, text), app.door_pre6394(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function app.api_call_pre6394(text, text, jsonb, text), app.door_pre6394(uuid, text, text, text, jsonb) to service_role;
