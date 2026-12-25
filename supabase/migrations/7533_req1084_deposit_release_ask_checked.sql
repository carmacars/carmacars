-- 7533 (REQ-1084, owner Dec 12): "you should automatically be removing tickets and tools from deposits before you return the
-- deposit, if you're aware of a ticket and tool."
-- What was already live by Dec 24: the hourly job (7296) charges matched tolls and tickets, with the admin fee and HST, to the
-- deposit; app.settle_deposit takes what is billed first and refuses a release while a toll or ticket is still open.
-- What was missing: the connector's prepare_money_action checked only that a deposit release is above zero, so its Admin To do
-- could name more than is left. It now reads the same facts as the deposit screen (app.deposit_guard_facts, 0155) and refuses
-- a release while something is open, or above what is left after the charges. No money moves here, before or after.
-- No applied migration is edited: the live function is patched in place.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7533: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

create function app.deposit_release_ask_check(p_booking uuid, p_amount_cents bigint) returns void
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  f jsonb := app.deposit_guard_facts(p_booking);
  v_left bigint := coalesce((f ->> 'remaining_cents')::bigint, 0);
begin
  if coalesce((f ->> 'available_cents')::bigint, 0) <= 0 then
    raise exception 'No deposit is held on this booking: there is nothing to release' using errcode = '22023';
  end if;
  if (f ->> 'blocked')::boolean then
    raise exception 'The deposit cannot be released yet: %. An Admin can still release it on the booking''s Money tab with a written reason.',
      (select string_agg(x ->> 'label', '; ') from jsonb_array_elements(f -> 'blockers') x) using errcode = '22023';
  end if;
  if p_amount_cents > v_left then
    raise exception 'Only % of the deposit is left to release: % is held and % of charges come off it first',
      app.fmt_money(v_left), app.fmt_money((f ->> 'available_cents')::bigint), app.fmt_money((f ->> 'due_cents')::bigint) using errcode = '22023';
  end if;
end $$;
revoke all on function app.deposit_release_ask_check(uuid, bigint) from public, anon, authenticated;
grant execute on function app.deposit_release_ask_check(uuid, bigint) to service_role;

select pg_temp.patch_fn('app.api_call_pre1873(text, text, jsonb, text)'::regprocedure,
  $o$        v_before := case when v_b.id is not null then app.api_booking_row(v_b.id) end;$o$,
  $n$        if v_door ->> 'kind' = 'deposit_release' then perform app.deposit_release_ask_check(v_b.id, (v_door ->> 'amount_cents')::bigint); end if; -- 7533
        v_before := case when v_b.id is not null then app.api_booking_row(v_b.id) end;$n$);
