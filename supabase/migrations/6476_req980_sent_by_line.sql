-- 6476 (REQ-980, Abbas Dec 11): every outgoing message and call shows who sent it, with their name and position.
--   * app.sent_by_line(user) = "Name, Position" (Admin, Customer service, Sales, Finance, Fleet, Driver, Detailer).
--   * Every function that returned the sender's bare name for a message or call ("u.full_name ... = m.sent_by" for
--     messages, "= a.sent_by" for texts and calls) now returns that line instead, so every inbox, conversation and
--     timeline view (texts, calls, emails, chat, booking messages, activity log) gets it with no per-view change.
--   * The screens put "Sent by" or "Called by" in front through one shared component (SentBy).
-- No applied migration is edited: the live definitions are patched in place by text.
set local check_function_bodies = off;

create or replace function app.sent_by_line(p_user uuid) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when u.id is null then null else u.full_name ||
    coalesce(', ' || (
      select case
        when exists (select 1 from user_roles r where r.user_id = u.id and r.role = 'admin') then 'Admin'
        when sp.va_function = 'cs' then 'Customer service'
        when sp.va_function = 'sales' then 'Sales'
        when sp.va_function = 'finance' then 'Finance'
        when sp.va_function = 'fleet' then 'Fleet'
        when sp.field_function = 'driver' then 'Driver'
        when sp.field_function = 'detailer' then 'Detailer'
        when sp.field_function = 'driver_detailer' then 'Driver and detailer'
      end
      from (select 1) x left join staff_profiles sp on sp.user_id = u.id), '') end
  from users u where u.id = p_user
$$;
revoke all on function app.sent_by_line(uuid) from public, anon;
grant execute on function app.sent_by_line(uuid) to authenticated, service_role;

do $$
declare
  f record; d text; n int := 0;
  pats text[][] := array[
    array['(select u.full_name from users u where u.id = m.sent_by)', 'app.sent_by_line(m.sent_by)'],
    array['(select u.full_name from users u where u.id = a.sent_by)', 'app.sent_by_line(a.sent_by)']];
  i int;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace s on s.oid = p.pronamespace
            where s.nspname in ('app', 'public') and p.prokind = 'f' and p.proname not like '%\_pre%' and p.proname <> 'sent_by_line' loop
    d := pg_get_functiondef(f.sig);
    continue when d not like '%u.full_name from users u where u.id = _.sent_by%';
    for i in 1 .. array_length(pats, 1) loop d := replace(d, pats[i][1], pats[i][2]); end loop;
    execute d; n := n + 1;
  end loop;
  -- live chat: the staff view's staff_name
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace s on s.oid = p.pronamespace
            where s.nspname in ('app', 'public') and p.prokind = 'f' and p.proname not like '%\_pre%' and p.proname <> 'sent_by_line' loop
    d := pg_get_functiondef(f.sig);
    continue when position('''staff_name'', (select u.full_name from users u where u.id = m.staff_id)' in d) = 0;
    execute replace(d, '''staff_name'', (select u.full_name from users u where u.id = m.staff_id)', '''staff_name'', app.sent_by_line(m.staff_id)');
    n := n + 1;
  end loop;
  if n = 0 then raise exception '6476: no function returned a sender name'; end if;
end $$;
