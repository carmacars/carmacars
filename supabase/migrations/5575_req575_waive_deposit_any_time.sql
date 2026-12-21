-- 5575 (REQ-575, REQ-726; Dec 4): an Admin waives all or part of a deposit at any time, with a note.
-- The owner (Dec 3 16:20): "I can't seem to waive a deposit until booking steps are done".
-- The owner (Dec 4): where staff accepted an e-Transfer deposit below the 2x rule, waive the difference; never tell the
-- renter they owe it.
-- Before: app.booking_app_before (0019) refused a waiver unless the booking was confirmed (not a request, not waiting for
-- payment, not on the road), and the waiver was all or nothing: nothing taken, the whole deposit waived. A deposit taken
-- by e-Transfer below the 2x rule (3052) stayed "under, still owed $X" on the Money tab with no way to waive the rest.
-- Now:
--   1. The whole-deposit waiver (bookings.deposit_waived_*) is refused only on a cancelled, no-show, expired or declined
--      booking. Every path that sets it (the Money tab, the pickup forms, past trips) gets the same rule.
--   2. app.deposit_waive(p_by, p): booking, reason (5 characters or more), amount_cents (empty: all still owed). It works
--      out what is owed for the way the deposit is paid (app.deposit_state; a card deposit while card payments are off is
--      paid by e-Transfer, as app.etransfer_owed asks). Nothing taken and all of it waived: the whole-deposit waiver.
--      Otherwise the booking's deposit for every way but a credit card (bookings.debit_deposit_cents, 0262 and 3052) is
--      lowered by the amount, so the Money tab, the e-Transfer request and the pay page no longer ask for it; an open
--      e-Transfer request is lowered to what is still owed (closed when nothing is left), without a new message. A part of
--      a credit card deposit is not waived here (Edit booking sets a lower deposit). Logged in the audit log and the
--      booking history (staff only). Nothing is sent to the renter.
--   3. The door: admin_do waive_deposit (the Money tab button) runs app.deposit_waive. The connector: waive_deposit,
--      previewed, then confirmed (app.api_call).
-- No applied migration is edited. SCHEMA_MARKER 5575.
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
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '5575: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. the whole-deposit waiver at any time
select pg_temp.patch_fn('app.booking_app_before()'::regprocedure,
  $o$if old.status <> 'confirmed' or new.status <> 'confirmed' then
      raise exception 'The Deposit is waived on a confirmed booking, before handover' using errcode = '23514';$o$,
  $n$if old.status::text in ('cancelled', 'no_show', 'expired', 'declined') then
      raise exception 'A booking that is % has no deposit to waive', old.status using errcode = '23514';$n$);

-- ================================================================ 2. all or part, with a note
create function app.deposit_waive(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  d deposits;
  s jsonb;
  v_note text := nullif(btrim(coalesce(p ->> 'reason', '')), '');
  v_amount bigint := nullif(p ->> 'amount_cents', '')::bigint;
  v_method text;
  v_req bigint;
  v_taken bigint := 0;
  v_owed bigint;
  v_whole boolean;
  v_dep_left bigint;
begin
  perform app.assert_admin(p_by);
  select * into b from bookings
   where id::text = coalesce(p ->> 'booking_id', p ->> 'booking') or booking_number = upper(btrim(coalesce(p ->> 'booking', ''))) for update;
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  if v_note is null or length(v_note) < 5 then raise exception 'Say why the deposit is waived (5 characters or more)' using errcode = '22023'; end if;
  if b.deposit_waived_at is not null then raise exception 'The deposit of % is already waived', b.booking_number using errcode = '23514'; end if;
  if b.booking_type = 'owner' or coalesce(b.deposit_cents, 0) <= 0 then raise exception 'Booking % has no deposit to waive', b.booking_number using errcode = '23514'; end if;
  if b.status::text in ('cancelled', 'no_show', 'expired', 'declined') then
    raise exception 'Booking % is %: it has no deposit to waive', b.booking_number, b.status using errcode = '23514';
  end if;

  select * into d from deposits where booking_id = b.id;
  v_method := case when d.method = 'offline' and d.status not in ('pending', 'failed') then d.paid_method else b.deposit_pay_method end;
  if coalesce(v_method, 'card') = 'card' and not app.card_payments_on() then v_method := 'e_transfer'; end if;
  v_req := app.deposit_for_method(b, v_method);
  if d.id is not null and d.status in ('captured', 'held', 'settled', 'carried_forward') then v_taken := d.amount_cents; end if;
  v_owed := greatest(v_req - v_taken, 0);
  if v_owed = 0 then
    raise exception 'Nothing is owed on the deposit of %: % taken of %', b.booking_number, app.fmt_money(v_taken), app.fmt_money(v_req) using errcode = '23514';
  end if;
  v_amount := coalesce(v_amount, v_owed);
  if v_amount <= 0 then raise exception 'The amount to waive is more than $0' using errcode = '22023'; end if;
  if v_amount > v_owed then raise exception 'At most % is still owed on the deposit of %', app.fmt_money(v_owed), b.booking_number using errcode = '22023'; end if;
  v_whole := v_taken = 0 and v_amount = v_owed;

  if v_whole then
    -- the whole deposit (0019): deposit_cents becomes 0, the pickup goes without one; the trigger logs it
    update bookings set deposit_waived_at = now(), deposit_waived_by = p_by, deposit_waived_reason = left(v_note, 300) where id = b.id;
  else
    if coalesce(v_method, 'card') = 'card' then
      raise exception 'A part of a credit card deposit is not waived: waive all of it, or set a lower deposit with Edit booking' using errcode = '23514';
    end if;
    update bookings set debit_deposit_cents = v_req - v_amount, updated_at = now() where id = b.id;
    select * into b from bookings where id = b.id;
    if app.deposit_for_method(b, v_method) <> v_req - v_amount then
      raise exception 'The deposit of % by % is not set for the booking (program setting): waive it in full instead', b.booking_number, v_method using errcode = '23514';
    end if;
    perform app.log_booking_event(b.id, 'deposit_waived', b.status::text, b.status::text, null,
      format('Deposit waived in part: %s of %s (%s)', app.fmt_money(v_amount), app.fmt_money(v_req), v_note), p_by, 'staff',
      jsonb_build_object('deposit_waived_cents', v_amount, 'required_cents', v_req, 'taken_cents', v_taken, 'method', v_method, 'part', true));
    if v_taken > 0 and v_taken >= v_req - v_amount then
      perform app.resolve_tasks(array['take_deposit', 'deposit_declined'], b.id, p_by, 'Deposit waived: ' || v_note);
    end if;
  end if;
  -- an e-Transfer request already open asks only what is still owed (nothing is sent); one with nothing left is closed
  v_dep_left := coalesce((app.etransfer_owed(b.id) ->> 'deposit_cents')::bigint, 0);
  update etransfer_requests set status = 'replaced', closed_at = now()
   where booking_id = b.id and status = 'open' and deposit_cents > v_dep_left and rental_cents + v_dep_left = 0;
  update etransfer_requests set deposit_cents = v_dep_left, total_cents = rental_cents + v_dep_left
   where booking_id = b.id and status = 'open' and deposit_cents > v_dep_left;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (p_by, 'deposit_waive', 'bookings', b.id::text,
          jsonb_build_object('required_cents', v_req, 'taken_cents', v_taken, 'debit_deposit_cents', b.debit_deposit_cents),
          jsonb_build_object('waived_cents', v_amount, 'whole', v_whole, 'method', v_method, 'reason', v_note));
  return jsonb_build_object('booking_number', b.booking_number, 'waived_cents', v_amount, 'whole', v_whole, 'method', v_method,
    'required_before_cents', v_req, 'taken_cents', v_taken, 'still_owed_cents', v_owed - v_amount);
end $$;
comment on function app.deposit_waive(uuid, jsonb) is '5575 (REQ-575): an Admin waives all or part of what is owed on a deposit, at any time, with the reason. Nothing is sent to the renter.';

-- ================================================================ 3. the door (the Money tab) and the connector
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5575;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare p_ jsonb := coalesce(p, '{}'::jsonb);
begin
  if p_call = 'admin_do' and p_name = 'waive_deposit' then
    perform app.door_begin(p_user, p_aal);
    return app.deposit_waive(p_user, p_ - '_va');
  end if;
  return app.door_pre5575(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5575(uuid, text, text, text, jsonb)'::regprocedure);

alter function app.api_call(text, text, jsonb, text) rename to api_call_pre5575;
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
  if p_tool <> 'waive_deposit' then return app.api_call_pre5575(p_hash, p_tool, p_args, p_client); end if;
  v_args := a - 'confirm' - 'preview_id';
  chk := app.api_key_check(p_hash, 'admin:write', p_tool, v_args, p_client);
  if not (chk ->> 'ok')::boolean then return chk; end if;
  k := jsonb_populate_record(null::api_keys, chk -> 'key');
  perform app.door_begin(k.user_id, 'aal2');
  v_confirm := coalesce((a ->> 'confirm')::boolean, false);
  begin
    if not v_confirm then
      -- the dry run: done, read back, undone
      begin
        v_out := app.deposit_waive(k.user_id, v_args);
        raise exception using errcode = 'P0001', message = 'cc_preview_undo';
      exception when others then
        if sqlerrm <> 'cc_preview_undo' then raise; end if;
      end;
      insert into api_previews (key_id, user_id, tool, args, before, after) values (k.id, k.user_id, p_tool, v_args, '{}'::jsonb, v_out) returning * into pv;
      v_result := jsonb_build_object('preview', true, 'preview_id', pv.id, 'tool', p_tool, 'expires_at', pv.created_at + interval '10 minutes', 'would_be', v_out,
        'will_do', format('Waive %s of the deposit of %s (%s taken of %s, %s). %s Nothing is sent to the renter.',
          app.fmt_money((v_out ->> 'waived_cents')::bigint), v_out ->> 'booking_number', app.fmt_money((v_out ->> 'taken_cents')::bigint),
          app.fmt_money((v_out ->> 'required_before_cents')::bigint), v_out ->> 'method',
          case when (v_out ->> 'whole')::boolean then 'The whole deposit: the car may go out without one.' else 'Still owed after: ' || app.fmt_money((v_out ->> 'still_owed_cents')::bigint) || '.' end),
        'next', 'Nothing was changed. To do it, call this tool again with exactly the same arguments plus "confirm": true and "preview_id": "' || pv.id || '".');
    else
      select * into pv from api_previews where id = case when a ->> 'preview_id' ~* '^[0-9a-f-]{36}$' then (a ->> 'preview_id')::uuid end for update;
      if pv.id is null or pv.key_id <> k.id or pv.tool <> p_tool then raise exception 'Preview first: call without confirm, then confirm with its preview_id' using errcode = '22023'; end if;
      if pv.used_at is not null then raise exception 'This preview was already used: preview again' using errcode = '22023'; end if;
      if pv.created_at < now() - interval '10 minutes' then raise exception 'This preview is more than 10 minutes old: preview again' using errcode = '22023'; end if;
      if pv.args is distinct from v_args then raise exception 'The arguments differ from the preview: preview again with these' using errcode = '22023'; end if;
      update api_previews set used_at = now() where id = pv.id;
      v_out := app.deposit_waive(k.user_id, v_args);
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
select pg_temp.copy_grants('app.api_call(text, text, jsonb, text)'::regprocedure, 'app.api_call_pre5575(text, text, jsonb, text)'::regprocedure);

-- ================================================================ 4. privileges: the server only
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname in ('deposit_waive', 'door_pre5575', 'api_call_pre5575') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
