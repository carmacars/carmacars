-- REQ-1272, REQ-1080 (8014): a staff member whose access is suspended (days away, or townhalls missed) and who is still owed
-- money can add the bank account it goes to. They are never signed in: after the password the website ends the session and keeps
-- a pass for this one page (web/src/server/suspended-pay.ts), which calls only the two functions below. Every door call and
-- every role stays refused as before. They may add a Canadian bank account only while the pay needs one that is not on
-- file; changing one needs their access back. An ended person who was suspended first gets the same page (REQ-1114 refused them).
-- The website's own email about missing details asks for it too. No row is changed here and no pay is sent.

create function app.staff_suspended_owed(p_user uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select p_user is not null and app.inactive_locked(p_user) and not app.staff_is_test(p_user)
     and exists (select 1 from users u where u.id = p_user and u.status <> 'closed')
     and exists (select 1 from user_roles r where r.user_id = p_user and r.role in ('va', 'field'))
     and app.staff_payee_owed(p_user)
$$;

-- the pay needs a Canadian bank account (an employee, or pay waiting in Canadian dollars) and none with both its numbers is on
-- file. Anyone paid abroad changes their details with their access back.
create function app.staff_pay_account_needed(p_user uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select (app.pays_as_employee(p_user) or exists (select 1 from field_pay_lines l join field_pay_runs r on r.id = l.run_id
      where l.staff_id = p_user and l.status = 'pending' and l.gross_cents > 0 and l.currency = 'CAD' and r.status <> 'void'))
     and not exists (select 1 from staff_payout_accounts a where a.user_id = p_user and a.is_current and app.staff_bank_usable(a))
$$;

-- what the page shows, or null when it is not for this person (nothing owed, not suspended, or staff must pass a second step)
create function public.server_suspended_pay(p_user uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.staff_payee_summary(p_user) || jsonb_build_object('can_save', app.staff_pay_account_needed(p_user))
   where app.staff_suspended_owed(p_user) and not coalesce((app.settings()).require_staff_two_step, false)
$$;

create function public.server_suspended_pay_save(p_user uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtext('suspended_pay:' || coalesce(p_user::text, '')));
  if public.server_suspended_pay(p_user) is null then raise exception 'Nothing is owed to you here' using errcode = '42501'; end if;
  if not app.staff_pay_account_needed(p_user) then raise exception 'Nothing is missing from your pay details. Ask for your access back to change them.' using errcode = '42501'; end if;
  if coalesce(p ->> 'method', '') <> 'bank_transfer' or coalesce(p ->> 'institution_no', '') !~ '^\d{3}$' or coalesce(p ->> 'transit_no', '') !~ '^\d{5}$' then
    raise exception 'Enter a Canadian bank account with its institution and transit numbers' using errcode = '22023';
  end if;
  perform app.staff_payout_submit(p_user, p);
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after) values (p_user, 'suspended_pay_account_added', 'staff_profiles', p_user::text, '{}'::jsonb);
  return public.server_suspended_pay(p_user);
end $$;
revoke all on function app.staff_suspended_owed(uuid), app.staff_pay_account_needed(uuid), public.server_suspended_pay(uuid), public.server_suspended_pay_save(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.staff_suspended_owed(uuid), app.staff_pay_account_needed(uuid), public.server_suspended_pay(uuid), public.server_suspended_pay_save(uuid, jsonb) to service_role;

alter function app.staff_details_missing(uuid) rename to staff_details_missing_pre8014;
create function app.staff_details_missing(p_user uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when app.staff_is_member(p_user) and app.staff_suspended_owed(p_user) and app.staff_pay_account_needed(p_user)
      and not coalesce((app.settings()).require_staff_two_step, false)
      and not coalesce((select u.staff_notices_off from users u where u.id = p_user), false)
    then jsonb_build_array(jsonb_build_object('key', 'bank', 'title', 'Bank account', 'note', 'We owe you pay and have no account to send it to. Sign in to add it.',
      'path', '/suspended-pay'))
    else app.staff_details_missing_pre8014(p_user) end
$$;
revoke all on function app.staff_details_missing(uuid) from public, anon, authenticated;
grant execute on function app.staff_details_missing(uuid) to service_role;
