-- 7904 (REQ-1498, Dec 30 2026): a field person's job texts went to a number they no longer use, and an Admin could not correct
-- it. An Admin now changes the phone number on a staff account (Staff list, Change phone number; connector: set_staff_phone),
-- with a reason. It is a security change: kept in the log with before and after, emailed to the staff member, never marked
-- verified. The old number stops signing in. Nothing is texted to the old number: it may belong to somebody else by now.
-- The alert for texts that do not arrive is from 7884 (staff_phone_dead); its words now name this way too.
set local check_function_bodies = off;

create function app.staff_phone_set(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v text := app.phone_e164(p ->> 'phone');
  v_old text;
  v_reason text := left(nullif(btrim(coalesce(p ->> 'reason', '')), ''), 500);
  u users;
  v_ids uuid[];
  v_n integer := 0;
begin
  perform app.assert_admin(p_by);
  if exists (select 1 from agent_roles ar where ar.user_id = p_by) then
    raise exception 'Only an Admin changes a staff member''s phone number' using errcode = '42501';
  end if;
  if coalesce(p ->> 'user_id', '') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
    raise exception 'Pick a staff member' using errcode = '22023';
  end if;
  select * into u from users where id = (p ->> 'user_id')::uuid for update;
  if u.id is null or u.status <> 'active' or exists (select 1 from agent_roles ar where ar.user_id = u.id)
     or not exists (select 1 from user_roles r where r.user_id = u.id and r.role::text in ('admin', 'va', 'field')) then
    raise exception 'That person is not on the staff list' using errcode = 'P0002';
  end if;
  if u.id <> p_by and app.user_is_admin(u.id) then
    raise exception 'An Admin changes their own number on their profile' using errcode = '42501';
  end if;
  if v is null or coalesce(app.phone_country(v), '') not in ('CA', 'US') then
    raise exception 'Enter a Canadian or US mobile number, 10 digits, for example (647) 555-0123' using errcode = '22023';
  end if;
  if v is not distinct from app.phone_our_number() then
    raise exception 'That is the CarmaCars number: enter their own mobile' using errcode = '22023';
  end if;
  if v_reason is null or length(v_reason) < 5 then raise exception 'Write the reason, 5 characters or more' using errcode = '22023'; end if;
  v_old := app.phone_e164(u.phone);
  if v_old is not distinct from v then raise exception 'That is already their number' using errcode = '22023'; end if;
  if exists (select 1 from users x join user_roles r on r.user_id = x.id and r.role::text in ('admin', 'va', 'field')
              where x.id <> u.id and x.status = 'active' and app.phone_e164(x.phone) = v) then
    raise exception 'Another staff member has this number' using errcode = '23505';
  end if;

  update users set phone = v, phone_verified_at = null where id = u.id;
  -- the sign-in service keeps its own copy, also on an account merged into this one (its number opens this account): without
  -- this, whoever has the old number could still sign in with a texted code. A number that could sign in ends the open sessions.
  v_ids := array(select x.id from users x where x.id = u.id or x.merged_into = u.id);
  update users set phone_verified_at = null where id = any (v_ids) and phone_verified_at is not null;
  if to_regclass('auth.users') is not null and exists (select 1 from information_schema.columns c where c.table_schema = 'auth' and c.table_name = 'users' and c.column_name = 'phone_change') then
    execute $q$update auth.users set phone = null, phone_confirmed_at = null, phone_change = '', phone_change_token = '' where id = any ($1) and (phone is not null or coalesce(phone_change, '') <> '')$q$ using v_ids;
    get diagnostics v_n = row_count;
    if v_n > 0 and to_regclass('auth.sessions') is not null then execute 'delete from auth.sessions where user_id = any ($1)' using v_ids; end if;
  end if;
  if to_regclass('local_auth.users') is not null then
    execute 'update local_auth.users set phone = null, phone_confirmed_at = null where id = any ($1) and phone is not null' using v_ids;
  end if;

  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (p_by, 'staff_phone_set', 'users', u.id::text, jsonb_build_object('phone', u.phone, 'verified', u.phone_verified_at is not null),
          jsonb_build_object('phone', v, 'verified', false, 'reason', v_reason));
  perform app.staff_admin_message(p_by, jsonb_build_object('user_id', u.id, 'subject', 'Your phone number with us was changed',
    'body', format(E'An Admin changed the phone number on your staff account%s to the one ending %s. Job texts and calls go there from now on.\n\nSign in with your email as before. To sign in by text too, open your Profile, Sign-in, and confirm the number with a texted code.\n\nIf this is not your number, tell an Admin at once.',
      case when v_old is null then '' else format(' from the one ending %s', right(v_old, 4)) end, right(v, 4))));
  return jsonb_build_object('ok', true, 'user_id', u.id, 'name', u.full_name, 'from', app.phone_display(v_old), 'phone', app.phone_display(v), 'verified', false);
end $$;
revoke all on function app.staff_phone_set(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.staff_phone_set(uuid, jsonb) to service_role;
comment on function app.staff_phone_set(uuid, jsonb) is 'REQ-1498 (7904): an Admin corrects the phone number of a staff account, with a reason, a log entry and an email to the person.';

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7904: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.door(uuid,text,text,text,jsonb)'::regprocedure, $o$  if p_call = 'admin_do' and p_name = 'staff_message' then$o$,
  $n$  if p_call = 'admin_do' and p_name = 'staff_phone_set' then   -- 7904
    perform app.door_begin(p_user, p_aal);
    return app.staff_phone_set(p_user, coalesce(p, '{}'::jsonb));
  end if;
  if p_call = 'admin_do' and p_name = 'staff_message' then$n$);
select pg_temp.patch_fn('app.api_action(text)'::regprocedure, 'select case p_tool', $n$select case p_tool
    when 'set_staff_phone' then '{"call":"admin_do","name":"staff_phone_set","target":"staff"}'::jsonb$n$);
select pg_temp.patch_fn('app.agent_guard_pre7313(text,text,boolean)'::regprocedure, $o$'rename_staff'$o$, $n$'rename_staff', 'set_staff_phone'$n$);
select pg_temp.patch_fn('app.staff_phone_check(uuid)'::regprocedure, 'and press Change my phone number.',
  'and press Change my phone number. Or change it for them: Staff list, their Actions, Change phone number.');
