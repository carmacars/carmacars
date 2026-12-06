-- 5576 (REQ-575, REQ-726; Dec 4): staff ask for a deposit waiver; an Admin approves or declines it.
-- The owner (Dec 4 11:28): "Let salespeople and other staff also do it, but admin have to approve it."
-- 1. deposit_waive_requests: one open request a booking, with the amount (empty: all still owed) and the reason. Any
--    staff member (Sales, customer service, Fleet, Finance, field staff) asks from the booking's Money tab
--    (ops_do deposit_waive_request). The Admins get a To do and an alert that open the booking's Money tab.
-- 2. An Admin decides (admin_do deposit_waive_decide, the Money tab; the connector's waive_deposit_decide): approve runs
--    app.deposit_waive (5575) with the request's amount and reason and who asked; decline needs a reason. The staff
--    member who asked gets an alert with the decision. Nothing is sent to the renter either way.
-- 3. ops_read deposit_waive_requests: the requests of a booking, for the Money tab.
-- No applied migration is edited. SCHEMA_MARKER 5576.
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

-- ================================================================ 1. the requests
create table if not exists deposit_waive_requests (
  id             uuid primary key default gen_random_uuid(),
  booking_id     uuid not null references bookings (id) on delete cascade,
  amount_cents   bigint check (amount_cents is null or amount_cents > 0),
  reason         text not null check (length(btrim(reason)) >= 5),
  requested_by   uuid not null references users (id),
  requested_at   timestamptz not null default now(),
  status         text not null default 'open' check (status in ('open', 'approved', 'declined')),
  decided_by     uuid references users (id),
  decided_at     timestamptz,
  decision_note  text,
  waived_cents   bigint,
  check ((status = 'open') = (decided_at is null))
);
create unique index if not exists deposit_waive_requests_one_open on deposit_waive_requests (booking_id) where status = 'open';
create index if not exists deposit_waive_requests_requested_by_idx on deposit_waive_requests (requested_by);
create index if not exists deposit_waive_requests_decided_by_idx on deposit_waive_requests (decided_by) where decided_by is not null;
comment on table deposit_waive_requests is '5576 (REQ-575): a staff member asks an Admin to waive all or part of a deposit; the Admin approves (app.deposit_waive) or declines. Never read by a browser.';
alter table deposit_waive_requests enable row level security;
create policy admin_all on deposit_waive_requests for select to authenticated using (app.is_admin());
revoke all on deposit_waive_requests from anon, authenticated;
grant all on deposit_waive_requests to service_role;
create trigger audit_deposit_waive_requests after insert or update or delete on deposit_waive_requests for each row execute function app.audit_row();

insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description) values
  ('deposit_waive_request', 'admin', 'Approve a deposit waiver', 'high', 'none', null,
   'A staff member asks to waive all or part of a booking''s deposit (5576). Open the booking''s Money tab and approve or decline it. Done by itself when an Admin decides.')
on conflict (task_type) do nothing;

insert into staff_alert_rules (rule, label, grp, who, tier, topic, wired, fixed, hint, sort, pref_type) values
  ('deposit_waive_request', 'Deposit waiver to approve', 'Money', '{admin}', 'normal', 'payments', true, false,
   '5576: a staff member asks to waive all or part of a deposit; the alert opens the booking''s Money tab to approve or decline.', 46, 'staff_money'),
  ('deposit_waive_decided', 'Your deposit waiver request decided', 'Money', '{assigned}', 'normal', 'payments', true, false,
   '5576: an Admin approved or declined the deposit waiver you asked for.', 47, 'staff_money')
on conflict (rule) do nothing;

-- ================================================================ 2. ask, decide, read
create function app.deposit_waive_request(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  r deposit_waive_requests;
  v_note text := nullif(btrim(coalesce(p ->> 'reason', '')), '');
  v_amount bigint := nullif(p ->> 'amount_cents', '')::bigint;
  v_who text;
  d deposits;
  v_method text;
  v_taken bigint := 0;
  v_owed bigint;
begin
  if not (app.user_is_staff(p_by) or app.user_is_field(p_by)) then raise exception 'Only staff ask for a deposit waiver' using errcode = '42501'; end if;
  select * into b from bookings
   where id::text = coalesce(p ->> 'booking_id', p ->> 'booking') or booking_number = upper(btrim(coalesce(p ->> 'booking', ''))) for update;
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  if v_note is null or length(v_note) < 5 then raise exception 'Say why the deposit should be waived (5 characters or more)' using errcode = '22023'; end if;
  if v_amount is not null and v_amount <= 0 then raise exception 'The amount to waive is more than $0' using errcode = '22023'; end if;
  if b.deposit_waived_at is not null then raise exception 'The deposit of % is already waived', b.booking_number using errcode = '23514'; end if;
  if b.booking_type = 'owner' or coalesce(b.deposit_cents, 0) <= 0 or b.status::text in ('cancelled', 'no_show', 'expired', 'declined') then
    raise exception 'Booking % has no deposit to waive', b.booking_number using errcode = '23514';
  end if;
  -- what is still owed, as app.deposit_waive (5575) works it out, so an Admin is not asked for what cannot be waived
  select * into d from deposits where booking_id = b.id;
  v_method := case when d.method = 'offline' and d.status not in ('pending', 'failed') then d.paid_method else b.deposit_pay_method end;
  if coalesce(v_method, 'card') = 'card' and not app.card_payments_on() then v_method := 'e_transfer'; end if;
  if d.id is not null and d.status in ('captured', 'held', 'settled', 'carried_forward') then v_taken := d.amount_cents; end if;
  v_owed := greatest(app.deposit_for_method(b, v_method) - v_taken, 0);
  if v_owed = 0 then raise exception 'Nothing is owed on the deposit of %', b.booking_number using errcode = '23514'; end if;
  if v_amount > v_owed then raise exception 'At most % is still owed on the deposit of %', app.fmt_money(v_owed), b.booking_number using errcode = '22023'; end if;
  if coalesce(v_method, 'card') = 'card' and (v_taken > 0 or coalesce(v_amount, v_owed) < v_owed) then
    raise exception 'A part of a credit card deposit is not waived: ask for all of it' using errcode = '23514';
  end if;
  if exists (select 1 from deposit_waive_requests x where x.booking_id = b.id and x.status = 'open') then
    raise exception 'A deposit waiver for % already waits for an Admin', b.booking_number using errcode = '23514';
  end if;
  insert into deposit_waive_requests (booking_id, amount_cents, reason, requested_by) values (b.id, v_amount, left(v_note, 300), p_by) returning * into r;
  select coalesce(u.full_name, 'A staff member') into v_who from users u where u.id = p_by;
  perform app.log_booking_event(b.id, 'adjusted', b.status::text, b.status::text, null,
    format('Deposit waiver asked by %s: %s (%s). Waiting for an Admin.', v_who, coalesce(app.fmt_money(v_amount), 'all still owed'), v_note), p_by, 'staff',
    jsonb_build_object('deposit_waive_request', r.id));
  perform app.raise_task(p_type => 'deposit_waive_request', p_title => 'Approve a deposit waiver: ' || b.booking_number,
    p_detail => format('%s asks to waive %s of the deposit: %s. Open the Money tab to approve or decline.', v_who, coalesce(app.fmt_money(v_amount), 'all that is still owed'), v_note),
    p_booking => b.id, p_vehicle => b.vehicle_id, p_renter => b.renter_id, p_related_table => 'deposit_waive_requests', p_related_id => r.id,
    p_priority => 'high', p_dedupe => 'deposit_waive_request:' || r.id, p_queue => 'admin');
  perform app.staff_alert('deposit_waive_request', 'booking', b.id, 'waive_ask:' || r.id,
    format('Deposit waiver to approve: %s', b.booking_number),
    format('%s asks to waive %s: %s', v_who, coalesce(app.fmt_money(v_amount), 'all still owed'), v_note),
    jsonb_build_object('path_admin', '/admin/bookings/' || b.booking_number || '?tab=money'));
  return jsonb_build_object('id', r.id, 'booking_number', b.booking_number, 'status', r.status);
end $$;

create function app.deposit_waive_decide(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r deposit_waive_requests;
  b bookings;
  v_approve boolean := coalesce((p ->> 'approve')::boolean, false);
  v_note text := nullif(btrim(coalesce(p ->> 'reason', '')), '');
  v_out jsonb;
  v_who text;
begin
  perform app.assert_admin(p_by);
  select * into r from deposit_waive_requests where id = case when p ->> 'request' ~* '^[0-9a-f-]{36}$' then (p ->> 'request')::uuid end for update;
  if r.id is null then
    -- the connector names the booking: its open request
    select x.* into r from deposit_waive_requests x join bookings bb on bb.id = x.booking_id
     where x.status = 'open' and bb.booking_number = upper(btrim(coalesce(p ->> 'booking', ''))) for update of x;
  end if;
  if r.id is null then raise exception 'Deposit waiver request not found' using errcode = 'P0002'; end if;
  if r.status <> 'open' then raise exception 'This request was already %', r.status using errcode = '23514'; end if;
  select * into b from bookings where id = r.booking_id;
  select coalesce(u.full_name, 'a staff member') into v_who from users u where u.id = r.requested_by;
  if v_approve then
    v_out := app.deposit_waive(p_by, jsonb_build_object('booking_id', r.booking_id, 'amount_cents', r.amount_cents,
                                                       'reason', left('Asked by ' || v_who || coalesce(' (' || v_note || ')', '') || ': ' || r.reason, 300)));
    update deposit_waive_requests set status = 'approved', decided_by = p_by, decided_at = now(), decision_note = v_note,
           waived_cents = (v_out ->> 'waived_cents')::bigint where id = r.id;
  else
    if v_note is null or length(v_note) < 5 then raise exception 'Say why it is declined (5 characters or more)' using errcode = '22023'; end if;
    update deposit_waive_requests set status = 'declined', decided_by = p_by, decided_at = now(), decision_note = v_note where id = r.id;
    perform app.log_booking_event(b.id, 'adjusted', b.status::text, b.status::text, null,
      format('Deposit waiver asked by %s declined: %s', v_who, v_note), p_by, 'staff', jsonb_build_object('deposit_waive_request', r.id));
  end if;
  perform app.resolve_tasks(array['deposit_waive_request'], b.id, p_by,
    'Deposit waiver ' || case when v_approve then 'approved' else 'declined: ' || v_note end);
  perform app.staff_alert('deposit_waive_decided', 'booking', b.id, 'waive_decided:' || r.id,
    format('Deposit waiver %s: %s', case when v_approve then 'approved' else 'declined' end, b.booking_number),
    case when v_approve then format('%s of the deposit waived.', app.fmt_money((v_out ->> 'waived_cents')::bigint)) else 'Declined: ' || v_note end,
    jsonb_build_object('assigned_to', r.requested_by, 'path_admin', '/admin/bookings/' || b.booking_number || '?tab=money',
                       'path_staff', '/staff/bookings/' || b.booking_number || '?tab=money'));
  return jsonb_build_object('id', r.id, 'booking_number', b.booking_number, 'status', case when v_approve then 'approved' else 'declined' end, 'waive', v_out);
end $$;

create function app.deposit_waive_requests_view(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if not (app.user_is_staff(p_by) or app.user_is_field(p_by)) then raise exception 'Staff only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'amount_cents', x.amount_cents, 'reason', x.reason, 'status', x.status,
            'requested_at', x.requested_at, 'requested_by', (select u.full_name from users u where u.id = x.requested_by),
            'decided_at', x.decided_at, 'decided_by', (select u.full_name from users u where u.id = x.decided_by),
            'decision_note', x.decision_note, 'waived_cents', x.waived_cents) order by x.requested_at desc)
     from deposit_waive_requests x join bookings b on b.id = x.booking_id
    where b.id::text = coalesce(p ->> 'booking_id', p ->> 'booking') or b.booking_number = upper(btrim(coalesce(p ->> 'booking', '')))), '[]'::jsonb);
end $$;

-- ================================================================ 3. the door and the connector
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5576;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare p_ jsonb := coalesce(p, '{}'::jsonb);
begin
  if (p_call in ('ops_read', 'va_read', 'admin_read', 'field_read') and p_name = 'deposit_waive_requests')
     or (p_call in ('ops_do', 'va_do', 'admin_do', 'field_do') and p_name = 'deposit_waive_request')
     or (p_call = 'admin_do' and p_name = 'deposit_waive_decide') then
    if p_user is not null and app.staff_is_member(p_user) and not app.staff_fully_onboarded(p_user) then
      raise exception 'Finish your onboarding first: the academy, your staff agreement, then the WhatsApp groups (Welcome shows the next step)' using errcode = '42501';
    end if;
    if p_ ? '_va' then perform set_config('app.va_active', coalesce(p_ ->> '_va', ''), true); end if;
    p_ := p_ - '_va';
    perform app.door_begin(p_user, p_aal);
    return case p_name
      when 'deposit_waive_requests' then app.deposit_waive_requests_view(p_user, p_)
      when 'deposit_waive_request' then app.deposit_waive_request(p_user, p_)
      else app.deposit_waive_decide(p_user, p_) end;
  end if;
  return app.door_pre5576(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5576(uuid, text, text, text, jsonb)'::regprocedure);

-- the connector's waive_deposit_decide: the 5575 two-step wrapper, for this tool
alter function app.api_call(text, text, jsonb, text) rename to api_call_pre5576;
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
  v_target text := left(coalesce(nullif(a ->> 'booking', ''), p_tool), 200);
begin
  if p_tool <> 'waive_deposit_decide' then return app.api_call_pre5576(p_hash, p_tool, p_args, p_client); end if;
  v_args := a - 'confirm' - 'preview_id';
  chk := app.api_key_check(p_hash, 'admin:write', p_tool, v_args, p_client);
  if not (chk ->> 'ok')::boolean then return chk; end if;
  k := jsonb_populate_record(null::api_keys, chk -> 'key');
  perform app.door_begin(k.user_id, 'aal2');
  v_confirm := coalesce((a ->> 'confirm')::boolean, false);
  begin
    if not v_confirm then
      begin
        v_out := app.deposit_waive_decide(k.user_id, v_args);
        raise exception using errcode = 'P0001', message = 'cc_preview_undo';
      exception when others then
        if sqlerrm <> 'cc_preview_undo' then raise; end if;
      end;
      insert into api_previews (key_id, user_id, tool, args, before, after) values (k.id, k.user_id, p_tool, v_args, '{}'::jsonb, v_out) returning * into pv;
      v_result := jsonb_build_object('preview', true, 'preview_id', pv.id, 'tool', p_tool, 'expires_at', pv.created_at + interval '10 minutes', 'would_be', v_out,
        'will_do', case when v_out ->> 'status' = 'approved'
            then format('Approve the deposit waiver of %s: %s waived. The staff member who asked is told. Nothing is sent to the renter.', v_out ->> 'booking_number', app.fmt_money((v_out #>> '{waive,waived_cents}')::bigint))
            else format('Decline the deposit waiver of %s. The staff member who asked is told.', v_out ->> 'booking_number') end,
        'next', 'Nothing was changed. To do it, call this tool again with exactly the same arguments plus "confirm": true and "preview_id": "' || pv.id || '".');
    else
      select * into pv from api_previews where id = case when a ->> 'preview_id' ~* '^[0-9a-f-]{36}$' then (a ->> 'preview_id')::uuid end for update;
      if pv.id is null or pv.key_id <> k.id or pv.tool <> p_tool then raise exception 'Preview first: call without confirm, then confirm with its preview_id' using errcode = '22023'; end if;
      if pv.used_at is not null then raise exception 'This preview was already used: preview again' using errcode = '22023'; end if;
      if pv.created_at < now() - interval '10 minutes' then raise exception 'This preview is more than 10 minutes old: preview again' using errcode = '22023'; end if;
      if pv.args is distinct from v_args then raise exception 'The arguments differ from the preview: preview again with these' using errcode = '22023'; end if;
      update api_previews set used_at = now() where id = pv.id;
      v_out := app.deposit_waive_decide(k.user_id, v_args);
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
select pg_temp.copy_grants('app.api_call(text, text, jsonb, text)'::regprocedure, 'app.api_call_pre5576(text, text, jsonb, text)'::regprocedure);

-- ================================================================ 4. privileges: the server only
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname in ('deposit_waive_request', 'deposit_waive_decide', 'deposit_waive_requests_view', 'door_pre5576', 'api_call_pre5576') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
