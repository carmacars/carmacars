-- REQ-1092 (owner Dec 12 14:30Z): "Every car has been confirmed with insurer at this stage."
-- REQ-1223 (Dec 19): restored. 6677 was dropped by the Dec 14 revert b29a8f7e8 of train 4z11 and never re-landed.
-- Marks every car that existed on Dec 12 2026, with no onboarding in progress, as on the fleet policy (the To do's that waited
-- for it close through app.confirm_fleet_policy). Cars added after Dec 12 are left: his words covered the fleet of that day.
-- A car with an onboarding record is left too: its enrollment sends the owner emails, so staff press Insurer confirmed.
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
     and v.created_at < timestamptz '2026-12-13 05:00+00'
     and not exists (select 1 from vehicle_onboardings o where o.vehicle_id = v.id);
  if v_admin is not null and jsonb_array_length(v_ids) > 0 then
    perform app.confirm_fleet_policy_bulk(v_admin, jsonb_build_object('vehicle_ids', v_ids, 'on', '2026-12-12', 'note', 'Confirmed by owner Dec 12'));
  end if;
end $$;
