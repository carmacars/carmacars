-- 5644 (R50 hotfix 3). REQ-016, REQ-349 (Abbas, Dec 4 19:56 Toronto): "customer service, as well as all VA staff that are on
-- salary and not commission-based, should get alerted instantly. Sales get alerted after."
-- A new booking request now alerts at once every active customer service, fleet and finance staff member (the salaried
-- functions; before: customer service only). Sales are told after the wait in Program settings (request_sales_after_minutes,
-- 15 minutes, 5641) by the open-to-Sales notice, as before. New-lead alerts are the lead-routing thread's (5770 to 5774).
update notification_catalogue set
  also_sent_to = array['staff_va_fleet', 'staff_va_finance'],
  trigger_text = 'A booking row is created with status requested (booking event requested). Sent at once to every active customer service, fleet and finance staff member (salaried staff); Sales are told after the wait set in Program settings (15 minutes). Immediate, never batched.'
 where code = 'staff_booking_request_new';

-- Who is "salaried and not commission-based" comes from the staff record (Abbas, Dec 5: look at each person's pay type, not
-- their function). Instant when active and (a monthly salary or an hourly rate is set, or the person has a customer service,
-- fleet or finance function and no commission rate). A person paid commission only (a commission rate and no salary or hourly
-- rate) waits for the Sales wait, whatever the function.
create function app.request_alert_instant(p_user uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (
    select 1 from users u join staff_profiles sp on sp.user_id = u.id
     where u.id = p_user and u.status = 'active' and sp.is_active
       and (coalesce(sp.monthly_salary_cents, 0) > 0 or coalesce(sp.hourly_rate_cents, 0) > 0
            or (coalesce(sp.commission_bps, 0) = 0
                and (sp.va_function::text in ('cs', 'fleet', 'finance') or sp.functions && array['cs', 'fleet', 'finance']::text[]))))
$$;
revoke all on function app.request_alert_instant(uuid) from public, anon, authenticated;
grant execute on function app.request_alert_instant(uuid) to service_role;

alter function app.notification_recipients(app_events, notification_catalogue) rename to notification_recipients_pre5644;
create function app.notification_recipients(p_event app_events, p_c notification_catalogue)
returns table (audience text, user_id uuid, email text, name text, renter_id uuid, owner_id uuid, immediate boolean)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if p_c.code <> 'staff_booking_request_new' then
    return query select * from app.notification_recipients_pre5644(p_event, p_c);
    return;
  end if;
  return query
    with pre as (select * from app.notification_recipients_pre5644(p_event, p_c))
    -- the audience's people, minus anyone paid by commission only
    select x.* from pre x where x.user_id is null or not exists (select 1 from staff_profiles sp where sp.user_id = x.user_id and sp.staff_type = 'va')
                                or app.request_alert_instant(x.user_id)
    union all
    -- plus any other salaried or hourly VA (a Sales function with a salary, for example)
    select 'staff_va_cs'::text, u.id, u.email, u.full_name, null::uuid, null::uuid, true
      from users u join staff_profiles sp on sp.user_id = u.id and sp.staff_type = 'va'
     where app.request_alert_instant(u.id) and u.id not in (select y.user_id from pre y where y.user_id is not null);
end $$;
do $$
declare g text;
begin
  execute 'revoke all on function app.notification_recipients(app_events, notification_catalogue) from public, anon, authenticated';
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, 'app.notification_recipients_pre5644(app_events, notification_catalogue)'::regprocedure, 'execute') then
      execute format('grant execute on function app.notification_recipients(app_events, notification_catalogue) to %I', g);
    end if;
  end loop;
end $$;
