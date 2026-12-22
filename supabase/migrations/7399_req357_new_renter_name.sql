-- 7399 (REQ-357; owner: "every form is getting auto filled with every single field done right?"): a renter who made an account and has not
-- booked yet has no renters row, so their first request opened with an empty name although they typed it at sign-up. public.server_request_profile
-- now falls back to the account (users): its name, email, phone and channel. A renters row, also a blocked or merged one, is used as before, and
-- an account without the renter role (staff, owner) still gets nothing.
-- SCHEMA_MARKER 7399. No applied migration is edited. create or replace keeps the grants (service_role only).
create or replace function public.server_request_profile(p_user uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when exists (select 1 from renters r where r.user_id = p_user) then
    (select app.renter_profile_fill(r.id, false) from renters r where r.user_id = p_user and r.merged_into is null and not r.is_blocked limit 1)
  else
    (select jsonb_build_object('renter_id', null, 'legal_name', btrim(u.full_name),
              'first', app.name_parts(u.full_name) ->> 'first', 'last', app.name_parts(u.full_name) ->> 'last',
              'date_of_birth', null, 'email', u.email, 'mobile', u.phone, 'notify_channel', u.notify_channel, 'address', null, 'licence', null, 'drivers', '[]'::jsonb,
              'stale', jsonb_build_object('licence_expired', false, 'address_old', false, 'address_max_months', (app.settings()).profile_address_max_months))
       from users u where u.id = p_user and nullif(btrim(u.full_name), '') is not null and position('@' in u.full_name) = 0
        and exists (select 1 from user_roles ur where ur.user_id = u.id and ur.role = 'renter'))
  end
$$;
