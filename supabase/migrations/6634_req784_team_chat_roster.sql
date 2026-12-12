-- 6634 (REQ-784, extends REQ-510 5673). The Team WhatsApp group and the staff portal must match both ways.
--   5673 already ends the access of staff who are not in the group (one follow-up, then End access). This adds the other
--   direction and one place to see both: an Admin pastes the group's member numbers (Group info in WhatsApp) and gets
--     1. numbers in the group that belong to no active staff account (to remove from the group by hand),
--     2. active staff with a phone number that is not in the group (to follow up on, or End access),
--     3. active staff with no phone number on file (cannot be checked),
--     4. pasted lines that hold no readable number (a contact name only).
--   The two owners (Admin accounts) and the CarmaCars number are never listed. Nothing is removed or ended by this read:
--   the owner sees the list first and removes people himself (WhatsApp has no API to remove a member).
-- No applied migration is edited: app.door is wrapped.
set local check_function_bodies = off;

create function app.staff_team_roster(p_by uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_group text[];
  v_unread text[];
  v_staff jsonb;
  v_no_portal text[];
begin
  perform app.assert_admin(p_by);
  select coalesce(array_agg(distinct app.phone_e164(l)) filter (where app.phone_e164(l) is not null), '{}'),
         coalesce(array_agg(btrim(l)) filter (where app.phone_e164(l) is null and btrim(l) <> ''), '{}')
    into v_group, v_unread
    from regexp_split_to_table(coalesce(p ->> 'numbers', ''), '[\n\r,;]+') l;
  -- the active staff, with their phone in the same form
  select coalesce(jsonb_agg(jsonb_build_object('user_id', u.id, 'name', coalesce(app.staff_display_name(u.id), u.full_name), 'email', u.email, 'phone', app.phone_e164(u.phone)) order by coalesce(app.staff_display_name(u.id), u.full_name)), '[]'::jsonb)
    into v_staff
    from staff_profiles sp join users u on u.id = sp.user_id and u.status = 'active'
   where sp.is_active and not app.staff_is_test(u.id) and not app.user_is_admin(u.id);
  select coalesce(array_agg(g order by g), '{}') into v_no_portal
    from unnest(v_group) g
   where g is distinct from app.phone_our_number()
     and not exists (select 1 from jsonb_array_elements(v_staff) s where s ->> 'phone' = g)
     and not exists (select 1 from users a where app.user_is_admin(a.id) and app.phone_e164(a.phone) = g);
  return jsonb_build_object(
    'checked', cardinality(v_group),
    'in_group_no_portal', to_jsonb(v_no_portal),
    'portal_not_in_group', coalesce((select jsonb_agg(s) from jsonb_array_elements(v_staff) s where s ->> 'phone' is not null and not ((s ->> 'phone') = any (v_group))), '[]'::jsonb),
    'no_phone', coalesce((select jsonb_agg(jsonb_build_object('user_id', s ->> 'user_id', 'name', s ->> 'name', 'email', s ->> 'email')) from jsonb_array_elements(v_staff) s where s ->> 'phone' is null), '[]'::jsonb),
    'unreadable', to_jsonb(v_unread));
end $$;
revoke all on function app.staff_team_roster(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.staff_team_roster(uuid, jsonb) to service_role;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6634;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call = 'admin_read' and p_name = 'staff_team_roster' then
    perform app.door_begin(p_user, p_aal);
    return app.staff_team_roster(p_user, coalesce(p, '{}'::jsonb));
  end if;
  return app.door_pre6634(p_user, p_aal, p_call, p_name, p);
end $$;
do $$
declare g text;
begin
  execute 'revoke all on function app.door(uuid, text, text, text, jsonb) from public, anon, authenticated';
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, 'app.door_pre6634(uuid, text, text, text, jsonb)'::regprocedure, 'execute') then execute format('grant execute on function app.door(uuid, text, text, text, jsonb) to %I', g); end if;
  end loop;
end $$;
revoke all on function app.door_pre6634(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function app.door_pre6634(uuid, text, text, text, jsonb) to service_role;
