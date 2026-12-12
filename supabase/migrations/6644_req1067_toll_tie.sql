-- REQ-1067 (Abbas Dec 12: "Bill the renter" for the tolls before the owner's start date)
-- 1. match_toll_candidates: a real rental that had the car wins over "before the Enrollment Date" / "after the Exit Date".
--    The owner candidate stays only when no rental, staff move or block had the car (as the Self-Managed branch already did).
-- 2. connector tie_toll: tie a toll or ticket to a chosen booking (an Admin's choice, preview then confirm). The booking must be
--    one the matcher found for the toll's time; the Admin's choice and note replace the tracker proof a low-confidence renter match needs.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6644: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

select pg_temp.patch_fn('app.match_toll_candidates(uuid, timestamptz, boolean)'::regprocedure,
$old$v_day > app.vehicle_fee_end(v.id)) then
    v_c := v_c || jsonb_build_object('kind', 'owner_outside_program', 'owner_id', v.owner_id, 'near_boundary', false, 'not_handed_over', false,
      'reason', case when v.enrollment_date is null or v_day < v.enrollment_date then 'Before the Enrollment Date' else 'After the Exit Date' end);
  else$old$,
$new$v_day > app.vehicle_fee_end(v.id)) then
    if jsonb_array_length(v_c) = 0 then
      v_c := v_c || jsonb_build_object('kind', 'owner_outside_program', 'owner_id', v.owner_id, 'near_boundary', false, 'not_handed_over', false,
        'reason', case when v.enrollment_date is null or v_day < v.enrollment_date then 'Before the Enrollment Date' else 'After the Exit Date' end);
    end if;
  else$new$);

-- an Admin's tie (set by toll_tie only) stands in for the tracker proof
select pg_temp.patch_fn('app.confirm_toll_match(uuid, uuid, jsonb)'::regprocedure,
$old$if c ->> 'kind' = 'renter' and coalesce(v_conf, 'low') <> 'high'
     and$old$,
$new$if c ->> 'kind' = 'renter' and coalesce(v_conf, 'low') <> 'high'
     and coalesce(current_setting('app.toll_tie', true), '') <> t.id::text
     and$new$);

alter function app.admin_do(uuid, text, jsonb) rename to admin_do_pre6644;
create function app.admin_do(p_admin uuid, p_action text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  t toll_tickets;
  b bookings;
  c jsonb;
  v_ref text := nullif(btrim(coalesce(p ->> 'booking', '')), '');
  v_note text := btrim(coalesce(p ->> 'note', ''));
begin
  if p_action <> 'toll_tie' then return app.admin_do_pre6644(p_admin, p_action, p); end if;
  if not app.user_runs_finance(p_admin) then raise exception 'Finance or an Admin ties a toll' using errcode = '42501'; end if;
  select * into t from toll_tickets where id = (p ->> 'id')::uuid for update;
  if t.id is null then raise exception 'Toll or ticket not found' using errcode = 'P0002'; end if;
  if t.status not in ('logged', 'matched') then raise exception 'This notice is already %', t.status using errcode = '23514'; end if;
  if t.vehicle_id is null then raise exception 'This notice has no car yet' using errcode = '22023'; end if;
  if v_ref is null then raise exception 'booking: the booking number (CC-...)' using errcode = '22023'; end if;
  if length(v_note) < 10 then raise exception 'note: why this booking pays (at least 10 characters)' using errcode = '22023'; end if;
  select * into b from bookings x where x.booking_number = v_ref or x.id::text = v_ref;
  if b.id is null then raise exception 'Booking % not found', v_ref using errcode = 'P0002'; end if;
  select x into c from jsonb_array_elements(app.match_toll_candidates(t.vehicle_id, t.occurred_at, coalesce(t.time_unknown, false)) -> 'candidates') x
   where x ->> 'booking_id' = b.id::text and x ->> 'kind' = 'renter' limit 1;
  if c is null then
    raise exception 'Booking % did not have this car at the time of the notice: it cannot be tied to it', b.booking_number using errcode = '22023';
  end if;
  perform set_config('app.toll_tie', t.id::text, true);
  perform app.confirm_toll_match(t.id, p_admin, c || jsonb_build_object('admin_note', left(v_note, 300)));
  perform set_config('app.toll_tie', '', true);
  update toll_tickets set note = left(trim(both ' ' from coalesce(note || E'\n', '') || 'Tied to ' || b.booking_number || ': ' || v_note), 2000) where id = t.id;
  return jsonb_build_object('tied', true, 'toll', t.id, 'booking', b.booking_number);
end $$;
select pg_temp.copy_grants('app.admin_do(uuid, text, jsonb)'::regprocedure, 'app.admin_do_pre6644(uuid, text, jsonb)'::regprocedure);
revoke all on function app.admin_do_pre6644(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function app.admin_do_pre6644(uuid, text, jsonb) to service_role;

alter function app.api_action(text) rename to api_action_pre6644;
create function app.api_action(p_tool text) returns jsonb
language sql immutable as $$
  select case p_tool
    when 'tie_toll' then '{"call":"admin_do","name":"toll_tie","target":"toll"}'::jsonb
    else app.api_action_pre6644(p_tool) end
$$;
select pg_temp.copy_grants('app.api_action(text)'::regprocedure, 'app.api_action_pre6644(text)'::regprocedure);
