-- 7696 (REQ-1387, Dec 24: field staff asked for "a check-in there like on the top" so they do not look for the booking).
-- One read: the person's own check-ins and check-outs that are still to do, late ones first, up to two weeks ahead.
-- SCHEMA_MARKER 7696.
create function app.field_check_list(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if not coalesce(app.user_is_field(p_user), false) then raise exception 'Not permitted' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', j.id, 'kind', case when j.kind in ('handover', 'delivery') then 'pickup' else 'return' end,
           'at', j.scheduled_at, 'due', app.local_date(j.scheduled_at) <= app.today(), 'late', app.local_date(j.scheduled_at) < app.today(),
           'place', j.place, 'car', app.vehicle_name(j.vehicle_id), 'plate', v.plate, 'booking_number', b.booking_number, 'renter', r.legal_name)
         order by j.scheduled_at, j.id)
    from field_jobs j join bookings b on b.id = j.booking_id join vehicles v on v.id = j.vehicle_id left join renters r on r.id = b.renter_id
   where j.assigned_to = p_user and j.status not in ('done', 'cancelled') and app.local_date(j.scheduled_at) <= app.today() + 14
     -- what already happened, or a booking that is off, is not waiting for anyone
     and ((j.kind in ('handover', 'delivery') and b.handed_over_at is null and b.status::text in ('pending_payment', 'confirmed'))
       or (j.kind in ('return_check_in', 'pickup_from_renter') and b.checked_in_at is null and b.status::text = 'on_rent'))), '[]'::jsonb);
end $$;
revoke all on function app.field_check_list(uuid) from public, anon, authenticated;
grant execute on function app.field_check_list(uuid) to service_role;

-- every staff page is one an alert may open (7534)
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $f$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7696: the text to change was not found in %: %', p_sig, p_old; end if;
  execute replace(d, p_old, p_new);
end $f$;
select pg_temp.patch_fn('app.alert_routes()'::regprocedure, $o$'^/admin$',$o$, $n$'^/admin$', '^/staff/field/check-in$',$n$);

create function pg_temp.door_add(p_branch text) returns void
language plpgsql as $f$
declare d text := pg_get_functiondef('app.door(uuid, text, text, text, jsonb)'::regprocedure);
begin
  if position(E'AS $function$\nbegin\n' in d) = 0 then raise exception 'app.door does not start with begin: add the branch by hand'; end if;
  execute replace(d, E'AS $function$\nbegin\n', E'AS $function$\nbegin\n' || p_branch);
end $f$;

select pg_temp.door_add($b$  if p_call = 'field_read' and p_name = 'check_list' then
    perform app.door_begin(p_user, p_aal);
    return app.field_check_list(p_user);
  end if;
$b$);
