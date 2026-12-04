-- 5802 (REQ-462). Keeping the whole deposit needs a reason from a list, plus Other with its own words (the owner: "there should
-- be a dropdown of reasons to keep deposits as well as other"). The Admin door action deposit_keep_whole (0155) now refuses
-- without a reason_code from app.deposit_keep_reasons(); Other also needs words (3 characters or more). The line on the
-- renter's statement says the reason, and its supporting_refs keep the code. Mileage overage is billed to its own booking by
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
  v_out := app.deposit_keep_whole_pre5802(p_by, (p - 'reason_detail') || jsonb_build_object('reason', v_label || coalesce(': ' || v_detail, '')));
  update booking_line_items
     set description = case when v_code = 'damage' then 'Damage: ' || coalesce(v_detail, v_label) else v_label || coalesce(': ' || v_detail, '') end,
         supporting_refs = supporting_refs || jsonb_build_object('reason_code', v_code)
   where id = (v_out ->> 'line_item_id')::uuid;
  return v_out || jsonb_build_object('reason_code', v_code);
end $$;
revoke all on function app.deposit_keep_whole(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.deposit_keep_whole(uuid, jsonb) to service_role;
