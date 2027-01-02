-- REQ-1566 (8029): staff whose access is suspended hold no staff role until an Admin gives it back: the role checks, calls in
-- the browser, and what the website and the app read all say so. Their pay page (8014), their emails, their extension and any
-- renter or owner account of theirs stay as they are. An Admin is never suspended. No row is changed here.
create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '8029: % does not hold the text once: %', p_fn, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;

-- every staff role check ends here: is_field, is_field_person, user_is_staff, user_va_has, va_has, booking_file_actor
select pg_temp.patch_fn('app.staff_gate_ok(uuid)'::regprocedure,
  'p_user is null or coalesce(current_setting(''app.onboarding_pass'', true), '''') = p_user::text or app.staff_fully_onboarded(p_user)',
  'p_user is null or (not app.inactive_locked(p_user) and (coalesce(current_setting(''app.onboarding_pass'', true), '''') = p_user::text or app.staff_fully_onboarded(p_user)))');

-- calls in the browser. app.voice_staff_ok itself stays: it also decides who keeps an extension, and a suspended person keeps theirs
select pg_temp.patch_fn('app.server_twilio_browser_call_start(jsonb)'::regprocedure, 'if not app.voice_staff_ok(v_user) then', 'if not app.voice_staff_ok(v_user) or app.inactive_locked(v_user) then');
select pg_temp.patch_fn('app.server_voice_presence(uuid,jsonb)'::regprocedure, 'if not app.voice_staff_ok(p_user) then', 'if not app.voice_staff_ok(p_user) or app.inactive_locked(p_user) then');

-- the published shifts
alter policy field_select on field_shift_slots using (app.has_role('field') and not app.inactive_locked(app.uid()) and published_at is not null);

-- what the website and the app read: no staff function. inactive_locked stays true in the answer, so both say why
create or replace function public.my_roles(p_user uuid) returns jsonb language sql stable set search_path = public, app as $$
  select r || case when coalesce((r ->> 'inactive_locked')::boolean, false)
                   then jsonb_build_object('va', null, 'va_functions', '[]'::jsonb, 'functions', '[]'::jsonb, 'field', false, 'staff', false) else '{}'::jsonb end
    from (select app.my_roles(p_user) as r offset 0) x
$$;

-- their calendar link and the live change signals of the staff screens stop too
select pg_temp.patch_fn('app.shift_feed_scopes(uuid)'::regprocedure, 'app.staff_is_member(p_user)', 'app.staff_is_member(p_user) and not app.inactive_locked(p_user)');
select pg_temp.patch_fn('app.server_live_topics_pre2980(uuid,text[])'::regprocedure, 'from user_roles r where r.user_id = p_user;', 'from user_roles r where r.user_id = p_user and not app.inactive_locked(p_user);');
select pg_temp.patch_fn('app.server_live_topics(uuid,text[])'::regprocedure, 'if ''staff:tasks'' = any (coalesce(p_scopes, ''{}''))', 'if ''staff:tasks'' = any (coalesce(p_scopes, ''{}'')) and not app.inactive_locked(p_user)');

-- what they sold is still theirs: a suspension changes no commission (an extension they handled, a request that names them)
create function app.sales_credit_ok(p_user uuid) returns boolean language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.user_va_has_sales(p_user) or (app.inactive_locked(p_user) and app.staff_fully_onboarded(p_user) and exists (select 1 from staff_profiles sp join users u on u.id = sp.user_id and u.status = 'active'
      join user_roles r on r.user_id = sp.user_id and r.role = 'va' where sp.user_id = p_user and sp.is_active and 'sales' = any (sp.functions)))
$$;
revoke all on function app.sales_credit_ok(uuid) from public, anon, authenticated;
grant execute on function app.sales_credit_ok(uuid) to service_role;
select pg_temp.patch_fn('app.commission_sync(uuid)'::regprocedure, 'app.user_va_has_sales(e.handled_by)', 'app.sales_credit_ok(e.handled_by)');
select pg_temp.patch_fn('app.request_referrer_credit(uuid,uuid)'::regprocedure, 'app.user_va_has_sales(u.id)', 'app.sales_credit_ok(u.id)');
