-- 6372: Change a sign-in email (REQ-863, owner Dec 11 12:08 Toronto: "Make sure every single rental is recorded properly ...
-- especially [person 72]'s cars. Also, I'm going to send you a new email to assign to the owner account and make sure that he's able to
-- get in properly."). ops_do account_email_change {user | owner, email, reason}: an Admin moves one account's sign-in email to a
-- new address: the SAME auth user and the same data, nothing re-created. The database changes the contact records
-- (app.account_email_changed, 0742: users, renters, owners, investors, drivers) and the tables' own history triggers record who, when, from and to, and the connector logs the reason; the web layer
-- then sets the same address on the sign-in service and sends the set-password link to it. Idempotent: run again after a failure
-- at the sign-in service and it returns the user again (changed false) so the web layer finishes. Connector tool:
-- change_signin_email. SCHEMA_MARKER 6372. No applied migration is edited.
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

create function app.account_email_change(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_email text := lower(btrim(coalesce(p ->> 'email', '')));
  v_why text := nullif(btrim(coalesce(p ->> 'reason', '')), '');
  v_who text := nullif(btrim(coalesce(p ->> 'user', p ->> 'owner', '')), '');
  u users;
  z users;
  v_old text;
  r jsonb;
begin
  if p_by is null or not app.user_is_admin(p_by) then raise exception 'An Admin changes a sign-in email' using errcode = '42501'; end if;
  if v_why is null or length(v_why) < 5 then raise exception 'Give the reason (5 characters or more)' using errcode = '22023'; end if;
  if v_who is null then raise exception 'Name the account: user (the sign-in id) or owner (the owner id or current email)' using errcode = '22023'; end if;
  select * into u from users where id::text = v_who
     or id = (select o.user_id from owners o where o.id::text = v_who or lower(o.email) = lower(v_who) limit 1)
     or (v_who like '%@%' and lower(email) = lower(v_who)) limit 1;
  if u.id is null then raise exception 'No account found for %', v_who using errcode = 'P0002'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$' or length(v_email) > 200 then raise exception 'Enter an email address like name@example.com' using errcode = '22023'; end if;
  select * into z from users where lower(email) = v_email and id <> u.id;
  if z.id is not null then
    -- Dec 11: the owner already signed in on the new address, which made an empty second account (a sign-in with no data).
    -- That account takes over the owner and investor records and roles of the old one (relink); one that holds data is refused.
    if exists (select 1 from owners where user_id = z.id) or exists (select 1 from investors where user_id = z.id) or exists (select 1 from staff_profiles where user_id = z.id)
       or exists (select 1 from renters rr join bookings bb on bb.renter_id = rr.id where rr.user_id = z.id) then
      raise exception 'The address % is already the sign-in of another account that holds data', v_email using errcode = '23505';
    end if;
    update owners set user_id = z.id, email = v_email where user_id = u.id;
    update investors set user_id = z.id, email = v_email where user_id = u.id;
    insert into user_roles (user_id, role, granted_by) select z.id, ur.role, p_by from user_roles ur where ur.user_id = u.id and ur.role::text in ('owner', 'investor') on conflict do nothing;
    delete from user_roles where user_id = u.id and role::text in ('owner', 'investor');
    update users set email_verified_at = coalesce(email_verified_at, now()) where id = z.id;
    return jsonb_build_object('user_id', z.id, 'email', v_email, 'old_email', u.email, 'changed', true, 'relinked', true, 'from_user_id', u.id, 'reason', v_why,
      'owner', (select jsonb_build_object('id', o.id, 'name', o.legal_name) from owners o where o.user_id = z.id limit 1));
  end if;
  v_old := u.email;
  r := app.account_email_changed(u.id, v_email);
  if coalesce((r ->> 'ok')::boolean, false) is not true then raise exception 'The email could not be changed: %', coalesce(r ->> 'reason', 'refused') using errcode = '23514'; end if;
  return jsonb_build_object('user_id', u.id, 'email', v_email, 'old_email', v_old, 'changed', coalesce((r ->> 'changed')::boolean, false), 'reason', v_why,
    'owner', (select jsonb_build_object('id', o.id, 'name', o.legal_name) from owners o where o.user_id = u.id limit 1));
end $$;
revoke all on function app.account_email_change(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.account_email_change(uuid, jsonb) to service_role;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6372;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call = 'ops_do' and p_name = 'account_email_change' then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return app.account_email_change(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  return app.door_pre6372(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6372(uuid, text, text, text, jsonb)'::regprocedure);

alter function app.api_action(text) rename to api_action_pre6372;
create function app.api_action(p_tool text) returns jsonb
language sql immutable set search_path = public, app, pg_temp as $$
  select case p_tool
    when 'change_signin_email' then '{"call":"ops_do","name":"account_email_change","target":"none"}'::jsonb
    else app.api_action_pre6372(p_tool) end
$$;
select pg_temp.copy_grants('app.api_action(text)'::regprocedure, 'app.api_action_pre6372(text)'::regprocedure);
