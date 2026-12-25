-- 7664 (REQ-1376): get_owner names the owner's open applications. approve_owner_car needs the application's id, which only the
-- page /admin/applications/<id> showed, so a car could not be approved from the connector. app.api_owner_row (get_owner, and
-- the before and after of update_owner) gets "applications": each application still to decide, with its id, status, whether it
-- waits for the owner's signature, and its cars. Read only; the grants stay as they are (create or replace).
create or replace function app.api_owner_row(p_id uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select to_jsonb(o) - 'balance_carried_forward_cents' - 'registrant_identification_number' - 'corporation_number'
         || jsonb_build_object('cars', coalesce((select jsonb_agg(jsonb_build_object('vehicle_id', v.id, 'car', app.vehicle_name(v.id), 'plate', v.plate, 'status', v.status,
                                                                     'terms', case when v.supply_type = 'program_owner' then app.car_terms_json(v.id) end) order by v.created_at)
                                           from vehicles v where v.owner_id = o.id and v.retired_at is null), '[]'::jsonb),
                               'applications', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'number', a.application_number, 'status', a.status,
                                                                     'waits_for_signature', a.sign_wait_at is not null, 'sent', a.created_at,
                                                                     'cars', coalesce((select jsonb_agg(jsonb_build_object('vehicle_id', v.id, 'car', app.vehicle_name(v.id), 'status', v.status) order by v.created_at)
                                                                               from vehicle_onboardings vo join vehicles v on v.id = vo.vehicle_id where vo.application_id = a.id), '[]'::jsonb),
                                                                     'admin_path', '/admin/applications/' || a.id) order by a.created_at desc)
                                                     from owner_applications a where a.owner_id = o.id and a.status in ('new', 'waiting_on_owner')), '[]'::jsonb),
                               'referral_links', coalesce((select jsonb_agg(jsonb_build_object('referrer_owner_id', l.referrer_owner_id, 'referred_owner_id', l.referred_owner_id,
                                                                     'share_bps', l.share_bps, 'sees_cars', l.sees_cars, 'from', l.effective_from))
                                                     from owner_referral_links l where (l.referrer_owner_id = o.id or l.referred_owner_id = o.id) and l.effective_to is null), '[]'::jsonb),
                               'admin_path', '/admin/owners/' || o.id)
    from owners o where o.id = p_id
$$;
