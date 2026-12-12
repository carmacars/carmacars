-- REQ-1092 (Abbas Dec 12 14:30Z): "Every car has been confirmed with insurer at this stage."
-- Marks every existing car with no onboarding in progress as on the fleet policy (the To do's that waited for it close through
-- app.confirm_fleet_policy). A car with an onboarding record is left: its enrollment sends the owner emails, so staff press Insurer confirmed.
do $$
declare
  v_admin uuid;
  v_ids jsonb;
begin
  select u.id into v_admin from users u where app.user_is_admin(u.id) order by u.created_at limit 1;
  select coalesce(jsonb_agg(v.id), '[]'::jsonb) into v_ids
    from vehicles v
   where not coalesce(v.on_fleet_policy, false) and v.retired_at is null and v.management_mode <> 'turo_only'
     and v.status::text not in ('exited', 'total_loss', 'declined')
     and not exists (select 1 from vehicle_onboardings o where o.vehicle_id = v.id);
  if v_admin is not null and jsonb_array_length(v_ids) > 0 then
    perform app.confirm_fleet_policy_bulk(v_admin, jsonb_build_object('vehicle_ids', v_ids, 'on', app.today()::text, 'note', 'Confirmed by Abbas Dec 12'));
  end if;
end $$;
