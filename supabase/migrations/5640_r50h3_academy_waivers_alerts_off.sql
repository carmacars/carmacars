-- 5640 (R50 hotfix 3). SCHEMA_MARKER is not changed here: the deploy thread sets it at the merge.
-- REQ-663 (Abbas, Dec 4): "The Academy waivers should still exist, but ... everybody that's been waived should have to do at
--   least the minimum 6 sections ... And keep the waiver there, but ... put a disclaimer that it shouldn't be clicked".
--   1. app.academy_passed_count(uid): the sections a person has passed across their paths.
--   2. A waiver can only be given to a person who has passed at least 6 sections (app.academy_waive refuses before that).
--   3. A standing waiver of a person with fewer than 6 sections passed is taken back (kept as history, revoked_at set): they
--      finish the 6, and an Admin may waive the rest after that. The waiver button now carries a warning.
-- REQ-557 (Abbas, Dec 4: "There should be way more than 10 devices"): the cap per person goes from 10 to 100 devices
--   (app.push_subscribe_pre3113, from 5103's live definition).
-- REQ-557, REQ-670: public.server_staff_without_alerts lists active staff (Admin, office, field) with no device on, with the
--   reason the last device stopped (push_lost) and when. The Admin Alerts page shows it with a ready Team WhatsApp reminder.

create or replace function app.academy_passed_count(p_user uuid) returns integer
language sql stable security definer set search_path = public, app, pg_temp as $$
  select count(distinct ps.section_id)::int
    from academy_path_sections ps
   where ps.path_code = any (app.academy_paths_of(p_user)) and app.academy_passed(p_user, ps.section_id)
$$;
revoke all on function app.academy_passed_count(uuid) from public, anon, authenticated;
grant execute on function app.academy_passed_count(uuid) to service_role;

update academy_waivers set revoked_at = now()
 where revoked_at is null and app.academy_passed_count(user_id) < 6;

create or replace function app.academy_waive(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare
  v_user uuid := nullif(p ->> 'user_id', '')::uuid;
  v_on boolean := coalesce((p ->> 'on')::boolean, true);
  v_reason text := btrim(coalesce(p ->> 'reason', ''));
  v_n integer;
begin
  if not app.user_is_admin(p_by) then raise exception 'Only an Admin can waive the academy' using errcode = '42501'; end if;
  if v_user is null or not exists (select 1 from user_roles r where r.user_id = v_user and r.role in ('va', 'field')) then
    raise exception 'That person is not on the staff' using errcode = '22023';
  end if;
  if v_on then
    if length(v_reason) < 3 then raise exception 'Give the reason for waiving the academy' using errcode = '22023'; end if;
    v_n := app.academy_passed_count(v_user);
    if v_n < 6 then raise exception 'Not yet: they have passed % of the 6 academy sections everyone does first', v_n using errcode = '22023'; end if;
    insert into academy_waivers (user_id, waived_by, reason) values (v_user, p_by, left(v_reason, 300))
    on conflict (user_id) do update set waived_by = excluded.waived_by, reason = excluded.reason, waived_at = now(), revoked_at = null, revoked_by = null;
  else
    update academy_waivers set revoked_at = now(), revoked_by = p_by where user_id = v_user and revoked_at is null;
  end if;
  return app.academy_gate_state(v_user);
end $$;

create or replace function app.push_subscribe_pre3113(p_user uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_kind text := case when p ->> 'kind' = 'fcm' then 'fcm' else 'web' end;
  v_endpoint text;
  v_token text;
  v_portal text := nullif(p ->> 'portal', '');
  v_device text := left(nullif(btrim(coalesce(p ->> 'device', '')), ''), 60);
  v_platform text := case when v_kind = 'fcm' and p ->> 'platform' in ('ios', 'android') then p ->> 'platform' end;
begin
  if p_user is null or not exists (select 1 from users where id = p_user) then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if v_kind = 'fcm' then
    v_token := btrim(coalesce(p ->> 'token', ''));
    if v_token !~ '^[A-Za-z0-9_:.-]+$' or length(v_token) not between 20 and 1000 then raise exception 'This phone gave a push address we cannot use.' using errcode = '22023'; end if;
    v_endpoint := 'fcm:' || v_token;
  else
    v_endpoint := btrim(coalesce(p ->> 'endpoint', ''));
    if v_endpoint !~ '^https://[^\s]+$' or length(v_endpoint) > 1000 then raise exception 'This browser gave an address we cannot use.' using errcode = '22023'; end if;
  end if;
  if v_portal is not null and v_portal not in ('renter', 'owner', 'investor', 'staff', 'field', 'admin') then v_portal := null; end if;
  -- one device, one person: a phone or browser signed in as someone else now alerts the person signed in
  insert into push_subscriptions (user_id, kind, platform, endpoint, p256dh, auth, portal, device)
  values (p_user, v_kind, v_platform, v_endpoint,
          case when v_kind = 'web' then p ->> 'p256dh' end, case when v_kind = 'web' then p ->> 'auth' end, v_portal, v_device)
  on conflict (endpoint) do update set user_id = excluded.user_id, kind = excluded.kind, platform = excluded.platform,
    p256dh = excluded.p256dh, auth = excluded.auth, portal = excluded.portal,
    device = coalesce(excluded.device, push_subscriptions.device), refusals = 0, last_error = null,
    created_at = case when push_subscriptions.user_id = excluded.user_id then push_subscriptions.created_at else now() end;
  -- at most 100 devices a person (5640, was 10): phones stay first, then the newest; the oldest browser goes
  delete from push_subscriptions where id in (
    select id from push_subscriptions where user_id = p_user
     order by (kind = 'fcm' or coalesce(device, '') ~* '(iphone|ipad|android|phone|mobile)') desc, created_at desc offset 100);
  return app.push_state(p_user, v_endpoint);
end $$;

create or replace function public.server_staff_without_alerts() returns jsonb
language sql stable security definer set search_path = public, app as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'user_id', u.id, 'name', u.full_name, 'role', r.role,
           'reason', l.reason, 'since', l.at) order by u.full_name), '[]'::jsonb)
    from users u
    join lateral (select (array_agg(x.role::text order by case x.role::text when 'admin' then 0 when 'va' then 1 else 2 end))[1] as role
                    from user_roles x where x.user_id = u.id and x.role::text in ('admin', 'va', 'field')) r on r.role is not null
    left join lateral (select pl.reason, pl.at from push_lost pl where pl.user_id = u.id order by pl.at desc, pl.id desc limit 1) l on true
   where coalesce(u.status::text, 'active') = 'active'
     and coalesce(u.is_test, false) = false
     and not exists (select 1 from push_subscriptions s where s.user_id = u.id)
$$;
revoke all on function public.server_staff_without_alerts() from public, anon, authenticated;
grant execute on function public.server_staff_without_alerts() to service_role;
revoke all on function app.push_subscribe_pre3113(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.push_subscribe_pre3113(uuid, jsonb) to service_role;

-- REQ-693 (Abbas, Dec 4: "so many mark reviewed buttons ... could be automatically done"): flags nobody needs to click clear
-- by themselves. A call or text flag and a hand-typed price flag still open after 7 days are marked reviewed by the site
-- (reviewed_by empty, note "Cleared by the site after 7 days"). Run hourly by /api/jobs/purge. The buttons are removed.
create or replace function public.server_auto_clear_reviews() returns jsonb
language plpgsql volatile security definer set search_path = public, app as $$
declare v_calls integer; v_prices integer;
begin
  update call_flags set reviewed_at = now(), review_note = 'Cleared by the site after 7 days'
   where reviewed_at is null and created_at < now() - interval '7 days';
  get diagnostics v_calls = row_count;
  update bookings set price_reviewed_at = now(), price_review_note = 'Cleared by the site after 7 days'
   where price_reviewed_at is null and price_flags <> '{}' and custom_price_at < now() - interval '7 days';
  get diagnostics v_prices = row_count;
  return jsonb_build_object('call_flags', v_calls, 'prices', v_prices);
end $$;
revoke all on function public.server_auto_clear_reviews() from public, anon, authenticated;
grant execute on function public.server_auto_clear_reviews() to service_role;
