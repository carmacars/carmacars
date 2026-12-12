-- 6477 (REQ-980): the position in "Sent by Name, Position" comes from the staff profile's functions list, the same
-- words as the staff tag (app.staff_position), because a person can hold several functions and va_function is only one.
-- Live check Dec 12: 6476 showed the bare name for a sales person whose functions list is {sales}.
set local check_function_bodies = off;

create or replace function app.sent_by_line(p_user uuid) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when u.id is null then null else u.full_name ||
    coalesce(', ' || (
      select case
        when exists (select 1 from user_roles r where r.user_id = u.id and r.role = 'admin') then 'Admin'
        when sp.user_id is not null then app.staff_position(case when cardinality(sp.functions) > 0 then sp.functions
               else array[coalesce(sp.va_function::text, sp.field_function::text)] end)
      end
      from (select 1) x left join staff_profiles sp on sp.user_id = u.id), '') end
  from users u where u.id = p_user
$$;
