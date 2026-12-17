-- 5802 (REQ-462). Keeping the whole deposit needs a reason from a list, plus Other with its own words (the owner: "there should
-- be a dropdown of reasons to keep deposits as well as other"). The Admin door action deposit_keep_whole (0155) now refuses
-- without a reason_code from app.deposit_keep_reasons(); Other also needs words (3 characters or more). The line on the
-- renter's statement, the charge and the renter's renter_extra_charge event say the reason (app.damage_charge_add takes the
-- words before it bills), and the line's supporting_refs keep the code. Mileage overage is billed to its own booking by
-- the return assessment (0020, assessment_key mileage_overage): nothing changes there, 99_req462 covers it. No applied
-- migration is edited.
create function app.deposit_keep_reasons() returns jsonb
language sql immutable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_array(
    jsonb_build_object('code', 'damage', 'label', 'Damage to the car'),
    jsonb_build_object('code', 'cleaning', 'label', 'Cleaning needed'),
    jsonb_build_object('code', 'smoking', 'label', 'Smoking or odour'),
    jsonb_build_object('code', 'missing_item', 'label', 'Missing key or item'),
    jsonb_build_object('code', 'mileage_overage', 'label', 'Mileage overage'),
    jsonb_build_object('code', 'fuel', 'label', 'Fuel or charge short'),
    jsonb_build_object('code', 'tolls_tickets', 'label', 'Tolls or tickets'),
    jsonb_build_object('code', 'other', 'label', 'Other'))
$$;
revoke all on function app.deposit_keep_reasons() from public, anon, authenticated;
grant execute on function app.deposit_keep_reasons() to service_role;

alter function app.deposit_keep_whole(uuid, jsonb) rename to deposit_keep_whole_pre5802;
revoke all on function app.deposit_keep_whole_pre5802(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.deposit_keep_whole_pre5802(uuid, jsonb) to service_role;

-- The damage charge (0155, as patched by 3270) takes the line's words from the caller, so the reason kept is on the line, on
-- the charge and on the renter's event (renter_extra_charge) from the start. Without them it is "Damage: " and the reason,
-- as before. Patched in place, so later changes to the function are kept.
create function pg_temp.patch_fn(p_sig regprocedure, p_pairs text[]) returns void
language plpgsql as $f$
declare d text := pg_get_functiondef(p_sig); i int;
begin
  for i in 1 .. array_length(p_pairs, 1) by 2 loop
    if position(p_pairs[i] in d) = 0 then raise exception '5802: the text to change was not found in %: %', p_sig, left(p_pairs[i], 120); end if;
    d := replace(d, p_pairs[i], p_pairs[i + 1]);
  end loop;
  execute d;
end $f$;
select pg_temp.patch_fn('app.damage_charge_add(uuid, jsonb)'::regprocedure, array[
  $o$  v_reason text := nullif(btrim(coalesce(p ->> 'reason', '')), '');$o$,
  $n$  v_reason text := nullif(btrim(coalesce(p ->> 'reason', '')), '');
  v_desc text := coalesce(nullif(btrim(coalesce(p ->> 'description', '')), ''), 'Damage: ' || nullif(btrim(coalesce(p ->> 'reason', '')), ''));
  v_code text := nullif(btrim(coalesce(p ->> 'reason_code', '')), '');$n$,
  $o$values (b.id, f.code, 'Damage: ' || v_reason, 1,$o$, $n$values (b.id, f.code, v_desc, 1,$n$,
  $o$'kept_whole', coalesce((p ->> 'kept_whole')::boolean, false)),$o$,
  $n$'kept_whole', coalesce((p ->> 'kept_whole')::boolean, false))
                   || case when v_code is not null then jsonb_build_object('reason_code', v_code) else '{}'::jsonb end,$n$,
  $o$format('Damage charge of %s: %s', app.fmt_money(v_amount), v_reason)$o$, $n$format('Charge of %s: %s', app.fmt_money(v_amount), v_desc)$n$,
  $o$'charge_kind', 'damage', 'line_item_id', v_line, 'charge_type', f.code,$o$,
  $n$'charge_kind', 'damage', 'line_item_id', v_line, 'charge_type', f.code, 'description', v_desc, 'reason', v_reason,$n$]);

create function app.deposit_keep_whole(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_code text := nullif(btrim(coalesce(p ->> 'reason_code', '')), '');
  v_label text;
  v_detail text := nullif(btrim(coalesce(p ->> 'reason_detail', '')), '');
  v_out jsonb;
begin
  if not app.user_is_admin(p_by) then raise exception 'An Admin keeps a deposit for damage' using errcode = '42501'; end if;
  select x ->> 'label' into v_label from jsonb_array_elements(app.deposit_keep_reasons()) x where x ->> 'code' = v_code;
  if v_label is null then raise exception 'Choose why the deposit is kept' using errcode = '22023'; end if;
  if v_code = 'other' and (v_detail is null or length(v_detail) < 3) then raise exception 'Say what the other reason is' using errcode = '22023'; end if;
  -- the words go through to the charge (damage_charge_add) before it bills and tells the renter
  v_out := app.deposit_keep_whole_pre5802(p_by, (p - 'reason_detail' - 'description') || jsonb_build_object(
    'reason', v_label || coalesce(': ' || v_detail, ''), 'reason_code', v_code,
    'description', case when v_code = 'damage' then 'Damage: ' || coalesce(v_detail, v_label) else v_label || coalesce(': ' || v_detail, '') end));
  return v_out || jsonb_build_object('reason_code', v_code);
end $$;
revoke all on function app.deposit_keep_whole(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.deposit_keep_whole(uuid, jsonb) to service_role;
