-- 7399 (REQ-357; owner: "every form is getting auto filled with every single field done right?"): a renter who made an account and has not
-- booked yet has no renters row, so their first request opened with an empty name although they typed it at sign-up. public.server_request_profile
-- now falls back to the account (users): its name, email, phone and channel. A renters row, also a blocked or merged one, is used as before, and
-- an account without the renter role (staff, owner) still gets nothing.
-- Section 2 (REQ-503): Sales applicants invited to a live call before 7395 keep their Wednesday slots.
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

-- ================================================================ 2. REQ-503: the Wednesday call slots stay open to Sales
-- 5504 took Sales off these slots while auto-hire is on. A Sales applicant invited to the call before 7395 and not booked yet would find none.
-- A pass from 7395 on is hired and never invited to a call, so leaving Sales on the slots changes nothing for them.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7399: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.townhall_field_slots(timestamptz)'::regprocedure,
  $o$r.staff_kind = 'field' or r.va_function is distinct from 'sales' or not coalesce((app.settings()).hiring_auto_hire_sales, true) order by r.id)$o$,
  $n$true order by r.id)$n$);
