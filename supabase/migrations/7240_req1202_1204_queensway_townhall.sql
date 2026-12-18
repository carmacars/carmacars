-- 7240 (REQ-1202, REQ-1204; provisional number, the deploy thread confirms it).
-- 1. REQ-1202: the company's unit, 1571 The Queensway, Unit D, Toronto. The site address (footer, contact, structured data,
--    map pin), the mailing address (email footers, agreements), the delivery origin and the guide and academy wording that
--    named 1940 Eglinton Ave E or 2967 Dundas St W. The postal code M8Z 1T8 and the pin come from one public lookup:
--    an Admin checks them in Settings > Site.
-- 2. REQ-1204: a townhall counts as held only with at least 10 staff in it (5670 had 4), and every recent meeting is judged
--    again by the job, also one already recorded as held. A meeting that does not count lifts the lockouts it caused.
--    Everyone now locked for the townhall rule is unlocked once (the owner, Dec 18).
set local check_function_bodies = off;

-- ================================================================ 1. the address
update site_settings set
  street_address = '1571 The Queensway, Unit D, Toronto, ON M8Z 1T8',
  mailing_address = '1571 The Queensway, Unit D, Toronto, ON M8Z 1T8',
  business_street = '1571 The Queensway, Unit D',
  business_postal_code = 'M8Z 1T8',
  business_city = 'Toronto',
  business_latitude = 43.617585,
  business_longitude = -79.539993,
  updated_at = now()
 where singleton;

update program_settings set company_address = '1571 The Queensway, Unit D, Toronto, ON M8Z 1T8',
  delivery_origin_address = '1571 The Queensway, Unit D, Toronto, ON M8Z 1T8',
  company_latitude = 43.617585, company_longitude = -79.539993
 where id = (app.settings()).id;

update guide_sections set
  body_md = replace(replace(replace(body_md, '1940 Eglinton Ave E, Toronto, ON M1L 4R1', '1571 The Queensway, Unit D, Toronto'), '1940 Eglinton Ave E, Scarborough', '1571 The Queensway, Unit D, Toronto'), '1940 Eglinton Ave E', '1571 The Queensway, Unit D'),
  published_md = replace(replace(replace(published_md, '1940 Eglinton Ave E, Toronto, ON M1L 4R1', '1571 The Queensway, Unit D, Toronto'), '1940 Eglinton Ave E, Scarborough', '1571 The Queensway, Unit D, Toronto'), '1940 Eglinton Ave E', '1571 The Queensway, Unit D'),
  published_html = replace(replace(replace(published_html, '1940 Eglinton Ave E, Toronto, ON M1L 4R1', '1571 The Queensway, Unit D, Toronto'), '1940 Eglinton Ave E, Scarborough', '1571 The Queensway, Unit D, Toronto'), '1940 Eglinton Ave E', '1571 The Queensway, Unit D')
 where coalesce(body_md, '') || coalesce(published_md, '') || coalesce(published_html, '') like '%1940 Eglinton Ave E%';

update academy_questions set
  prompt = replace(prompt, '1940 Eglinton Ave E', '1571 The Queensway, Unit D'),
  explain = replace(explain, '1940 Eglinton Ave E', '1571 The Queensway, Unit D'),
  options = replace(options::text, '1940 Eglinton Ave E', '1571 The Queensway, Unit D')::jsonb
 where prompt || explain || options::text like '%1940 Eglinton Ave E%';

update academy_lessons set scenes = replace(scenes::text, '1940 Eglinton Ave E', '1571 The Queensway, Unit D')::jsonb
 where scenes::text like '%1940 Eglinton Ave E%';

-- ================================================================ 2. the townhall minimum
alter table program_settings alter column townhall_min_attendees set default 10;
update program_settings set townhall_min_attendees = 10 where id = (app.settings()).id and townhall_min_attendees < 10;
comment on column program_settings.townhall_min_attendees is 'REQ-559 (5670), REQ-1204 (7240: 10): a townhall with fewer staff than this is recorded as not held: nobody is absent or locked out for it (0 or 1: off).';
select set_config('app.settings_gen', gen_random_uuid()::text, true);

-- recent meetings recorded as held, with fewer staff than the minimum: not held (absences cleared, lockouts lifted)
create function app.townhall_rejudge(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s program_settings := app.settings();
  m record;
  v_n integer;
  n integer := 0;
begin
  if s.townhall_min_attendees <= 1 then return 0; end if;
  if (select count(*) from staff_profiles x where x.is_active and not app.staff_is_test(x.user_id)) < s.townhall_min_attendees then return 0; end if;
  for m in select t.meeting_at from townhall_meetings t
            where not t.not_held and t.meeting_at > p_now - interval '35 days'
              and t.meeting_at + make_interval(mins => s.townhall_minutes + 15) <= p_now loop
    select count(*) into v_n from staff_profiles sp where sp.is_active and not app.staff_is_test(sp.user_id) and app.townhall_attended(m.meeting_at, sp.user_id);
    if v_n < s.townhall_min_attendees then
      perform app.townhall_not_held_apply(m.meeting_at, null, format('Fewer than %s attended (%s): does not count', s.townhall_min_attendees, v_n));
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke all on function app.townhall_rejudge(timestamptz) from public, anon, authenticated;
grant execute on function app.townhall_rejudge(timestamptz) to service_role;

alter function app.job_townhall(timestamptz) rename to job_townhall_pre7240;
create function app.job_townhall(p_now timestamptz default now()) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_re integer := app.townhall_rejudge(p_now);
begin
  return app.job_townhall_pre7240(p_now) || format(', %s judged again under the minimum', v_re);
end $$;
do $$
declare g text;
begin
  execute 'revoke all on function app.job_townhall(timestamptz) from public, anon, authenticated';
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, 'app.job_townhall_pre7240(timestamptz)'::regprocedure, 'execute') then execute format('grant execute on function app.job_townhall(timestamptz) to %I', g); end if;
  end loop;
end $$;
revoke all on function app.job_townhall_pre7240(timestamptz) from public, anon, authenticated;
grant execute on function app.job_townhall_pre7240(timestamptz) to service_role;

-- ================================================================ 3. once: judge again now, then unlock everyone still locked for the townhall rule
select app.townhall_rejudge(now());
do $$
declare r record;
begin
  for r in select user_id from staff_profiles where lock_reason = 'townhall' and inactive_locked_at is not null loop
    update staff_profiles set inactive_locked_at = null, inactive_unlocked_at = now(), last_seen_at = now() where user_id = r.user_id;
    insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
    values (null, 'staff_unlocked', 'staff_profiles', r.user_id::text, jsonb_build_object('reason', 'REQ-1204: townhall lockouts undone by the owner'));
  end loop;
end $$;
