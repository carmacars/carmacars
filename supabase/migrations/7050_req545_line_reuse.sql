-- 7050 (REQ-545; follows 5200, 5521, 5961): "reuse that extension number for a different staff member". A leaver's extension
-- already goes to the next hire (5961). Their bought Twilio number did not: it stayed on the leaver's row, still paid for,
-- while an Admin could buy a new one for the hire. Now:
--   1. No number is bought while a leaver's number is free: the Get a number step (server_staff_line_check, used by the quote,
--      the claim and the Buy step) refuses with the way to reuse it.
--   2. admin_do staff_line_reuse {user_id}: the free number of the person who left longest ago moves to that active staff
--      member, with its price and its Quo step. The calls follow at once: the number's Voice URL is the same for every
--      line (web/src/features/phone/staff-line-buy.ts) and the database finds the person by the number. Nothing is sent to
--      Twilio. The person is told, as after a purchase.
-- No applied migration is edited: app.server_staff_line_check is replaced in full (its 5200 body plus step 1), app.door gains
-- its branch in place (pg_temp.door_add, no new wrapper).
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

-- the free number of someone who left (left longest ago first): their row keeps the number, its extension is empty (5961)
create function app.staff_line_free() returns staff_phone_lines
language sql stable security definer set search_path = public, app, pg_temp as $$
  select l.* from staff_phone_lines l
   where l.status = 'active' and l.extension is null and not app.voice_staff_ok(l.user_id)
   order by l.updated_at, l.user_id limit 1
$$;

create or replace function app.server_staff_line_check(p_by uuid, p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare l staff_phone_lines; f staff_phone_lines;
begin
  perform app.assert_admin(p_by);
  if not app.voice_staff_ok(p_user) then raise exception 'Choose an active staff member' using errcode = '22023'; end if;
  select * into l from staff_phone_lines where user_id = p_user;
  if l.user_id is null then raise exception 'Set the extension first' using errcode = 'P0002'; end if;
  if l.status = 'active' then raise exception '% already has a line (ending %)', app.staff_display_name(p_user), l.last4 using errcode = '23505'; end if;
  f := app.staff_line_free();
  if f.user_id is not null then
    raise exception 'A number of someone who left (ending %) is free. Press Use the free number to give it to % instead of buying one.',
      f.last4, app.staff_display_name(p_user) using errcode = '23505';
  end if;
  return jsonb_build_object('ok', true, 'extension', l.extension, 'name', app.staff_display_name(p_user), 'area_code', (app.settings()).phone_line_area_code);
end $$;

create function app.staff_line_reuse(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_user uuid := case when coalesce(p ->> 'user_id', '') ~ '^[0-9a-f-]{36}$' then (p ->> 'user_id')::uuid end;
  l staff_phone_lines;
  f staff_phone_lines;
begin
  perform app.assert_admin(p_by);
  perform pg_advisory_xact_lock(hashtext('staff_ext_sync'));
  if v_user is null or not app.voice_staff_ok(v_user) then raise exception 'Choose an active staff member' using errcode = '22023'; end if;
  select * into l from staff_phone_lines where user_id = v_user for update;
  if l.user_id is null or l.extension is null then raise exception 'Set the extension first' using errcode = 'P0002'; end if;
  if l.status = 'active' then raise exception '% already has a line (ending %)', app.staff_display_name(v_user), l.last4 using errcode = '23505'; end if;
  f := app.staff_line_free();
  if f.user_id is null then raise exception 'No number of someone who left is free' using errcode = 'P0002'; end if;
  delete from staff_phone_line_secrets where user_id = v_user;
  update staff_phone_line_secrets set user_id = v_user, created_at = now() where user_id = f.user_id;
  delete from staff_phone_lines where user_id = f.user_id;
  update staff_phone_lines set status = 'active', last4 = f.last4, monthly_cents = f.monthly_cents, currency = f.currency,
         bought_at = f.bought_at, bought_by = f.bought_by, released_at = null, released_by = null,
         quo_added_at = f.quo_added_at, quo_added_by = f.quo_added_by
   where user_id = v_user returning * into l;
  insert into audit_log (actor_user_id, actor_db_role, action, entity_table, entity_id, before, after)
  values (p_by, current_user, 'staff_line_reused', 'staff_phone_lines', v_user::text, jsonb_build_object('from_user', f.user_id, 'last4', f.last4),
          jsonb_build_object('extension', l.extension, 'last4', l.last4, 'monthly_cents', l.monthly_cents, 'currency', l.currency));
  begin
    perform app.staff_alert('staff_line_ready', 'user', v_user, 'ready:' || l.extension || ':' || l.last4,
      format('Your phone line is ready: extension %s', l.extension),
      format('Calls to extension %s ring your browser phone in the portal and the app while you are signed in. Keep a staff page open to take them.', l.extension),
      jsonb_build_object('assigned_to', v_user, 'path_staff', '/staff/profile', 'path_admin', '/admin/settings/staff'));
  exception when others then raise warning 'staff line alert not made: %', sqlerrm;
  end;
  return jsonb_build_object('ok', true, 'line', app.staff_line_words(l));
end $$;

do $$ begin
  if position('staff_line_reuse' in pg_get_functiondef('app.door(uuid, text, text, text, jsonb)'::regprocedure)) > 0 then raise exception '7050 ran twice'; end if;
end $$;
-- the door gains a branch in place (no new wrapper: each wrapper is a stack frame, and the assistant's Confirm runs the
-- door inside the door; 369 frames passed the 2 MB stack limit, fresh-eyes review Dec 13)
create function pg_temp.door_add(p_branch text) returns void
language plpgsql as $f$
declare d text := pg_get_functiondef('app.door(uuid, text, text, text, jsonb)'::regprocedure);
begin
  if position(E'AS $function$\nbegin\n' in d) = 0 then raise exception 'app.door does not start with begin: add the branch by hand'; end if;
  execute replace(d, E'AS $function$\nbegin\n', E'AS $function$\nbegin\n' || p_branch);
end $f$;
select pg_temp.door_add($b$  if p_call = 'admin_do' and p_name = 'staff_line_reuse' then
    perform app.door_begin(p_user, p_aal);
    return app.staff_line_reuse(p_user, coalesce(p, '{}'::jsonb));
  end if;
$b$);

revoke all on function app.staff_line_free(), app.server_staff_line_check(uuid, uuid), app.staff_line_reuse(uuid, jsonb)
  from public, anon, authenticated;
grant execute on function app.staff_line_free(), app.server_staff_line_check(uuid, uuid), app.staff_line_reuse(uuid, jsonb)
  to service_role;
