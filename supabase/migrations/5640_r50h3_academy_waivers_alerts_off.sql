-- 5640 (R50 hotfix 3). SCHEMA_MARKER is not changed here: the deploy thread sets it at the merge.
-- REQ-663: no staff member keeps an Academy waiver.
--   1. Every active waiver is taken back (revoked_at set, kept as history). The gate holds each person again until they pass the
--      sections that apply to them; the existing triggers on academy_waivers recompute onboarding and leads.
--   2. app.academy_waive can no longer waive (on = true raises). Taking a waiver back still works. The table stays, so the
--      audit history of old waivers is kept.
-- REQ-557, REQ-670: public.server_staff_without_alerts lists active staff (Admin, office, field) with no device on, with the
--   reason the last device stopped (push_lost) and when. The Admin Alerts page shows it with a ready Team WhatsApp reminder.

update academy_waivers set revoked_at = now() where revoked_at is null;

create or replace function app.academy_waive(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare
  v_user uuid := nullif(p ->> 'user_id', '')::uuid;
  v_on boolean := coalesce((p ->> 'on')::boolean, true);
begin
  if not app.user_is_admin(p_by) then raise exception 'Only an Admin can change the academy' using errcode = '42501'; end if;
  if v_user is null or not exists (select 1 from user_roles r where r.user_id = v_user and r.role in ('va', 'field')) then
    raise exception 'That person is not on the staff' using errcode = '22023';
  end if;
  if v_on then raise exception 'Academy waivers are removed: everyone finishes the academy sections that apply to them' using errcode = '22023'; end if;
  update academy_waivers set revoked_at = now(), revoked_by = p_by where user_id = v_user and revoked_at is null;
  return app.academy_gate_state(v_user);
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
